import type { GeneratedReport, ReportFormat, RunResult, SerConfig } from '../core/types';
import { collectSecretValues } from '../utils/redact';
import { writeConsoleReport } from './console';
import { writeGitHubActionsReport } from './github-actions';
import { writeHtmlReport } from './html';
import { writeJsonReport } from './json';
import { writeJUnitReport } from './junit';
import { writeMarkdownReport } from './markdown';

export interface GenerateReportOptions {
  verbose?: boolean;
  no_color?: boolean;
}

export async function generateReports(
  result: RunResult,
  config: SerConfig,
  options: GenerateReportOptions = {},
): Promise<GeneratedReport[]> {
  const generated: GeneratedReport[] = [];
  const nonConsole = config.report_formats.filter((format) => format !== 'console');
  for (const format of nonConsole) {
    generated.push(await generateFileReport(format, result, config));
  }
  if (config.report_formats.includes('console')) {
    writeConsoleReport(result, {
      ...options,
      generated_reports: generated,
      redact_secrets: config.redact_secrets,
      extra_secrets: collectSecretValues({
        ...process.env,
        ...config.env,
        SER_CONFIG_API_KEY: config.api_key,
      }),
    });
    generated.push({ format: 'console' });
  }
  return generated;
}

async function generateFileReport(
  format: ReportFormat,
  result: RunResult,
  config: SerConfig,
): Promise<GeneratedReport> {
  if (format === 'json') {
    return await writeJsonReport(result, config);
  }
  if (format === 'html') {
    return await writeHtmlReport(result, config);
  }
  if (format === 'junit') {
    return await writeJUnitReport(result, config);
  }
  if (format === 'markdown') {
    return await writeMarkdownReport(result, config);
  }
  if (format === 'github-actions') {
    return await writeGitHubActionsReport(result, config);
  }
  return { format: 'console' };
}
