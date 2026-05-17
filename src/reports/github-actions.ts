import type { GeneratedReport, RunResult, SerConfig } from '../core/types';
import { collectSecretValues, redactString } from '../utils/redact';

export async function writeGitHubActionsReport(
  result: RunResult,
  config: SerConfig,
): Promise<GeneratedReport> {
  const secrets = collectSecretValues({ ...process.env, ...config.env, SER_CONFIG_API_KEY: config.api_key });
  const redact = (value: string) => (config.redact_secrets ? redactString(value, secrets) : value);
  for (const suite of result.suites) {
    console.log(`::group::${escapeCommand(redact(suite.name))}`);
    for (const test of suite.tests) {
      for (const assertion of test.assertions) {
        if (assertion.passed) {
          continue;
        }
        const level = assertion.severity === 'warning' ? 'warning' : 'error';
        console.log(
          `::${level} file=${escapeProperty(redact(suite.source_path))},title=${escapeProperty(
            `${suite.name}::${test.name}`,
          )}::${escapeCommand(redact(`${assertion.type}: ${assertion.message}`))}`,
        );
      }
      for (const warning of test.warnings ?? []) {
        console.log(
          `::warning file=${escapeProperty(redact(suite.source_path))},title=${escapeProperty(
            `${suite.name}::${test.name}`,
          )}::${escapeCommand(redact(warning))}`,
        );
      }
      if (test.status === 'errored' && test.error) {
        console.log(
          `::error file=${escapeProperty(redact(suite.source_path))},title=${escapeProperty(
            `${suite.name}::${test.name}`,
          )}::${escapeCommand(redact(test.error))}`,
        );
      }
    }
    console.log('::endgroup::');
  }
  return { format: 'github-actions' };
}

function escapeCommand(value: string): string {
  return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

function escapeProperty(value: string): string {
  return escapeCommand(value).replace(/:/g, '%3A').replace(/,/g, '%2C');
}
