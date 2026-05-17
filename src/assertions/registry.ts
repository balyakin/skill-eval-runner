import type { AssertionHandler } from './types';
import { commandRanAssertion } from './builtin/command-ran';
import { customCommandAssertion } from './builtin/custom-command';
import { dirStructureAssertion } from './builtin/dir-structure';
import { durationUnderAssertion } from './builtin/duration-under';
import { exitCodeAssertion } from './builtin/exit-code';
import { fileContainsAssertion } from './builtin/file-contains';
import { fileCountAssertion } from './builtin/file-count';
import { fileDiffAssertion } from './builtin/file-diff';
import { fileExistsAssertion } from './builtin/file-exists';
import { fileMatchesRegexAssertion } from './builtin/file-matches-regex';
import { fileNotExistsAssertion } from './builtin/file-not-exists';
import { jsonPathEqualsAssertion } from './builtin/json-path-equals';
import { jsonSchemaAssertion } from './builtin/json-schema';
import { noExecErrorsAssertion } from './builtin/no-exec-errors';
import { responseContainsAssertion } from './builtin/response-contains';
import { responseNotContainsAssertion } from './builtin/response-not-contains';
import { semanticAssertion } from './builtin/semantic';
import { stderrContainsAssertion } from './builtin/stderr-contains';
import { stderrEmptyAssertion } from './builtin/stderr-empty';
import { stdoutContainsAssertion } from './builtin/stdout-contains';
import { stdoutMatchesRegexAssertion } from './builtin/stdout-matches-regex';
import { tokenUsageUnderAssertion } from './builtin/token-usage-under';

const builtinHandlers: AssertionHandler[] = [
  fileExistsAssertion,
  fileNotExistsAssertion,
  fileContainsAssertion,
  fileMatchesRegexAssertion,
  fileCountAssertion,
  dirStructureAssertion,
  stdoutContainsAssertion,
  stdoutMatchesRegexAssertion,
  stderrContainsAssertion,
  stderrEmptyAssertion,
  exitCodeAssertion,
  jsonSchemaAssertion,
  jsonPathEqualsAssertion,
  commandRanAssertion,
  responseContainsAssertion,
  responseNotContainsAssertion,
  tokenUsageUnderAssertion,
  fileDiffAssertion,
  durationUnderAssertion,
  customCommandAssertion,
  noExecErrorsAssertion,
  semanticAssertion,
];

export class AssertionRegistry {
  private readonly handlers = new Map<string, AssertionHandler>();

  constructor(handlers: AssertionHandler[] = builtinHandlers) {
    for (const handler of handlers) {
      this.handlers.set(handler.type, handler);
    }
  }

  get(type: string): AssertionHandler | undefined {
    return this.handlers.get(type);
  }

  list(): string[] {
    return [...this.handlers.keys()].sort();
  }
}

export const assertionRegistry = new AssertionRegistry();
