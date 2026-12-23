import { describe, expect, test } from 'bun:test';
import { HOT_RUNTIME_HELPER, RUNTIME_HELPER, type RuntimeHelperName } from '../contracts/index.js';
import * as hotExports from './hot-exports.js';
import {
  __batchRows,
  __T,
  __nc,
  __tf,
  __bf,
  __bindIf,
  __bindIfExpr,
  __dc,
  __rc,
  __mf,
  __enableComponentStyles,
  __enableKeyframeScoping,
  __registerComponent,
  __registerComponentLean,
  createKeyedReconciler,
  __sig,
  mountComponent,
  __track,
  __pk,
  __pf,
  __any,
  __at,
  __sv,
  __ac,
  __opt,
} from './internal.js';

describe('runtime internal contract', () => {
  const expected: Record<RuntimeHelperName, unknown> = {
    [RUNTIME_HELPER.IF]: __bindIf,
    [RUNTIME_HELPER.IF_EXPR]: __bindIfExpr,
    [RUNTIME_HELPER.KEYED_RECONCILER]: createKeyedReconciler,
    [RUNTIME_HELPER.BATCH_ROWS]: __batchRows,
    [RUNTIME_HELPER.TEMPLATE]: __T,
    [RUNTIME_HELPER.FOREIGN_TEMPLATE]: __tf,
    [RUNTIME_HELPER.FOREIGN_BRANCH]: __bf,
    [RUNTIME_HELPER.NO_CLEANUPS]: __nc,
    [RUNTIME_HELPER.ENABLE_STYLES]: __enableComponentStyles,
    [RUNTIME_HELPER.ENABLE_KEYFRAMES]: __enableKeyframeScoping,
    [RUNTIME_HELPER.REGISTER_COMPONENT]: __registerComponent,
    [RUNTIME_HELPER.REGISTER_COMPONENT_LEAN]: __registerComponentLean,
    [RUNTIME_HELPER.DESTROY_CHILD]: __dc,
    [RUNTIME_HELPER.ROW_CHILD]: __rc,
    [RUNTIME_HELPER.MOUNT_FRAGMENT]: __mf,
    [RUNTIME_HELPER.SIGNAL]: __sig,
    [RUNTIME_HELPER.MOUNT_COMPONENT]: mountComponent,
    [RUNTIME_HELPER.TRACK]: __track,
    [RUNTIME_HELPER.PROPS_KEY]: __pk,
    [RUNTIME_HELPER.PROPS_FOLLOWED]: __pf,
    [RUNTIME_HELPER.ANY]: __any,
    [RUNTIME_HELPER.ATTRIBUTE]: __at,
    [RUNTIME_HELPER.SELECT_VALUE]: __sv,
    [RUNTIME_HELPER.ASYNC_COMPUTED]: __ac,
    [RUNTIME_HELPER.OPTIMISTIC]: __opt,
  };

  test('expected map covers all runtime helper names', () => {
    const helperNames = Object.values(RUNTIME_HELPER);
    const abiKeys = Object.keys(expected);
    expect(new Set(abiKeys)).toEqual(new Set(helperNames));
  });

  test('runtime exports satisfy ABI map shape', () => {
    expect(expected[RUNTIME_HELPER.IF]).toBe(__bindIf);
    expect(expected[RUNTIME_HELPER.IF_EXPR]).toBe(__bindIfExpr);
    expect(expected[RUNTIME_HELPER.KEYED_RECONCILER]).toBe(createKeyedReconciler);
    expect(expected[RUNTIME_HELPER.BATCH_ROWS]).toBe(__batchRows);
    expect(expected[RUNTIME_HELPER.TEMPLATE]).toBe(__T);
    expect(expected[RUNTIME_HELPER.NO_CLEANUPS]).toBe(__nc);
    expect(expected[RUNTIME_HELPER.ENABLE_STYLES]).toBe(__enableComponentStyles);
    expect(expected[RUNTIME_HELPER.REGISTER_COMPONENT]).toBe(__registerComponent);
    expect(expected[RUNTIME_HELPER.REGISTER_COMPONENT_LEAN]).toBe(__registerComponentLean);
    expect(expected[RUNTIME_HELPER.DESTROY_CHILD]).toBe(__dc);
    expect(expected[RUNTIME_HELPER.ROW_CHILD]).toBe(__rc);
    expect(expected[RUNTIME_HELPER.SIGNAL]).toBe(__sig);
    expect(expected[RUNTIME_HELPER.MOUNT_COMPONENT]).toBe(mountComponent);
    expect(expected[RUNTIME_HELPER.TRACK]).toBe(__track);
  });

  test('thane/runtime/hot exports a helper under every hot helper name, and nothing else', () => {
    expect(Object.keys(hotExports).sort()).toEqual(Object.values(HOT_RUNTIME_HELPER).sort());
    for (const name of Object.values(HOT_RUNTIME_HELPER)) expect(typeof hotExports[name]).toBe('function');
  });
});
