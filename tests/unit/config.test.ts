import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError } from '../../src/core/errors';
import { loadConfig, parseReportFormats } from '../../src/core/config';
import { buildConfigOverrides } from '../../src/cli/options';

describe('config', () => {
  it('loads .skilleval.yml and resolves relative paths from config directory', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ser-config-'));
    await mkdir(path.join(dir, 'nested'), { recursive: true });
    await writeFile(
      path.join(dir, '.skilleval.yml'),
      `adapter: dry-run
report_dir: reports
env:
  NODE_ENV: test
sandbox_config:
  network: unrestricted
`,
    );
    const { config } = await loadConfig({ root_path: path.join(dir, 'nested') });
    expect(config.adapter).toBe('dry-run');
    expect(config.report_dir).toBe(path.join(dir, 'reports'));
    expect(config.env.NODE_ENV).toBe('test');
    expect(config.sandbox_config.network).toBe('unrestricted');
  });

  it('parses repeated and comma-separated report formats', () => {
    expect(parseReportFormats(['console,json', 'junit'])).toEqual(['console', 'json', 'junit']);
    expect(parseReportFormats('all')).toEqual(['console', 'json', 'html', 'junit', 'markdown']);
  });

  it('rejects global timeouts below 10 seconds', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ser-config-'));
    await writeFile(path.join(dir, '.skilleval.yml'), 'timeout_seconds: 5\n');
    await expect(loadConfig({ root_path: dir })).rejects.toBeInstanceOf(ConfigError);
  });

  it('lets SER_REDACT_SECRETS override config in both directions', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ser-config-'));
    await writeFile(path.join(dir, '.skilleval.yml'), 'redact_secrets: false\n');
    const previous = process.env.SER_REDACT_SECRETS;
    try {
      process.env.SER_REDACT_SECRETS = '1';
      await expect(loadConfig({ root_path: dir })).resolves.toMatchObject({
        config: { redact_secrets: true },
      });
      process.env.SER_REDACT_SECRETS = '0';
      await expect(loadConfig({ root_path: dir })).resolves.toMatchObject({
        config: { redact_secrets: false },
      });
    } finally {
      if (previous === undefined) {
        delete process.env.SER_REDACT_SECRETS;
      } else {
        process.env.SER_REDACT_SECRETS = previous;
      }
    }
  });

  it('rejects invalid CLI adapter and sandbox overrides', () => {
    expect(() => buildConfigOverrides({ adapter: 'bad' as any })).toThrow(ConfigError);
    expect(() => buildConfigOverrides({ sandbox: 'bad' as any })).toThrow(ConfigError);
  });
});
