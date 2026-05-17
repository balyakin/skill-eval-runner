import { describe, expect, it } from 'vitest';
import { createToolState, executeSandboxTool } from '../../../src/adapters/tooling';
import { SandboxSecurityError } from '../../../src/core/errors';
import { TmpdirSandbox } from '../../../src/sandbox/tmpdir';

describe('adapter tooling', () => {
  it('propagates sandbox security errors from tool calls', async () => {
    const sandbox = new TmpdirSandbox();
    await sandbox.create({ network: 'none' });
    try {
      await expect(
        executeSandboxTool('file_read', { path: '/etc/passwd' }, sandbox, {}, createToolState(), 10_000),
      ).rejects.toThrow(SandboxSecurityError);
    } finally {
      await sandbox.destroy();
    }
  });
});
