import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../src/core/config';
import { writeJUnitReport } from '../../src/reports/junit';
import type { RunResult } from '../../src/core/types';

describe('JUnit report', () => {
  it('writes failure and skipped elements', async () => {
    const reportDir = await mkdtemp(path.join(os.tmpdir(), 'ser-junit-'));
    const result: RunResult = {
      report_version: '1.0',
      run_id: '2026-05-16T10-30-00Z',
      ser_version: '0.1.0',
      started_at: '2026-05-16T10:30:00.000Z',
      finished_at: '2026-05-16T10:30:01.000Z',
      duration_ms: 1000,
      config: {},
      summary: { total_suites: 1, total_tests: 2, passed: 0, failed: 1, errored: 0, skipped: 1, warnings: 0 },
      suites: [
        {
          name: 'suite',
          source_path: '/tmp/suite.yml',
          tests: [
            {
              name: 'fails',
              tags: [],
              status: 'failed',
              duration_ms: 1,
              assertions: [{ type: 'exit_code', passed: false, severity: 'error', message: 'bad' }],
            },
            { name: 'skip', tags: [], status: 'skipped', duration_ms: 0, assertions: [] },
          ],
        },
      ],
    };
    const generated = await writeJUnitReport(result, { ...DEFAULT_CONFIG, report_dir: reportDir });
    const xml = await readFile(generated.path!, 'utf8');
    expect(xml).toContain('<failure');
    expect(xml).toContain('<skipped');
  });

  it('redacts secrets from failure and error elements', async () => {
    const reportDir = await mkdtemp(path.join(os.tmpdir(), 'ser-junit-'));
    const result: RunResult = {
      report_version: '1.0',
      run_id: '2026-05-16T10-30-00Z',
      ser_version: '0.1.0',
      started_at: '2026-05-16T10:30:00.000Z',
      finished_at: '2026-05-16T10:30:01.000Z',
      duration_ms: 1000,
      config: {},
      summary: { total_suites: 1, total_tests: 2, passed: 0, failed: 1, errored: 1, skipped: 0, warnings: 0 },
      suites: [
        {
          name: 'suite',
          source_path: '/tmp/suite.yml',
          tests: [
            {
              name: 'fails',
              tags: [],
              status: 'failed',
              duration_ms: 1,
              assertions: [
                {
                  type: 'response_contains',
                  passed: false,
                  severity: 'error',
                  message: 'token=supersecretvalue',
                },
              ],
            },
            {
              name: 'errors',
              tags: [],
              status: 'errored',
              duration_ms: 1,
              assertions: [],
              error: 'api_key=anothersecretvalue',
            },
          ],
        },
      ],
    };
    const generated = await writeJUnitReport(result, { ...DEFAULT_CONFIG, report_dir: reportDir });
    const xml = await readFile(generated.path!, 'utf8');
    expect(xml).not.toContain('supersecretvalue');
    expect(xml).not.toContain('anothersecretvalue');
    expect(xml).toContain('supe...alue');
    expect(xml).toContain('anot...alue');
  });
});
