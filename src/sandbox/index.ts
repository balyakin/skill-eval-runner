import { ConfigError } from '../core/errors';
import type { SandboxType } from '../core/types';
import type { BaseSandbox } from './base';
import { DockerSandbox } from './docker';
import { TmpdirSandbox } from './tmpdir';

export function createSandbox(type: SandboxType): BaseSandbox {
  if (type === 'tmpdir') {
    return new TmpdirSandbox();
  }
  if (type === 'docker') {
    return new DockerSandbox();
  }
  throw new ConfigError(`Unsupported sandbox: ${type}`);
}
