import type { AssertionHandler } from '../types';
import { expectString, result } from './helpers';

export const responseNotContainsAssertion: AssertionHandler = {
  type: 'response_not_contains',
  async evaluate(assertion, _sandbox, response) {
    const contains = expectString(assertion, 'contains');
    const passed = !response.response_text.includes(contains);
    return result(
      assertion,
      passed,
      passed ? `Response does not contain '${contains}'` : `Response contains '${contains}'`,
      {
        expected: `does not contain '${contains}'`,
        actual: passed ? 'substring not found' : `contains '${contains}'`,
      },
    );
  },
};
