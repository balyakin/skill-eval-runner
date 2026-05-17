import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GeneratedReport, RunResult, SerConfig } from '../core/types';
import { renderTemplate } from '../utils/template';
import { collectSecretValues, redactValue } from '../utils/redact';

export async function writeHtmlReport(result: RunResult, config: SerConfig): Promise<GeneratedReport> {
  await mkdir(config.report_dir, { recursive: true });
  const filePath = path.join(config.report_dir, `${result.run_id}.html`);
  const template = await loadTemplate();
  const secrets = collectSecretValues({ ...process.env, ...config.env, SER_CONFIG_API_KEY: config.api_key });
  const safeResult = config.redact_secrets ? redactValue(result, secrets) : result;
  const html = renderTemplate(template, {
    generated_at: new Date().toISOString(),
    version: result.ser_version,
    result_json: JSON.stringify(safeResult).replace(/</g, '\\u003c'),
  });
  await writeFile(filePath, html, 'utf8');
  return { format: 'html', path: filePath };
}

async function loadTemplate(): Promise<string> {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'templates/report.html'),
    path.resolve(here, '../../templates/report.html'),
    path.resolve(here, '../templates/report.html'),
  ];
  for (const candidate of candidates) {
    try {
      return await readFile(candidate, 'utf8');
    } catch {
      // try next
    }
  }
  throw new Error('HTML report template not found');
}
