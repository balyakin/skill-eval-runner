import type { AssertionHandler } from '../types';
import { expectString, result } from './helpers';

export const stdoutContainsAssertion: AssertionHandler = {
  type: 'stdout_contains',
  async evaluate(assertion, _sandbox, response) {
    const contains = expectString(assertion, 'contains');
    const passed = response.stdout.includes(contains);
    return result(
      assertion,
      passed,
      passed ? `stdout contains '${contains}'` : `stdout does not contain '${contains}'`,
      {
        expected: `contains '${contains}'`,
        actual: passed ? `contains '${contains}'` : 'substring not found',
      },
    );
  },
};
