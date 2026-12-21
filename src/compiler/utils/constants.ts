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
