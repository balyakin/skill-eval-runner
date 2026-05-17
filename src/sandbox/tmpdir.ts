import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { BaseSandbox, type ExecResult, type SandboxCreateOptions } from './base';
import type { SandboxConfig } from '../core/types';
import { SandboxSecurityError } from '../core/errors';
import { Timer } from '../utils/timer';
import { hostBaselineEnv } from '../utils/env';
import { logger } from '../utils/logger';

let warnedAboutNetworkIsolation = false;
let warnedAboutResourceLimits = false;

export class TmpdirSandbox extends BaseSandbox {
  private dir: string | undefined;

  get workdir(): string {
    if (!this.dir) {
      throw new Error('Sandbox has not been created');
    }
    return this.dir;
  }

  get workspacePath(): string {
    return this.workdir;
  }

  async create(config: SandboxConfig, _options?: SandboxCreateOptions): Promise<void> {
    if (config.network !== 'unrestricted' && !warnedAboutNetworkIsolation) {
      logger.warn('tmpdir sandbox does not enforce network isolation; continuing best-effort');
      warnedAboutNetworkIsolation = true;
    }
    if ((config.memory_limit || config.cpu_limit || config.process_limit) && !warnedAboutResourceLimits) {
      logger.warn('tmpdir sandbox does not enforce memory/cpu/process limits; continuing best-effort');
      warnedAboutResourceLimits = true;
    }
    this.dir = await mkdtemp(path.join(os.tmpdir(), 'ser-'));
  }

  async destroy(): Promise<void> {
    if (this.dir) {
      await rm(this.dir, { recursive: true, force: true });
      this.dir = undefined;
    }
  }

  async exec(command: string, env: Record<string, string> = {}, timeoutMs?: number): Promise<ExecResult> {
    const timer = new Timer();
    const childEnv = { ...hostBaselineEnv(), ...env };
    return await new Promise((resolve) => {
      const child = spawn('sh', ['-c', command], {
        cwd: this.workdir,
        env: childEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      const timeout =
        timeoutMs && timeoutMs > 0
          ? setTimeout(() => {
              timedOut = true;
              child.kill('SIGTERM');
              setTimeout(() => child.kill('SIGKILL'), 1_000).unref();
            }, timeoutMs)
          : undefined;
      timeout?.unref();
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        stdout += chunk;
      });
      child.stderr.on('data', (chunk: string) => {
        stderr += chunk;
      });
      child.on('error', (error) => {
        if (timeout) {
          clearTimeout(timeout);
        }
        resolve({
          stdout,
          stderr: `${stderr}${error.message}`,
          exit_code: 127,
          duration_ms: timer.elapsedMs(),
        });
      });
      child.on('close', (code, signal) => {
        if (timeout) {
          clearTimeout(timeout);
        }
        if (timedOut) {
          stderr += `${stderr.endsWith('\n') || stderr === '' ? '' : '\n'}Command timed out after ${timeoutMs}ms`;
        }
        resolve({
          stdout,
          stderr,
          exit_code: timedOut ? 124 : (code ?? (signal ? 143 : 1)),
          duration_ms: timer.elapsedMs(),
        });
      });
    });
  }

  async writeFile(filePath: string, content: string): Promise<void> {
    const resolved = await this.resolveSandboxPathSecure(filePath);
    await mkdir(path.dirname(resolved), { recursive: true });
    await writeFile(resolved, content, 'utf8');
  }

  async readFile(filePath: string): Promise<string> {
    return await readFile(await this.resolveSandboxPathSecure(filePath), 'utf8');
  }

  async fileExists(filePath: string): Promise<boolean> {
    try {
      const resolved = await this.resolveSandboxPathSecure(filePath);
      return (await stat(resolved)).isFile();
    } catch (error) {
      if (error instanceof SandboxSecurityError) {
        throw error;
      }
      return false;
    }
  }

  async dirExists(filePath: string): Promise<boolean> {
    try {
      const resolved = await this.resolveSandboxPathSecure(filePath);
      return (await stat(resolved)).isDirectory();
    } catch (error) {
      if (error instanceof SandboxSecurityError) {
        throw error;
      }
      return false;
    }
  }

  async listFiles(dir = '.'): Promise<string[]> {
    const root = await this.resolveSandboxPathSecure(dir);
    const files: string[] = [];
    await collectFiles(root, root, files);
    return files.sort((a, b) => a.localeCompare(b));
  }

  async copyFileIn(hostPath: string, sandboxPath: string): Promise<void> {
    const dest = await this.resolveSandboxPathSecure(sandboxPath);
    await mkdir(path.dirname(dest), { recursive: true });
    await cp(hostPath, dest, { force: true });
  }

  async copyOut(destDir: string): Promise<void> {
    await mkdir(destDir, { recursive: true });
    await cp(this.workdir, destDir, { recursive: true, force: true });
  }
}

async function collectFiles(root: string, current: string, output: string[]): Promise<void> {
  let entries;
  try {
    entries = await import('node:fs/promises').then((fs) => fs.readdir(current, { withFileTypes: true }));
  } catch {
    return;
  }
  for (const entry of entries) {
    const absolute = path.join(current, entry.name);
    if (entry.isDirectory()) {
      await collectFiles(root, absolute, output);
    } else if (entry.isFile()) {
      output.push(path.relative(root, absolute).replace(/\\/g, '/'));
    }
  }
}
