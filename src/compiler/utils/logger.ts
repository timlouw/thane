/**
 * Logging utilities for the Thane compiler
 */

import type { LogLevel, Diagnostic } from '../types.js';
import { formatDiagnostic } from '../errors.js';
import { ansi } from './colors.js';

/**
 * Logger class for structured output
 */
export class Logger {
  private level: LogLevel;
  private sink: ((diagnostic: Diagnostic) => void) | null = null;

  constructor(level: LogLevel = 'normal') {
    this.level = level;
  }

  /**
   * Set log level
   */
  setLevel(level: LogLevel): void {
    this.level = level;
  }

  /** An error, from the part of the build that `tag` names: always shown */
  error(tag: string, message: string): void {
    console.error(`${ansi.red}[${tag}] ${message}${ansi.reset}`);
  }

  /** A warning: shown unless the level is `silent` */
  warn(tag: string, message: string): void {
    if (this.level !== 'silent') console.warn(`${ansi.yellow}[${tag}] ${message}${ansi.reset}`);
  }

  /** What the build is doing: shown unless the level is `silent` */
  info(tag: string, message: string): void {
    if (this.level !== 'silent') console.log(`${ansi.cyan}[${tag}]${ansi.reset} ${message}`);
  }

  /**
   * Log a verbose/debug message (only shown in verbose)
   */
  verbose(message: string): void {
    if (this.level !== 'verbose') return;
    console.log(`${ansi.dim}[thane] ${message}${ansi.reset}`);
  }

  /**
   * Hand every diagnostic to `sink` instead of printing it, until it is called with null: `thane check` collects
   * what the plugins report, and prints it once itself
   */
  collect(sink: ((diagnostic: Diagnostic) => void) | null): void {
    this.sink = sink;
  }

  /**
   * Log a diagnostic
   */
  diagnostic(diagnostic: Diagnostic): void {
    if (this.sink) return this.sink(diagnostic);
    const formatted = formatDiagnostic(diagnostic);

    if (diagnostic.severity === 'error') {
      console.error(formatted);
    } else if (diagnostic.severity === 'warning') {
      if (this.level !== 'silent') {
        console.warn(formatted);
      }
    } else {
      if (this.level === 'verbose') {
        console.log(formatted);
      }
    }
  }

  /**
   * Log multiple diagnostics
   */
  diagnostics(diagnostics: Diagnostic[]): void {
    diagnostics.forEach((d) => this.diagnostic(d));
  }
}

/**
 * Global logger instance
 */
export const logger = new Logger();
