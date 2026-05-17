import { access, mkdir, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import pLimit from 'p-limit';
import { minimatch } from 'minimatch';
import { createAdapter } from '../adapters';
import { evaluateAssertions } from '../assertions/engine';
import { createSandbox } from '../sandbox';
import { dockerCleanupHint, findDockerOrphans } from '../sandbox/docker-orphans';
import type { BaseSandbox } from '../sandbox/base';
import {
  AdapterError,
  AdapterTimeoutError,
  ConfigError,
  SandboxError,
  SandboxSecurityError,
  errorMessage,
  ParseError,
} from './errors';
import { discoverTestSuites } from './discovery';
import { parseTestSuite } from './parser';
import type {
  AdapterResponse,
  AdapterType,
  AssertionResult,
  RunOptions,
  RunResult,
  RunSummary,
  SandboxType,
  SerConfig,
  SetupCommand,
  SuiteResult,
  TestCase,
  TestCaseResult,
  TestSuite,
} from './types';
import { sanitizeConfig } from './config';
import { sha256, shortHash, slugify } from '../utils/hash';
import { collectSecretValues, redactString, redactValue } from '../utils/redact';
import { Timer, timestampForFile } from '../utils/timer';
import { logger } from '../utils/logger';

const SER_VERSION = '0.1.0';

export async function executeRun(config: SerConfig, options: RunOptions): Promise<RunResult> {
  if (options.debug && config.concurrency > 1) {
    throw new ConfigError('--debug is incompatible with --concurrency > 1');
  }
  if (options.debug && !process.stdin.isTTY) {
    throw new ConfigError('--debug requires an interactive TTY');
  }

  const startedDate = new Date();
  const startedAt = startedDate.toISOString();
  const runId = await createRunId(startedDate, config);
  const timer = new Timer();
  const state: RunState = {
    totalKnownCostUsd: 0,
    costLimitExceeded: false,
    bailTriggered: false,
    interrupted: false,
  };
  const removeSignalHandlers = installSignalHandlers(state);
  validateRunFilters(options);
  await warnAboutDockerOrphans();
  const suiteResults: SuiteResult[] = [];
  try {
    const suiteFiles = await discoverTestSuites(options.root_path, config.discovery_patterns, {
      report_dir: config.report_dir,
      artifacts_dir: config.artifacts_dir,
    });
    if (suiteFiles.length === 0) {
      throw new ConfigError(
        `No test suites found. root_path=${path.resolve(options.root_path)}, discovery_patterns=${config.discovery_patterns.join(', ')}`,
      );
    }

    for (const suiteFile of suiteFiles) {
      let suite: TestSuite;
      try {
        suite = await parseTestSuite(suiteFile, config);
      } catch (error) {
        suiteResults.push(createParseErrorSuiteResult(suiteFile, error));
        if (options.bail) {
          state.bailTriggered = true;
        }
        continue;
      }

      const filteredTests = suite.tests.filter(
        (test) =>
          matchesFilter(suite.name, test.name, options.filter) && matchesTags(test.tags, options.tags),
      );
      if (filteredTests.length === 0) {
        continue;
      }
      if (state.bailTriggered || state.costLimitExceeded || state.interrupted) {
        suiteResults.push({
          name: suite.name,
          source_path: suite.source_path,
          skill_checksum: `sha256:${sha256(suite.skill_content)}`,
          tests: filteredTests.map((test) =>
            skippedResult(
              test,
              state.interrupted
                ? 'Interrupted by signal'
                : state.costLimitExceeded
                  ? 'Max cost limit exceeded'
                  : 'Bail triggered',
            ),
          ),
        });
        continue;
      }
      const result = await executeSuite(suite, filteredTests, config, options, runId, state);
      suiteResults.push(result);
      if (
        options.bail &&
        result.tests.some((test) => test.status === 'failed' || test.status === 'errored')
      ) {
        state.bailTriggered = true;
      }
    }
  } finally {
    removeSignalHandlers();
  }
  if (suiteResults.length === 0) {
    throw new ConfigError('No test cases matched the requested --filter/--tags selection');
  }

  const finishedAt = new Date().toISOString();
  return {
    report_version: '1.0',
    run_id: runId,
    ser_version: SER_VERSION,
    started_at: startedAt,
    finished_at: finishedAt,
    duration_ms: timer.elapsedMs(),
    ...(state.interrupted ? { interrupted: true } : {}),
    config: sanitizeConfig(config),
    suites: suiteResults,
    summary: summarize(suiteResults),
  };
}

async function warnAboutDockerOrphans(): Promise<void> {
  try {
    const orphans = await findDockerOrphans();
    const cleanup = dockerCleanupHint(orphans);
    if (cleanup) {
      logger.warn(
        `orphaned Docker resources found (${orphans.containers.length} containers, ${orphans.images.length} images). Cleanup: ${cleanup}`,
      );
    }
  } catch {
    // Docker availability is checked when a docker sandbox is actually created.
  }
}

export function matchesFilter(suiteName: string, testName: string, filter?: string): boolean {
  if (!filter) {
    return true;
  }
  const [suitePattern = '*', testPattern = '*'] = filter.split('::', 2);
  return (
    minimatch(suiteName, suitePattern, { nocase: false }) &&
    minimatch(testName, testPattern, { nocase: false })
  );
}

export function matchesTags(tags: string[], expression?: string): boolean {
  if (!expression) {
    return true;
  }
  const terms = expression
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  for (const term of terms) {
    if (term.startsWith('not:')) {
      if (tags.includes(term.slice(4))) {
        return false;
      }
    } else if (!tags.includes(term)) {
      return false;
    }
  }
  return true;
}

export function validateRunFilters(options: Pick<RunOptions, 'filter' | 'tags'>): void {
  if (options.filter !== undefined) {
    const parts = options.filter.split('::');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new ConfigError('--filter must have the form "suite-glob::test-glob"; use * for wildcards');
    }
  }
  if (options.tags !== undefined) {
    const clauses = options.tags
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    if (clauses.length === 0) {
      throw new ConfigError('--tags must contain at least one tag clause');
    }
    for (const clause of clauses) {
      const tag = clause.startsWith('not:') ? clause.slice(4) : clause;
      if (!/^[a-z0-9][a-z0-9_-]*$/.test(tag)) {
        throw new ConfigError(`Invalid --tags clause: ${clause}`);
      }
    }
  }
}

async function executeSuite(
  suite: TestSuite,
  tests: TestCase[],
  config: SerConfig,
  options: RunOptions,
  runId: string,
  state: RunState,
): Promise<SuiteResult> {
  const results: TestCaseResult[] = new Array(tests.length);
  let nextIndex = 0;
  let bailTriggered = false;
  const workerCount = Math.min(config.concurrency, tests.length);
  const limit = pLimit(workerCount);
  const workers = Array.from({ length: workerCount }, () =>
    limit(async () => {
      while (nextIndex < tests.length) {
        const index = nextIndex;
        nextIndex += 1;
        const test = tests[index];
        if (!test) {
          continue;
        }
        if (bailTriggered || state.costLimitExceeded || state.interrupted) {
          results[index] = skippedResult(
            test,
            state.interrupted
              ? 'Interrupted by signal'
              : state.costLimitExceeded
                ? 'Max cost limit exceeded'
                : 'Bail triggered',
          );
          continue;
        }
        const result = await executeTestCase(suite, test, config, options, runId);
        results[index] = result;
        if (result.adapter_response?.estimated_cost_usd !== undefined) {
          state.totalKnownCostUsd += result.adapter_response.estimated_cost_usd;
          if (config.max_cost_usd !== undefined && state.totalKnownCostUsd > config.max_cost_usd) {
            state.costLimitExceeded = true;
          }
        }
        if (options.bail && (result.status === 'failed' || result.status === 'errored')) {
          bailTriggered = true;
          state.bailTriggered = true;
        }
      }
    }),
  );
  await Promise.all(workers);
  return {
    name: suite.name,
    source_path: suite.source_path,
    skill_checksum: `sha256:${sha256(suite.skill_content)}`,
    tests: results.filter(Boolean),
  };
}

async function executeTestCase(
  suite: TestSuite,
  test: TestCase,
  config: SerConfig,
  options: RunOptions,
  runId: string,
): Promise<TestCaseResult> {
  const timer = new Timer();
  const timeoutSeconds = options.timeout_override
    ? config.timeout_seconds
    : (test.timeout_seconds ?? suite.timeout_seconds ?? config.timeout_seconds);
  const deadline = Date.now() + timeoutSeconds * 1000;
  const sandboxType: SandboxType = options.sandbox_override
    ? config.sandbox
    : (suite.sandbox ?? config.sandbox);
  const adapterType: AdapterType = options.adapter_override
    ? config.adapter
    : (suite.adapter ?? config.adapter);
  const sandboxConfig = { ...config.sandbox_config, ...(suite.sandbox_config ?? {}) };
  const env = { ...config.env, ...test.env };
  const sandbox = createSandbox(sandboxType);
  let adapterResponse: AdapterResponse | undefined;
  let assertions: AssertionResult[] = [];
  let status: TestCaseResult['status'] = 'errored';
  let error: string | undefined;
  let artifactPath: string | undefined;
  let sandboxCreated = false;
  const warnings: string[] = [];

  try {
    ensureBudget(deadline, timeoutSeconds, adapterType);
    await sandbox.create(sandboxConfig, {
      ...(config.docker_image === undefined ? {} : { docker_image: config.docker_image }),
      ...(sandboxConfig.dockerfile === undefined ? {} : { dockerfile: sandboxConfig.dockerfile }),
      run_id: runId,
    });
    sandboxCreated = true;
    for (const file of test.setup_files) {
      ensureBudget(deadline, timeoutSeconds, adapterType);
      await sandbox.copyFileIn(file.src, file.dest);
    }
    for (const command of test.setup_commands) {
      ensureBudget(deadline, timeoutSeconds, adapterType);
      const result = await runSetupCommand(sandbox, command, env, deadline);
      if (result.exit_code !== 0) {
        throw new SandboxError(
          `Setup command failed (${result.exit_code}): ${command.command}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
        );
      }
    }
    const adapter = createAdapter(adapterType, { ...config, adapter: adapterType });
    const prompt = test.prompt.replaceAll('{{WORKSPACE}}', sandbox.workspacePath);
    adapterResponse = await executeAdapterWithRetry(
      adapter,
      suite.skill_content,
      prompt,
      sandbox,
      env,
      config,
      deadline,
      options,
    );
    const semanticJudge = adapter.createSemanticJudge?.(config.judge_model);
    ensureBudget(deadline, timeoutSeconds, adapterType);
    assertions = await evaluateAssertions(test.assertions, sandbox, adapterResponse, {
      suite_dir: path.dirname(suite.source_path),
      suite_name: suite.name,
      test_name: test.name,
      deadline_at_ms: deadline,
      deadline_ms: deadline,
      env,
      ...(semanticJudge ? { semantic_judge: semanticJudge } : {}),
    });
    status = assertions.some((assertion) => assertion.severity === 'error' && !assertion.passed)
      ? 'failed'
      : 'passed';
  } catch (caught) {
    if (caught instanceof SandboxSecurityError) {
      logger.warn(caught.message);
    }
    status = 'errored';
    error = errorMessage(caught);
  } finally {
    if (sandboxCreated) {
      warnings.push(...(await runTeardownCommands(sandbox, [...test.teardown_commands].reverse(), env)));
    }
    if ((status === 'failed' || status === 'errored') && (options.save_artifacts || config.save_artifacts)) {
      artifactPath = await saveArtifacts(
        config,
        runId,
        suite,
        test,
        sandboxCreated ? sandbox : undefined,
        adapterResponse,
        assertions,
        error,
      );
    }
    if (sandboxCreated && options.debug && (status === 'failed' || status === 'errored')) {
      await waitForDebug(sandbox.workdir);
    }
    if (sandboxCreated) {
      await sandbox.destroy();
    }
  }

  const result: TestCaseResult = {
    name: test.name,
    tags: test.tags,
    status,
    duration_ms: timer.elapsedMs(),
    assertions,
  };
  if (test.description !== undefined) {
    result.description = test.description;
  }
  if (adapterResponse !== undefined) {
    result.adapter_response = adapterResponse;
  }
  if (error !== undefined) {
    result.error = error;
  }
  if (artifactPath !== undefined) {
    result.artifact_path = artifactPath;
  }
  if (warnings.length > 0) {
    result.warnings = warnings;
  }
  return result;
}

async function runSetupCommand(
  sandbox: BaseSandbox,
  command: SetupCommand,
  env: Record<string, string>,
  deadline: number,
) {
  const remaining = Math.max(1, deadline - Date.now());
  const commandTimeout = command.timeout_seconds ? command.timeout_seconds * 1000 : remaining;
  return await sandbox.exec(command.command, env, Math.min(commandTimeout, remaining));
}

async function runTeardownCommands(
  sandbox: BaseSandbox,
  commands: SetupCommand[],
  env: Record<string, string>,
): Promise<string[]> {
  const warnings: string[] = [];
  for (const command of commands) {
    try {
      const timeoutMs = (command.timeout_seconds ?? 30) * 1000;
      const result = await sandbox.exec(command.command, env, timeoutMs);
      if (result.exit_code !== 0) {
        const warning = `Teardown command failed (${result.exit_code}): ${command.command}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`;
        warnings.push(warning);
        logger.warn(warning);
      }
    } catch (error) {
      const warning = `Teardown command failed: ${command.command}: ${errorMessage(error)}`;
      warnings.push(warning);
      logger.warn(warning);
    }
  }
  return warnings;
}

async function executeAdapterWithRetry(
  adapter: ReturnType<typeof createAdapter>,
  skillContent: string,
  prompt: string,
  sandbox: BaseSandbox,
  env: Record<string, string>,
  config: SerConfig,
  deadline: number,
  options: RunOptions,
): Promise<AdapterResponse> {
  let attempt = 0;
  let lastError: unknown;
  while (attempt < config.retry.max_attempts) {
    attempt += 1;
    try {
      ensureBudget(deadline, Math.ceil((deadline - Date.now()) / 1000), adapter.name);
      return await adapter.execute(
        skillContent,
        prompt,
        sandbox,
        env,
        options.stream
          ? {
              timeout_ms: Math.max(1, deadline - Date.now()),
              on_event: (event) => streamAdapterEvent(event, config),
            }
          : {
              timeout_ms: Math.max(1, deadline - Date.now()),
            },
      );
    } catch (error) {
      lastError = error;
      if (!shouldRetry(error, config) || attempt >= config.retry.max_attempts || Date.now() >= deadline) {
        throw error;
      }
      const delay =
        config.retry.backoff === 'exponential'
          ? config.retry.delay_ms * 2 ** (attempt - 1)
          : config.retry.delay_ms;
      await sleep(Math.min(delay, Math.max(0, deadline - Date.now())));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

function shouldRetry(error: unknown, config: SerConfig): boolean {
  if (!(error instanceof AdapterError)) {
    return false;
  }
  if (error.status_code === 401 || error.status_code === 403 || error.code === 'auth') {
    return false;
  }
  if (error instanceof AdapterTimeoutError || error.code === 'timeout') {
    return config.retry.retry_on.includes('timeout');
  }
  if (error.status_code === 429 || error.code === 'rate_limit') {
    return config.retry.retry_on.includes('rate_limit');
  }
  if (error.status_code && error.status_code >= 500) {
    return config.retry.retry_on.includes('5xx');
  }
  if (error.code === 'network') {
    return config.retry.retry_on.includes('network');
  }
  return false;
}

async function saveArtifacts(
  config: SerConfig,
  runId: string,
  suite: TestSuite,
  test: TestCase,
  sandbox: BaseSandbox | undefined,
  adapterResponse: AdapterResponse | undefined,
  assertions: AssertionResult[],
  error: string | undefined,
): Promise<string> {
  const artifactPath = path.join(
    config.artifacts_dir,
    runId,
    `${slugify(suite.name)}--${shortHash(suite.source_path)}`,
    test.name,
  );
  await mkdir(artifactPath, { recursive: true });
  if (sandbox) {
    await sandbox.copyOut(path.join(artifactPath, 'workspace'));
  }
  const secrets = collectSecretValues({ ...process.env, ...config.env, SER_CONFIG_API_KEY: config.api_key });
  const redact = <T>(value: T) => (config.redact_secrets ? redactValue(value, secrets) : value);
  if (adapterResponse) {
    await writeFile(
      path.join(artifactPath, 'adapter-response.json'),
      `${JSON.stringify(redact(adapterResponse), null, 2)}\n`,
    );
  }
  await writeFile(
    path.join(artifactPath, 'assertions.json'),
    `${JSON.stringify(redact(assertions), null, 2)}\n`,
  );
  await writeFile(
    path.join(artifactPath, 'metadata.json'),
    `${JSON.stringify(
      redact({
        suite: suite.name,
        source_path: suite.source_path,
        test: test.name,
        tags: test.tags,
        error,
        saved_at: new Date().toISOString(),
      }),
      null,
      2,
    )}\n`,
  );
  return artifactPath;
}

function summarize(suites: SuiteResult[]): RunSummary {
  const summary: RunSummary = {
    total_suites: suites.length,
    total_tests: 0,
    passed: 0,
    failed: 0,
    errored: 0,
    skipped: 0,
    warnings: 0,
  };
  let totalCost = 0;
  let hasCost = false;
  for (const suite of suites) {
    for (const test of suite.tests) {
      summary.total_tests += 1;
      if (test.status === 'passed') {
        summary.passed += 1;
      } else if (test.status === 'failed') {
        summary.failed += 1;
      } else if (test.status === 'errored') {
        summary.errored += 1;
      } else if (test.status === 'skipped') {
        summary.skipped += 1;
      }
      summary.warnings += test.assertions.filter(
        (assertion) => assertion.severity === 'warning' && !assertion.passed,
      ).length;
      summary.warnings += test.warnings?.length ?? 0;
      if (test.adapter_response?.estimated_cost_usd !== undefined) {
        totalCost += test.adapter_response.estimated_cost_usd;
        hasCost = true;
      }
    }
  }
  if (hasCost) {
    summary.total_cost_usd = totalCost;
  }
  return summary;
}

function createParseErrorSuiteResult(filePath: string, error: unknown): SuiteResult {
  const name = path.basename(filePath);
  const message =
    error instanceof ParseError
      ? `${error.message}${error.line ? ` (line ${error.line})` : ''}`
      : errorMessage(error);
  return {
    name,
    source_path: path.resolve(filePath),
    tests: [
      {
        name: '__suite_parse__',
        tags: [],
        status: 'errored',
        duration_ms: 0,
        assertions: [],
        error: message,
      },
    ],
  };
}

function skippedResult(test: TestCase, reason = 'Skipped'): TestCaseResult {
  const result: TestCaseResult = {
    name: test.name,
    tags: test.tags,
    status: 'skipped',
    duration_ms: 0,
    assertions: [],
    skip_reason: reason,
  };
  if (test.description !== undefined) {
    result.description = test.description;
  }
  return result;
}

function ensureBudget(deadline: number, timeoutSeconds: number, adapterName: string): void {
  if (Date.now() >= deadline) {
    throw new AdapterTimeoutError(`Timeout after ${timeoutSeconds}s`, adapterName);
  }
}

function streamAdapterEvent(
  event: Parameters<NonNullable<import('../adapters/base').AdapterExecutionOptions['on_event']>>[0],
  config: SerConfig,
): void {
  const secrets = collectSecretValues({ ...process.env, ...config.env, SER_CONFIG_API_KEY: config.api_key });
  const redact = (value: string) => (config.redact_secrets ? redactString(value, secrets) : value);
  if (event.type === 'stdout') {
    process.stdout.write(redact(event.data));
  } else if (event.type === 'stderr') {
    process.stderr.write(redact(event.data));
  } else if (event.type === 'command:start') {
    process.stdout.write(`\n$ ${redact(event.command)}\n`);
  } else if (event.type === 'command:end') {
    process.stdout.write(`[exit ${event.exit_code}, ${event.duration_ms}ms]\n`);
  } else if (event.type === 'response:delta') {
    process.stdout.write(redact(event.data));
  }
}

async function waitForDebug(workdir: string): Promise<void> {
  process.stderr.write(`Debug sandbox kept at ${workdir}. Press Enter to destroy it.`);
  await new Promise<void>((resolve) => {
    process.stdin.once('data', () => resolve());
  });
}

async function createRunId(startedDate: Date, config: SerConfig): Promise<string> {
  const base = timestampForFile(startedDate);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const suffix = attempt === 0 ? '' : `-${randomBytes(3).toString('hex')}`;
    const candidate = `${base}${suffix}`;
    const reportPath = path.join(config.report_dir, `${candidate}.json`);
    const artifactPath = path.join(config.artifacts_dir, candidate);
    if (!(await exists(reportPath)) && !(await exists(artifactPath))) {
      return candidate;
    }
  }
  return `${base}-${randomBytes(3).toString('hex')}`;
}

function installSignalHandlers(state: RunState): () => void {
  const onSignal = (signal: NodeJS.Signals) => {
    if (!state.interrupted) {
      logger.warn(`${signal} received; stopping after in-flight test cases finish`);
    }
    state.interrupted = true;
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  return () => {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  };
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface RunState {
  totalKnownCostUsd: number;
  costLimitExceeded: boolean;
  bailTriggered: boolean;
  interrupted: boolean;
}
