import { OpenAIBaseAdapter } from './openai-base';

export class CodexAdapter extends OpenAIBaseAdapter {
  protected defaultModel = 'gpt-4.1';
  protected defaultJudgeModel = 'gpt-4.1-mini';
  protected requireBaseUrl = false;
  protected allowToolFallback = false;

  get name(): string {
    return 'codex';
  }
}
