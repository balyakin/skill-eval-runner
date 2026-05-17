import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { GeneratedReport, RunResult, SerConfig } from '../core/types';
import { collectSecretValues, redactValue } from '../utils/redact';

export async function writeJsonReport(result: RunResult, config: SerConfig): Promise<GeneratedReport> {
  await mkdir(config.report_dir, { recursive: true });
  const filePath = path.join(config.report_dir, `${result.run_id}.json`);
  const secrets = collectSecretValues({ ...process.env, ...config.env, SER_CONFIG_API_KEY: config.api_key });
  const output = config.redact_secrets ? redactValue(result, secrets) : result;
  await writeFile(filePath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  return { format: 'json', path: filePath };
}
