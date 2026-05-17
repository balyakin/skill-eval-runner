import { minimatch } from 'minimatch';
import type { AssertionHandler } from '../types';
import { expectString, result } from './helpers';

export const fileCountAssertion: AssertionHandler = {
  type: 'file_count',
  async evaluate(assertion, sandbox) {
    const dir = expectString(assertion, 'dir');
    const pattern = typeof assertion.pattern === 'string' ? assertion.pattern : '**/*';
    const files = await sandbox.listFiles(dir);
    const count = files.filter((file) => minimatch(file, pattern)).length;
    let passed = true;
    let expected: unknown;
    const hasExpected = typeof assertion.expected === 'number';
    const hasMin = typeof assertion.min === 'number';
    const hasMax = typeof assertion.max === 'number';
    if (hasExpected && (hasMin || hasMax)) {
      return result(assertion, false, 'file_count.expected cannot be combined with min or max', {
        expected: 'expected or min/max, not both',
        actual: { expected: assertion.expected, min: assertion.min, max: assertion.max },
      });
    }
    if (!hasExpected && !hasMin && !hasMax) {
      return result(assertion, false, 'file_count must define expected or min/max', {
        expected: 'expected or min/max',
        actual: 'no count constraint',
      });
    }
    if (hasExpected) {
      expected = assertion.expected;
      passed = count === assertion.expected;
    } else {
      const min = hasMin ? (assertion.min as number) : undefined;
      const max = hasMax ? (assertion.max as number) : undefined;
      if (min !== undefined && max !== undefined && min > max) {
        return result(assertion, false, 'file_count.min must be <= max', {
          expected: 'min <= max',
          actual: { min, max },
        });
      }
      expected = { min, max };
      passed = (min === undefined || count >= min) && (max === undefined || count <= max);
    }
    return result(
      assertion,
      passed,
      `File count in ${dir} for ${pattern}: expected ${JSON.stringify(expected)}, actual ${count}`,
      {
        expected,
        actual: count,
        details: { files },
      },
    );
  },
};
