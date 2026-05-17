import chalk from 'chalk';
import type { GeneratedReport, RunResult, TestCaseResult } from '../core/types';
import { redactString, redactValue } from '../utils/redact';

export interface ConsoleReportOptions {
  verbose?: boolean;
  no_color?: boolean;
  generated_reports?: GeneratedReport[];
  redact_secrets?: boolean;
  extra_secrets?: string[];
}

export function writeConsoleReport(result: RunResult, options: ConsoleReportOptions = {}): void {
  const color = colorizer(Boolean(options.no_color));
  const redact = (value: string) =>
    options.redact_secrets ? redactString(value, options.extra_secrets ?? []) : value;
  console.log('');
  console.log(`  Skill Eval Runner v${result.ser_version}`);
  console.log('');
  for (const suite of result.suites) {
    console.log(`  ${color.dim('▶')} ${redact(suite.name)} (${suite.tests.length} tests)`);
    for (const test of suite.tests) {
      const marker = statusMarker(test, color);
      const seconds = (test.duration_ms / 1000).toFixed(1);
      const suffix = test.status === 'errored' && test.error ? `  [ERRORED: ${redact(test.error)}]` : '';
      console.log(`    ${marker} ${redact(test.name)} (${seconds}s)${suffix}`);
      if (test.status === 'failed' || options.verbose) {
        for (const assertion of test.assertions) {
          const assertionMarker = assertion.passed
            ? color.green('✓')
            : assertion.severity === 'warning'
              ? color.yellow('!')
              : color.red('✗');
          console.log(`      ${assertionMarker} ${assertion.type}: ${redact(assertion.message)}`);
          if (!assertion.passed && assertion.expected !== undefined) {
            console.log(`        Expected: ${formatValue(assertion.expected, options)}`);
          }
          if (!assertion.passed && assertion.actual !== undefined) {
            console.log(`        Actual: ${formatValue(assertion.actual, options)}`);
          }
        }
      }
      if (options.verbose && test.adapter_response?.response_text) {
        console.log(`      response: ${redact(test.adapter_response.response_text).slice(0, 500)}`);
      }
      if (test.artifact_path) {
        console.log(`      Artifacts: ${test.artifact_path}`);
      }
      if (test.skip_reason) {
        console.log(`      Skipped: ${redact(test.skip_reason)}`);
      }
      for (const warning of test.warnings ?? []) {
        console.log(`      ${color.yellow('!')} ${redact(warning)}`);
      }
    }
    console.log('');
  }
  const summary = result.summary;
  console.log('  ─────────────────────────────────');
  console.log(
    `  Results: ${summary.passed} passed, ${summary.failed} failed, ${summary.errored} errored, ${summary.skipped} skipped, ${summary.warnings} warnings (${(
      result.duration_ms / 1000
    ).toFixed(1)}s)`,
  );
  for (const generated of options.generated_reports ?? []) {
    if (generated.path) {
      console.log(`  Report saved: ${generated.path}`);
    }
  }
}

function statusMarker(test: TestCaseResult, color: ReturnType<typeof colorizer>): string {
  if (test.status === 'passed') {
    return color.green('✓');
  }
  if (test.status === 'failed') {
    return color.red('✗');
  }
  if (test.status === 'errored') {
    return color.yellow('●');
  }
  return color.gray('○');
}

function formatValue(value: unknown, options: ConsoleReportOptions): string {
  const redacted = options.redact_secrets ? redactValue(value, options.extra_secrets ?? []) : value;
  return typeof redacted === 'string' ? redacted : JSON.stringify(redacted);
}

function colorizer(noColor: boolean) {
  return {
    green: (value: string) => (noColor ? value : chalk.green(value)),
    red: (value: string) => (noColor ? value : chalk.red(value)),
    yellow: (value: string) => (noColor ? value : chalk.yellow(value)),
    gray: (value: string) => (noColor ? value : chalk.gray(value)),
    dim: (value: string) => (noColor ? value : chalk.dim(value)),
  };
}
