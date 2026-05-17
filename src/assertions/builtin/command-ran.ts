import type { AssertionHandler } from '../types';
import { expectString, result } from './helpers';

export const commandRanAssertion: AssertionHandler = {
  type: 'command_ran',
  async evaluate(assertion, _sandbox, response) {
    const contains = expectString(assertion, 'contains');
    const matched = response.commands.find((command) => command.command.includes(contains));
    return result(
      assertion,
      Boolean(matched),
      matched ? `Command ran: ${matched.command}` : `No command contained '${contains}'`,
      {
        expected: `command contains '${contains}'`,
        actual: response.commands.map((command) => command.command),
      },
    );
  },
};
