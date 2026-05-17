import { describe, expect, it } from 'vitest';
import { evaluateAssertions } from '../../../src/assertions/engine';
import type { AdapterResponse } from '../../../src/core/types';
import { TmpdirSandbox } from '../../../src/sandbox/tmpdir';

const response: AdapterResponse = {
  response_text: 'done',
  stdout: '',
  stderr: '',
  exit_code: 0,
  commands: [],
  duration_ms: 1,
  model: 'test',
};

describe('semantic assertion', () => {
  it('reports judge provider errors as assertion failures', async () => {
    const sandbox = new TmpdirSandbox();
    await sandbox.create({ network: 'none' });
    try {
      const results = await evaluateAssertions(
        [
          {
            type: 'semantic',
            question: 'Did the agent finish?',
            expected_answer: 'yes',
          },
        ],
        sandbox,
        response,
        {
          suite_dir: process.cwd(),
          suite_name: 'suite',
          test_name: 'test',
          deadline_at_ms: Date.now() + 10_000,
          semantic_judge: {
            async askYesNo() {
              throw new Error('provider unavailable');
            },
          },
        },
      );
      expect(results).toHaveLength(1);
      expect(results[0]?.passed).toBe(false);
      expect(results[0]?.message).toContain('Semantic judge failed');
      expect(results[0]?.details?.error).toBe('provider unavailable');
    } finally {
      await sandbox.destroy();
    }
  });
});
