/**
 * The modifiers of an event attribute, `@keydown.enter.prevent=${…}`: the compiler checks them when it parses the
 * template (THANE015), and compiles each into the listener.
 */

/** Key modifiers, and the `KeyboardEvent.key` values each one stands for */
export const KEY_MODIFIERS: Readonly<Record<string, readonly string[]>> = {
  enter: ['Enter'],
  tab: ['Tab'],
  delete: ['Backspace', 'Delete'],
  esc: ['Escape'],
  escape: ['Escape'],
  space: [' '],
  up: ['ArrowUp'],
  down: ['ArrowDown'],
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
};

/** Modifiers that are options of the listener (`addEventListener(type, listener, { once: true })`) */
export const LISTENER_OPTIONS: readonly string[] = ['once', 'passive', 'capture'];

/** Every modifier: the guards (`prevent`, `stop`, `self`), the listener options and the keys */
export const EVENT_MODIFIERS: readonly string[] = [
  'prevent',
  'stop',
  'self',
  ...LISTENER_OPTIONS,
  ...Object.keys(KEY_MODIFIERS),
];

/** The key modifiers of a list */
export const keyModifiers = (modifiers: readonly string[]): string[] => modifiers.filter((m) => m in KEY_MODIFIERS);

/** The listener options argument a list asks for, after a comma (`, { once: true }`), or '' */
export const listenerOptions = (modifiers: readonly string[]): string => {
  const options = LISTENER_OPTIONS.filter((option) => modifiers.includes(option));
  return options.length > 0 ? `, { ${options.map((option) => `${option}: true`).join(', ')} }` : '';
};

/**
 * The events a list delegates: one listener on the list's container serves every row. They are the common events
 * that bubble. Any other event is a listener on the row's element: one that does not bubble (`focus`, `blur`,
 * `mouseenter`, `scroll`, `toggle`, a media event) never reaches the container, and one the list does not know,
 * such as a custom event, may not.
 */
export const DELEGATED_EVENTS: ReadonlySet<string> = new Set([
  'click',
  'dblclick',
  'auxclick',
  'contextmenu',
  'mousedown',
  'mouseup',
  'mousemove',
  'mouseover',
  'mouseout',
  'pointerdown',
  'pointerup',
  'pointermove',
  'pointerover',
  'pointerout',
  'pointercancel',
  'touchstart',
  'touchmove',
  'touchend',
  'touchcancel',
  'keydown',
  'keyup',
  'keypress',
  'input',
  'beforeinput',
  'change',
  'submit',
  'reset',
  'focusin',
  'focusout',
  'dragstart',
  'drag',
  'dragend',
  'dragenter',
  'dragover',
  'dragleave',
  'drop',
  'wheel',
  'copy',
  'cut',
  'paste',
]);

/**
 * Whether a list row's handler is a listener on its element rather than the list's one delegated listener: its
 * event is not one the list delegates; `.self` compares the event's target with the element; `.stop` has to stop
 * the event at the element, before it reaches the container and the listeners there; and the listener options
 * apply to a listener of the element's own
 */
export const needsOwnListener = (eventName: string, modifiers: readonly string[]): boolean =>
  !DELEGATED_EVENTS.has(eventName) ||
  modifiers.some((m) => m === 'self' || m === 'stop' || LISTENER_OPTIONS.includes(m));
