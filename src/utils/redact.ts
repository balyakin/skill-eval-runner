const KEY_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{12,}\b/g,
  /\bsk-ant-[A-Za-z0-9_-]{12,}\b/g,
  /\bghp_[A-Za-z0-9_]{12,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{12,}\b/g,
];

const KV_SECRET_PATTERN = /\b(password|token|api_key|secret)=([^\s"'&]+)/gi;

export function maskSecret(value: string): string {
  if (value.length <= 8) {
    return '***';
  }
  return `${value.slice(0, 4)}...${value.slice(-4)}`;
}

export function collectSecretValues(env: Record<string, string | undefined> = process.env): string[] {
  return Object.entries(env)
    .filter(([key, value]) => value && /(KEY|TOKEN|SECRET|PASSWORD)/i.test(key))
    .map(([, value]) => value as string)
    .filter((value) => value.length > 0);
}

export function redactString(input: string, extraSecrets: string[] = []): string {
  let output = input;
  for (const pattern of KEY_PATTERNS) {
    output = output.replace(pattern, (match) => maskSecret(match));
  }
  output = output.replace(
    KV_SECRET_PATTERN,
    (_match, key: string, value: string) => `${key}=${maskSecret(value)}`,
  );
  for (const secret of extraSecrets) {
    if (secret.length === 0) {
      continue;
    }
    output = output.split(secret).join(maskSecret(secret));
  }
  return output;
}

export function redactValue<T>(value: T, extraSecrets: string[] = []): T {
  if (typeof value === 'string') {
    return redactString(value, extraSecrets) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, extraSecrets)) as T;
  }
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (/(KEY|TOKEN|SECRET|PASSWORD|api_key)/i.test(key) && typeof item === 'string') {
        result[key] = maskSecret(item);
      } else {
        result[key] = redactValue(item, extraSecrets);
      }
    }
    return result as T;
  }
  return value;
}
