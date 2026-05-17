import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { ConfigError } from '../../core/errors';
import type { AdapterType } from '../../core/types';

export interface InitCliOptions {
  skill?: string;
  name?: string;
  adapter?: string;
  force?: boolean;
  yes?: boolean;
}

export async function initCommand(
  targetPath: string | undefined,
  options: InitCliOptions = {},
): Promise<number> {
  const dir = path.resolve(targetPath ?? process.cwd());
  await mkdir(dir, { recursive: true });
  const answers = await resolveInitAnswers(dir, options);
  const suiteName = validateSuiteName(answers.suiteName);
  const skillPath = answers.skillPath;
  const adapter = answers.adapter;
  const suiteFile = path.join(dir, 'example.skill-test.yml');
  const configFile = path.join(dir, '.skilleval.yml');
  if (!options.force && (await exists(suiteFile))) {
    throw new ConfigError(`${suiteFile} already exists. Use --force to overwrite it.`);
  }
  await writeFile(
    suiteFile,
    `schema_version: "1.0"
name: ${suiteName}
tags: [example]
skill: ${skillPath}
adapter: ${adapter}
tests:
  - name: dry-run-smoke
    tags: [smoke]
    prompt: "Use the skill in {{WORKSPACE}} and explain what you would do."
    assertions:
      - type: exit_code
        expected: 0
      - type: stderr_empty
      - type: response_contains
        contains: "[DRY RUN]"
        severity: warning
`,
    'utf8',
  );
  if (!(await exists(configFile))) {
    await writeFile(
      configFile,
      `adapter: ${adapter}
sandbox: tmpdir
timeout_seconds: 120
concurrency: 1
report_formats:
  - console
  - json
  - junit
report_dir: .skilleval-reports
save_artifacts: false
artifacts_dir: .skilleval-artifacts
redact_secrets: true
sandbox_config:
  network: none
  memory_limit: "1g"
  cpu_limit: 1.0
  process_limit: 128
judge_model: claude-haiku-4-5-20251001
`,
      'utf8',
    );
  }
  console.log(`Created ${suiteFile}`);
  return 0;
}

async function resolveInitAnswers(
  dir: string,
  options: InitCliOptions,
): Promise<{ skillPath: string; suiteName: string; adapter: AdapterType }> {
  const defaults = {
    skillPath: './SKILL.md',
    suiteName: path.basename(dir) || 'example-skill',
    adapter: 'claude' as AdapterType,
  };
  if (options.yes) {
    return {
      skillPath: options.skill ?? defaults.skillPath,
      suiteName: options.name ?? defaults.suiteName,
      adapter: parseAdapter(options.adapter ?? defaults.adapter),
    };
  }
  if (!process.stdin.isTTY) {
    if (options.skill && options.name && options.adapter) {
      return {
        skillPath: options.skill,
        suiteName: options.name,
        adapter: parseAdapter(options.adapter),
      };
    }
    throw new ConfigError(
      'ser init requires --yes or --skill, --name and --adapter when stdin is non-interactive',
    );
  }
  const rl = createInterface({ input, output });
  try {
    const skillAnswer =
      options.skill ?? (await rl.question(`Path to SKILL.md [${defaults.skillPath}]: `)).trim();
    const nameAnswer = options.name ?? (await rl.question(`Suite name [${defaults.suiteName}]: `)).trim();
    const adapterAnswer =
      options.adapter ?? (await rl.question(`Preferred adapter [${defaults.adapter}]: `)).trim();
    const skillPath = skillAnswer || defaults.skillPath;
    const suiteName = nameAnswer || defaults.suiteName;
    const adapter = adapterAnswer || defaults.adapter;
    return { skillPath, suiteName, adapter: parseAdapter(adapter) };
  } finally {
    rl.close();
  }
}

function parseAdapter(value: string): AdapterType {
  if (value === 'claude' || value === 'codex' || value === 'openai-compat' || value === 'dry-run') {
    return value;
  }
  throw new ConfigError('--adapter must be one of: claude, codex, openai-compat, dry-run');
}

function validateSuiteName(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes('::')) {
    throw new ConfigError('Suite name must be non-empty after trim and must not contain "::"');
  }
  return trimmed;
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}
