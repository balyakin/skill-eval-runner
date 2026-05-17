import chalk from 'chalk';
import { collectSecretValues, redactString } from './redact';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const levelPriority: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export class Logger {
  private extraSecrets: string[] = [];

  constructor(
    private level: LogLevel = (process.env.SER_LOG_LEVEL as LogLevel) || 'info',
    private color = process.env.SER_NO_COLOR === undefined,
  ) {}

  addSecrets(secrets: string[]): void {
    this.extraSecrets = [...new Set([...this.extraSecrets, ...secrets.filter(Boolean)])];
  }

  debug(message: string): void {
    this.write('debug', message);
  }

  info(message: string): void {
    this.write('info', message);
  }

  warn(message: string): void {
    this.write('warn', message);
  }

  error(message: string): void {
    this.write('error', message);
  }

  private write(level: LogLevel, message: string): void {
    if (levelPriority[level] < levelPriority[this.level]) {
      return;
    }
    const safeMessage =
      process.env.SER_REDACT_SECRETS === '0'
        ? message
        : redactString(message, [...collectSecretValues(), ...this.extraSecrets]);
    const prefix = `[${level}]`;
    if (!this.color) {
      console.error(`${prefix} ${safeMessage}`);
      return;
    }
    const colored =
      level === 'debug'
        ? chalk.gray(prefix)
        : level === 'warn'
          ? chalk.yellow(prefix)
          : level === 'error'
            ? chalk.red(prefix)
            : chalk.cyan(prefix);
    console.error(`${colored} ${safeMessage}`);
  }
}

export const logger = new Logger();
