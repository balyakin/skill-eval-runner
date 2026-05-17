import type { AssertionHandler } from '../types';
import { result } from './helpers';

export const stderrEmptyAssertion: AssertionHandler = {
  type: 'stderr_empty',
  async evaluate(assertion, _sandbox, response) {
    const passed = response.stderr.trim() === '';
    return result(assertion, passed, passed ? 'stderr is empty' : 'stderr is not empty', {
      expected: 'empty stderr',
      actual: passed ? 'empty stderr' : response.stderr,
    });
  },
};
