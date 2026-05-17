import type { AssertionHandler } from '../types';
import { expectString, result } from './helpers';

export const fileExistsAssertion: AssertionHandler = {
  type: 'file_exists',
  async evaluate(assertion, sandbox) {
    const filePath = expectString(assertion, 'path');
    const exists = await sandbox.fileExists(filePath);
    return result(assertion, exists, exists ? `File exists: ${filePath}` : `File not found: ${filePath}`, {
      expected: 'file exists',
      actual: exists ? 'file exists' : 'file not found',
    });
  },
};
