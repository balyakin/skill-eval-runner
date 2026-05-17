import { discoverTestSuites } from '../../core/discovery';
import { loadConfig } from '../../core/config';
import { parseTestSuite } from '../../core/parser';
import { ConfigError } from '../../core/errors';
import { buildConfigOverrides, type CommonCliOptions } from '../options';

export async function validateCommand(
  rootPath: string | undefined,
  options: CommonCliOptions,
): Promise<number> {
  const { config } = await loadConfig({
    root_path: rootPath ?? process.cwd(),
    overrides: buildConfigOverrides(options),
  });
  const files = await discoverTestSuites(rootPath ?? process.cwd(), config.discovery_patterns, {
    report_dir: config.report_dir,
    artifacts_dir: config.artifacts_dir,
  });
  let errors = 0;
  for (const file of files) {
    try {
      await parseTestSuite(file, config);
      console.log(`ok ${file}`);
    } catch (error) {
      errors += 1;
      console.error(`error ${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (files.length === 0) {
    throw new ConfigError(
      `No test suites found. root_path=${rootPath ?? process.cwd()}, discovery_patterns=${config.discovery_patterns.join(', ')}`,
    );
  }
  return errors === 0 ? 0 : 2;
}
