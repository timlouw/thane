export const FRAMEWORK_FN = {
  DEFINE_COMPONENT: 'defineComponent',
  /** A page: a component the router shows for the route whose pattern is the call's first argument */
  DEFINE_PAGE: 'definePage',
  SIGNAL: 'signal',
  COMPUTED: 'computed',
  EFFECT: 'effect',
  WHEN: 'when',
  REPEAT: 'repeat',
  HTML: 'html',
  CSS: 'css',
  REGISTER_GLOBAL_STYLES: 'registerGlobalStyles',
  ACTION: 'action',
  /** A signal that starts from a computation: `linked(() => user().name)` */
  LINKED: 'linked',
} as const;

/** The member of an async computed that an action's function calls to show an optimistic value: `user.optimistic(next)` */
export const OPTIMISTIC_MEMBER = 'optimistic';

/** The properties a two-way binding takes, `bind:value` and `bind:checked`: any other `bind:` is THANE017 */
export const BIND_PROPERTIES = ['value', 'checked'] as const;

/**
 * The options `when()` takes for an async computed, `when(user, ready, { loading, failed })`: what it shows until
 * the first value is in, and while the latest run has failed. Any other option is THANE014
 */
export const WHEN_STATES = ['loading', 'failed'] as const;
