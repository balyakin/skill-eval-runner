import Dockerode from 'dockerode';
import { describe, expect, it } from 'vitest';
import { DockerSandbox } from '../../src/sandbox/docker';

async function dockerAvailable(): Promise<boolean> {
  try {
    const docker = new Dockerode();
    await docker.ping();
    await docker.getImage('node:20-slim').inspect();
    return true;
  } catch {
    return false;
  }
}

describe('docker sandbox', () => {
  it('runs a command when Docker is available', async () => {
    if (!(await dockerAvailable())) {
      return;
    }
    const sandbox = new DockerSandbox();
    await sandbox.create({ network: 'none', memory_limit: '256m', cpu_limit: 1, process_limit: 64 });
    const result = await sandbox.exec('printf ok');
    await sandbox.destroy();
    expect(result.stdout).toBe('ok');
  });
});
