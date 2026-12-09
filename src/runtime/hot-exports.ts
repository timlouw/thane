/**
 * Internal runtime exports that only a `thane dev` build's compiled code imports (`thane/runtime/hot`). An entry
 * of its own: a built app's bundle holds none of its files, so a change here changes no built app.
 */

export { __hotGlobalStyles, __hotSignal } from './hot.js';
