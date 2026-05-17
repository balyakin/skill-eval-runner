export class Timer {
  private readonly started = process.hrtime.bigint();

  elapsedMs(): number {
    return Number((process.hrtime.bigint() - this.started) / 1_000_000n);
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function timestampForFile(date = new Date()): string {
  return date
    .toISOString()
    .replace(/:/g, '-')
    .replace(/\.\d{3}Z$/, 'Z');
}
