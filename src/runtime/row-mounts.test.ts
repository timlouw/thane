import { describe, expect, test } from 'bun:test';
import { holdMounts, runMounts, whenMounted } from './dom-binding.js';

const root = (isConnected: boolean) => ({ isConnected }) as Element;

describe('The onMount of a component in a row a list creates outside the document', () => {
  test('outside a list’s creation it runs at once, in the document or not', () => {
    const log: string[] = [];
    whenMounted(root(true), () => log.push('in'));
    whenMounted(root(false), () => log.push('out'));
    expect(log).toEqual(['in', 'out']);
  });

  test('it waits until the rows are in, and then runs in the order the components were made', () => {
    const log: string[] = [];
    const row = { isConnected: false } as { isConnected: boolean } & Element;
    holdMounts();
    whenMounted(row, () => log.push('first'));
    whenMounted(row, () => log.push('second'));
    // A component that is in the document while the list creates its rows does not wait
    whenMounted(root(true), () => log.push('elsewhere'));
    expect(log).toEqual(['elsewhere']);
    row.isConnected = true;
    runMounts();
    expect(log).toEqual(['elsewhere', 'first', 'second']);
  });

  test('the rows of a list inside a row wait for the outer list', () => {
    const log: string[] = [];
    holdMounts();
    whenMounted(root(false), () => log.push('outer row'));
    holdMounts();
    whenMounted(root(false), () => log.push('inner row'));
    runMounts();
    expect(log).toEqual([]);
    runMounts();
    expect(log).toEqual(['outer row', 'inner row']);
  });

  test('a list whose target is outside the document runs them when its rows are created', () => {
    const log: string[] = [];
    holdMounts();
    whenMounted(root(false), () => log.push('row'));
    runMounts();
    expect(log).toEqual(['row']);
  });

  test('an onMount that fills another list lets that list run its own', () => {
    const log: string[] = [];
    holdMounts();
    whenMounted(root(false), () => {
      log.push('first');
      holdMounts();
      whenMounted(root(false), () => log.push('its list’s row'));
      runMounts();
    });
    whenMounted(root(false), () => log.push('second'));
    runMounts();
    expect(log).toEqual(['first', 'its list’s row', 'second']);
  });
});
