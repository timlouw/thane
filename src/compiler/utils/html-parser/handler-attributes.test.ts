import { expect, test } from 'bun:test';
import { createProgram } from '../../typescript.js';
import { HANDLER_EVENTS, boundHandlerEvent, handlerEvent } from './handler-attributes.js';

test("the events are those TypeScript's DOM library declares a handler for", () => {
  // `onclick: ((this: GlobalEventHandlers, ev: PointerEvent) => any) | null;`
  const { program, end } = createProgram(['a.ts'], { lib: ['lib.dom.d.ts'] }, new Map([['a.ts', '']]));
  const file = program.getSourceFileNames().find((name) => name.endsWith('/lib.dom.d.ts'))!;
  const lib = program.getSourceFile(file)!.text;
  end();
  const declared = new Set<string>();
  for (const match of lib.matchAll(/^\s+(on[a-z]+)\??: \(\(this: /gm)) declared.add(match[1]!.slice(2));
  expect(declared.size).toBeGreaterThan(150);
  // A TypeScript with other events: write the list again from it
  expect([...HANDLER_EVENTS].sort()).toEqual([...declared].sort());
});

test('a bound attribute that starts with `on` is one on every element of HTML, whatever events this list has', () => {
  expect(boundHandlerEvent('onclick', 'p')).toBe('click');
  expect(boundHandlerEvent('onNewEvent', 'video')).toBe('newevent');
  expect(boundHandlerEvent('onclick', 'my-element')).toBe('click');
  expect(boundHandlerEvent('onlabel', 'my-element')).toBeUndefined();
  for (const name of ['on', 'one', 'on-click', 'data-onclick']) expect(boundHandlerEvent(name, 'p')).toBeUndefined();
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
