import { stat } from 'node:fs/promises';
import path from 'node:path';
import { glob } from 'glob';
import { ConfigError } from './errors';
import { DEFAULT_DISCOVERY_PATTERNS } from './config';

export interface DiscoveryOptions {
  report_dir?: string;
  artifacts_dir?: string;
}

export async function discoverTestSuites(
  rootPath: string,
  patterns: string[] = DEFAULT_DISCOVERY_PATTERNS,
  options: DiscoveryOptions = {},
): Promise<string[]> {
  const absoluteRoot = path.resolve(rootPath);
  let info;
  try {
    info = await stat(absoluteRoot);
  } catch {
    throw new ConfigError(`Discovery root does not exist: ${absoluteRoot}`);
  }

  if (info.isFile()) {
    if (isSkillTestFile(absoluteRoot)) {
      return [absoluteRoot];
    }
    throw new ConfigError(`Path is not a .skill-test.yml/.yaml file: ${absoluteRoot}`);
  }
  if (!info.isDirectory()) {
    throw new ConfigError(`Discovery root is not a file or directory: ${absoluteRoot}`);
  }

  const ignore = buildIgnorePatterns(absoluteRoot, options);
  const matches = await glob(patterns, {
    cwd: absoluteRoot,
    absolute: true,
    nodir: true,
    ignore,
    dot: true,
  });
  return [...new Set(matches.map((file) => path.resolve(file)).filter(isSkillTestFile))].sort((a, b) =>
    a.localeCompare(b),
  );
}

export function isSkillTestFile(filePath: string): boolean {
  return filePath.endsWith('.skill-test.yml') || filePath.endsWith('.skill-test.yaml');
}

function buildIgnorePatterns(root: string, options: DiscoveryOptions): string[] {
  const ignore = [
    '**/node_modules/**',
    '**/.git/**',
    '**/.skilleval-reports/**',
    '**/.skilleval-artifacts/**',
  ];
  for (const dir of [options.report_dir, options.artifacts_dir]) {
    if (!dir) {
      continue;
    }
    const relative = path.relative(root, path.resolve(dir));
    if (!relative.startsWith('..') && !path.isAbsolute(relative)) {
      ignore.push(`${relative.replace(/\\/g, '/')}/**`);
    }
  }
  return ignore;
}
