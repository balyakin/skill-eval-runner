import type { AssertionHandler } from '../types';
import { result } from './helpers';

export const exitCodeAssertion: AssertionHandler = {
  type: 'exit_code',
  async evaluate(assertion, _sandbox, response) {
    if (!Number.isInteger(assertion.expected)) {
      return result(assertion, false, 'exit_code.expected must be an integer', {
        expected: 'integer',
        actual: assertion.expected,
      });
    }
    const expected = assertion.expected;
    const passed = response.exit_code === expected;
    return result(
      assertion,
      passed,
      passed ? `Exit code is ${expected}` : `Exit code is ${response.exit_code}, expected ${expected}`,
      {
        expected,
        actual: response.exit_code,
      },
    );
  },
};
