/**
 * WCF Runtime - Public API
 *
 * This module exports the runtime utilities for building web components.
 */

// DOM utilities
export {
  Component,
  registerComponent,
  registerGlobalStyles,
  globalStyleManager,
  createComponentHTMLSelector,
  generateComponentHTML,
} from './dom/index.js';

// Signal/Reactivity
export { signal, type Signal } from './signal/index.js';

// Internal DOM binding utilities (used by compiled code)
export { __bindIf, __bindIfExpr, __bindRepeat, __bindNestedRepeat, __setupEventDelegation, __findEl } from './dom/index.js';
