import type { AssertionHandler } from '../types';
import { expectString, result } from './helpers';

export const stderrContainsAssertion: AssertionHandler = {
  type: 'stderr_contains',
  async evaluate(assertion, _sandbox, response) {
    const contains = expectString(assertion, 'contains');
    const passed = response.stderr.includes(contains);
    return result(
      assertion,
      passed,
      passed ? `stderr contains '${contains}'` : `stderr does not contain '${contains}'`,
      {
        expected: `contains '${contains}'`,
        actual: passed ? `contains '${contains}'` : 'substring not found',
      },
    );
  },
};
