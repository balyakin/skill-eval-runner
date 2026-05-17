import { access, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import Ajv, { type ErrorObject } from 'ajv';
import addFormats from 'ajv-formats';
import { JSONPath } from 'jsonpath-plus';
import YAML from 'yaml';
import { ParseError } from './errors';
import type {
  AdapterType,
  AssertionDefinition,
  SandboxConfig,
  SandboxType,
  SerConfig,
  SetupCommand,
  SetupFile,
  TestCase,
  TestSuite,
} from './types';

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);

const suiteSchema = {
  type: 'object',
  required: ['schema_version', 'name', 'skill', 'tests'],
  additionalProperties: false,
  properties: {
    schema_version: { type: 'string', enum: ['1.0'] },
    name: { type: 'string', minLength: 1 },
    tags: { type: 'array', items: { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]*$' }, default: [] },
    skill: { type: 'string', minLength: 1 },
    adapter: { type: 'string', enum: ['claude', 'codex', 'openai-compat', 'dry-run'] },
    sandbox: { type: 'string', enum: ['docker', 'tmpdir'] },
    sandbox_config: {
      type: 'object',
      additionalProperties: false,
      properties: {
        network: { type: 'string', enum: ['none', 'localhost', 'unrestricted'] },
        memory_limit: { type: 'string' },
        cpu_limit: { type: 'number' },
        process_limit: { type: 'integer' },
        dockerfile: { type: 'string' },
      },
    },
    timeout_seconds: { type: 'integer', minimum: 10, maximum: 600 },
    setup_files: {
      type: 'array',
      items: {
        type: 'object',
        required: ['src', 'dest'],
        additionalProperties: false,
        properties: {
          src: { type: 'string' },
          dest: { type: 'string' },
        },
      },
    },
    setup_commands: {
      type: 'array',
      items: { anyOf: [{ type: 'string' }, { $ref: '#/$defs/setupCommand' }] },
    },
    teardown_commands: {
      type: 'array',
      items: { anyOf: [{ type: 'string' }, { $ref: '#/$defs/setupCommand' }] },
    },
    env: { type: 'object', additionalProperties: { type: 'string' } },
    tests: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['name', 'prompt', 'assertions'],
        additionalProperties: false,
        properties: {
          name: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]*$' },
          description: { type: 'string' },
          tags: { type: 'array', items: { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]*$' } },
          prompt: { type: 'string' },
          setup_files: {
            type: 'array',
            items: {
              type: 'object',
              required: ['src', 'dest'],
              additionalProperties: false,
              properties: {
                src: { type: 'string' },
                dest: { type: 'string' },
              },
            },
          },
          setup_commands: {
            type: 'array',
            items: { anyOf: [{ type: 'string' }, { $ref: '#/$defs/setupCommand' }] },
          },
          teardown_commands: {
            type: 'array',
            items: { anyOf: [{ type: 'string' }, { $ref: '#/$defs/setupCommand' }] },
          },
          env: { type: 'object', additionalProperties: { type: 'string' } },
          timeout_seconds: { type: 'integer', minimum: 10, maximum: 600 },
          assertions: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              required: ['type'],
              additionalProperties: true,
              properties: {
                type: { type: 'string' },
                message: { type: 'string' },
                severity: { type: 'string', enum: ['error', 'warning'] },
              },
            },
          },
        },
      },
    },
  },
  $defs: {
    setupCommand: {
      type: 'object',
      required: ['command'],
      additionalProperties: false,
      properties: {
        command: { type: 'string' },
        timeout_seconds: { type: 'integer', minimum: 1 },
      },
    },
  },
} as const;

const validateSuite = ajv.compile(suiteSchema);

const assertionParams: Record<string, { required: string[]; optional: string[] }> = {
  file_exists: { required: ['path'], optional: [] },
  file_not_exists: { required: ['path'], optional: [] },
  file_contains: { required: ['path', 'contains'], optional: [] },
  file_matches_regex: { required: ['path', 'pattern'], optional: ['flags'] },
  file_count: { required: ['dir'], optional: ['pattern', 'expected', 'min', 'max'] },
  dir_structure: { required: ['expected'], optional: [] },
  stdout_contains: { required: ['contains'], optional: [] },
  stdout_matches_regex: { required: ['pattern'], optional: ['flags'] },
  stderr_contains: { required: ['contains'], optional: [] },
  stderr_empty: { required: [], optional: [] },
  exit_code: { required: ['expected'], optional: [] },
  json_schema: { required: ['path', 'schema'], optional: [] },
  json_path_equals: { required: ['path', 'json_path', 'expected'], optional: [] },
  command_ran: { required: ['contains'], optional: [] },
  response_contains: { required: ['contains'], optional: [] },
  response_not_contains: { required: ['contains'], optional: [] },
  token_usage_under: { required: [], optional: ['max_total', 'max_prompt', 'max_completion'] },
  file_diff: { required: ['path', 'expected_path'], optional: ['mode', 'ignore_lines_matching'] },
  duration_under: { required: ['max_ms'], optional: [] },
  custom_command: {
    required: ['command'],
    optional: [
      'expected_exit_code',
      'timeout_seconds',
      'stdout_contains',
      'stdout_not_contains',
      'stderr_contains',
      'stderr_empty',
    ],
  },
  no_exec_errors: { required: [], optional: ['allowed_exit_codes', 'ignore_commands_matching'] },
  semantic: { required: ['question', 'expected_answer'], optional: ['context_file'] },
};

export async function parseTestSuite(filePath: string, config: SerConfig): Promise<TestSuite> {
  const absolutePath = path.resolve(filePath);
  const suiteDir = path.dirname(absolutePath);
  let document: ReturnType<typeof YAML.parseDocument>;
  try {
    document = YAML.parseDocument(await readFile(absolutePath, 'utf8'), { prettyErrors: true });
  } catch (error) {
    throw new ParseError(
      `Invalid YAML: ${error instanceof Error ? error.message : String(error)}`,
      absolutePath,
    );
  }
  if (document.errors.length > 0) {
    const first = document.errors[0]!;
    throw new ParseError(`Invalid YAML: ${first.message}`, absolutePath, first.linePos?.[0]?.line);
  }
  const raw = document.toJSON();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ParseError('Test suite must be a YAML object', absolutePath);
  }
  if (!validateSuite(raw)) {
    throw new ParseError(formatAjvErrors(validateSuite.errors), absolutePath);
  }
  const input = raw as RawSuite;
  if (input.schema_version !== '1.0') {
    throw new ParseError('Unsupported schema_version. Supported versions: 1.0', absolutePath);
  }
  const suiteName = input.name.trim();
  if (!suiteName || suiteName.includes('::')) {
    throw new ParseError('Suite name must be non-empty after trim and must not contain "::"', absolutePath);
  }

  const skillPath = path.resolve(suiteDir, input.skill);
  await assertReadableFile(skillPath, absolutePath, `SKILL.md not found: ${input.skill}`);
  const skill = await parseSkillFile(skillPath);

  const suiteSetupFiles = await normalizeSetupFiles(input.setup_files ?? [], suiteDir, absolutePath);
  const suiteSetupCommands = normalizeSetupCommands(input.setup_commands ?? []);
  const suiteTeardownCommands = normalizeSetupCommands(input.teardown_commands ?? []);
  const suiteTags = input.tags ?? [];
  const suiteEnv = { ...config.env, ...(input.env ?? {}) };
  const suiteSandboxConfig = {
    ...config.sandbox_config,
    ...(await normalizeSuiteSandboxConfig(input.sandbox_config ?? {}, suiteDir, absolutePath)),
  };
  if (suiteSandboxConfig.dockerfile) {
    await assertReadableFile(
      suiteSandboxConfig.dockerfile,
      absolutePath,
      `sandbox_config.dockerfile not found: ${suiteSandboxConfig.dockerfile}`,
    );
  }
  const suiteTimeoutSeconds = input.timeout_seconds ?? config.timeout_seconds;
  const seenTests = new Set<string>();
  const tests: TestCase[] = [];

  for (const testInput of input.tests) {
    if (seenTests.has(testInput.name)) {
      throw new ParseError(`Duplicate test name in suite "${suiteName}": ${testInput.name}`, absolutePath);
    }
    seenTests.add(testInput.name);
    const testSetupFiles = await normalizeSetupFiles(testInput.setup_files ?? [], suiteDir, absolutePath);
    const assertions = await normalizeAssertions(testInput.assertions, suiteDir, absolutePath);
    const testCase: TestCase = {
      name: testInput.name,
      tags: orderedSet([...suiteTags, ...(testInput.tags ?? [])]),
      prompt: testInput.prompt,
      setup_files: [...suiteSetupFiles, ...testSetupFiles],
      setup_commands: [...suiteSetupCommands, ...normalizeSetupCommands(testInput.setup_commands ?? [])],
      teardown_commands: [
        ...suiteTeardownCommands,
        ...normalizeSetupCommands(testInput.teardown_commands ?? []),
      ],
      env: { ...suiteEnv, ...(testInput.env ?? {}) },
      assertions,
    };
    if (testInput.description !== undefined) {
      testCase.description = testInput.description;
    }
    if (testInput.timeout_seconds !== undefined) {
      testCase.timeout_seconds = testInput.timeout_seconds;
    } else {
      testCase.timeout_seconds = suiteTimeoutSeconds;
    }
    tests.push(testCase);
  }

  const suite: TestSuite = {
    schema_version: '1.0',
    name: suiteName,
    tags: suiteTags,
    skill_path: skillPath,
    skill_content: skill.raw_content,
    skill_body: skill.content,
    skill_frontmatter: skill.frontmatter,
    adapter: input.adapter ?? config.adapter,
    sandbox: input.sandbox ?? config.sandbox,
    sandbox_config: suiteSandboxConfig,
    timeout_seconds: suiteTimeoutSeconds,
    setup_files: suiteSetupFiles,
    setup_commands: suiteSetupCommands,
    teardown_commands: suiteTeardownCommands,
    env: suiteEnv,
    tests,
    source_path: absolutePath,
  };
  return suite;
}

export async function parseSkillFile(filePath: string): Promise<{
  frontmatter: Record<string, unknown> | null;
  raw_content: string;
  content: string;
}> {
  const rawContent = await readFile(filePath, 'utf8');
  if (!rawContent.startsWith('---')) {
    return { frontmatter: null, raw_content: rawContent, content: rawContent };
  }
  const lines = rawContent.split(/\r?\n/);
  if (lines[0] !== '---') {
    return { frontmatter: null, raw_content: rawContent, content: rawContent };
  }
  const endIndex = lines.findIndex((line, index) => index > 0 && line === '---');
  if (endIndex === -1) {
    return { frontmatter: null, raw_content: rawContent, content: rawContent };
  }
  const frontmatterText = lines.slice(1, endIndex).join('\n');
  const content = lines
    .slice(endIndex + 1)
    .join('\n')
    .replace(/^\n/, '');
  let parsed: unknown;
  try {
    parsed = frontmatterText.trim() === '' ? {} : YAML.parse(frontmatterText);
  } catch (error) {
    throw new ParseError(
      `Invalid Skill frontmatter: ${error instanceof Error ? error.message : String(error)}`,
      filePath,
    );
  }
  if (parsed != null && (typeof parsed !== 'object' || Array.isArray(parsed))) {
    throw new ParseError('Skill frontmatter must be a YAML object', filePath);
  }
  return {
    frontmatter: (parsed as Record<string, unknown> | null) ?? {},
    raw_content: rawContent,
    content,
  };
}

async function normalizeSetupFiles(
  files: RawSetupFile[],
  suiteDir: string,
  sourcePath: string,
): Promise<SetupFile[]> {
  const result: SetupFile[] = [];
  for (const file of files) {
    const src = path.resolve(suiteDir, file.src);
    await assertReadableFile(src, sourcePath, `setup_files.src not found: ${file.src}`);
    result.push({ src, dest: file.dest });
  }
  return result;
}

async function normalizeSuiteSandboxConfig(
  config: Partial<SandboxConfig>,
  suiteDir: string,
  sourcePath: string,
): Promise<Partial<SandboxConfig>> {
  const normalized: Partial<SandboxConfig> = { ...config };
  if (typeof config.dockerfile === 'string') {
    const dockerfile = path.isAbsolute(config.dockerfile)
      ? config.dockerfile
      : path.resolve(suiteDir, config.dockerfile);
    await assertReadableFile(
      dockerfile,
      sourcePath,
      `sandbox_config.dockerfile not found: ${config.dockerfile}`,
    );
    normalized.dockerfile = dockerfile;
  }
  return normalized;
}

function normalizeSetupCommands(commands: RawSetupCommand[] = []): SetupCommand[] {
  return commands.map((command) => {
    if (typeof command === 'string') {
      return { command };
    }
    return command.timeout_seconds === undefined
      ? { command: command.command }
      : { command: command.command, timeout_seconds: command.timeout_seconds };
  });
}

async function normalizeAssertions(
  assertions: AssertionDefinition[],
  suiteDir: string,
  sourcePath: string,
): Promise<AssertionDefinition[]> {
  const result: AssertionDefinition[] = [];
  for (const assertion of assertions) {
    validateAssertion(assertion, sourcePath);
    const normalized: AssertionDefinition = { ...assertion };
    if (normalized.type === 'file_diff') {
      const expectedPath = normalized.expected_path;
      if (typeof expectedPath !== 'string') {
        throw new ParseError('file_diff.expected_path must be a string', sourcePath);
      }
      const resolved = path.resolve(suiteDir, expectedPath);
      await assertReadableFile(resolved, sourcePath, `file_diff.expected_path not found: ${expectedPath}`);
      normalized.expected_path = resolved;
      if (normalized.mode === undefined) {
        normalized.mode = 'exact';
      }
    }
    if (normalized.type === 'file_count' && normalized.pattern === undefined) {
      normalized.pattern = '**/*';
    }
    if (normalized.type === 'custom_command' && normalized.expected_exit_code === undefined) {
      normalized.expected_exit_code = 0;
    }
    if (normalized.type === 'no_exec_errors' && normalized.allowed_exit_codes === undefined) {
      normalized.allowed_exit_codes = [0];
    }
    if (normalized.type === 'semantic' && typeof normalized.expected_answer === 'string') {
      normalized.expected_answer = normalized.expected_answer.toLowerCase();
    }
    result.push(normalized);
  }
  return result;
}

function validateAssertion(assertion: AssertionDefinition, sourcePath: string): void {
  const spec = assertionParams[assertion.type];
  if (!spec) {
    throw new ParseError(`Unknown assertion type: ${assertion.type}`, sourcePath);
  }
  const allowed = new Set(['type', 'message', 'severity', ...spec.required, ...spec.optional]);
  for (const key of Object.keys(assertion)) {
    if (!allowed.has(key)) {
      throw new ParseError(`Unknown parameter for assertion ${assertion.type}: ${key}`, sourcePath);
    }
  }
  for (const key of spec.required) {
    if (assertion[key] === undefined) {
      throw new ParseError(`Missing required parameter for assertion ${assertion.type}: ${key}`, sourcePath);
    }
  }
  const severity = assertion.severity ?? 'error';
  if (!['error', 'warning'].includes(severity)) {
    throw new ParseError(`Invalid severity for assertion ${assertion.type}: ${String(severity)}`, sourcePath);
  }
  validateAssertionTypes(assertion, sourcePath);
}

function validateAssertionTypes(assertion: AssertionDefinition, sourcePath: string): void {
  const type = assertion.type;
  const stringFields: Record<string, string[]> = {
    file_exists: ['path'],
    file_not_exists: ['path'],
    file_contains: ['path', 'contains'],
    file_matches_regex: ['path', 'pattern'],
    file_count: ['dir'],
    stdout_contains: ['contains'],
    stdout_matches_regex: ['pattern'],
    stderr_contains: ['contains'],
    exit_code: [],
    json_schema: ['path'],
    json_path_equals: ['path', 'json_path'],
    command_ran: ['contains'],
    response_contains: ['contains'],
    response_not_contains: ['contains'],
    file_diff: ['path', 'expected_path'],
    custom_command: ['command'],
    semantic: ['question', 'expected_answer'],
  };
  for (const field of stringFields[type] ?? []) {
    if (typeof assertion[field] !== 'string') {
      throw new ParseError(`${type}.${field} must be a string`, sourcePath);
    }
  }
  if (assertion.flags !== undefined && typeof assertion.flags !== 'string') {
    throw new ParseError(`${type}.flags must be a string`, sourcePath);
  }
  if (assertion.pattern !== undefined && typeof assertion.pattern !== 'string') {
    throw new ParseError(`${type}.pattern must be a string`, sourcePath);
  }
  if (
    typeof assertion.pattern === 'string' &&
    (type === 'file_matches_regex' || type === 'stdout_matches_regex')
  ) {
    validateRegex(assertion.pattern, typeof assertion.flags === 'string' ? assertion.flags : '', sourcePath);
  } else if (assertion.flags !== undefined) {
    throw new ParseError(`${type}.flags requires a pattern field`, sourcePath);
  }
  if (type === 'exit_code' && !Number.isInteger(assertion.expected)) {
    throw new ParseError('exit_code.expected must be an integer', sourcePath);
  }
  if (type === 'dir_structure') {
    if (!Array.isArray(assertion.expected) || assertion.expected.some((item) => typeof item !== 'string')) {
      throw new ParseError('dir_structure.expected must be an array of strings', sourcePath);
    }
  }
  if (type === 'file_count') {
    const hasExpected = assertion.expected !== undefined;
    const hasMinMax = assertion.min !== undefined || assertion.max !== undefined;
    if (!hasExpected && !hasMinMax) {
      throw new ParseError('file_count must define expected or min/max', sourcePath);
    }
    if (hasExpected && hasMinMax) {
      throw new ParseError('file_count.expected cannot be combined with min or max', sourcePath);
    }
    for (const field of ['expected', 'min', 'max']) {
      if (assertion[field] !== undefined && !Number.isInteger(assertion[field])) {
        throw new ParseError(`file_count.${field} must be an integer`, sourcePath);
      }
    }
    if (
      typeof assertion.min === 'number' &&
      typeof assertion.max === 'number' &&
      assertion.min > assertion.max
    ) {
      throw new ParseError('file_count.min must be <= max', sourcePath);
    }
  }
  if (type === 'json_schema' && (typeof assertion.schema !== 'object' || assertion.schema === null)) {
    throw new ParseError('json_schema.schema must be an object', sourcePath);
  }
  if (type === 'json_path_equals') {
    validateJsonPath(String(assertion.json_path), sourcePath);
  }
  if (type === 'token_usage_under') {
    if (
      assertion.max_total === undefined &&
      assertion.max_prompt === undefined &&
      assertion.max_completion === undefined
    ) {
      throw new ParseError('token_usage_under must define at least one limit', sourcePath);
    }
    for (const field of ['max_total', 'max_prompt', 'max_completion']) {
      if (assertion[field] !== undefined && !Number.isInteger(assertion[field])) {
        throw new ParseError(`token_usage_under.${field} must be an integer`, sourcePath);
      }
    }
  }
  if (type === 'duration_under' && !Number.isInteger(assertion.max_ms)) {
    throw new ParseError('duration_under.max_ms must be an integer', sourcePath);
  }
  if (type === 'file_diff') {
    if (assertion.mode !== undefined && assertion.mode !== 'exact' && assertion.mode !== 'contains') {
      throw new ParseError('file_diff.mode must be exact or contains', sourcePath);
    }
    if (
      assertion.ignore_lines_matching !== undefined &&
      typeof assertion.ignore_lines_matching !== 'string'
    ) {
      throw new ParseError('file_diff.ignore_lines_matching must be a string', sourcePath);
    }
    if (typeof assertion.ignore_lines_matching === 'string') {
      validateRegex(assertion.ignore_lines_matching, '', sourcePath);
    }
  }
  if (type === 'custom_command') {
    if (assertion.expected_exit_code !== undefined && !Number.isInteger(assertion.expected_exit_code)) {
      throw new ParseError('custom_command.expected_exit_code must be an integer', sourcePath);
    }
    if (assertion.timeout_seconds !== undefined && !Number.isInteger(assertion.timeout_seconds)) {
      throw new ParseError('custom_command.timeout_seconds must be an integer', sourcePath);
    }
    if (typeof assertion.timeout_seconds === 'number' && assertion.timeout_seconds < 1) {
      throw new ParseError('custom_command.timeout_seconds must be >= 1', sourcePath);
    }
    for (const field of ['stdout_contains', 'stdout_not_contains', 'stderr_contains']) {
      if (assertion[field] !== undefined && typeof assertion[field] !== 'string') {
        throw new ParseError(`custom_command.${field} must be a string`, sourcePath);
      }
    }
    if (assertion.stderr_empty !== undefined && typeof assertion.stderr_empty !== 'boolean') {
      throw new ParseError('custom_command.stderr_empty must be a boolean', sourcePath);
    }
  }
  if (type === 'no_exec_errors') {
    if (
      assertion.allowed_exit_codes !== undefined &&
      (!Array.isArray(assertion.allowed_exit_codes) ||
        assertion.allowed_exit_codes.some((item) => !Number.isInteger(item)))
    ) {
      throw new ParseError('no_exec_errors.allowed_exit_codes must be an array of integers', sourcePath);
    }
    if (
      assertion.ignore_commands_matching !== undefined &&
      typeof assertion.ignore_commands_matching !== 'string'
    ) {
      throw new ParseError('no_exec_errors.ignore_commands_matching must be a string', sourcePath);
    }
    if (typeof assertion.ignore_commands_matching === 'string') {
      validateRegex(assertion.ignore_commands_matching, '', sourcePath);
    }
  }
  if (type === 'semantic') {
    const answer = String(assertion.expected_answer).toLowerCase();
    if (answer !== 'yes' && answer !== 'no') {
      throw new ParseError('semantic.expected_answer must be yes or no', sourcePath);
    }
    if (assertion.context_file !== undefined && typeof assertion.context_file !== 'string') {
      throw new ParseError('semantic.context_file must be a string', sourcePath);
    }
  }
}

async function assertReadableFile(filePath: string, suitePath: string, message: string): Promise<void> {
  try {
    const info = await stat(filePath);
    if (!info.isFile()) {
      throw new ParseError(`${message} (not a file)`, suitePath);
    }
    await access(filePath);
  } catch (error) {
    if (error instanceof ParseError) {
      throw error;
    }
    throw new ParseError(message, suitePath);
  }
}

function formatAjvErrors(errors: ErrorObject[] | null | undefined): string {
  if (!errors || errors.length === 0) {
    return 'Invalid test suite';
  }
  return errors
    .map((error) => {
      const location = error.instancePath || '/';
      return `${location} ${error.message ?? 'is invalid'}`;
    })
    .join('; ');
}

function validateRegex(pattern: string, flags: string, sourcePath: string): void {
  try {
    new RegExp(pattern, flags);
  } catch (error) {
    throw new ParseError(
      `Invalid regex /${pattern}/${flags}: ${error instanceof Error ? error.message : String(error)}`,
      sourcePath,
    );
  }
}

function validateJsonPath(jsonPath: string, sourcePath: string): void {
  try {
    JSONPath({ path: jsonPath, json: {}, wrap: true });
  } catch (error) {
    throw new ParseError(
      `Invalid JSONPath ${jsonPath}: ${error instanceof Error ? error.message : String(error)}`,
      sourcePath,
    );
  }
}

function orderedSet(values: string[]): string[] {
  return [...new Set(values)];
}

interface RawSuite {
  schema_version: string;
  name: string;
  tags?: string[];
  skill: string;
  adapter?: AdapterType;
  sandbox?: SandboxType;
  sandbox_config?: Partial<SandboxConfig>;
  timeout_seconds?: number;
  setup_files?: RawSetupFile[];
  setup_commands?: RawSetupCommand[];
  teardown_commands?: RawSetupCommand[];
  env?: Record<string, string>;
  tests: RawTestCase[];
}

interface RawSetupFile {
  src: string;
  dest: string;
}

type RawSetupCommand = string | { command: string; timeout_seconds?: number };

interface RawTestCase {
  name: string;
  description?: string;
  tags?: string[];
  prompt: string;
  setup_files?: RawSetupFile[];
  setup_commands?: RawSetupCommand[];
  teardown_commands?: RawSetupCommand[];
  env?: Record<string, string>;
  timeout_seconds?: number;
  assertions: AssertionDefinition[];
}
