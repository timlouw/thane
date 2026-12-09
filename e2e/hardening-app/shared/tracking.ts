import { signal } from 'thane';

/**
 * Functions of another module that read a signal of their own. A binding that calls one names only the call, so
 * it is followed as it runs. The tracked-bindings probe imports them.
 */
export const unit = signal('m');
export const limit = signal(2);

export const withUnit = (n: number | string): string => `${n}${unit()}`;
export const overLimit = (n: number): boolean => n > limit();
export const firstFew = <T>(list: T[]): T[] => list.slice(0, limit());
export const tools = { label: (text: string): string => `${text}/${unit()}` };

/**
 * A function that throws while `broken` is set: the tracked-throws probe mounts with it set. Each caller gives
 * its name, which the error carries: WebKit reports an error that repeats the one before it once.
 */
export const broken = signal(true);
export const fragile = <T>(name: string, value: T): T => {
  if (broken()) throw new Error(`fragile: ${name}`);
  return value;
};
