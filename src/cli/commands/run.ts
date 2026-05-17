import { executeRun } from '../../core/runner';
import { loadConfig } from '../../core/config';
import { generateReports } from '../../reports/generator';
import type { RunResult, RunOptions } from '../../core/types';
import { buildConfigOverrides, type CommonCliOptions } from '../options';

export interface RunCliOptions extends CommonCliOptions {
  filter?: string;
  tags?: string;
  verbose?: boolean;
  stream?: boolean;
  bail?: boolean;
  debug?: boolean;
  color?: boolean;
}

export async function runCommand(rootPath: string | undefined, options: RunCliOptions): Promise<number> {
  const overrides = buildConfigOverrides(options);
  const { config } = await loadConfig({ root_path: rootPath ?? process.cwd(), overrides });
  const noColor = options.color === false || process.env.SER_NO_COLOR !== undefined;
  const runOptions: RunOptions = {
    root_path: rootPath ?? process.cwd(),
    bail: Boolean(options.bail),
    verbose: Boolean(options.verbose),
    stream: Boolean(options.stream),
    save_artifacts: Boolean(options.saveArtifacts),
    debug: Boolean(options.debug),
    no_color: noColor,
    adapter_override: options.adapter !== undefined || Boolean(options.dryRun),
    sandbox_override: options.sandbox !== undefined,
    timeout_override: options.timeout !== undefined,
  };
  if (options.filter !== undefined) {
    runOptions.filter = options.filter;
  }
  if (options.tags !== undefined) {
    runOptions.tags = options.tags;
  }
  const result = await executeRun(config, runOptions);
  await generateReports(result, config, {
    verbose: Boolean(options.verbose),
    no_color: noColor,
  });
  return exitCodeForRun(result);
}

export function exitCodeForRun(result: RunResult): number {
  const hasParseError = result.suites.some((suite) =>
    suite.tests.some((test) => test.name === '__suite_parse__' && test.status === 'errored'),
  );
  if (hasParseError) {
    return 2;
  }
  const hasRuntimeGuardrail = result.suites.some((suite) =>
    suite.tests.some(
      (test) =>
        test.skip_reason === 'Max cost limit exceeded' || test.skip_reason === 'Interrupted by signal',
    ),
  );
  const maxCost = result.config.max_cost_usd;
  const exceededMaxCost =
    typeof maxCost === 'number' &&
    result.summary.total_cost_usd !== undefined &&
    result.summary.total_cost_usd > maxCost;
  if (result.interrupted || hasRuntimeGuardrail || exceededMaxCost) {
    return 3;
  }
  if (result.summary.errored > 0) {
    return 3;
  }
  if (result.summary.failed > 0) {
    return 1;
  }
  return 0;
}
