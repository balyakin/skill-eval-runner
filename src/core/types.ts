export type AdapterType = 'claude' | 'codex' | 'openai-compat' | 'dry-run';
export type SandboxType = 'docker' | 'tmpdir';
export type ReportFormat = 'console' | 'json' | 'html' | 'junit' | 'markdown' | 'github-actions';
export type TestStatus = 'passed' | 'failed' | 'errored' | 'skipped';
export type AssertionSeverity = 'error' | 'warning';

export interface SerConfig {
  adapter: AdapterType;
  sandbox: SandboxType;
  timeout_seconds: number;
  concurrency: number;
  model?: string;
  judge_model?: string;
  max_cost_usd?: number;
  api_key?: string;
  base_url?: string;
  report_formats: ReportFormat[];
  report_dir: string;
  artifacts_dir: string;
  save_artifacts: boolean;
  redact_secrets: boolean;
  env: Record<string, string>;
  retry: RetryConfig;
  docker_image?: string;
  sandbox_config: SandboxConfig;
  discovery_patterns: string[];
}

export interface SandboxConfig {
  network: 'none' | 'localhost' | 'unrestricted';
  memory_limit?: string;
  cpu_limit?: number;
  process_limit?: number;
  dockerfile?: string;
}

export interface RetryConfig {
  max_attempts: number;
  backoff: 'fixed' | 'exponential';
  delay_ms: number;
  retry_on: Array<'rate_limit' | 'timeout' | '5xx' | 'network'>;
}

export interface TestSuite {
  schema_version: '1.0';
  name: string;
  tags: string[];
  skill_path: string;
  skill_content: string;
  skill_body: string;
  skill_frontmatter: Record<string, unknown> | null;
  adapter?: AdapterType;
  sandbox?: SandboxType;
  sandbox_config?: Partial<SandboxConfig>;
  timeout_seconds?: number;
  setup_files: SetupFile[];
  setup_commands: SetupCommand[];
  teardown_commands: SetupCommand[];
  env: Record<string, string>;
  tests: TestCase[];
  source_path: string;
}

export interface SetupFile {
  src: string;
  dest: string;
}

export interface SetupCommand {
  command: string;
  timeout_seconds?: number;
}

export interface TestCase {
  name: string;
  description?: string;
  tags: string[];
  prompt: string;
  setup_files: SetupFile[];
  setup_commands: SetupCommand[];
  teardown_commands: SetupCommand[];
  env: Record<string, string>;
  timeout_seconds?: number;
  assertions: AssertionDefinition[];
}

export interface AssertionDefinition {
  type: string;
  message?: string;
  severity?: AssertionSeverity;
  [key: string]: unknown;
}

export interface RunResult {
  report_version: '1.0';
  run_id: string;
  ser_version: string;
  started_at: string;
  finished_at: string;
  duration_ms: number;
  interrupted?: boolean;
  config: Partial<SerConfig>;
  suites: SuiteResult[];
  summary: RunSummary;
}

export interface RunSummary {
  total_suites: number;
  total_tests: number;
  passed: number;
  failed: number;
  errored: number;
  skipped: number;
  warnings: number;
  total_cost_usd?: number;
}

export interface SuiteResult {
  name: string;
  source_path: string;
  skill_checksum?: string;
  tests: TestCaseResult[];
}

export interface TestCaseResult {
  name: string;
  description?: string;
  tags: string[];
  status: TestStatus;
  duration_ms: number;
  adapter_response?: AdapterResponse;
  assertions: AssertionResult[];
  error?: string;
  warnings?: string[];
  skip_reason?: string;
  artifact_path?: string;
}

export interface AdapterResponse {
  response_text: string;
  stdout: string;
  stderr: string;
  exit_code: number;
  /**
   * @deprecated Use capabilities.tool_calling. Kept for compatibility with
   * early 0.1 reports and tests.
   */
  tool_calling_supported?: boolean;
  capabilities?: {
    tool_calling: boolean;
  };
  token_usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
  commands: ExecutedCommand[];
  duration_ms: number;
  model: string;
  estimated_cost_usd?: number;
}

export interface ExecutedCommand {
  command: string;
  stdout: string;
  stderr: string;
  exit_code: number;
  duration_ms: number;
}

export interface AssertionResult {
  type: string;
  passed: boolean;
  severity: AssertionSeverity;
  message: string;
  expected?: unknown;
  actual?: unknown;
  details?: Record<string, unknown>;
}

export interface RunOptions {
  root_path: string;
  filter?: string;
  tags?: string;
  bail: boolean;
  verbose: boolean;
  stream: boolean;
  save_artifacts: boolean;
  debug: boolean;
  no_color?: boolean;
  adapter_override?: boolean;
  sandbox_override?: boolean;
  timeout_override?: boolean;
}

export interface CliConfigOverrides {
  adapter?: AdapterType;
  sandbox?: SandboxType;
  timeout_seconds?: number;
  concurrency?: number;
  model?: string;
  api_key?: string;
  base_url?: string;
  report_formats?: ReportFormat[];
  report_dir?: string;
  artifacts_dir?: string;
  save_artifacts?: boolean;
  max_cost_usd?: number;
  docker_image?: string;
  sandbox_config?: Partial<SandboxConfig>;
}

export interface GeneratedReport {
  format: ReportFormat;
  path?: string;
}
