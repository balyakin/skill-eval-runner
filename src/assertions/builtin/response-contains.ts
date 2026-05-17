import type { AssertionHandler } from '../types';
import { expectString, result } from './helpers';

export const responseContainsAssertion: AssertionHandler = {
  type: 'response_contains',
  async evaluate(assertion, _sandbox, response) {
    const contains = expectString(assertion, 'contains');
    const passed = response.response_text.includes(contains);
    return result(
      assertion,
      passed,
      passed ? `Response contains '${contains}'` : `Response does not contain '${contains}'`,
      {
        expected: `contains '${contains}'`,
        actual: passed ? `contains '${contains}'` : 'substring not found',
      },
    );
  },
};
