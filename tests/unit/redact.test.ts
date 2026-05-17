import { describe, expect, it } from 'vitest';
import { redactString, redactValue } from '../../src/utils/redact';
import { writeConsoleReport } from '../../src/reports/console';
import { Logger } from '../../src/utils/logger';
import type { RunResult } from '../../src/core/types';

describe('redact', () => {
  it('masks API keys and key-value secrets', () => {
    const output = redactString('token=supersecretvalue sk-ant-abcdefghijklmnopqrstuvwxyz');
    expect(output).not.toContain('supersecretvalue');
    expect(output).not.toContain('abcdefghijklmnopqrstuvwxyz');
  });

  it('masks secret-like object properties', () => {
    expect(redactValue({ api_key: 'abcdefghi', nested: { password: '123456789' } })).toEqual({
      api_key: 'abcd...fghi',
      nested: { password: '1234...6789' },
    });
  });

  it('redacts verbose console output', () => {
    const result: RunResult = {
      report_version: '1.0',
      run_id: '2026-05-17T00-00-00Z',
      ser_version: '0.1.0',
      started_at: '2026-05-17T00:00:00.000Z',
      finished_at: '2026-05-17T00:00:01.000Z',
      duration_ms: 1000,
      config: {},
      summary: { total_suites: 1, total_tests: 1, passed: 1, failed: 0, errored: 0, skipped: 0, warnings: 1 },
      suites: [
        {
          name: 'suite',
          source_path: '/tmp/suite.yml',
          tests: [
            {
              name: 'test',
              tags: [],
              status: 'passed',
              duration_ms: 1,
              adapter_response: {
                response_text: 'token=supersecretvalue',
                stdout: '',
                stderr: '',
                exit_code: 0,
                commands: [],
                duration_ms: 1,
                model: 'test',
              },
              assertions: [],
            },
          ],
        },
      ],
    };
    const lines: string[] = [];
    const original = console.log;
    console.log = (value?: unknown) => {
      lines.push(String(value ?? ''));
    };
    try {
      writeConsoleReport(result, { verbose: true, redact_secrets: true, no_color: true });
    } finally {
      console.log = original;
    }
    const output = lines.join('\n');
    expect(output).not.toContain('supersecretvalue');
    expect(output).toContain('1 warnings');
  });

  it('redacts logger output by default', () => {
    const lines: string[] = [];
    const previousSecret = process.env.SER_TEST_TOKEN;
    const previousRedact = process.env.SER_REDACT_SECRETS;
    const original = console.error;
    process.env.SER_TEST_TOKEN = 'supersecretvalue';
    delete process.env.SER_REDACT_SECRETS;
    console.error = (value?: unknown) => {
      lines.push(String(value ?? ''));
    };
    try {
      new Logger('info', false).warn('command failed with supersecretvalue');
    } finally {
      console.error = original;
      if (previousSecret === undefined) {
        delete process.env.SER_TEST_TOKEN;
      } else {
        process.env.SER_TEST_TOKEN = previousSecret;
      }
      if (previousRedact === undefined) {
        delete process.env.SER_REDACT_SECRETS;
      } else {
        process.env.SER_REDACT_SECRETS = previousRedact;
      }
    }
    const output = lines.join('\n');
    expect(output).not.toContain('supersecretvalue');
    expect(output).toContain('supe...alue');
  });
});
