import { discoverTestSuites } from '../../core/discovery';
import { ParseError, errorMessage } from '../../core/errors';
import { loadConfig } from '../../core/config';
import { parseTestSuite } from '../../core/parser';
import { matchesFilter, matchesTags, validateRunFilters } from '../../core/runner';
import { buildConfigOverrides, type CommonCliOptions } from '../options';

export interface ListCliOptions extends CommonCliOptions {
  filter?: string;
  tags?: string;
  json?: boolean;
}

export async function listCommand(rootPath: string | undefined, options: ListCliOptions): Promise<number> {
  const { config } = await loadConfig({
    root_path: rootPath ?? process.cwd(),
    overrides: buildConfigOverrides(options),
  });
  validateRunFilters(options);
  const files = await discoverTestSuites(rootPath ?? process.cwd(), config.discovery_patterns, {
    report_dir: config.report_dir,
    artifacts_dir: config.artifacts_dir,
  });
  const output: Array<
    | {
        name: string;
        source_path: string;
        tests: Array<{ name: string; description?: string; tags: string[] }>;
      }
    | { name: string; source_path: string; error: string; tests: [] }
  > = [];
  let parseErrors = 0;
  for (const file of files) {
    let suite;
    try {
      suite = await parseTestSuite(file, config);
    } catch (error) {
      parseErrors += 1;
      const location =
        error instanceof ParseError && error.line !== undefined ? `${file}:${error.line}` : file;
      console.error(`error ${location}: ${errorMessage(error)}`);
      output.push({
        name: file.split(/[\\/]/).pop() ?? file,
        source_path: file,
        error: errorMessage(error),
        tests: [],
      });
      continue;
    }
    const tests = suite.tests.filter(
      (test) => matchesFilter(suite.name, test.name, options.filter) && matchesTags(test.tags, options.tags),
    );
    if (tests.length > 0) {
      output.push({
        name: suite.name,
        source_path: suite.source_path,
        tests: tests.map((test) => ({
          name: test.name,
          ...(test.description === undefined ? {} : { description: test.description }),
          tags: test.tags,
        })),
      });
    }
  }
  if (options.json) {
    console.log(JSON.stringify(output, null, 2));
  } else {
    for (const suite of output) {
      console.log(`${suite.name} (${suite.source_path})`);
      for (const test of suite.tests) {
        console.log(`  ${test.name}${test.tags.length ? ` [${test.tags.join(',')}]` : ''}`);
      }
    }
  }
  return parseErrors === 0 ? 0 : 2;
}
