import type { AdapterResponse, SerConfig } from '../core/types';
import type { SemanticJudge } from '../assertions/types';
import type { BaseSandbox } from '../sandbox/base';

export abstract class BaseAdapter {
  constructor(protected config: SerConfig) {}

  abstract execute(
    skill_content: string,
    prompt: string,
    sandbox: BaseSandbox,
    env: Record<string, string>,
    options: AdapterExecutionOptions,
  ): Promise<AdapterResponse>;

  abstract get name(): string;

  createSemanticJudge?(_model?: string): SemanticJudge;
}

export interface AdapterExecutionOptions {
  timeout_ms: number;
  on_event?: (event: AdapterEvent) => void;
}

export type AdapterEvent =
  | { type: 'stdout'; data: string }
  | { type: 'stderr'; data: string }
  | { type: 'command:start'; command: string }
  | { type: 'command:end'; command: string; exit_code: number; duration_ms: number }
  | { type: 'response:delta'; data: string };
