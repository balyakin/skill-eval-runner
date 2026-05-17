import type { AssertionHandler } from '../types';
import { expectString, result } from './helpers';

export const stdoutMatchesRegexAssertion: AssertionHandler = {
  type: 'stdout_matches_regex',
  async evaluate(assertion, _sandbox, response) {
    const pattern = expectString(assertion, 'pattern');
    const flags = typeof assertion.flags === 'string' ? assertion.flags : '';
    const regex = new RegExp(pattern, flags);
    const passed = regex.test(response.stdout);
    return result(
      assertion,
      passed,
      passed ? `stdout matches /${pattern}/${flags}` : `stdout does not match /${pattern}/${flags}`,
      {
        expected: `matches /${pattern}/${flags}`,
        actual: passed ? 'matched' : 'not matched',
      },
    );
  },
};
