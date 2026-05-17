import type { AssertionHandler } from '../types';
import { result } from './helpers';

export const dirStructureAssertion: AssertionHandler = {
  type: 'dir_structure',
  async evaluate(assertion, sandbox) {
    const expected = assertion.expected;
    if (!Array.isArray(expected)) {
      throw new Error('dir_structure.expected must be an array');
    }
    const missing: string[] = [];
    for (const entry of expected) {
      const exists = String(entry).endsWith('/')
        ? await sandbox.dirExists(String(entry))
        : await sandbox.fileExists(String(entry));
      if (!exists) {
        missing.push(String(entry));
      }
    }
    return result(
      assertion,
      missing.length === 0,
      missing.length === 0 ? 'Directory structure matches' : `Missing entries: ${missing.join(', ')}`,
      {
        expected,
        actual: missing.length === 0 ? 'all entries exist' : { missing },
      },
    );
  },
};
