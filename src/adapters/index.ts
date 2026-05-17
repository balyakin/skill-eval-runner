import { ConfigError } from '../core/errors';
import type { AdapterType, SerConfig } from '../core/types';
import { BaseAdapter } from './base';
import { ClaudeAdapter } from './claude';
import { CodexAdapter } from './codex';
import { DryRunAdapter } from './dry-run';
import { OpenAICompatAdapter } from './openai-compat';

export function createAdapter(type: AdapterType, config: SerConfig): BaseAdapter {
  if (type === 'claude') {
    return new ClaudeAdapter(config);
  }
  if (type === 'codex') {
    return new CodexAdapter(config);
  }
  if (type === 'openai-compat') {
    return new OpenAICompatAdapter(config);
  }
  if (type === 'dry-run') {
    return new DryRunAdapter(config);
  }
  throw new ConfigError(`Unsupported adapter: ${type}`);
}
