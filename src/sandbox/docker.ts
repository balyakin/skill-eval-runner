import { PassThrough } from 'node:stream';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import Dockerode from 'dockerode';
import { TmpdirSandbox } from './tmpdir';
import type { ExecResult, SandboxCreateOptions } from './base';
import type { SandboxConfig } from '../core/types';
import { SandboxError } from '../core/errors';
import { Timer } from '../utils/timer';
import { dockerBaselineEnv } from '../utils/env';

export class DockerSandbox extends TmpdirSandbox {
  private docker = new Dockerode();
  private container: Dockerode.Container | undefined;
  private network: Dockerode.Network | undefined;
  private hostDir: string | undefined;
  private builtImageTag: string | undefined;

  override get workdir(): string {
    if (!this.hostDir) {
      throw new Error('Sandbox has not been created');
    }
    return this.hostDir;
  }

  override get workspacePath(): string {
    return '/workspace';
  }

  override async create(config: SandboxConfig, options?: SandboxCreateOptions): Promise<void> {
    try {
      await this.docker.ping();
    } catch {
      throw new SandboxError('Docker is not available');
    }
    this.hostDir = await mkdtemp(path.join(os.tmpdir(), 'ser-docker-'));
    try {
      const image = options?.dockerfile
        ? await buildDockerImage(options.dockerfile, options.run_id)
        : (options?.docker_image ?? 'node:20-slim');
      if (options?.dockerfile) {
        this.builtImageTag = image;
      }
      const networkMode = await this.createNetworkMode(config);
      this.container = await this.docker.createContainer({
        Image: image,
        Cmd: ['sleep', 'infinity'],
        WorkingDir: '/workspace',
        Labels: {
          'ser.project': 'skill-eval-runner',
          ...(options?.run_id ? { 'ser.run_id': options.run_id } : {}),
        },
        HostConfig: {
          Binds: [`${this.hostDir}:/workspace`],
          NetworkMode: networkMode,
          Memory: config.memory_limit ? parseMemory(config.memory_limit) : undefined,
          NanoCpus: config.cpu_limit ? Math.floor(config.cpu_limit * 1_000_000_000) : undefined,
          PidsLimit: config.process_limit,
          SecurityOpt: ['no-new-privileges:true'],
        },
      });
      await this.container.start();
    } catch (error) {
      await this.destroy();
      throw new SandboxError(
        `Failed to create Docker sandbox: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  override async destroy(): Promise<void> {
    if (this.container) {
      try {
        await this.container.stop({ t: 1 });
      } catch {
        // ignore stopped containers
      }
      try {
        await this.container.remove({ force: true });
      } catch {
        // ignore remove races
      }
      this.container = undefined;
    }
    if (this.network) {
      try {
        await this.network.remove();
      } catch {
        // ignore network remove races
      }
      this.network = undefined;
    }
    if (this.builtImageTag) {
      try {
        await this.docker.getImage(this.builtImageTag).remove({ force: true });
      } catch {
        // best-effort cleanup for temporary images
      }
      this.builtImageTag = undefined;
    }
    if (this.hostDir) {
      await rm(this.hostDir, { recursive: true, force: true });
      this.hostDir = undefined;
    }
  }

  override async exec(
    command: string,
    env: Record<string, string> = {},
    timeoutMs?: number,
  ): Promise<ExecResult> {
    if (!this.container) {
      throw new SandboxError('Docker sandbox has not been created');
    }
    const timer = new Timer();
    const execEnv = { ...dockerBaselineEnv(), ...env };
    const execCommand = timeoutMs && timeoutMs > 0 ? withTimeout(command, timeoutMs) : command;
    const exec = await this.container.exec({
      Cmd: ['sh', '-c', execCommand],
      WorkingDir: '/workspace',
      AttachStdout: true,
      AttachStderr: true,
      Env: Object.entries(execEnv).map(([key, value]) => `${key}=${value}`),
    });
    const stream = await exec.start({ hijack: true, stdin: false });
    let stdout = '';
    let stderr = '';
    const stdoutStream = new PassThrough();
    const stderrStream = new PassThrough();
    stdoutStream.setEncoding('utf8');
    stderrStream.setEncoding('utf8');
    stdoutStream.on('data', (chunk: string) => {
      stdout += chunk;
    });
    stderrStream.on('data', (chunk: string) => {
      stderr += chunk;
    });
    this.docker.modem.demuxStream(stream, stdoutStream, stderrStream);
    await new Promise<void>((resolve, reject) => {
      stream.on('end', resolve);
      stream.on('close', resolve);
      stream.on('error', reject);
    });
    const inspected = await exec.inspect();
    const exitCode = inspected.ExitCode ?? 0;
    if (exitCode === 124 && timeoutMs && timeoutMs > 0) {
      stderr += `${stderr.endsWith('\n') || stderr === '' ? '' : '\n'}Command timed out after ${timeoutMs}ms`;
    }
    return {
      stdout,
      stderr,
      exit_code: exitCode,
      duration_ms: timer.elapsedMs(),
    };
  }

  override async copyOut(destDir: string): Promise<void> {
    await mkdir(destDir, { recursive: true });
    await cp(this.workdir, destDir, { recursive: true, force: true });
  }

  private async createNetworkMode(config: SandboxConfig): Promise<string | undefined> {
    if (config.network === 'unrestricted') {
      return undefined;
    }
    if (config.network === 'none') {
      return 'none';
    }
    const name = `ser-localhost-${randomUUID()}`;
    this.network = await this.docker.createNetwork({
      Name: name,
      Driver: 'bridge',
      Internal: true,
    });
    return name;
  }
}

async function buildDockerImage(dockerfile: string, runId: string | undefined): Promise<string> {
  const tag = `ser-${(runId ?? randomUUID()).toLowerCase().replace(/[^a-z0-9_.-]/g, '-')}`;
  const contextDir = path.dirname(dockerfile);
  const args = [
    'build',
    '-q',
    '-f',
    dockerfile,
    '--label',
    'ser.project=skill-eval-runner',
    ...(runId ? ['--label', `ser.run_id=${runId}`] : []),
    '-t',
    tag,
    contextDir,
  ];
  const { stdout, stderr, exitCode } = await runDockerCli(args);
  if (exitCode !== 0) {
    throw new SandboxError(`Failed to build Docker sandbox image: ${stderr || stdout}`);
  }
  return tag;
}

function runDockerCli(args: string[]): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return new Promise((resolve) => {
    const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      resolve({ stdout, stderr: `${stderr}${error.message}`, exitCode: 127 });
    });
    child.on('close', (code) => {
      resolve({ stdout, stderr, exitCode: code ?? 1 });
    });
  });
}

function parseMemory(input: string): number {
  const match = /^(\d+(?:\.\d+)?)([kmg])?b?$/i.exec(input.trim());
  if (!match) {
    throw new SandboxError(`Invalid Docker memory_limit: ${input}`);
  }
  const value = Number(match[1]);
  const unit = match[2]?.toLowerCase();
  if (unit === 'g') {
    return Math.floor(value * 1024 * 1024 * 1024);
  }
  if (unit === 'm') {
    return Math.floor(value * 1024 * 1024);
  }
  if (unit === 'k') {
    return Math.floor(value * 1024);
  }
  return Math.floor(value);
}

function withTimeout(command: string, timeoutMs: number): string {
  const seconds = Math.max(1, Math.ceil(timeoutMs / 1000));
  return `timeout -s TERM ${seconds}s sh -c ${shellQuote(command)}`;
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
