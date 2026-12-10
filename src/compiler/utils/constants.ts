export { FRAMEWORK_FN as FN, RUNTIME_HELPER as BIND_FN } from '../../contracts/index.js';

export const PLUGIN_NAME = {
  TYPE_CHECK: 'type-check',
  TYPES_SYNC: 'types-sync',
  COMPONENT: 'component-compiler',
  REACTIVE: 'reactive-binding',
  LINTER: 'thane-linter',
  GLOBAL_CSS_BUNDLER: 'global-css-bundler',
  POST_BUILD: 'post-build',
} as const;

/** Shared browser targets used by the esbuild build runner.
 * The minimum versions are the first with native CSS Nesting, which a component's stylesheet may use for a
 * rule inside a rule (scoping itself prefixes selectors and needs none), and modern JS features (optional
 * chaining, nullish coalescing, etc.).
 */
export const BROWSER_TARGETS = ['es2022', 'chrome120', 'firefox117', 'safari17.2', 'edge120'] as const;
