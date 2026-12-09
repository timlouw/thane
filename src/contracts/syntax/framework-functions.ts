export const FRAMEWORK_FN = {
  DEFINE_COMPONENT: 'defineComponent',
  SIGNAL: 'signal',
  WHEN: 'when',
  REPEAT: 'repeat',
  HTML: 'html',
  CSS: 'css',
  REGISTER_GLOBAL_STYLES: 'registerGlobalStyles',
} as const;

/** The properties a two-way binding takes, `bind:value` and `bind:checked`: any other `bind:` is THANE017 */
export const BIND_PROPERTIES = ['value', 'checked'] as const;
