import type { AssertionHandler } from '../types';
import { expectNumber, result } from './helpers';

export const durationUnderAssertion: AssertionHandler = {
  type: 'duration_under',
  async evaluate(assertion, _sandbox, response) {
    const maxMs = expectNumber(assertion, 'max_ms');
    const passed = response.duration_ms <= maxMs;
    return result(
      assertion,
      passed,
      passed
        ? `Duration ${response.duration_ms}ms <= ${maxMs}ms`
        : `Duration ${response.duration_ms}ms > ${maxMs}ms`,
      {
        expected: `<= ${maxMs}ms`,
        actual: response.duration_ms,
      },
    );
  },
};
