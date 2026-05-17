import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../src/core/config';
import { ParseError } from '../../src/core/errors';
import { parseSkillFile, parseTestSuite } from '../../src/core/parser';

describe('parser', () => {
  it('parses a valid suite and resolves relative paths', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ser-parser-'));
    await writeFile(path.join(dir, 'SKILL.md'), '---\nname: test\n---\n# Body\n');
    await writeFile(path.join(dir, 'fixture.txt'), 'hello');
    const suitePath = path.join(dir, 'skill.skill-test.yml');
    await writeFile(
      suitePath,
      `schema_version: "1.0"
name: parser-suite
tags: [suite]
skill: ./SKILL.md
setup_files:
  - src: ./fixture.txt
    dest: /workspace/fixture.txt
tests:
  - name: case-one
    tags: [case]
    prompt: "Use {{WORKSPACE}}"
    assertions:
      - type: file_diff
        path: fixture.txt
        expected_path: ./fixture.txt
`,
    );

    const suite = await parseTestSuite(suitePath, DEFAULT_CONFIG);
    expect(suite.skill_frontmatter).toEqual({ name: 'test' });
    expect(suite.skill_body).toBe('# Body\n');
    expect(suite.tests[0]?.tags).toEqual(['suite', 'case']);
    expect(suite.tests[0]?.setup_files[0]?.src).toBe(path.join(dir, 'fixture.txt'));
    expect(suite.tests[0]?.assertions[0]?.expected_path).toBe(path.join(dir, 'fixture.txt'));
  });

  it('rejects unknown top-level fields', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ser-parser-'));
    await writeFile(path.join(dir, 'SKILL.md'), '# Skill\n');
    const suitePath = path.join(dir, 'skill.skill-test.yml');
    await writeFile(
      suitePath,
      `schema_version: "1.0"
name: parser-suite
skill: ./SKILL.md
unknown: true
tests:
  - name: case-one
    prompt: "x"
    assertions:
      - type: exit_code
        expected: 0
`,
    );
    await expect(parseTestSuite(suitePath, DEFAULT_CONFIG)).rejects.toBeInstanceOf(ParseError);
  });

  it('parses skill files without frontmatter', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ser-parser-'));
    const skillPath = path.join(dir, 'SKILL.md');
    await writeFile(skillPath, '# Plain\n');
    await expect(parseSkillFile(skillPath)).resolves.toEqual({
      frontmatter: null,
      raw_content: '# Plain\n',
      content: '# Plain\n',
    });
  });

  it('applies config defaults while preserving suite and test overrides', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ser-parser-'));
    await writeFile(path.join(dir, 'SKILL.md'), '# Skill\n');
    const suitePath = path.join(dir, 'skill.skill-test.yml');
    await writeFile(
      suitePath,
      `schema_version: "1.0"
name: parser-suite
skill: ./SKILL.md
sandbox_config:
  network: localhost
env:
  FROM_SUITE: suite
tests:
  - name: case-one
    prompt: "x"
    timeout_seconds: 30
    env:
      FROM_TEST: test
    assertions:
      - type: exit_code
        expected: 0
`,
    );
    const suite = await parseTestSuite(suitePath, {
      ...DEFAULT_CONFIG,
      adapter: 'dry-run',
      sandbox: 'docker',
      timeout_seconds: 90,
      env: { FROM_CONFIG: 'config', FROM_SUITE: 'config' },
    });
    expect(suite.adapter).toBe('dry-run');
    expect(suite.sandbox).toBe('docker');
    expect(suite.timeout_seconds).toBe(90);
    expect(suite.sandbox_config).toMatchObject({ network: 'localhost', memory_limit: '1g' });
    expect(suite.tests[0]?.timeout_seconds).toBe(30);
    expect(suite.tests[0]?.env).toEqual({
      FROM_CONFIG: 'config',
      FROM_SUITE: 'suite',
      FROM_TEST: 'test',
    });
  });
});
