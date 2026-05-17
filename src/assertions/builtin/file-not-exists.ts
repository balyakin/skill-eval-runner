import type { AssertionHandler } from '../types';
import { expectString, result } from './helpers';

export const fileNotExistsAssertion: AssertionHandler = {
  type: 'file_not_exists',
  async evaluate(assertion, sandbox) {
    const filePath = expectString(assertion, 'path');
    const exists = await sandbox.fileExists(filePath);
    return result(
      assertion,
      !exists,
      exists ? `File exists: ${filePath}` : `File does not exist: ${filePath}`,
      {
        expected: 'file not exists',
        actual: exists ? 'file exists' : 'file not found',
      },
    );
  },
};
