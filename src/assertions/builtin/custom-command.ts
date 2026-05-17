import type { AssertionHandler } from '../types';
import { expectString, result } from './helpers';

export const customCommandAssertion: AssertionHandler = {
  type: 'custom_command',
  async evaluate(assertion, sandbox, _response, context) {
    const command = expectString(assertion, 'command');
    const expectedExitCode =
      typeof assertion.expected_exit_code === 'number' ? assertion.expected_exit_code : 0;
    const deadline = context.deadline_at_ms ?? context.deadline_ms;
    const remaining = Math.max(1, deadline - Date.now());
    const requestedTimeout =
      typeof assertion.timeout_seconds === 'number' ? assertion.timeout_seconds * 1000 : remaining;
    const timeoutMs = Math.min(remaining, requestedTimeout);
    const execResult = await sandbox.exec(command, context.env ?? {}, timeoutMs);
    const failures: string[] = [];
    if (execResult.exit_code !== expectedExitCode) {
      failures.push(`exit code ${execResult.exit_code} != ${expectedExitCode}`);
    }
    if (
      typeof assertion.stdout_contains === 'string' &&
      !execResult.stdout.includes(assertion.stdout_contains)
    ) {
      failures.push(`stdout does not contain '${assertion.stdout_contains}'`);
    }
    if (
      typeof assertion.stdout_not_contains === 'string' &&
      execResult.stdout.includes(assertion.stdout_not_contains)
    ) {
      failures.push(`stdout contains '${assertion.stdout_not_contains}'`);
    }
    if (
      typeof assertion.stderr_contains === 'string' &&
      !execResult.stderr.includes(assertion.stderr_contains)
    ) {
      failures.push(`stderr does not contain '${assertion.stderr_contains}'`);
    }
    if (assertion.stderr_empty === true && execResult.stderr.trim() !== '') {
      failures.push('stderr is not empty');
    }
    return result(
      assertion,
      failures.length === 0,
      failures.length === 0
        ? `Custom command passed: ${command}`
        : `Custom command failed: ${failures.join(', ')}`,
      {
        expected: {
          exit_code: expectedExitCode,
          stdout_contains: assertion.stdout_contains,
          stdout_not_contains: assertion.stdout_not_contains,
          stderr_contains: assertion.stderr_contains,
          stderr_empty: assertion.stderr_empty,
        },
        actual: {
          exit_code: execResult.exit_code,
          stdout: execResult.stdout,
          stderr: execResult.stderr,
        },
        details: { command, duration_ms: execResult.duration_ms },
      },
    );
  },
};
