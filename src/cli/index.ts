import { Command } from 'commander';
import { ConfigError, ParseError, SandboxError } from '../core/errors';
import { collectOption } from './options';
import { runCommand } from './commands/run';
import { initCommand } from './commands/init';
import { validateCommand } from './commands/validate';
import { reportCommand } from './commands/report';
import { listCommand } from './commands/list';
import { doctorCommand } from './commands/doctor';
import { completionCommand } from './commands/completion';

export async function main(argv: string[]): Promise<number> {
  const program = new Command();
  program.name('ser').description('Skill Eval Runner').version('0.1.0');

  program
    .command('run')
    .argument('[path]', 'Path to a directory or .skill-test.yml/.yaml file')
    .option('--adapter <type>', 'Adapter: claude | codex | openai-compat | dry-run')
    .option('--sandbox <type>', 'Sandbox: docker | tmpdir')
    .option('--filter <pattern>', 'Filter tests by suite::test glob')
    .option('--tags <expr>', 'Filter by tags, e.g. critical,not:slow')
    .option('--timeout <seconds>', 'Global timeout in seconds')
    .option(
      '--report <format>',
      'Report format: console | json | html | junit | markdown | github-actions | all',
      collectOption,
    )
    .option('--report-dir <path>', 'Report output directory')
    .option('--concurrency <n>', 'Number of test cases to run concurrently')
    .option('--model <name>', 'Model name for adapter')
    .option('--max-cost <usd>', 'Maximum estimated run cost in USD')
    .option('--api-key <key>', 'Provider API key')
    .option('--base-url <url>', 'OpenAI-compatible base URL')
    .option('--verbose', 'Verbose output')
    .option('--stream', 'Stream adapter events')
    .option('--dry-run', 'Alias for --adapter dry-run')
    .option('--bail', 'Stop planning tests after first failure')
    .option('--save-artifacts', 'Save failed/errored sandbox artifacts')
    .option('--artifacts-dir <path>', 'Artifacts directory')
    .option('--debug', 'Keep failed sandbox until Enter')
    .option('--no-color', 'Disable colored output')
    .action(async (rootPath, options) => runWithHandling(() => runCommand(rootPath, options)));

  program
    .command('init')
    .argument('[path]', 'Target directory')
    .option('--skill <path>', 'Path to SKILL.md relative to target path')
    .option('--name <name>', 'Suite name')
    .option('--adapter <type>', 'Preferred adapter')
    .option('--force', 'Overwrite example.skill-test.yml if it exists')
    .option('--yes', 'Use defaults without prompts')
    .action(async (targetPath, options) => runWithHandling(() => initCommand(targetPath, options)));

  program
    .command('validate')
    .argument('[path]', 'Path to directory or suite file')
    .option('--adapter <type>', 'Adapter override')
    .option('--sandbox <type>', 'Sandbox override')
    .action(async (rootPath, options) => runWithHandling(() => validateCommand(rootPath, options)));

  program
    .command('report')
    .argument('<json-file>', 'JSON report file')
    .option('--format <format>', 'html | junit | markdown', 'html')
    .action(async (jsonFile, options) => runWithHandling(() => reportCommand(jsonFile, options)));

  program
    .command('list')
    .argument('[path]', 'Path to directory or suite file')
    .option('--filter <pattern>', 'Filter tests by suite::test glob')
    .option('--tags <expr>', 'Filter by tags')
    .option('--json', 'Print JSON')
    .action(async (rootPath, options) => runWithHandling(() => listCommand(rootPath, options)));

  program
    .command('doctor')
    .option('--adapter <type>', 'Adapter override')
    .option('--sandbox <type>', 'Sandbox override')
    .option('--base-url <url>', 'OpenAI-compatible base URL')
    .action(async (options) => runWithHandling(() => doctorCommand(options)));

  program
    .command('completion')
    .argument('<shell>', 'Shell: bash | zsh | fish')
    .action(async (shell) => runWithHandling(() => completionCommand(shell)));

  if (argv.length <= 2) {
    program.help();
  }
  await program.parseAsync(argv);
  return Number(process.exitCode ?? 0);
}

async function runWithHandling(action: () => Promise<number>): Promise<void> {
  try {
    process.exitCode = await action();
  } catch (error) {
    if (error instanceof ConfigError || error instanceof ParseError) {
      console.error(error.message);
      process.exitCode = 2;
    } else if (error instanceof SandboxError) {
      console.error(error.message);
      process.exitCode = 3;
    } else {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 3;
    }
  }
}
