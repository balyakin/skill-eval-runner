import type { AdapterEvent } from './base';
import type { BaseSandbox, ExecResult } from '../sandbox/base';
import type { ExecutedCommand } from '../core/types';
import { SandboxSecurityError } from '../core/errors';

export interface ToolState {
  stdout: string;
  stderr: string;
  exitCode: number;
  commands: ExecutedCommand[];
}

export function createToolState(): ToolState {
  return {
    stdout: '',
    stderr: '',
    exitCode: 0,
    commands: [],
  };
}

export async function executeSandboxTool(
  name: string,
  input: Record<string, unknown>,
  sandbox: BaseSandbox,
  env: Record<string, string>,
  state: ToolState,
  timeoutMs: number,
  onEvent?: (event: AdapterEvent) => void,
): Promise<string> {
  try {
    if (name === 'bash') {
      const command = expectString(input.command, 'command');
      onEvent?.({ type: 'command:start', command });
      const result = await sandbox.exec(command, env, timeoutMs);
      appendExec(command, result, state);
      onEvent?.({ type: 'stdout', data: result.stdout });
      onEvent?.({ type: 'stderr', data: result.stderr });
      onEvent?.({
        type: 'command:end',
        command,
        exit_code: result.exit_code,
        duration_ms: result.duration_ms,
      });
      return JSON.stringify(result);
    }
    if (name === 'file_write') {
      const filePath = expectString(input.path, 'path');
      const content = expectString(input.content, 'content');
      await sandbox.writeFile(filePath, content);
      return JSON.stringify({ ok: true, path: filePath });
    }
    if (name === 'file_read') {
      const filePath = expectString(input.path, 'path');
      return await sandbox.readFile(filePath);
    }
    return JSON.stringify({ ok: false, error: `Unknown tool: ${name}` });
  } catch (error) {
    if (error instanceof SandboxSecurityError) {
      throw error;
    }
    return JSON.stringify({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

function appendExec(command: string, result: ExecResult, state: ToolState): void {
  state.stdout += result.stdout;
  state.stderr += result.stderr;
  state.exitCode = result.exit_code;
  state.commands.push({
    command,
    stdout: result.stdout,
    stderr: result.stderr,
    exit_code: result.exit_code,
    duration_ms: result.duration_ms,
  });
}

function expectString(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new Error(`Tool argument ${field} must be a string`);
  }
  return value;
}

export const openAiTools = [
  {
    type: 'function',
    function: {
      name: 'bash',
      description: 'Run a shell command inside the isolated workspace.',
      parameters: {
        type: 'object',
        required: ['command'],
        additionalProperties: false,
        properties: {
          command: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'file_write',
      description: 'Write a text file inside the isolated workspace.',
      parameters: {
        type: 'object',
        required: ['path', 'content'],
        additionalProperties: false,
        properties: {
          path: { type: 'string' },
          content: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'file_read',
      description: 'Read a text file from the isolated workspace.',
      parameters: {
        type: 'object',
        required: ['path'],
        additionalProperties: false,
        properties: {
          path: { type: 'string' },
        },
      },
    },
  },
] as const;

export const anthropicTools = [
  {
    name: 'bash',
    description: 'Run a shell command inside the isolated workspace.',
    input_schema: {
      type: 'object',
      required: ['command'],
      additionalProperties: false,
      properties: {
        command: { type: 'string' },
      },
    },
  },
  {
    name: 'file_write',
    description: 'Write a text file inside the isolated workspace.',
    input_schema: {
      type: 'object',
      required: ['path', 'content'],
      additionalProperties: false,
      properties: {
        path: { type: 'string' },
        content: { type: 'string' },
      },
    },
  },
  {
    name: 'file_read',
    description: 'Read a text file from the isolated workspace.',
    input_schema: {
      type: 'object',
      required: ['path'],
      additionalProperties: false,
      properties: {
        path: { type: 'string' },
      },
    },
  },
] as const;
