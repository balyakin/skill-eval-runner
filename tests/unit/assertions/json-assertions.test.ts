import { describe, expect, it } from 'vitest';
import { TmpdirSandbox } from '../../../src/sandbox/tmpdir';
import { evaluateAssertions } from '../../../src/assertions/engine';
import type { AdapterResponse } from '../../../src/core/types';

const response: AdapterResponse = {
  response_text: '',
  stdout: '',
  stderr: '',
  exit_code: 0,
  commands: [],
  duration_ms: 1,
  model: 'test',
};

describe('json assertions', () => {
  it('evaluates schema and JSONPath assertions', async () => {
    const sandbox = new TmpdirSandbox();
    await sandbox.create({ network: 'none' });
    await sandbox.writeFile('result.json', JSON.stringify({ status: 'ok', count: 2 }));
    const results = await evaluateAssertions(
      [
        {
          type: 'json_schema',
          path: 'result.json',
          schema: { type: 'object', required: ['status'], properties: { status: { const: 'ok' } } },
        },
        { type: 'json_path_equals', path: 'result.json', json_path: '$.count', expected: 2 },
      ],
      sandbox,
      response,
      { suite_dir: process.cwd(), suite_name: 's', test_name: 't', deadline_at_ms: Date.now() + 10_000 },
    );
    await sandbox.destroy();
    expect(results.every((item) => item.passed)).toBe(true);
  });
});
