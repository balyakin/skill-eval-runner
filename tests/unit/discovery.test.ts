import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { discoverTestSuites } from '../../src/core/discovery';

describe('discovery', () => {
  it('finds yml and yaml suites recursively and ignores node_modules', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ser-discovery-'));
    await mkdir(path.join(dir, 'a'), { recursive: true });
    await mkdir(path.join(dir, 'node_modules/pkg'), { recursive: true });
    await writeFile(path.join(dir, 'a/one.skill-test.yml'), '');
    await writeFile(path.join(dir, 'two.skill-test.yaml'), '');
    await writeFile(path.join(dir, 'node_modules/pkg/ignored.skill-test.yml'), '');

    const files = await discoverTestSuites(dir, ['**/*.skill-test.yml', '**/*.skill-test.yaml']);
    expect(files.map((file) => path.relative(dir, file).replace(/\\/g, '/'))).toEqual([
      'a/one.skill-test.yml',
      'two.skill-test.yaml',
    ]);
  });

  it('ignores default report and artifact directories even without explicit options', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ser-discovery-'));
    await mkdir(path.join(dir, '.skilleval-reports'), { recursive: true });
    await mkdir(path.join(dir, '.skilleval-artifacts'), { recursive: true });
    await writeFile(path.join(dir, 'real.skill-test.yml'), '');
    await writeFile(path.join(dir, '.skilleval-reports/ignored.skill-test.yml'), '');
    await writeFile(path.join(dir, '.skilleval-artifacts/ignored.skill-test.yml'), '');

    const files = await discoverTestSuites(dir, ['**/*.skill-test.yml']);
    expect(files.map((file) => path.relative(dir, file).replace(/\\/g, '/'))).toEqual([
      'real.skill-test.yml',
    ]);
  });
});
