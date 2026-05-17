import { access, mkdir } from 'node:fs/promises';
import Dockerode from 'dockerode';
import { loadConfig } from '../../core/config';
import { buildConfigOverrides, type CommonCliOptions } from '../options';
import { dockerCleanupHint, findDockerOrphans } from '../../sandbox/docker-orphans';

export async function doctorCommand(options: CommonCliOptions): Promise<number> {
  const { config } = await loadConfig({ root_path: process.cwd(), overrides: buildConfigOverrides(options) });
  let configProblems = 0;
  let runtimeProblems = 0;
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (nodeMajor >= 20) {
    console.log(`ok node ${process.versions.node}`);
  } else {
    console.error(`error node ${process.versions.node}: Node.js >= 20 is required`);
    runtimeProblems += 1;
  }
  if (config.sandbox === 'docker') {
    try {
      await new Dockerode().ping();
      console.log('ok docker daemon');
    } catch {
      console.error('error docker daemon is not available');
      runtimeProblems += 1;
    }
  }
  try {
    const orphans = await findDockerOrphans();
    const cleanup = dockerCleanupHint(orphans);
    if (cleanup) {
      console.error(
        `warning orphaned Docker resources found (${orphans.containers.length} containers, ${orphans.images.length} images). Cleanup: ${cleanup}`,
      );
    }
  } catch {
    if (config.sandbox !== 'docker') {
      console.error('warning docker daemon is not available; skipping orphaned Docker resource check');
    }
  }
  if ((config.adapter === 'claude' || config.adapter === 'codex') && !config.api_key) {
    console.error(`error ${config.adapter} adapter API key is not configured`);
    configProblems += 1;
  } else {
    console.log(`ok adapter ${config.adapter}`);
  }
  if (config.adapter === 'openai-compat') {
    if (!config.base_url) {
      console.error('error openai-compat base_url is not configured');
      configProblems += 1;
    } else {
      try {
        const response = await fetch(config.base_url);
        console.log(`ok base_url ${config.base_url} (${response.status})`);
      } catch {
        console.error(`error base_url is not reachable: ${config.base_url}`);
        runtimeProblems += 1;
      }
    }
  }
  for (const dir of [config.report_dir, config.artifacts_dir]) {
    try {
      await mkdir(dir, { recursive: true });
      await access(dir);
      console.log(`ok writable ${dir}`);
    } catch {
      console.error(`error not writable: ${dir}`);
      runtimeProblems += 1;
    }
  }
  if (configProblems > 0) {
    return 2;
  }
  if (runtimeProblems > 0) {
    return 3;
  }
  return 0;
}
