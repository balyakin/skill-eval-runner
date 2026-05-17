import { ConfigError } from '../core/errors';
import { parseReportFormats } from '../core/config';
import type { AdapterType, CliConfigOverrides, ReportFormat, SandboxType } from '../core/types';

export interface CommonCliOptions {
  adapter?: AdapterType;
  sandbox?: SandboxType;
  timeout?: string;
  concurrency?: string;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
  report?: string[];
  reportDir?: string;
  artifactsDir?: string;
  saveArtifacts?: boolean;
  maxCost?: string;
  dryRun?: boolean;
}

export function collectOption(value: string, previous: string[] = []): string[] {
  return [...previous, value];
}

export function buildConfigOverrides(options: CommonCliOptions): CliConfigOverrides {
  const overrides: CliConfigOverrides = {};
  if (options.dryRun) {
    overrides.adapter = 'dry-run';
  } else if (options.adapter) {
    overrides.adapter = parseAdapter(options.adapter);
  }
  if (options.sandbox) {
    overrides.sandbox = parseSandbox(options.sandbox);
  }
  if (options.timeout !== undefined) {
    overrides.timeout_seconds = parsePositiveInt(options.timeout, '--timeout', 10);
  }
  if (options.concurrency !== undefined) {
    overrides.concurrency = parsePositiveInt(options.concurrency, '--concurrency', 1);
  }
  if (options.model !== undefined) {
    overrides.model = options.model;
  }
  if (options.apiKey !== undefined) {
    overrides.api_key = options.apiKey;
  }
  if (options.baseUrl !== undefined) {
    overrides.base_url = options.baseUrl;
  }
  if (options.report) {
    overrides.report_formats = parseReportFormats(options.report) as ReportFormat[];
  }
  if (options.reportDir !== undefined) {
    overrides.report_dir = options.reportDir;
  }
  if (options.artifactsDir !== undefined) {
    overrides.artifacts_dir = options.artifactsDir;
  }
  if (options.saveArtifacts !== undefined) {
    overrides.save_artifacts = options.saveArtifacts;
  }
  if (options.maxCost !== undefined) {
    overrides.max_cost_usd = parseNonNegativeNumber(options.maxCost, '--max-cost');
  }
  return overrides;
}

function parseAdapter(value: string): AdapterType {
  if (value === 'claude' || value === 'codex' || value === 'openai-compat' || value === 'dry-run') {
    return value;
  }
  throw new ConfigError(`--adapter must be one of: claude, codex, openai-compat, dry-run`);
}

function parseSandbox(value: string): SandboxType {
  if (value === 'docker' || value === 'tmpdir') {
    return value;
  }
  throw new ConfigError(`--sandbox must be one of: docker, tmpdir`);
}

function parsePositiveInt(value: string, option: string, min: number): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min) {
    throw new ConfigError(`${option} must be an integer >= ${min}`);
  }
  return parsed;
}

function parseNonNegativeNumber(value: string, option: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new ConfigError(`${option} must be a non-negative finite number`);
  }
  return parsed;
}
