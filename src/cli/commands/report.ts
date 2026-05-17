import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_CONFIG } from '../../core/config';
import type { ReportFormat, RunResult, SerConfig } from '../../core/types';
import { writeHtmlReport } from '../../reports/html';
import { writeJUnitReport } from '../../reports/junit';
import { writeMarkdownReport } from '../../reports/markdown';
import { ConfigError } from '../../core/errors';

export async function reportCommand(jsonFile: string, options: { format?: ReportFormat }): Promise<number> {
  const result = JSON.parse(await readFile(jsonFile, 'utf8')) as RunResult;
  const format = options.format ?? 'html';
  if (format !== 'html' && format !== 'junit' && format !== 'markdown') {
    throw new ConfigError('ser report supports --format html|junit|markdown');
  }
  const config: SerConfig = {
    ...DEFAULT_CONFIG,
    report_dir: path.dirname(path.resolve(jsonFile)),
  };
  const generated =
    format === 'html'
      ? await writeHtmlReport(result, config)
      : format === 'junit'
        ? await writeJUnitReport(result, config)
        : await writeMarkdownReport(result, config);
  console.log(`Report saved: ${generated.path}`);
  return 0;
}
