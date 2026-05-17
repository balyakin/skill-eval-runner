import type { AssertionDefinition, AssertionResult, AssertionSeverity } from '../../core/types';
import { SandboxError } from '../../core/errors';

export function severityOf(assertion: AssertionDefinition): AssertionSeverity {
  return assertion.severity === 'warning' ? 'warning' : 'error';
}

export function result(
  assertion: AssertionDefinition,
  passed: boolean,
  message: string,
  extra: Omit<AssertionResult, 'type' | 'passed' | 'severity' | 'message'> = {},
): AssertionResult {
  const finalMessage = !passed && typeof assertion.message === 'string' ? assertion.message : message;
  return {
    type: assertion.type,
    passed,
    severity: severityOf(assertion),
    message: finalMessage,
    ...extra,
  };
}

export function expectString(assertion: AssertionDefinition, key: string): string {
  const value = assertion[key];
  if (typeof value !== 'string') {
    throw new Error(`${assertion.type}.${key} must be a string`);
  }
  return value;
}

export function expectNumber(assertion: AssertionDefinition, key: string): number {
  const value = assertion[key];
  if (typeof value !== 'number') {
    throw new Error(`${assertion.type}.${key} must be a number`);
  }
  return value;
}

export async function safeReadFile(
  assertion: AssertionDefinition,
  read: () => Promise<string>,
  missingMessage: string,
): Promise<{ ok: true; content: string } | { ok: false; result: AssertionResult }> {
  try {
    return { ok: true, content: await read() };
  } catch (error) {
    if (error instanceof SandboxError) {
      throw error;
    }
    return {
      ok: false,
      result: result(assertion, false, missingMessage, {
        expected: 'file readable',
        actual: 'file not found',
      }),
    };
  }
}
