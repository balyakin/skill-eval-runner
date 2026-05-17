import type { AssertionHandler } from '../types';
import { result } from './helpers';

export const noExecErrorsAssertion: AssertionHandler = {
  type: 'no_exec_errors',
  async evaluate(assertion, _sandbox, response) {
    const allowedExitCodes = Array.isArray(assertion.allowed_exit_codes)
      ? assertion.allowed_exit_codes.filter((item): item is number => Number.isInteger(item))
      : [0];
    const ignore =
      typeof assertion.ignore_commands_matching === 'string'
        ? new RegExp(assertion.ignore_commands_matching)
        : undefined;
    const failures = response.commands.filter(
      (command) => !ignore?.test(command.command) && !allowedExitCodes.includes(command.exit_code),
    );
    return result(
      assertion,
      failures.length === 0,
      failures.length === 0
        ? 'No unexpected command exit codes'
        : `Unexpected command exit codes: ${failures
            .map((command) => `${command.command} exited ${command.exit_code}`)
            .join('; ')}`,
      {
        expected: { allowed_exit_codes: allowedExitCodes },
        actual: failures.map((command) => ({
          command: command.command,
          exit_code: command.exit_code,
        })),
      },
    );
  },
};
