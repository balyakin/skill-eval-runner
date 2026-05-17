import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { create } from 'xmlbuilder2';
import type { GeneratedReport, RunResult, SerConfig, TestCaseResult } from '../core/types';
import { collectSecretValues, redactString } from '../utils/redact';

export async function writeJUnitReport(result: RunResult, config: SerConfig): Promise<GeneratedReport> {
  await mkdir(config.report_dir, { recursive: true });
  const filePath = path.join(config.report_dir, `${result.run_id}.junit.xml`);
  const secrets = collectSecretValues({ ...process.env, ...config.env, SER_CONFIG_API_KEY: config.api_key });
  const redact = (value: string) => (config.redact_secrets ? redactString(value, secrets) : value);
  const root = create({ version: '1.0', encoding: 'UTF-8' }).ele('testsuites', {
    tests: result.summary.total_tests,
    failures: result.summary.failed,
    errors: result.summary.errored,
    skipped: result.summary.skipped,
    time: (result.duration_ms / 1000).toFixed(3),
  });
  for (const suite of result.suites) {
    const suiteNode = root.ele('testsuite', {
      name: redact(suite.name),
      file: redact(suite.source_path),
      tests: suite.tests.length,
      failures: suite.tests.filter((test) => test.status === 'failed').length,
      errors: suite.tests.filter((test) => test.status === 'errored').length,
      skipped: suite.tests.filter((test) => test.status === 'skipped').length,
      time: (suite.tests.reduce((sum, test) => sum + test.duration_ms, 0) / 1000).toFixed(3),
    });
    for (const test of suite.tests) {
      const caseNode = suiteNode.ele('testcase', {
        name: redact(test.name),
        classname: redact(suite.name),
        time: (test.duration_ms / 1000).toFixed(3),
      });
      if (test.status === 'failed') {
        const message = redact(failedMessage(test));
        caseNode.ele('failure', { message }).txt(message);
      } else if (test.status === 'errored') {
        caseNode
          .ele('error', { message: redact(test.error ?? 'errored') })
          .txt(redact(test.error ?? 'errored'));
      } else if (test.status === 'skipped') {
        caseNode.ele('skipped');
      }
      const systemOutText = systemOut(test);
      const systemErrText = `${test.adapter_response?.stderr ?? ''}\n${test.error ?? ''}`;
      caseNode.ele('system-out').txt(redact(systemOutText));
      caseNode.ele('system-err').txt(redact(systemErrText));
    }
  }
  const xml = root.end({ prettyPrint: true });
  await writeFile(filePath, `${xml}\n`, 'utf8');
  return { format: 'junit', path: filePath };
}

function failedMessage(test: TestCaseResult): string {
  return test.assertions
    .filter((assertion) => assertion.severity === 'error' && !assertion.passed)
    .map((assertion) => assertion.message)
    .join('; ');
}

function systemOut(test: TestCaseResult): string {
  const response = test.adapter_response;
  const warnings = test.assertions.filter(
    (assertion) => assertion.severity === 'warning' && !assertion.passed,
  );
  return [
    response?.response_text ?? '',
    response?.stdout ?? '',
    response?.commands.map((command) => `$ ${command.command}`).join('\n') ?? '',
    warnings.length ? `Warnings:\n${warnings.map((warning) => warning.message).join('\n')}` : '',
    test.warnings?.length ? `Lifecycle warnings:\n${test.warnings.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
