import type { AssertionHandler } from '../types';
import { expectString, result, safeReadFile } from './helpers';

export const fileContainsAssertion: AssertionHandler = {
  type: 'file_contains',
  async evaluate(assertion, sandbox) {
    const filePath = expectString(assertion, 'path');
    const contains = expectString(assertion, 'contains');
    const read = await safeReadFile(
      assertion,
      () => sandbox.readFile(filePath),
      `Cannot check contents: file ${filePath} does not exist`,
    );
    if (!read.ok) {
      return read.result;
    }
    const passed = read.content.includes(contains);
    return result(
      assertion,
      passed,
      passed ? `File ${filePath} contains '${contains}'` : `File ${filePath} does not contain '${contains}'`,
      {
        expected: `contains '${contains}'`,
        actual: passed ? `contains '${contains}'` : 'substring not found',
      },
    );
  },
};
