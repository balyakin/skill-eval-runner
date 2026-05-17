import type { AssertionHandler } from '../types';
import { expectString, result, safeReadFile } from './helpers';

export const fileMatchesRegexAssertion: AssertionHandler = {
  type: 'file_matches_regex',
  async evaluate(assertion, sandbox) {
    const filePath = expectString(assertion, 'path');
    const pattern = expectString(assertion, 'pattern');
    const flags = typeof assertion.flags === 'string' ? assertion.flags : '';
    const read = await safeReadFile(
      assertion,
      () => sandbox.readFile(filePath),
      `Cannot check regex: file ${filePath} does not exist`,
    );
    if (!read.ok) {
      return read.result;
    }
    const regex = new RegExp(pattern, flags);
    const passed = regex.test(read.content);
    return result(
      assertion,
      passed,
      passed
        ? `File ${filePath} matches /${pattern}/${flags}`
        : `File ${filePath} does not match /${pattern}/${flags}`,
      {
        expected: `matches /${pattern}/${flags}`,
        actual: passed ? 'matched' : 'not matched',
      },
    );
  },
};
