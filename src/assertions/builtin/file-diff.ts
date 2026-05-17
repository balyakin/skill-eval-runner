import { readFile } from 'node:fs/promises';
import { createTwoFilesPatch } from 'diff';
import type { AssertionHandler } from '../types';
import { expectString, result, safeReadFile } from './helpers';

export const fileDiffAssertion: AssertionHandler = {
  type: 'file_diff',
  async evaluate(assertion, sandbox) {
    const filePath = expectString(assertion, 'path');
    const expectedPath = expectString(assertion, 'expected_path');
    const mode = assertion.mode === 'contains' ? 'contains' : 'exact';
    const readActual = await safeReadFile(
      assertion,
      () => sandbox.readFile(filePath),
      `Cannot diff: file ${filePath} does not exist`,
    );
    if (!readActual.ok) {
      return readActual.result;
    }
    const actual = filterLines(readActual.content, assertion.ignore_lines_matching);
    const expected = filterLines(await readFile(expectedPath, 'utf8'), assertion.ignore_lines_matching);
    const passed = mode === 'contains' ? actual.includes(expected) : actual === expected;
    const diff = passed
      ? ''
      : createTwoFilesPatch(expectedPath, filePath, expected, actual, '', '', { context: 3 });
    return result(
      assertion,
      passed,
      passed ? `File ${filePath} matches expected ${mode}` : `File ${filePath} differs from expected`,
      diff
        ? {
            expected: mode === 'contains' ? 'actual contains expected fixture' : 'exact fixture match',
            actual: 'different',
            details: { diff },
          }
        : {
            expected: mode === 'contains' ? 'actual contains expected fixture' : 'exact fixture match',
            actual: 'matched',
          },
    );
  },
};

function filterLines(content: string, ignore: unknown): string {
  if (typeof ignore !== 'string' || ignore.length === 0) {
    return content;
  }
  const regex = new RegExp(ignore);
  return content
    .split(/\r?\n/)
    .filter((line) => !regex.test(line))
    .join('\n');
}
