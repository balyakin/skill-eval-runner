import { OpenAIBaseAdapter } from './openai-base';

export class OpenAICompatAdapter extends OpenAIBaseAdapter {
  protected defaultModel = 'gpt-4.1';
  protected defaultJudgeModel = 'gpt-4.1-mini';
  protected requireBaseUrl = true;
  protected allowToolFallback = true;

  get name(): string {
    return 'openai-compat';
  }
}
