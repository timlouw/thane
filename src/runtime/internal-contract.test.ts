import { describe, expect, test } from 'bun:test';
import { HOT_RUNTIME_HELPER, RUNTIME_HELPER } from '../contracts/index.js';
import * as hotExports from './hot-exports.js';
import * as internalExports from './internal.js';

describe('runtime internal contract', () => {
  test('thane/runtime exports a helper under every helper name, and nothing else', () => {
    expect(Object.keys(internalExports).sort()).toEqual(Object.values(RUNTIME_HELPER).sort());
    for (const helper of Object.values(internalExports)) expect(helper).toBeDefined();
  });

  test('thane/runtime/hot exports a helper under every hot helper name, and nothing else', () => {
    expect(Object.keys(hotExports).sort()).toEqual(Object.values(HOT_RUNTIME_HELPER).sort());
    for (const name of Object.values(HOT_RUNTIME_HELPER)) expect(typeof hotExports[name]).toBe('function');
  });
});
