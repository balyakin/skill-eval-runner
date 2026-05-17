import type { AssertionHandler } from '../types';
import { result } from './helpers';

export const tokenUsageUnderAssertion: AssertionHandler = {
  type: 'token_usage_under',
  async evaluate(assertion, _sandbox, response) {
    if (!response.token_usage) {
      return result(assertion, false, 'Token usage is unavailable for this adapter/model');
    }
    const failures: string[] = [];
    if (typeof assertion.max_total === 'number' && response.token_usage.total_tokens > assertion.max_total) {
      failures.push(`total ${response.token_usage.total_tokens} > ${assertion.max_total}`);
    }
    if (
      typeof assertion.max_prompt === 'number' &&
      response.token_usage.prompt_tokens > assertion.max_prompt
    ) {
      failures.push(`prompt ${response.token_usage.prompt_tokens} > ${assertion.max_prompt}`);
    }
    if (
      typeof assertion.max_completion === 'number' &&
      response.token_usage.completion_tokens > assertion.max_completion
    ) {
      failures.push(`completion ${response.token_usage.completion_tokens} > ${assertion.max_completion}`);
    }
    return result(
      assertion,
      failures.length === 0,
      failures.length === 0 ? 'Token usage is within limits' : `Token usage exceeded: ${failures.join(', ')}`,
      {
        expected: {
          max_total: assertion.max_total,
          max_prompt: assertion.max_prompt,
          max_completion: assertion.max_completion,
        },
        actual: response.token_usage,
      },
    );
  },
};
