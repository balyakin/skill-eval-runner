import type { AssertionHandler } from '../types';
import { SandboxError, errorMessage } from '../../core/errors';
import { expectString, result } from './helpers';

export const semanticAssertion: AssertionHandler = {
  type: 'semantic',
  async evaluate(assertion, sandbox, response, context) {
    if (!context.semantic_judge) {
      return result(assertion, false, 'Semantic judge is not configured');
    }
    const question = expectString(assertion, 'question');
    const expected = expectString(assertion, 'expected_answer').toLowerCase() as 'yes' | 'no';
    if (expected !== 'yes' && expected !== 'no') {
      return result(assertion, false, 'semantic.expected_answer must be yes or no', {
        expected: 'yes or no',
        actual: assertion.expected_answer,
      });
    }
    let contextText: string | undefined;
    if (typeof assertion.context_file === 'string') {
      try {
        contextText = await sandbox.readFile(assertion.context_file);
      } catch (error) {
        if (error instanceof SandboxError) {
          throw error;
        }
        return result(assertion, false, `Semantic context file not found: ${assertion.context_file}`);
      }
    }
    const judgeInput = {
      question,
      expected_answer: expected,
      response_text: response.response_text,
      ...(contextText !== undefined ? { context_text: contextText } : {}),
    };
    let answer: Awaited<ReturnType<NonNullable<typeof context.semantic_judge>['askYesNo']>>;
    try {
      answer = await context.semantic_judge.askYesNo(judgeInput);
    } catch (error) {
      return result(assertion, false, `Semantic judge failed: ${errorMessage(error)}`, {
        expected,
        actual: 'judge error',
        details: { error: errorMessage(error) },
      });
    }
    if (answer.answer === 'ambiguous') {
      return result(assertion, false, `LLM judge returned ambiguous answer: ${answer.raw_response}`, {
        expected,
        actual: answer.raw_response,
      });
    }
    return result(
      assertion,
      answer.answer === expected,
      `LLM judge answered ${answer.answer}, expected ${expected}`,
      {
        expected,
        actual: answer.answer,
        details: { raw_response: answer.raw_response },
      },
    );
  },
};
