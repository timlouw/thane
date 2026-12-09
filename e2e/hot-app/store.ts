import { signal } from 'thane';

// A module that is not a component file: when it changes, it runs again (its signals keep their values),
// and so does the component file that imports it
export const clicks = signal(0);
export const step = 1;

// A plain function that reads a signal: a binding that calls it follows the signal through it, which the
// compiler knows from the function's type, in a hot update as in the build
export const clicksLabel = (): string => `c${clicks()}`;
