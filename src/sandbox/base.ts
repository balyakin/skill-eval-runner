import path from 'node:path';
import { realpath } from 'node:fs/promises';
import type { SandboxConfig } from '../core/types';
import { SandboxSecurityError } from '../core/errors';

export abstract class BaseSandbox {
  abstract get workdir(): string;
  abstract get workspacePath(): string;

  abstract create(config: SandboxConfig, options?: SandboxCreateOptions): Promise<void>;
  abstract destroy(): Promise<void>;
  abstract exec(command: string, env?: Record<string, string>, timeout_ms?: number): Promise<ExecResult>;
  abstract writeFile(filePath: string, content: string): Promise<void>;
  abstract readFile(filePath: string): Promise<string>;
  abstract fileExists(filePath: string): Promise<boolean>;
  abstract dirExists(filePath: string): Promise<boolean>;
  abstract listFiles(dir?: string): Promise<string[]>;
  abstract copyFileIn(host_path: string, sandbox_path: string): Promise<void>;
  abstract copyOut(dest_dir: string): Promise<void>;

  protected resolveSandboxPath(inputPath = '.'): string {
    if (inputPath.includes('\0')) {
      throw new SandboxSecurityError('Path contains a null byte');
    }
    const workspaceAlias = '/workspace';
    let resolved: string;
    if (path.isAbsolute(inputPath)) {
      if (inputPath === workspaceAlias || inputPath.startsWith(`${workspaceAlias}/`)) {
        resolved = path.resolve(this.workdir, inputPath.slice(workspaceAlias.length).replace(/^\/+/, ''));
      } else {
        resolved = path.resolve(inputPath);
      }
    } else {
      resolved = path.resolve(this.workdir, inputPath);
    }
    this.assertInsideWorkdir(resolved, inputPath);
    return resolved;
  }

  protected async resolveSandboxPathSecure(inputPath = '.'): Promise<string> {
    const resolved = this.resolveSandboxPath(inputPath);
    const realWorkdir = await realpath(this.workdir);
    let probe = resolved;
    const missingSegments: string[] = [];
    while (true) {
      try {
        const realProbe = await realpath(probe);
        this.assertInside(realWorkdir, realProbe, inputPath);
        const finalPath = missingSegments.reduce(
          (current, segment) => path.join(current, segment),
          realProbe,
        );
        this.assertInside(realWorkdir, finalPath, inputPath);
        return finalPath;
      } catch (error) {
        if (!isNotFoundError(error)) {
          throw error;
        }
        const parent = path.dirname(probe);
        if (parent === probe) {
          throw error;
        }
        missingSegments.unshift(path.basename(probe));
        probe = parent;
      }
    }
  }

  protected toRelativeWorkspacePath(inputPath: string): string {
    return path.relative(this.workdir, this.resolveSandboxPath(inputPath)).replace(/\\/g, '/');
  }

  private assertInsideWorkdir(resolved: string, original: string): void {
    const relative = path.relative(this.workdir, resolved);
    if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
      return;
    }
    throw new SandboxSecurityError(`Path escapes sandbox workspace: ${original}`);
  }

  private assertInside(root: string, resolved: string, original: string): void {
    const relative = path.relative(root, resolved);
    if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
      return;
    }
    throw new SandboxSecurityError(`Path escapes sandbox workspace: ${original}`);
  }
}

export interface ExecResult {
  stdout: string;
  stderr: string;
  exit_code: number;
  duration_ms: number;
}

export interface SandboxCreateOptions {
  docker_image?: string;
  dockerfile?: string;
  run_id?: string;
}

function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === 'ENOENT'
  );
}
