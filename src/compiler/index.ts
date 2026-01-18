/**
 * WCF Compiler - Public API
 *
 * This module exports the compiler utilities that can be used
 * programmatically or by the CLI.
 */

// Bootstrap mount function (compile-time directive)
export { mount } from './bootstrap.js';

// Types
export type { Application, Environment, ComponentDefinition, TemplateInfo } from './types.js';

// CLI exports
export type { CLIOptions } from './cli/index.js';
