/**
 * Scenarios app: the programs that ReactiveScript's checker refuses and that Thane's build accepts, each ported
 * to Thane (docs/benchmarks/reactivescript-scenarios.md). The ports the build refuses are the fixtures of
 * src/compiler/testing/reactivescript-scenarios, which also checks that every port here builds with nothing
 * reported.
 *
 * `/?port=<id>` mounts that one port into #app. A mount that throws is recorded in `window.__mountErrors`. The
 * spec (tests/scenarios.spec.ts) drives each port as its scenario's frames do and asserts the correct behaviour;
 * a port that misbehaves is marked there as an expected failure.
 */
import { mount, type Component } from 'thane';
import { Await1V1 } from './ports/await-1-1.js';
import { Check1V10 } from './ports/check-1-10.js';
import { Check1V11 } from './ports/check-1-11.js';
import { Check1V12 } from './ports/check-1-12.js';
import { Check1V2 } from './ports/check-1-2.js';
import { Check2V1 } from './ports/check-2-1.js';
import { Check2V2 } from './ports/check-2-2.js';
import { Check2V3 } from './ports/check-2-3.js';
import { Core1V2 } from './ports/core-1-2.js';
import { Core1V3 } from './ports/core-1-3.js';
import { Fail1V1 } from './ports/fail-1-1.js';
import { Fail1V2 } from './ports/fail-1-2.js';
import { Fail2V3 } from './ports/fail-2-3.js';
import { Fail2V4 } from './ports/fail-2-4.js';
import { GuessEquationV4 } from './ports/guess-equation-4.js';
import { Infer5V1 } from './ports/infer-5-1.js';
import { Infer5V2 } from './ports/infer-5-2.js';
import { Infer5V3 } from './ports/infer-5-3.js';
import { Infer8V1 } from './ports/infer-8-1.js';
import { Infer8V2 } from './ports/infer-8-2.js';
import { Infer8V3 } from './ports/infer-8-3.js';
import { Region6V2 } from './ports/region-6-2.js';
import { Store3V1 } from './ports/store-3-1.js';
import { Surface1V1 } from './ports/surface-1-1.js';
import { Surface1V3 } from './ports/surface-1-3.js';

const ports: Record<string, Component<any>> = {
  'await-1-1': Await1V1,
  'check-1-10': Check1V10,
  'check-1-11': Check1V11,
  'check-1-12': Check1V12,
  'check-1-2': Check1V2,
  'check-2-1': Check2V1,
  'check-2-2': Check2V2,
  'check-2-3': Check2V3,
  'core-1-2': Core1V2,
  'core-1-3': Core1V3,
  'fail-1-1': Fail1V1,
  'fail-1-2': Fail1V2,
  'fail-2-3': Fail2V3,
  'fail-2-4': Fail2V4,
  'guess-equation-4': GuessEquationV4,
  'infer-5-1': Infer5V1,
  'infer-5-2': Infer5V2,
  'infer-5-3': Infer5V3,
  'infer-8-1': Infer8V1,
  'infer-8-2': Infer8V2,
  'infer-8-3': Infer8V3,
  'region-6-2': Region6V2,
  'store-3-1': Store3V1,
  'surface-1-1': Surface1V1,
  'surface-1-3': Surface1V3,
};

const win = window as any;
const id = new URLSearchParams(location.search).get('port') ?? '';
win.__mountErrors = [];

const component = ports[id];
const target = document.getElementById('app');
if (!component || !target) {
  win.__mountErrors.push(`unknown port "${id}"`);
} else {
  try {
    mount(component, { target });
  } catch (error) {
    win.__mountErrors.push(String(error));
  }
}
win.__ready = true;
