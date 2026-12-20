import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HANDLER_EVENTS, handlerEvent } from './handler-attributes.js';

test("the events are those TypeScript's DOM library declares a handler for", () => {
  // `onclick: ((this: GlobalEventHandlers, ev: PointerEvent) => any) | null;`
  const lib = readFileSync(join(process.cwd(), 'node_modules', 'typescript', 'lib', 'lib.dom.d.ts'), 'utf8');
  const declared = new Set<string>();
  for (const match of lib.matchAll(/^\s+(on[a-z]+)\??: \(\(this: /gm)) declared.add(match[1]!.slice(2));
  expect(declared.size).toBeGreaterThan(150);
  // A TypeScript with other events: write the list again from it
  expect([...HANDLER_EVENTS].sort()).toEqual([...declared].sort());
});

test('an attribute is a handler by its name in any case, and only with the name of an event', () => {
  expect(handlerEvent('onclick')).toBe('click');
  expect(handlerEvent('onClick')).toBe('click');
  expect(handlerEvent('ONERROR')).toBe('error');
  expect(handlerEvent('onKeyDown')).toBe('keydown');
  expect(handlerEvent('ononline')).toBe('online');
  for (const name of ['once', 'only', 'online', 'on', 'on-click', 'onboarding', 'click', 'data-onclick']) {
    expect([name, handlerEvent(name)]).toEqual([name, undefined]);
  }
});
