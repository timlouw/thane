import { consoleColors } from './colors.js';

type LogLevel = 'info' | 'warn' | 'error' | 'success';

interface LogMessage {
  plugin: string;
  message: string;
  details?: string;
}

class CompilerLogger {
  info(plugin: string, message: string, details?: string): void {
    this.print('info', { plugin, message, details });
  }

  success(plugin: string, message: string): void {
    this.print('success', { plugin, message });
  }

  warn(plugin: string, message: string, details?: string): void {
    this.print('warn', { plugin, message, details });
  }

  error(plugin: string, message: string, error?: unknown): void {
    const details = error instanceof Error ? error.message : error ? String(error) : undefined;
    this.print('error', { plugin, message, details });
  }

  private print(level: LogLevel, { plugin, message, details }: LogMessage): void {
    const prefix = `[${plugin}]`;
    const color = this.getColor(level);

    if (details) {
      console.log(color, `${prefix} ${message}: ${details}`);
    } else {
      console.log(color, `${prefix} ${message}`);
    }
  }

  private getColor(level: LogLevel): string {
    switch (level) {
      case 'success':
        return consoleColors.green;
      case 'warn':
        return consoleColors.yellow;
      case 'error':
        return consoleColors.red;
      default:
        return consoleColors.cyan;
    }
  }
}

export const logger = new CompilerLogger();
