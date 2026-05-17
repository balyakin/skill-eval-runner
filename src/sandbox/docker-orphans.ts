import Dockerode from 'dockerode';

export interface DockerOrphanSummary {
  containers: string[];
  images: string[];
}

export async function findDockerOrphans(): Promise<DockerOrphanSummary> {
  const docker = new Dockerode();
  const filters = { label: ['ser.project=skill-eval-runner'] };
  const [containers, images] = await Promise.all([
    docker.listContainers({ all: true, filters }),
    docker.listImages({ filters }),
  ]);
  return {
    containers: containers.map((container) => container.Id).filter(Boolean),
    images: images.flatMap((image) => image.RepoTags ?? []).filter((tag) => tag && !tag.includes('<none>')),
  };
}

export function dockerCleanupHint(summary: DockerOrphanSummary): string | undefined {
  const commands: string[] = [];
  if (summary.containers.length > 0) {
    commands.push(`docker rm -f ${summary.containers.map((id) => id.slice(0, 12)).join(' ')}`);
  }
  if (summary.images.length > 0) {
    commands.push(`docker rmi -f ${summary.images.join(' ')}`);
  }
  return commands.length > 0 ? commands.join(' && ') : undefined;
}
