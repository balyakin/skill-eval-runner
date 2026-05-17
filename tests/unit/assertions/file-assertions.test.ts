import { describe, expect, it } from 'vitest';
import { TmpdirSandbox } from '../../../src/sandbox/tmpdir';
import { evaluateAssertions } from '../../../src/assertions/engine';
import type { AdapterResponse } from '../../../src/core/types';

const response: AdapterResponse = {
  response_text: 'done',
  stdout: 'hello\n',
  stderr: '',
  exit_code: 0,
  commands: [],
  duration_ms: 10,
  model: 'test',
};

describe('file assertions', () => {
  it('evaluates file_exists and file_contains', async () => {
    const sandbox = new TmpdirSandbox();
    await sandbox.create({ network: 'none' });
    await sandbox.writeFile('out.txt', 'hello world');
    const results = await evaluateAssertions(
      [
        { type: 'file_exists', path: 'out.txt' },
        { type: 'file_contains', path: 'out.txt', contains: 'world' },
      ],
      sandbox,
      response,
      { suite_dir: process.cwd(), suite_name: 's', test_name: 't', deadline_at_ms: Date.now() + 10_000 },
    );
    await sandbox.destroy();
    expect(results.every((item) => item.passed)).toBe(true);
  });

  it('fails command and filesystem assertions when adapter has no tool calling', async () => {
    const sandbox = new TmpdirSandbox();
    await sandbox.create({ network: 'none' });
    try {
      const results = await evaluateAssertions(
        [
          { type: 'exit_code', expected: 0 },
          { type: 'file_exists', path: 'created.txt', severity: 'warning' },
          { type: 'response_contains', contains: 'ok' },
        ],
        sandbox,
        {
          response_text: 'ok',
          stdout: '',
          stderr: '',
          exit_code: 0,
          tool_calling_supported: false,
          commands: [],
          duration_ms: 1,
          model: 'text-only',
        },
        {
          suite_dir: process.cwd(),
          suite_name: 'suite',
          test_name: 'test',
          deadline_at_ms: Date.now() + 10_000,
        },
      );
      expect(results.map((result) => result.passed)).toEqual([false, false, true]);
      expect(results[0]?.message).toBe('Adapter does not support tool calling');
      expect(results[1]?.severity).toBe('warning');
    } finally {
      await sandbox.destroy();
    }
  });
});
