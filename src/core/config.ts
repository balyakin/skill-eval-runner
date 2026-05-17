import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';
import { ConfigError } from './errors';
import { collectSecretValues, maskSecret } from '../utils/redact';
import { logger } from '../utils/logger';
import type {
  AdapterType,
  CliConfigOverrides,
  ReportFormat,
  RetryConfig,
  SandboxConfig,
  SandboxType,
  SerConfig,
} from './types';

export const DEFAULT_DISCOVERY_PATTERNS = ['**/*.skill-test.yml', '**/*.skill-test.yaml'];

export const DEFAULT_CONFIG: SerConfig = {
  adapter: 'claude',
  sandbox: 'tmpdir',
  timeout_seconds: 120,
  concurrency: 1,
  report_formats: ['console'],
  report_dir: path.resolve(process.cwd(), '.skilleval-reports'),
  artifacts_dir: path.resolve(process.cwd(), '.skilleval-artifacts'),
  save_artifacts: false,
  redact_secrets: process.env.SER_REDACT_SECRETS !== '0',
  env: {},
  retry: {
    max_attempts: 2,
    backoff: 'exponential',
    delay_ms: 30_000,
    retry_on: ['rate_limit', '5xx', 'network'],
  },
  docker_image: 'node:20-slim',
  sandbox_config: {
    network: 'none',
    memory_limit: '1g',
    cpu_limit: 1,
    process_limit: 128,
  },
  discovery_patterns: DEFAULT_DISCOVERY_PATTERNS,
};

const adapterTypes: AdapterType[] = ['claude', 'codex', 'openai-compat', 'dry-run'];
const sandboxTypes: SandboxType[] = ['docker', 'tmpdir'];
const reportFormats: ReportFormat[] = ['console', 'json', 'html', 'junit', 'markdown', 'github-actions'];
const allReportFormats: ReportFormat[] = ['console', 'json', 'html', 'junit', 'markdown'];

export interface LoadConfigOptions {
  root_path: string;
  overrides?: CliConfigOverrides;
}

export interface LoadedConfig {
  config: SerConfig;
  config_path?: string;
}

export async function loadConfig(options: LoadConfigOptions): Promise<LoadedConfig> {
  const rootPath = path.resolve(options.root_path || process.cwd());
  const configPath = await findConfigFile(rootPath);
  const configDir = configPath ? path.dirname(configPath) : process.cwd();
  const fileConfig = configPath ? await readConfigFile(configPath) : {};
  const merged = mergeConfig(defaultConfigForCwd(), fileConfig, configDir);
  applyEnvironment(merged);
  applyOverrides(merged, options.overrides ?? {});
  validateConfig(merged);
  logger.addSecrets(collectSecretValues({ ...merged.env, SER_CONFIG_API_KEY: merged.api_key }));
  return configPath ? { config: merged, config_path: configPath } : { config: merged };
}

function defaultConfigForCwd(): SerConfig {
  return {
    ...DEFAULT_CONFIG,
    report_dir: path.resolve(process.cwd(), '.skilleval-reports'),
    artifacts_dir: path.resolve(process.cwd(), '.skilleval-artifacts'),
    report_formats: [...DEFAULT_CONFIG.report_formats],
    env: { ...DEFAULT_CONFIG.env },
    retry: { ...DEFAULT_CONFIG.retry, retry_on: [...DEFAULT_CONFIG.retry.retry_on] },
    sandbox_config: { ...DEFAULT_CONFIG.sandbox_config },
    discovery_patterns: [...DEFAULT_CONFIG.discovery_patterns],
  };
}

export async function findConfigFile(rootPath: string): Promise<string | undefined> {
  let current = path.resolve(rootPath);
  try {
    const stat = await import('node:fs/promises').then((fs) => fs.stat(current));
    if (stat.isFile()) {
      current = path.dirname(current);
    }
  } catch {
    current = path.dirname(current);
  }

  while (true) {
    const candidate = path.join(current, '.skilleval.yml');
    try {
      await access(candidate);
      return candidate;
    } catch {
      // continue upward
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return undefined;
    }
    current = parent;
  }
}

async function readConfigFile(filePath: string): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = YAML.parse(await readFile(filePath, 'utf8'));
  } catch (error) {
    throw new ConfigError(
      `Invalid YAML in ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (parsed == null) {
    return {};
  }
  if (!isRecord(parsed)) {
    throw new ConfigError(`Config file ${filePath} must contain a YAML object`);
  }
  const allowed = new Set([
    'adapter',
    'sandbox',
    'model',
    'judge_model',
    'max_cost_usd',
    'api_key',
    'base_url',
    'timeout_seconds',
    'concurrency',
    'report_formats',
    'report_dir',
    'save_artifacts',
    'artifacts_dir',
    'redact_secrets',
    'docker_image',
    'sandbox_config',
    'retry',
    'discovery_patterns',
    'env',
  ]);
  for (const key of Object.keys(parsed)) {
    if (!allowed.has(key)) {
      throw new ConfigError(`Unknown config field in ${filePath}: ${key}`);
    }
  }
  return parsed;
}

function mergeConfig(defaults: SerConfig, fileConfig: Record<string, unknown>, configDir: string): SerConfig {
  const config: SerConfig = {
    ...defaults,
    report_formats: [...defaults.report_formats],
    env: { ...defaults.env },
    retry: { ...defaults.retry, retry_on: [...defaults.retry.retry_on] },
    sandbox_config: { ...defaults.sandbox_config },
    discovery_patterns: [...defaults.discovery_patterns],
  };

  setStringEnum(fileConfig, 'adapter', adapterTypes, (value) => {
    config.adapter = value;
  });
  setStringEnum(fileConfig, 'sandbox', sandboxTypes, (value) => {
    config.sandbox = value;
  });
  setOptionalString(fileConfig, 'model', (value) => {
    config.model = value;
  });
  setOptionalString(fileConfig, 'judge_model', (value) => {
    config.judge_model = value;
  });
  setOptionalNumber(fileConfig, 'max_cost_usd', (value) => {
    config.max_cost_usd = value;
  });
  setOptionalString(fileConfig, 'api_key', (value) => {
    config.api_key = value;
  });
  setOptionalString(fileConfig, 'base_url', (value) => {
    config.base_url = value;
  });
  setPositiveInteger(fileConfig, 'timeout_seconds', (value) => {
    config.timeout_seconds = value;
  });
  setPositiveInteger(fileConfig, 'concurrency', (value) => {
    config.concurrency = value;
  });
  if ('report_formats' in fileConfig) {
    config.report_formats = parseReportFormats(fileConfig.report_formats);
  }
  setPath(fileConfig, 'report_dir', configDir, (value) => {
    config.report_dir = value;
  });
  setBoolean(fileConfig, 'save_artifacts', (value) => {
    config.save_artifacts = value;
  });
  setPath(fileConfig, 'artifacts_dir', configDir, (value) => {
    config.artifacts_dir = value;
  });
  setBoolean(fileConfig, 'redact_secrets', (value) => {
    config.redact_secrets = value;
  });
  setOptionalString(fileConfig, 'docker_image', (value) => {
    config.docker_image = value;
  });
  if (isRecord(fileConfig.sandbox_config)) {
    config.sandbox_config = {
      ...config.sandbox_config,
      ...parseSandboxConfig(fileConfig.sandbox_config, configDir),
    };
  }
  if (isRecord(fileConfig.retry)) {
    config.retry = { ...config.retry, ...parseRetryConfig(fileConfig.retry) };
  }
  if ('discovery_patterns' in fileConfig) {
    config.discovery_patterns = parseStringArray(fileConfig.discovery_patterns, 'discovery_patterns');
  }
  if (isRecord(fileConfig.env)) {
    config.env = parseEnv(fileConfig.env);
  }
  return config;
}

function applyEnvironment(config: SerConfig): void {
  if (process.env.SER_ARTIFACTS_DIR) {
    config.artifacts_dir = path.resolve(process.env.SER_ARTIFACTS_DIR);
  }
  if (process.env.SER_MAX_COST_USD !== undefined) {
    const parsed = Number(process.env.SER_MAX_COST_USD);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new ConfigError('SER_MAX_COST_USD must be a non-negative finite number');
    }
    config.max_cost_usd = parsed;
  }
  if (process.env.SER_REDACT_SECRETS !== undefined) {
    config.redact_secrets = process.env.SER_REDACT_SECRETS !== '0';
  }
  let apiKey: string | undefined;
  if (config.adapter === 'claude') {
    apiKey = process.env.SER_ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY;
  } else if (config.adapter === 'codex' || config.adapter === 'openai-compat') {
    apiKey = process.env.SER_OPENAI_API_KEY || process.env.OPENAI_API_KEY;
  }
  if (apiKey) {
    config.api_key = apiKey;
  }
}

function applyOverrides(config: SerConfig, overrides: CliConfigOverrides): void {
  if (overrides.adapter) {
    config.adapter = overrides.adapter;
    if (!overrides.api_key) {
      const apiKey =
        overrides.adapter === 'claude'
          ? process.env.SER_ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY || config.api_key
          : process.env.SER_OPENAI_API_KEY || process.env.OPENAI_API_KEY || config.api_key;
      if (apiKey) {
        config.api_key = apiKey;
      }
    }
  }
  if (overrides.sandbox) {
    config.sandbox = overrides.sandbox;
  }
  if (overrides.timeout_seconds !== undefined) {
    config.timeout_seconds = overrides.timeout_seconds;
  }
  if (overrides.concurrency !== undefined) {
    config.concurrency = overrides.concurrency;
  }
  if (overrides.model !== undefined) {
    config.model = overrides.model;
  }
  if (overrides.api_key !== undefined) {
    config.api_key = overrides.api_key;
  }
  if (overrides.base_url !== undefined) {
    config.base_url = overrides.base_url;
  }
  if (overrides.report_formats) {
    config.report_formats = overrides.report_formats;
  }
  if (overrides.report_dir) {
    config.report_dir = path.resolve(overrides.report_dir);
  }
  if (overrides.artifacts_dir) {
    config.artifacts_dir = path.resolve(overrides.artifacts_dir);
  }
  if (overrides.save_artifacts !== undefined) {
    config.save_artifacts = overrides.save_artifacts;
  }
  if (overrides.max_cost_usd !== undefined) {
    config.max_cost_usd = overrides.max_cost_usd;
  }
  if (overrides.docker_image !== undefined) {
    config.docker_image = overrides.docker_image;
  }
  if (overrides.sandbox_config) {
    config.sandbox_config = { ...config.sandbox_config, ...overrides.sandbox_config };
  }
}

export function sanitizeConfig(config: SerConfig): Partial<SerConfig> {
  const { api_key: _apiKey, ...rest } = config;
  return {
    ...rest,
    env: Object.fromEntries(
      Object.entries(rest.env).map(([key, value]) => [
        key,
        /(KEY|TOKEN|SECRET|PASSWORD)/i.test(key) ? maskSecret(value) : value,
      ]),
    ),
  };
}

export function parseReportFormats(input: unknown): ReportFormat[] {
  const rawValues =
    typeof input === 'string'
      ? input.split(',')
      : Array.isArray(input)
        ? input.flatMap((item) => (typeof item === 'string' ? item.split(',') : [item]))
        : undefined;
  if (!rawValues) {
    throw new ConfigError('report_formats must be a string or array of strings');
  }
  const ordered = new Set<ReportFormat>();
  for (const raw of rawValues) {
    if (typeof raw !== 'string') {
      throw new ConfigError('report_formats must contain strings');
    }
    const value = raw.trim();
    if (value === '') {
      continue;
    }
    if (value === 'all') {
      for (const format of allReportFormats) {
        ordered.add(format);
      }
      continue;
    }
    if (!reportFormats.includes(value as ReportFormat)) {
      throw new ConfigError(`Unsupported report format: ${value}`);
    }
    ordered.add(value as ReportFormat);
  }
  return [...ordered];
}

function validateConfig(config: SerConfig): void {
  if (config.timeout_seconds < 10 || config.timeout_seconds > 600) {
    throw new ConfigError('timeout_seconds must be between 10 and 600');
  }
  if (config.concurrency < 1) {
    throw new ConfigError('concurrency must be >= 1');
  }
  if (
    config.max_cost_usd !== undefined &&
    (!Number.isFinite(config.max_cost_usd) || config.max_cost_usd < 0)
  ) {
    throw new ConfigError('max_cost_usd must be a non-negative finite number');
  }
  if (config.adapter === 'openai-compat' && !config.base_url) {
    throw new ConfigError('openai-compat adapter requires base_url');
  }
}

function parseSandboxConfig(input: Record<string, unknown>, baseDir = process.cwd()): Partial<SandboxConfig> {
  const allowed = new Set(['network', 'memory_limit', 'cpu_limit', 'process_limit', 'dockerfile']);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) {
      throw new ConfigError(`Unknown sandbox_config field: ${key}`);
    }
  }
  const result: Partial<SandboxConfig> = {};
  if (input.network !== undefined) {
    if (!['none', 'localhost', 'unrestricted'].includes(String(input.network))) {
      throw new ConfigError(`Unsupported sandbox_config.network: ${String(input.network)}`);
    }
    result.network = input.network as SandboxConfig['network'];
  }
  if (input.memory_limit !== undefined) {
    if (typeof input.memory_limit !== 'string') {
      throw new ConfigError('sandbox_config.memory_limit must be a string');
    }
    result.memory_limit = input.memory_limit;
  }
  if (input.cpu_limit !== undefined) {
    if (typeof input.cpu_limit !== 'number') {
      throw new ConfigError('sandbox_config.cpu_limit must be a number');
    }
    result.cpu_limit = input.cpu_limit;
  }
  if (input.process_limit !== undefined) {
    if (!Number.isInteger(input.process_limit)) {
      throw new ConfigError('sandbox_config.process_limit must be an integer');
    }
    result.process_limit = input.process_limit as number;
  }
  if (input.dockerfile !== undefined) {
    if (typeof input.dockerfile !== 'string') {
      throw new ConfigError('sandbox_config.dockerfile must be a string');
    }
    result.dockerfile = path.isAbsolute(input.dockerfile)
      ? input.dockerfile
      : path.resolve(baseDir, input.dockerfile);
  }
  return result;
}

function parseRetryConfig(input: Record<string, unknown>): Partial<RetryConfig> {
  const allowed = new Set(['max_attempts', 'backoff', 'delay_ms', 'retry_on']);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) {
      throw new ConfigError(`Unknown retry field: ${key}`);
    }
  }
  const result: Partial<RetryConfig> = {};
  if (input.max_attempts !== undefined) {
    if (!Number.isInteger(input.max_attempts) || (input.max_attempts as number) < 1) {
      throw new ConfigError('retry.max_attempts must be an integer >= 1');
    }
    result.max_attempts = input.max_attempts as number;
  }
  if (input.backoff !== undefined) {
    if (!['fixed', 'exponential'].includes(String(input.backoff))) {
      throw new ConfigError('retry.backoff must be fixed or exponential');
    }
    result.backoff = input.backoff as RetryConfig['backoff'];
  }
  if (input.delay_ms !== undefined) {
    if (!Number.isInteger(input.delay_ms) || (input.delay_ms as number) < 0) {
      throw new ConfigError('retry.delay_ms must be a non-negative integer');
    }
    result.delay_ms = input.delay_ms as number;
  }
  if (input.retry_on !== undefined) {
    const allowedRetry = ['rate_limit', 'timeout', '5xx', 'network'];
    result.retry_on = parseStringArray(input.retry_on, 'retry.retry_on').map((item) => {
      if (!allowedRetry.includes(item)) {
        throw new ConfigError(`Unsupported retry.retry_on value: ${item}`);
      }
      return item as RetryConfig['retry_on'][number];
    });
  }
  return result;
}

function parseEnv(input: Record<string, unknown>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(input)) {
    if (typeof value !== 'string') {
      throw new ConfigError(`env.${key} must be a string`);
    }
    env[key] = value;
  }
  return env;
}

function parseStringArray(input: unknown, field: string): string[] {
  if (!Array.isArray(input) || input.some((item) => typeof item !== 'string')) {
    throw new ConfigError(`${field} must be an array of strings`);
  }
  return input as string[];
}

function setStringEnum<T extends string>(
  input: Record<string, unknown>,
  field: string,
  values: readonly T[],
  apply: (value: T) => void,
): void {
  const value = input[field];
  if (value === undefined) {
    return;
  }
  if (typeof value !== 'string' || !values.includes(value as T)) {
    throw new ConfigError(`${field} must be one of: ${values.join(', ')}`);
  }
  apply(value as T);
}

function setOptionalString(
  input: Record<string, unknown>,
  field: string,
  apply: (value: string) => void,
): void {
  const value = input[field];
  if (value === undefined) {
    return;
  }
  if (typeof value !== 'string') {
    throw new ConfigError(`${field} must be a string`);
  }
  apply(value);
}

function setOptionalNumber(
  input: Record<string, unknown>,
  field: string,
  apply: (value: number) => void,
): void {
  const value = input[field];
  if (value === undefined || value === null) {
    return;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ConfigError(`${field} must be a finite number`);
  }
  apply(value);
}

function setPositiveInteger(
  input: Record<string, unknown>,
  field: string,
  apply: (value: number) => void,
): void {
  const value = input[field];
  if (value === undefined) {
    return;
  }
  if (!Number.isInteger(value) || (value as number) < 1) {
    throw new ConfigError(`${field} must be a positive integer`);
  }
  apply(value as number);
}

function setBoolean(input: Record<string, unknown>, field: string, apply: (value: boolean) => void): void {
  const value = input[field];
  if (value === undefined) {
    return;
  }
  if (typeof value !== 'boolean') {
    throw new ConfigError(`${field} must be a boolean`);
  }
  apply(value);
}

function setPath(
  input: Record<string, unknown>,
  field: string,
  baseDir: string,
  apply: (value: string) => void,
): void {
  const value = input[field];
  if (value === undefined) {
    return;
  }
  if (typeof value !== 'string') {
    throw new ConfigError(`${field} must be a path string`);
  }
  apply(path.isAbsolute(value) ? value : path.resolve(baseDir, value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
