import { BaseAdapter, type AdapterExecutionOptions } from './base';
import type { AdapterResponse } from '../core/types';
import type { BaseSandbox } from '../sandbox/base';

export class DryRunAdapter extends BaseAdapter {
  get name(): string {
    return 'dry-run';
  }

  async execute(
    skillContent: string,
    prompt: string,
    _sandbox: BaseSandbox,
    _env: Record<string, string>,
    _options: AdapterExecutionOptions,
  ): Promise<AdapterResponse> {
    return {
      response_text: `[DRY RUN] Skill: ${skillContent.slice(0, 100)}, Prompt: ${prompt.slice(0, 100)}`,
      stdout: '',
      stderr: '',
      exit_code: 0,
      token_usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      commands: [],
      duration_ms: 0,
      model: this.config.model ?? 'dry-run',
      estimated_cost_usd: 0,
      capabilities: { tool_calling: true },
    };
  }
}
