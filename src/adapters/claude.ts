import Anthropic from '@anthropic-ai/sdk';
import { BaseAdapter, type AdapterExecutionOptions } from './base';
import { anthropicTools, createToolState, executeSandboxTool } from './tooling';
import { AdapterError, AdapterTimeoutError } from '../core/errors';
import type { AdapterResponse } from '../core/types';
import type { SemanticJudge } from '../assertions/types';
import type { BaseSandbox } from '../sandbox/base';
import { Timer } from '../utils/timer';

const DEFAULT_CLAUDE_MODEL = 'claude-sonnet-4-20250514';
const DEFAULT_CLAUDE_JUDGE_MODEL = 'claude-haiku-4-5-20251001';
const MAX_TOOL_ITERATIONS = 25;

export class ClaudeAdapter extends BaseAdapter {
  get name(): string {
    return 'claude';
  }

  async execute(
    skillContent: string,
    prompt: string,
    sandbox: BaseSandbox,
    env: Record<string, string>,
    options: AdapterExecutionOptions,
  ): Promise<AdapterResponse> {
    const apiKey = this.config.api_key;
    if (!apiKey) {
      throw new AdapterError('Claude adapter requires an API key', this.name, 401, 'auth');
    }
    const client = new Anthropic({ apiKey });
    const model = this.config.model ?? DEFAULT_CLAUDE_MODEL;
    const timer = new Timer();
    const deadline = Date.now() + options.timeout_ms;
    const state = createToolState();
    const messages: any[] = [{ role: 'user', content: prompt }];
    let responseText = '';
    let promptTokens = 0;
    let completionTokens = 0;

    for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration += 1) {
      ensureTime(deadline, this.name, options.timeout_ms);
      const response: any = await withRequestDeadline(
        Math.max(1, deadline - Date.now()),
        options.timeout_ms,
        this.name,
        async (signal) =>
          await client.messages.create(
            {
              model,
              max_tokens: 4096,
              system: skillContent,
              messages,
              tools: anthropicTools as any,
            },
            { signal, timeout: Math.max(1, deadline - Date.now()), maxRetries: 0 },
          ),
      ).catch((error) => {
        throw normalizeAnthropicError(error, this.name);
      });
      promptTokens += response.usage?.input_tokens ?? 0;
      completionTokens += response.usage?.output_tokens ?? 0;
      const content = response.content ?? [];
      messages.push({ role: 'assistant', content });
      const toolResults: any[] = [];
      let sawTool = false;
      for (const block of content) {
        if (block.type === 'text' && typeof block.text === 'string') {
          responseText += block.text;
          options.on_event?.({ type: 'response:delta', data: block.text });
        } else if (block.type === 'tool_use') {
          sawTool = true;
          const result = await executeSandboxTool(
            block.name,
            block.input ?? {},
            sandbox,
            env,
            state,
            Math.max(1, deadline - Date.now()),
            options.on_event,
          );
          toolResults.push({
            type: 'tool_result',
            tool_use_id: block.id,
            content: result,
          });
        }
      }
      if (!sawTool) {
        const result: AdapterResponse = {
          response_text: responseText,
          stdout: state.stdout,
          stderr: state.stderr,
          exit_code: state.exitCode,
          token_usage: {
            prompt_tokens: promptTokens,
            completion_tokens: completionTokens,
            total_tokens: promptTokens + completionTokens,
          },
          commands: state.commands,
          duration_ms: timer.elapsedMs(),
          model,
          capabilities: { tool_calling: true },
        };
        const cost = estimateClaudeCost(model, promptTokens, completionTokens);
        if (cost !== undefined) {
          result.estimated_cost_usd = cost;
        }
        return result;
      }
      messages.push({ role: 'user', content: toolResults });
    }
    throw new AdapterError('Max tool iterations exceeded', this.name);
  }

  createSemanticJudge(model = this.config.judge_model ?? DEFAULT_CLAUDE_JUDGE_MODEL): SemanticJudge {
    const apiKey = this.config.api_key;
    return {
      askYesNo: async (input) => {
        if (!apiKey) {
          throw new AdapterError('Claude semantic judge requires an API key', this.name, 401, 'auth');
        }
        const client = new Anthropic({ apiKey });
        const response: any = await client.messages
          .create(
            {
              model,
              max_tokens: 10,
              temperature: 0,
              system: 'You are a strict evaluator. Answer only yes or no.',
              messages: [{ role: 'user', content: buildJudgePrompt(input) }],
            },
            { maxRetries: 0 },
          )
          .catch((error) => {
            throw normalizeAnthropicError(error, this.name);
          });
        const raw = (response.content ?? [])
          .filter((block: any) => block.type === 'text')
          .map((block: any) => block.text)
          .join('')
          .trim();
        return { answer: parseYesNo(raw), raw_response: raw };
      },
    };
  }
}

function ensureTime(deadline: number, adapter: string, timeoutMs: number): void {
  if (Date.now() >= deadline) {
    throw new AdapterTimeoutError(`Timeout after ${Math.ceil(timeoutMs / 1000)}s`, adapter);
  }
}

async function withRequestDeadline<T>(
  timeoutMs: number,
  totalTimeoutMs: number,
  adapter: string,
  request: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.max(1, timeoutMs));
  timeout.unref();
  try {
    return await request(controller.signal);
  } catch (error) {
    if (controller.signal.aborted) {
      throw new AdapterTimeoutError(`Timeout after ${Math.ceil(totalTimeoutMs / 1000)}s`, adapter);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function normalizeAnthropicError(error: unknown, adapter: string): AdapterError {
  if (error instanceof AdapterTimeoutError) {
    return error;
  }
  if (error instanceof AdapterError) {
    return error;
  }
  const anyError = error as any;
  return new AdapterError(
    anyError?.message ?? String(error),
    adapter,
    typeof anyError?.status === 'number' ? anyError.status : undefined,
    typeof anyError?.code === 'string' ? anyError.code : undefined,
  );
}

function buildJudgePrompt(input: Parameters<SemanticJudge['askYesNo']>[0]): string {
  return `You are evaluating the output of an AI agent.

Context (file content):
---
${input.context_text ?? 'N/A'}
---

Agent's response:
---
${input.response_text}
---

Question: ${input.question}

Answer ONLY "yes" or "no". Nothing else.`;
}

function parseYesNo(raw: string): 'yes' | 'no' | 'ambiguous' {
  const lower = raw.trim().toLowerCase();
  if (lower.startsWith('yes')) {
    return 'yes';
  }
  if (lower.startsWith('no')) {
    return 'no';
  }
  return 'ambiguous';
}

function estimateClaudeCost(model: string, inputTokens: number, outputTokens: number): number | undefined {
  const pricing = model.includes('haiku')
    ? { input: 0.8, output: 4 }
    : model.includes('sonnet')
      ? { input: 3, output: 15 }
      : undefined;
  if (!pricing) {
    return undefined;
  }
  return (inputTokens / 1_000_000) * pricing.input + (outputTokens / 1_000_000) * pricing.output;
}
