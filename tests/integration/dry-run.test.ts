import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../src/core/config';
import { executeRun } from '../../src/core/runner';
import { generateReports } from '../../src/reports/generator';
import type { SerConfig } from '../../src/core/types';

describe('dry-run integration', () => {
  it('runs fixture suite end-to-end and writes reports', async () => {
    const reportDir = await mkdtemp(path.join(os.tmpdir(), 'ser-reports-'));
    const config: SerConfig = {
      ...DEFAULT_CONFIG,
      adapter: 'dry-run' as const,
      report_formats: ['json', 'junit'],
      report_dir: reportDir,
      concurrency: 2,
    };
    const result = await executeRun(config, {
      root_path: path.resolve('fixtures/sample-skill'),
      bail: false,
      verbose: false,
      stream: false,
      save_artifacts: false,
      debug: false,
      adapter_override: true,
    });
    expect(result.summary.total_tests).toBe(2);
    expect(result.summary.failed).toBe(0);
    expect(result.summary.warnings).toBe(1);
    const reports = await generateReports(result, config);
    expect(reports.filter((report) => report.path).length).toBe(2);
  });

  it('saves artifacts for failed tests', async () => {
    const reportDir = await mkdtemp(path.join(os.tmpdir(), 'ser-reports-'));
    const artifactsDir = await mkdtemp(path.join(os.tmpdir(), 'ser-artifacts-'));
    const result = await executeRun(
      { ...DEFAULT_CONFIG, adapter: 'dry-run', report_dir: reportDir, artifacts_dir: artifactsDir },
      {
        root_path: path.resolve('fixtures/failing-skill'),
        bail: false,
        verbose: false,
        stream: false,
        save_artifacts: true,
        debug: false,
        adapter_override: true,
      },
    );
    expect(result.summary.failed).toBe(1);
    expect(result.suites[0]?.tests[0]?.artifact_path).toContain(artifactsDir);
  });

  it('marks sandbox path escapes during assertions as errored', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ser-security-'));
    await writeFile(path.join(dir, 'SKILL.md'), '# Skill\n');
    await writeFile(
      path.join(dir, 'escape.skill-test.yml'),
      `schema_version: "1.0"
name: escape-suite
skill: ./SKILL.md
tests:
  - name: escape-path
    prompt: "x"
    assertions:
      - type: file_exists
        path: /etc/passwd
`,
    );
    const result = await executeRun(
      { ...DEFAULT_CONFIG, adapter: 'dry-run' },
      {
        root_path: dir,
        bail: false,
        verbose: false,
        stream: false,
        save_artifacts: false,
        debug: false,
        adapter_override: true,
      },
    );
    expect(result.summary.errored).toBe(1);
    expect(result.suites[0]?.tests[0]?.error).toContain('Path escapes sandbox workspace');
  });

  it('records non-zero teardown commands as lifecycle warnings without failing the test', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ser-teardown-'));
    await writeFile(path.join(dir, 'SKILL.md'), '# Skill\n');
    await writeFile(
      path.join(dir, 'teardown.skill-test.yml'),
      `schema_version: "1.0"
name: teardown-suite
skill: ./SKILL.md
teardown_commands:
  - "echo teardown failed >&2; exit 9"
tests:
  - name: lifecycle-warning
    prompt: "x"
    assertions:
      - type: exit_code
        expected: 0
`,
    );
    const result = await executeRun(
      { ...DEFAULT_CONFIG, adapter: 'dry-run' },
      {
        root_path: dir,
        bail: false,
        verbose: false,
        stream: false,
        save_artifacts: false,
        debug: false,
        adapter_override: true,
      },
    );
    expect(result.summary.passed).toBe(1);
    expect(result.summary.failed).toBe(0);
    expect(result.summary.warnings).toBe(1);
    expect(result.suites[0]?.tests[0]?.warnings?.[0]).toContain('Teardown command failed (9)');
  });
});
