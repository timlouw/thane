/**
 * Findings app: one probe component per reactivity finding, each written the way a developer would write it.
 *
 * `/?probe=<id>` mounts that one probe into #app, so every test sees only its own component and errors. A mount
 * that throws is recorded in `window.__mountErrors`, and the text of the page as the mount left it in
 * `window.__atMount`. The spec (tests/findings.spec.ts) asserts the correct behaviour for each; a finding that
 * is still open is marked there as an expected failure.
 */
import { mount, type Component } from 'thane';
import { Finding1 } from './probes/finding-1.js';
import { Finding2Local } from './probes/finding-2-local.js';
import { Finding2Store } from './probes/finding-2-store.js';
import { Finding3Multiply } from './probes/finding-3-multiply.js';
import { Finding3Ternary } from './probes/finding-3-ternary.js';
import { Finding4 } from './probes/finding-4.js';
import { Finding5 } from './probes/finding-5.js';
import { Finding6 } from './probes/finding-6.js';
import { Finding7 } from './probes/finding-7.js';
import { Finding9 } from './probes/finding-9.js';
import { Finding10 } from './probes/finding-10.js';
import { FindingsListOfFunction } from './probes/list-of-function.js';
import { FindingsListFillsInPlace } from './probes/list-fills-in-place.js';
import { FindingsBranchOfLoad } from './probes/branch-of-load.js';
import { FindingsKeyedList } from './probes/keyed-list.js';
import { AsyncComputedProbe } from './probes/async-computed.js';
import { WhenStates } from './probes/when-states.js';
import { ActionsProbe } from './probes/actions.js';
import { FailureShownLate } from './probes/failure-shown-late.js';
import { FindingsRowMounts } from './probes/row-mounts.js';
import { FindingsClassNamedLikeComponent } from './probes/class-named-like-component.js';
import { FindingsNamedLikeElements } from './probes/named-like-elements.js';
import { FindingsOptionalFunctionProp } from './probes/optional-function-prop.js';

const probes: Record<string, Component<any>> = {
  finding1: Finding1,
  finding2Local: Finding2Local,
  finding2Store: Finding2Store,
  finding3Multiply: Finding3Multiply,
  finding3Ternary: Finding3Ternary,
  finding4: Finding4,
  finding5: Finding5,
  finding6: Finding6,
  finding7: Finding7,
  finding9: Finding9,
  finding10: Finding10,
  listOfFunction: FindingsListOfFunction,
  listFillsInPlace: FindingsListFillsInPlace,
  branchOfLoad: FindingsBranchOfLoad,
  keyedList: FindingsKeyedList,
  asyncComputed: AsyncComputedProbe,
  whenStates: WhenStates,
  actions: ActionsProbe,
  failureShownLate: FailureShownLate,
  rowMounts: FindingsRowMounts,
  namedLikeElements: FindingsNamedLikeElements,
  classNamedLikeComponent: FindingsClassNamedLikeComponent,
  optionalFunctionProp: FindingsOptionalFunctionProp,
};

const win = window as any;
const probeId = new URLSearchParams(location.search).get('probe') ?? '';
win.__mountErrors = [];

const component = probes[probeId];
const target = document.getElementById('app');
if (!component || !target) {
  win.__mountErrors.push(`unknown probe "${probeId}"`);
} else {
  try {
    win.__handle = mount(component, { target });
    win.__atMount = target.textContent;
  } catch (error) {
    win.__mountErrors.push(String(error));
  }
}
win.__ready = true;
