export class ParseError extends Error {
  constructor(
    message: string,
    public file_path: string,
    public line?: number,
  ) {
    super(message);
    this.name = 'ParseError';
  }
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export class AdapterError extends Error {
  constructor(
    message: string,
    public adapter: string,
    public status_code?: number,
    public code?: string,
  ) {
    super(message);
    this.name = 'AdapterError';
  }
}

export class AdapterTimeoutError extends AdapterError {
  constructor(message: string, adapter: string) {
    super(message, adapter, undefined, 'timeout');
    this.name = 'AdapterTimeoutError';
  }
}

export class SandboxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SandboxError';
  }
}

export class SandboxSecurityError extends SandboxError {
  constructor(message: string) {
    super(message);
    this.name = 'SandboxSecurityError';
  }
}

export class CostLimitExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CostLimitExceededError';
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}
