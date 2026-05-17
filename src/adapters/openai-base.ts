import OpenAI from 'openai';
import { BaseAdapter, type AdapterExecutionOptions } from './base';
import { createToolState, executeSandboxTool, openAiTools } from './tooling';
import { AdapterError, AdapterTimeoutError } from '../core/errors';
import type { AdapterResponse } from '../core/types';
import type { SemanticJudge } from '../assertions/types';
import type { BaseSandbox } from '../sandbox/base';
import { Timer } from '../utils/timer';

const MAX_TOOL_ITERATIONS = 25;

export abstract class OpenAIBaseAdapter extends BaseAdapter {
  protected abstract defaultModel: string;
  protected abstract defaultJudgeModel: string;
  protected abstract requireBaseUrl: boolean;
  protected abstract allowToolFallback: boolean;

  async execute(
    skillContent: string,
    prompt: string,
    sandbox: BaseSandbox,
    env: Record<string, string>,
    options: AdapterExecutionOptions,
  ): Promise<AdapterResponse> {
    if (this.requireBaseUrl && !this.config.base_url) {
      throw new AdapterError(`${this.name} adapter requires base_url`, this.name);
    }
    const client = this.createClient();
    const model = this.config.model ?? this.defaultModel;
    try {
      return await this.executeWithTools(client, model, skillContent, prompt, sandbox, env, options);
    } catch (error) {
      if (!this.allowToolFallback || !looksLikeToolUnsupported(error)) {
        throw normalizeOpenAIError(error, this.name);
      }
      return await this.executeTextOnly(client, model, skillContent, prompt, options);
    }
  }

  createSemanticJudge(model = this.config.judge_model ?? this.defaultJudgeModel): SemanticJudge {
    return {
      askYesNo: async (input) => {
        const client = this.createClient();
        const response: any = await client.chat.completions.create({
          model,
          temperature: 0,
          max_tokens: 10,
          messages: [
            { role: 'system', content: 'You are a strict evaluator. Answer only yes or no.' },
            { role: 'user', content: buildJudgePrompt(input) },
          ],
        });
        const raw = String(response.choices?.[0]?.message?.content ?? '').trim();
        return { answer: parseYesNo(raw), raw_response: raw };
      },
    };
  }

  private createClient(): OpenAI {
    return new OpenAI({
      apiKey: this.config.api_key || 'not-needed',
      baseURL: this.config.base_url,
    });
  }

  private async executeWithTools(
    client: OpenAI,
    model: string,
    skillContent: string,
    prompt: string,
    sandbox: BaseSandbox,
    env: Record<string, string>,
    options: AdapterExecutionOptions,
  ): Promise<AdapterResponse> {
    const timer = new Timer();
    const deadline = Date.now() + options.timeout_ms;
    const state = createToolState();
    const messages: any[] = [
      { role: 'system', content: skillContent },
      { role: 'user', content: prompt },
    ];
    let responseText = '';
    let promptTokens = 0;
    let completionTokens = 0;

    for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration += 1) {
      ensureDeadline(deadline, options.timeout_ms, this.name);
      const response: any = await withRequestDeadline(
        Math.max(1, deadline - Date.now()),
        options.timeout_ms,
        this.name,
        async (signal) =>
          await client.chat.completions.create(
            {
              model,
              messages,
              tools: openAiTools as any,
              tool_choice: 'auto',
            },
            { signal, timeout: Math.max(1, deadline - Date.now()), maxRetries: 0 },
          ),
      );
      promptTokens += response.usage?.prompt_tokens ?? 0;
      completionTokens += response.usage?.completion_tokens ?? 0;
      const message = response.choices?.[0]?.message ?? {};
      messages.push(message);
      if (typeof message.content === 'string' && message.content.length > 0) {
        responseText += message.content;
        options.on_event?.({ type: 'response:delta', data: message.content });
      }
      const toolCalls = message.tool_calls ?? [];
      if (toolCalls.length === 0) {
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
        const cost = estimateOpenAICost(model, promptTokens, completionTokens);
        if (cost !== undefined) {
          result.estimated_cost_usd = cost;
        }
        return result;
      }
      for (const toolCall of toolCalls) {
        const toolName = toolCall.function?.name;
        const argsText = toolCall.function?.arguments ?? '{}';
        let args: Record<string, unknown>;
        try {
          args = JSON.parse(argsText) as Record<string, unknown>;
        } catch (error) {
          messages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: JSON.stringify({
              ok: false,
              error: `Invalid tool arguments JSON: ${error instanceof Error ? error.message : String(error)}`,
            }),
          });
          continue;
        }
        const result = await executeSandboxTool(
          toolName,
          args,
          sandbox,
          env,
          state,
          Math.max(1, deadline - Date.now()),
          options.on_event,
        );
        messages.push({ role: 'tool', tool_call_id: toolCall.id, content: result });
      }
    }
    throw new AdapterError('Max tool iterations exceeded', this.name);
  }

  private async executeTextOnly(
    client: OpenAI,
    model: string,
    skillContent: string,
    prompt: string,
    options: AdapterExecutionOptions,
  ): Promise<AdapterResponse> {
    const timer = new Timer();
    const response: any = await withRequestDeadline(
      options.timeout_ms,
      options.timeout_ms,
      this.name,
      async (signal) =>
        await client.chat.completions.create(
          {
            model,
            messages: [
              { role: 'system', content: skillContent },
              { role: 'user', content: prompt },
            ],
          },
          { signal, timeout: options.timeout_ms, maxRetries: 0 },
        ),
    );
    const promptTokens = response.usage?.prompt_tokens ?? 0;
    const completionTokens = response.usage?.completion_tokens ?? 0;
    const result: AdapterResponse = {
      response_text: String(response.choices?.[0]?.message?.content ?? ''),
      stdout: '',
      stderr: '',
      exit_code: 0,
      tool_calling_supported: false,
      capabilities: { tool_calling: false },
      commands: [],
      duration_ms: timer.elapsedMs(),
      model,
    };
    if (result.response_text) {
      options.on_event?.({ type: 'response:delta', data: result.response_text });
    }
    if (response.usage !== undefined) {
      result.token_usage = {
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: response.usage.total_tokens ?? promptTokens + completionTokens,
      };
    }
    const cost = estimateOpenAICost(model, promptTokens, completionTokens);
    if (cost !== undefined) {
      result.estimated_cost_usd = cost;
    }
    return result;
  }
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

function looksLikeToolUnsupported(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return [
    'tools are not supported',
    'tool calling is not supported',
    'function calling is not supported',
    'unsupported parameter: tools',
    'unknown field "tools"',
    'unknown field: tools',
  ].some((needle) => message.includes(needle));
}

function ensureDeadline(deadline: number, timeoutMs: number, adapter: string): void {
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

function normalizeOpenAIError(error: unknown, adapter: string): AdapterError {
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

function estimateOpenAICost(model: string, inputTokens: number, outputTokens: number): number | undefined {
  if (model.includes('gpt-4.1-mini')) {
    return (inputTokens / 1_000_000) * 0.4 + (outputTokens / 1_000_000) * 1.6;
  }
  if (model.includes('gpt-4.1')) {
    return (inputTokens / 1_000_000) * 2 + (outputTokens / 1_000_000) * 8;
  }
  return undefined;
}
