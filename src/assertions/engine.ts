import { AdapterTimeoutError, SandboxError, errorMessage } from '../core/errors';
import type { AdapterResponse, AssertionDefinition, AssertionResult } from '../core/types';
import type { BaseSandbox } from '../sandbox/base';
import { assertionRegistry } from './registry';
import type { AssertionContext } from './types';

const textOnlyAssertions = new Set([
  'response_contains',
  'response_not_contains',
  'semantic',
  'duration_under',
  'token_usage_under',
]);

export async function evaluateAssertions(
  assertions: AssertionDefinition[],
  sandbox: BaseSandbox,
  response: AdapterResponse,
  context: AssertionContext,
): Promise<AssertionResult[]> {
  const results: AssertionResult[] = [];
  for (const assertion of assertions) {
    const supportsToolCalling =
      response.capabilities?.tool_calling ?? response.tool_calling_supported !== false;
    const textOnly =
      textOnlyAssertions.has(assertion.type) &&
      !(assertion.type === 'semantic' && typeof assertion.context_file === 'string');
    if (!supportsToolCalling && !textOnly) {
      results.push({
        type: assertion.type,
        passed: false,
        severity: assertion.severity === 'warning' ? 'warning' : 'error',
        message: assertion.message ?? 'Adapter does not support tool calling',
      });
      continue;
    }
    const handler = assertionRegistry.get(assertion.type);
    if (!handler) {
      results.push({
        type: assertion.type,
        passed: false,
        severity: 'error',
        message: `Unknown assertion type: ${assertion.type}`,
      });
      continue;
    }
    try {
      const deadline = assertionDeadline(context);
      ensureAssertionBudget(deadline);
      results.push(
        await withAssertionDeadline(handler.evaluate(assertion, sandbox, response, context), deadline),
      );
      ensureAssertionBudget(deadline);
    } catch (error) {
      if (error instanceof AdapterTimeoutError || error instanceof SandboxError) {
        throw error;
      }
      results.push({
        type: assertion.type,
        passed: false,
        severity: assertion.severity === 'warning' ? 'warning' : 'error',
        message: assertion.message ?? `Assertion ${assertion.type} failed to execute: ${errorMessage(error)}`,
        details: { error: errorMessage(error) },
      });
    }
  }
  return results;
}

function assertionDeadline(context: AssertionContext): number {
  return context.deadline_at_ms ?? context.deadline_ms;
}

async function withAssertionDeadline<T>(promise: Promise<T>, deadlineMs: number | undefined): Promise<T> {
  if (deadlineMs === undefined) {
    return await promise;
  }
  const remaining = deadlineMs - Date.now();
  if (remaining <= 0) {
    throw new AdapterTimeoutError('Timeout during assertions', 'assertions');
  }
  let timeout: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new AdapterTimeoutError('Timeout during assertions', 'assertions')),
          remaining,
        );
      }),
    ]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }
}

function ensureAssertionBudget(deadlineMs: number | undefined): void {
  if (deadlineMs !== undefined && Date.now() >= deadlineMs) {
    throw new AdapterTimeoutError('Timeout during assertions', 'assertions');
  }
}
