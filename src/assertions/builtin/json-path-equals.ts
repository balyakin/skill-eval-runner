import { isDeepStrictEqual } from 'node:util';
import { JSONPath } from 'jsonpath-plus';
import type { AssertionHandler } from '../types';
import { expectString, result, safeReadFile } from './helpers';

export const jsonPathEqualsAssertion: AssertionHandler = {
  type: 'json_path_equals',
  async evaluate(assertion, sandbox) {
    const filePath = expectString(assertion, 'path');
    const jsonPath = expectString(assertion, 'json_path');
    const read = await safeReadFile(
      assertion,
      () => sandbox.readFile(filePath),
      `Cannot read JSON: file ${filePath} does not exist`,
    );
    if (!read.ok) {
      return read.result;
    }
    try {
      const data = JSON.parse(read.content);
      const matches = JSONPath({ path: jsonPath, json: data }) as unknown[];
      if (matches.length !== 1) {
        return result(assertion, false, `JSONPath ${jsonPath} returned ${matches.length} values`, {
          expected: 'exactly one JSONPath match',
          actual: matches.length,
        });
      }
      const actual = matches[0];
      const passed = isDeepStrictEqual(actual, assertion.expected);
      return result(
        assertion,
        passed,
        passed
          ? `JSONPath ${jsonPath} equals expected value`
          : `JSONPath ${jsonPath} does not equal expected value`,
        {
          expected: assertion.expected,
          actual,
        },
      );
    } catch (error) {
      return result(
        assertion,
        false,
        `Cannot evaluate JSONPath: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  },
};
