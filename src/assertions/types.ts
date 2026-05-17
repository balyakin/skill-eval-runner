import type { AdapterResponse, AssertionDefinition, AssertionResult } from '../core/types';
import type { BaseSandbox } from '../sandbox/base';

export interface SemanticJudge {
  askYesNo(input: {
    question: string;
    expected_answer: 'yes' | 'no';
    context_text?: string;
    response_text: string;
  }): Promise<{ answer: 'yes' | 'no' | 'ambiguous'; raw_response: string }>;
}

export interface AssertionContext {
  suite_dir: string;
  test_name: string;
  suite_name: string;
  deadline_at_ms: number;
  /** @deprecated Use deadline_at_ms. */
  deadline_ms?: number;
  env?: Record<string, string>;
  semantic_judge?: SemanticJudge;
}

export interface AssertionHandler {
  type: string;
  evaluate(
    assertion: AssertionDefinition,
    sandbox: BaseSandbox,
    response: AdapterResponse,
    context: AssertionContext,
  ): Promise<AssertionResult>;
}
