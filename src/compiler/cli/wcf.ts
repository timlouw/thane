#!/usr/bin/env node
/**
 * WCF CLI - Web Component Framework Build Tool
 *
 * Usage:
 *   wcf <command> [options]
 *
 * Commands:
 *   build       Build the application
 *   dev         Start development server with watch mode
 *   serve       Build and serve the application
 *
 * Options:
 *   --prod, -p          Production build (default: development)
 *   --gzip              Enable gzip compression (production only)
 *   --app <name>        Application name (default: client)
 *   --entry <path>      Custom entry point (default: ./src/main.ts)
 *   --out <dir>         Output directory (default: ./dist)
 *   --assets <dir>      Assets directory (default: ./src/assets)
 *   --html <path>       HTML template file (default: ./index.html)
 *   --debug-tap         Write intermediate files after each plugin step
 *   --help, -h          Show this help message
 *   --version, -v       Show version number
 *
 * Examples:
 *   wcf dev                    Start dev server
 *   wcf build --prod           Production build
 *   wcf serve --prod --gzip    Production build with gzip and server
 */

import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import type { CLIOptions } from './types.js';

// ============================================================================
// CLI Argument Parser
// ============================================================================

function parseArgs(args: string[]): CLIOptions {
  const options: CLIOptions = {
    command: 'build',
    prod: false,
    gzip: false,
    app: 'client',
    serve: false,
    debugTap: false,
  };

  // First non-flag argument is the command
  const commandArg = args.find((arg) => !arg.startsWith('-'));
  if (commandArg && ['build', 'dev', 'serve'].includes(commandArg)) {
    options.command = commandArg as 'build' | 'dev' | 'serve';
  }

  // Parse flags
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    switch (arg) {
      case '--prod':
      case '-p':
        options.prod = true;
        break;
      case '--gzip':
        options.gzip = true;
        break;
      case '--app':
        options.app = args[++i] || 'client';
        break;
      case '--entry':
        options.entry = args[++i];
        break;
      case '--out':
        options.outDir = args[++i];
        break;
      case '--assets':
        options.assetsDir = args[++i];
        break;
      case '--html':
        options.htmlTemplate = args[++i];
        break;
      case '--debug-tap':
        options.debugTap = true;
        break;
      case '--help':
      case '-h':
        printHelp();
        process.exit(0);
      case '--version':
      case '-v':
        printVersion();
        process.exit(0);
    }
  }

  // Command aliases
  if (options.command === 'dev') {
    options.serve = true;
    options.prod = false;
  } else if (options.command === 'serve') {
    options.serve = true;
  }

  return options;
}

function printHelp(): void {
  console.log(`
WCF CLI - Web Component Framework Build Tool

Usage:
  wcf <command> [options]

Commands:
  build       Build the application
  dev         Start development server with watch mode
  serve       Build and serve the application

Options:
  --prod, -p          Production build (default: development)
  --gzip              Enable gzip compression (production only)
  --app <name>        Application name (default: client)
  --entry <path>      Custom entry point (default: ./src/main.ts)
  --out <dir>         Output directory (default: ./dist)
  --assets <dir>      Assets directory (default: ./src/assets)
  --html <path>       HTML template file (default: ./index.html)
  --debug-tap         Write intermediate files after each plugin step
  --help, -h          Show this help message
  --version, -v       Show version number

Examples:
  wcf dev                    Start dev server
  wcf build --prod           Production build
  wcf serve --prod --gzip    Production build with gzip and server
`);
}

function printVersion(): void {
  try {
    // Find package.json relative to this file
    const __dirname = dirname(fileURLToPath(import.meta.url));
    const packagePath = join(__dirname, '..', '..', '..', 'package.json');
    const pkg = JSON.parse(readFileSync(packagePath, 'utf-8'));
    console.log(`wcf v${pkg.version}`);
  } catch {
    console.log('wcf v0.0.0');
  }
}

// ============================================================================
// Main Execution
// ============================================================================

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cliOptions = parseArgs(args);

  // Set environment variables for config.ts to pick up
  if (cliOptions.entry) {
    process.env['WCF_ENTRY'] = cliOptions.entry;
  }
  if (cliOptions.outDir) {
    process.env['WCF_OUT_DIR'] = cliOptions.outDir;
  }
  if (cliOptions.assetsDir) {
    process.env['WCF_ASSETS_DIR'] = cliOptions.assetsDir;
  }
  if (cliOptions.htmlTemplate) {
    process.env['WCF_HTML_TEMPLATE'] = cliOptions.htmlTemplate;
  }

  // Build the new process.argv to pass to build.ts
  // Format: [node, script, environment, application, ...flags]
  const newArgs: string[] = [];

  // Environment (dev/prod)
  newArgs.push(cliOptions.prod ? 'prod' : 'dev');

  // Application name
  newArgs.push(cliOptions.app);

  // Serve flag
  if (cliOptions.serve) {
    newArgs.push('serve');
  }

  // Gzip flag
  if (cliOptions.gzip) {
    newArgs.push('gzip');
  }

  // Debug tap flag
  if (cliOptions.debugTap) {
    newArgs.push('--debug-tap');
  }

  // Replace process.argv so config.ts picks up the right values
  process.argv = [process.argv[0] ?? 'node', process.argv[1] ?? 'wcf', ...newArgs];

  // Now dynamically import and run the build
  // This ensures config.ts reads the updated process.argv
  await import('../build.js');
}

main().catch((err) => {
  console.error('CLI Error:', err);
  process.exit(1);
});