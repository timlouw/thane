/**
 * One shape for every diagnostic. Whatever the compiler reports has a code, a sentence that says what is wrong,
 * a sentence that says what to write instead, and the address of the code's entry in the docs. Neither sentence
 * is longer than 160 characters, however long the code it quotes.
 *
 * The fixtures make the compiler report from every place it can: each lint rule's messages, each template error,
 * and the build errors that have a code. The places are read from the compiler's own source (every
 * `new TemplateError(…)`, `report(…)`, `problem(…)`, `fail(…)`, `drop(…)` and `createDiagnostic(…)`), so a new
 * one that no fixture reaches fails here. The compiler's own faults (THANE202), which no source should reach,
 * are checked as they are written.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import * as ts from 'typescript/ast';
import { parse } from '../typescript.js';
import {
  ErrorCode,
  REPORT_IT,
  ReportedFailure,
  TemplateError,
  createDiagnostic,
  docsFor,
  formatDiagnostic,
  reportedCount,
  snippet,
  toBuildMessage,
} from '../errors.js';
import type { ComponentDefinition, Diagnostic } from '../types.js';
import { allRules } from '../plugins/thane-linter/rules/index.js';
import { asyncComputedByName } from '../plugins/thane-linter/rules/async-computed-by-name.js';
import { noChangeInPlace } from '../plugins/thane-linter/rules/no-change-in-place.js';
import { unhandledActionFailure } from '../plugins/thane-linter/rules/unhandled-action-failure.js';
import { noReturnedCleanup } from '../plugins/thane-linter/rules/no-returned-cleanup.js';
import { componentNames, componentSelectors } from '../plugins/thane-linter/component-selectors.js';
import { asyncComputedEdits } from '../plugins/async-computed/async-computed.js';
import { optimisticEdits } from '../plugins/async-computed/optimistic.js';
import { transformDefineComponentSource } from '../plugins/reactive-binding-compiler/index.js';
import { UNTYPED, type CalleeKinds } from '../utils/callee-kinds.js';
import { logger } from '../utils/index.js';
import { TEST_TSCONFIG, buildAndReadJs, createTempProject, removeTempProject, runTypeCheck } from './build-project.js';

/** The longest a diagnostic's sentence may be */
const MAX = 160;

/** Expressions far longer than a sentence: a diagnostic that quotes one cuts it short */
const LONG_CALL = `pick(${"'one more argument', ".repeat(14)}'the last')`;
const LONG_TEXT = `'${'a long text '.repeat(25)}'`;

const ROW = '(item) => html`<li>${item.label}</li>`';

/** A module with one component, `App`, whose template is `template` */
const component = (template: string, { before = '', setup = '' } = {}): string => `
import { defineComponent, signal, html, css, when, repeat, ref } from 'thane';
const all = signal([signal({ id: 1, title: 't' })]);
${before}
export const App = defineComponent(() => {
  const open = signal(true);
  const items = signal([{ id: 1, label: 'a', on: true }]);
  const input = ref();
  const found = all().find((entry) => entry().id === 1);
  const go = () => {};
  ${setup}
  return { template: html\`${template}\` };
});
`;

const list = (options: string): string => `<ul>\${repeat(items(), ${ROW}, ${options})}</ul>`;

type Fixture = readonly [code: ErrorCode, source: string];

/** Modules the lint rules report */
const LINT: readonly Fixture[] = [
  [ErrorCode.NO_DEFAULT_EXPORT_COMPONENT, 'export default defineComponent(() => ({ template: html`<p></p>` }));'],
  [ErrorCode.NO_DEFAULT_EXPORT_COMPONENT, "export default definePage('/users/:id', () => html`<p></p>`);"],
  [ErrorCode.REQUIRE_CONST_TAGGED_TEMPLATES, 'let header = html`<h1></h1>`;\nvar sheet = css`p { color: red; }`;'],
  [ErrorCode.REQUIRE_CONST_TAGGED_TEMPLATES, `const badge = () => html\`<b>\${${LONG_CALL}}</b>\`;`],
  [ErrorCode.NO_NESTED_HTML_TAGS, `const view = html\`<p>\${format(html\`<b>\${${LONG_CALL}}</b>\`)}</p>\`;`],
  [ErrorCode.NO_NESTED_HTML_TAGS, `const view = html\`<p title=\${html\`<b>\${${LONG_CALL}}</b>\`}>x</p>\`;`],
  [
    ErrorCode.VALUE_AS_TEXT,
    `const ${'name'.repeat(20)} = 1;\nconst view = html\`<p>{${'name'.repeat(20)}}</p>{#each a as b}<i></i>{/each}{#if a}b{/if}\`;`,
  ],
  [
    ErrorCode.VALUE_AS_TEXT,
    "const save = () => {};\nconst view = html`<button onclick=\"save()\">${on ? '<b>on</b>' : ''}${rows.map((r) => '<i>a</i>').join('')}</button>`;",
  ],
  [ErrorCode.NO_CONDITIONAL_TEMPLATE_INIT, 'const a = on ? html`<a></a>` : null;\nconst b = on && html`<b></b>`;'],
  [ErrorCode.NO_CONDITIONAL_TEMPLATE_INIT, 'const sheet = on ? css`a {}` : css`b {}`;\nconst extra = on && css`c {}`;'],
  [ErrorCode.COMPONENT_CONST_DECLARATION, 'export let App = defineComponent(() => ({ template: html`<p></p>` }));'],
  [ErrorCode.COMPONENT_CONST_DECLARATION, "export let UserPage = definePage('/users/:id', () => html`<p></p>`);"],
  [ErrorCode.COMPONENT_CONST_DECLARATION, 'export const pages = { Home: defineComponent(() => html`<p></p>`) };'],
  [ErrorCode.COMPONENT_CONST_DECLARATION, "export const pages = [definePage('/users/:id', () => html`<p></p>`)];"],
  [
    ErrorCode.NO_ALIASED_COMPONENT_EXPORT,
    'const Inner = defineComponent(() => ({ template: html`<a></a>` }));\n' +
      'const Plain = defineComponent(() => ({ template: html`<b></b>` }));\n' +
      'export { Inner as Outer, Plain };',
  ],
  [
    ErrorCode.NO_ALIASED_COMPONENT_EXPORT,
    "const User = definePage('/users/:id', () => html`<a></a>`);\n" +
      "const About = definePage('/about', () => html`<b></b>`);\n" +
      'export { User as UserPage, About };',
  ],
  [
    ErrorCode.NO_ALIASED_COMPONENT_EXPORT,
    "export const UserPage = definePage('/users/:id', () => html`<a></a>`);\nexport default UserPage;",
  ],
  [
    ErrorCode.NO_ALIASED_COMPONENT_EXPORT,
    "export const Card = defineComponent('ui-card', () => ({ template: html`<a></a>` }));\n" +
      "export const Same = defineComponent('same', () => ({ template: html`<b></b>` }));\n" +
      "export const Old = defineComponent('x-1', () => ({ template: html`<i></i>` }));",
  ],
  [ErrorCode.DUPLICATE_MOUNT_TARGET, `mount(App, { target: ${LONG_CALL} });\nmount(Other, { target: ${LONG_CALL} });`],
  [
    ErrorCode.SINGLE_RETURN_OBJECT,
    'export const App = defineComponent(() => {\n  if (loading()) return html`<p>Loading</p>`;\n  return html`<p>Loaded</p>`;\n});',
  ],
  [ErrorCode.SINGLE_RETURN_OBJECT, `export const App = defineComponent(() => ${LONG_CALL});`],
  [
    ErrorCode.NO_ALIASED_THANE_IMPORT,
    "import { html as h } from 'thane';\nimport * as thane from 'thane';\n" +
      'export const App = thane.defineComponent(() => ({ template: h`<p></p>` }));',
  ],
  [
    ErrorCode.NO_UNCALLED_SIGNAL,
    component(`\${when(open, html\`<p @click=\${open}>\${open}</p>\`)}<ul>\${repeat(items, ${ROW})}</ul>`),
  ],
  [
    ErrorCode.NO_UNKNOWN_COMPONENT_KEY,
    `export const App = defineComponent(() => ({ template: html\`<p></p>\`, onMoun: () => {}, ${'state'.repeat(40)}: 1 }));`,
  ],
  // A variable read from a signal once, in each wording: with the expression to read instead, through another
  // variable, taken out of the props by the setup's parameter, and read by a function the template calls
  [
    ErrorCode.NO_SNAPSHOT_IN_TEMPLATE,
    `import { defineComponent, signal, html } from 'thane';
export const App = defineComponent(({ props: { label } }) => {
  const count = signal(0);
  const n = count();
  const next = n + 1;
  const ${'total'.repeat(20)} = ${LONG_CALL} + count();
  const shout = () => \`\${next}!\`;
  const loud = () => label;
  return { template: html\`<p title=\${label}>\${n} \${next} \${${'total'.repeat(20)}} \${shout()} \${loud()}</p>\` };
});`,
  ],
  // A value read once where a linked signal follows it: the first value of a signal, and an effect that copies
  [
    ErrorCode.NO_SNAPSHOT_IN_TEMPLATE,
    `import { defineComponent, effect, signal, html } from 'thane';
export const App = defineComponent(() => {
  const ${'total'.repeat(20)} = signal(0);
  const first = signal({ value: ${'total'.repeat(20)}() + ${LONG_CALL} });
  const ${'copy'.repeat(20)} = signal(0);
  effect(() => ${'copy'.repeat(20)}(${'total'.repeat(20)}() + ${LONG_CALL}));
  return html\`<p>\${first().value} \${${'copy'.repeat(20)}()}</p>\`;
});`,
  ],
  // A signal written in a computed, in each wording: a computed that has a name, and one that has none; and
  // in the function of a linked signal, with a name and without one
  [
    ErrorCode.NO_WRITE_IN_COMPUTED,
    `import { signal, computed, linked } from 'thane';
const count = signal(0);
const ${'total'.repeat(20)} = signal(0);
const ${'double'.repeat(20)} = computed(() => ${'total'.repeat(20)}(${LONG_CALL}) + count());
const list = [computed(() => count(1))];
const draft = linked(() => count(2));
const drafts = [linked(() => count(3))];`,
  ],
  // A function of the file that writes, called in a computed and after an `await`, with long names
  [
    ErrorCode.NO_WRITE_IN_COMPUTED,
    `import { signal, computed } from 'thane';
const ${'total'.repeat(20)} = signal(0);
const ${'bump'.repeat(20)} = () => ${'total'.repeat(20)}(${LONG_CALL});
const ${'double'.repeat(20)} = computed(() => ${'bump'.repeat(20)}());`,
  ],
  [
    ErrorCode.ASYNC_WRITE_OUTSIDE_ACTION,
    `import { signal } from 'thane';
const ${'total'.repeat(20)} = signal(0);
function ${'finish'.repeat(20)}() { ${'total'.repeat(20)}(${LONG_CALL}); }
export const load = async () => {
  await fetch('/api');
  ${'finish'.repeat(20)}();
};`,
  ],
  // A function an effect returns: written in a return, and as a branch of a condition
  [
    ErrorCode.NO_RETURNED_CLEANUP,
    `import { effect } from 'thane';
effect(() => {
  return () => ${LONG_CALL};
});
effect(() => (ready ? () => ${LONG_CALL} : undefined));`,
  ],
  // An effect that writes what it reads, with another value each time
  [
    ErrorCode.NO_ENDLESS_EFFECT,
    `import { effect, signal } from 'thane';
const ${'total'.repeat(20)} = signal(0);
effect(() => ${'total'.repeat(20)}(${'total'.repeat(20)}() + 1));`,
  ],
  // A load that the app starts itself, in an action: of a call that stands by itself, and of one the action is given
  [
    ErrorCode.LOAD_IN_ACTION,
    `import { action, signal } from 'thane';
const ${'tasks'.repeat(20)} = signal(0);
const ${'load'.repeat(20)} = action(async () => {
  ${'tasks'.repeat(20)}(await ${'fetchTasks'.repeat(20)}());
});
${'load'.repeat(20)}();`,
  ],
  [
    ErrorCode.LOAD_IN_ACTION,
    `import { action, signal } from 'thane';
const ${'tasks'.repeat(20)} = signal(0);
const ${'load'.repeat(20)} = action(async (page: number) => {
  ${'tasks'.repeat(20)}(await fetchTasks(page));
});
${'load'.repeat(20)}(1);`,
  ],
  // An async computed a template shows, with nothing that shows its failure
  [
    ErrorCode.UNHANDLED_ASYNC_FAILURE,
    `import { computed, defineComponent, html } from 'thane';
export const App = defineComponent(() => {
  const user = computed(async () => 1);
  const ${'profile'.repeat(20)} = computed(async () => 2);
  return html\`<p>\${user()} \${${'profile'.repeat(20)}()}</p>\`;
});`,
  ],
  // One that is read again, with a `failed` template for all its failures
  [
    ErrorCode.UNHANDLED_ASYNC_FAILURE,
    `import { computed, defineComponent, html, when } from 'thane';
export const App = defineComponent(() => {
  const ${'profile'.repeat(20)} = computed(async () => 2);
  const again = () => ${'profile'.repeat(20)}.reload();
  return html\`\${when(${'profile'.repeat(20)}, html\`<p>in</p>\`, { failed: html\`<p>no</p>\` })}<p @click=\${again}>x</p>\`;
});`,
  ],
  [
    ErrorCode.UNHANDLED_ACTION_FAILURE,
    `import { action } from 'thane';
const save = action(async () => {});
const ${'rename'.repeat(20)} = action(async () => {});`,
  ],
  [
    ErrorCode.STALE_WRITE_AFTER_AWAIT,
    `import { action, signal } from 'thane';
const count = signal(0);
const ${'total'.repeat(20)} = signal(0);
export const like = action(async () => {
  const n = count();
  const ${'before'.repeat(10)} = ${'total'.repeat(20)}();
  await send();
  count(n + 1);
  ${'total'.repeat(20)}(${'before'.repeat(10)} + ${LONG_CALL});
});`,
  ],
  // The same, from a name a destructuring gave, which the fix cannot quote in the write
  [
    ErrorCode.STALE_WRITE_AFTER_AWAIT,
    `import { action, signal } from 'thane';
const ${'items'.repeat(20)} = signal([0]);
export const drop = action(async () => {
  const [first, ...${'rest'.repeat(20)}] = ${'items'.repeat(20)}();
  await send(first);
  ${'items'.repeat(20)}(${'rest'.repeat(20)});
});`,
  ],
  // A signal written when a promise settles, in each wording: in the function given to `.then()`, given to it
  // as the function, and after an `await`
  [
    ErrorCode.ASYNC_WRITE_OUTSIDE_ACTION,
    `import { signal } from 'thane';
const user = signal(0);
const ${'profile'.repeat(20)} = signal(0);
load().then((found) => user(found)).catch(() => ${'profile'.repeat(20)}(${LONG_CALL}));
load().then(user).finally(${'profile'.repeat(20)});
const reload = async () => {
  user(await load());
  ${'profile'.repeat(20)}(${LONG_CALL});
};
// The fix that quotes the load: by the signal's name, without one, with a long name, and with a long promise
const keep = (found: number) => user(found);
load().then((found) => keep(found));
load().then((found) => ${'profile'.repeat(20)}(found));
${LONG_CALL}.then((found) => user(found));
const refill = async () => keep(await ${LONG_CALL});`,
  ],
  // The same through a function of the file that is given the callback, in each wording
  [
    ErrorCode.ASYNC_WRITE_OUTSIDE_ACTION,
    `import { signal } from 'thane';
const ${'profile'.repeat(20)} = signal(0);
const ${'settle'.repeat(20)} = (load, done) => load.then(done);
const ${'keep'.repeat(20)} = (found) => ${'profile'.repeat(20)}(found);
${'settle'.repeat(20)}(load(), ${'keep'.repeat(20)});
${'settle'.repeat(20)}(load(), ${'profile'.repeat(20)});
${'settle'.repeat(20)}(load(), (found) => ${'profile'.repeat(20)}(${LONG_CALL}));
load().then(${'keep'.repeat(20)});`,
  ],
  // A fetch without the run's signal, in each wording: in a computed that has a name, in one that has none, and in
  // the load of a page
  [
    ErrorCode.FETCH_WITHOUT_SIGNAL,
    `import { computed } from 'thane';
const user = computed(async () => (await fetch(${LONG_CALL})).json());
const ${'profile'.repeat(20)} = computed(async () => fetch('/api/profile', { method: 'POST' }));
const list = [computed(async () => fetch('/api/list'))];
export const UserPage = definePage('/users/:id', async () => (await fetch('/api/user')).json(), UserSetup);
const ${'askFor'.repeat(20)} = (path: string) => fetch(path);
const ${'summary'.repeat(20)} = computed(async () => ${'askFor'.repeat(20)}('/api/summary'));
export const TeamPage = definePage('/teams/:id', async () => ${'askFor'.repeat(20)}('/api/team'), TeamSetup);`,
  ],
  [
    ErrorCode.PLAIN_READ_IN_ASYNC_COMPUTED,
    `import { computed } from 'thane';
const user = computed(async () => 1);
const ${'profile'.repeat(20)} = computed(async () => 2);
const team = computed(async () => user() + ${'profile'.repeat(20)}());
const list = [computed(async () => user())];`,
  ],
  // An optimistic value worked out from a read of its computed, in each wording: a value, with a key and without
  // one, and a function that reads the computed in place of the value it is given
  [
    ErrorCode.OPTIMISTIC_READS_ITS_COMPUTED,
    `import { action, computed } from 'thane';
const ${'profile'.repeat(20)} = computed(async () => 1);
const list = computed(async () => [1]);
export const save = action(async (id: number) => {
  ${'profile'.repeat(20)}.optimistic(${'profile'.repeat(20)}() + ${LONG_CALL});
  list.optimistic([...list(), id], { key: id });
  list.optimistic((rows) => [...list(), ...rows]);
});`,
  ],
  // A computed that reads a name declared after it, in each wording: a computed and a linked signal that have a
  // name, and a computed that has none
  [
    ErrorCode.COMPUTED_READS_LATER_DECLARATION,
    `import { computed, linked, signal } from 'thane';
const ${'profile'.repeat(20)} = computed(() => ${'total'.repeat(20)}() * 2);
const draft = linked(() => ${'total'.repeat(20)}());
const list = [computed(() => ${'total'.repeat(20)}())];
const ${'total'.repeat(20)} = signal(1);`,
  ],
  // What a computed makes, in each wording: a signal and an effect, in a computed and a linked signal that have a
  // long name, and in a computed that has none
  [
    ErrorCode.NO_SIGNAL_IN_COMPUTED,
    `import { computed, effect, linked, signal } from 'thane';
const items = signal([1]);
const ${'profile'.repeat(20)} = computed(() => items().map((item) => signal(${LONG_CALL})));
const draft = linked(() => { effect(() => items()); return items(); });
const list = [computed(() => signal(1))];`,
  ],
  // A template in a directive that is made outside a template
  [ErrorCode.REQUIRE_CONST_TAGGED_TEMPLATES, 'const panel = when(open(), html`<p>on</p>`);'],
  // A signal without its call outside a template, in each wording: a condition, a text and a request
  [
    ErrorCode.NO_UNCALLED_SIGNAL,
    `import { signal } from 'thane';
const ${'total'.repeat(20)} = signal(0);
const none = () => !${'total'.repeat(20)};
const url = () => \`/api?q=\${${'total'.repeat(20)}}\`;
const body = () => JSON.stringify({ ${'total'.repeat(20)}, more: [${'total'.repeat(20)}] });`,
  ],
  // What a computed, a linked signal and an effect read once, in each wording, and a plain variable that changes
  [
    ErrorCode.NO_SNAPSHOT_IN_TEMPLATE,
    `import { computed, defineComponent, effect, linked, signal, html } from 'thane';
const ${'total'.repeat(20)} = signal(0);
const ${'loaded'.repeat(20)} = ${'total'.repeat(20)}() + ${LONG_CALL};
export const App = defineComponent(({ props: { label } }) => {
  let ${'clicks'.repeat(20)} = 0;
  const ${'first'.repeat(20)} = ${'total'.repeat(20)}() + ${LONG_CALL};
  const next = computed(() => ${'first'.repeat(20)} + 1);
  const draft = linked(() => label);
  effect(() => log(${'loaded'.repeat(20)}));
  const add = () => { ${'clicks'.repeat(20)}++; };
  return html\`<p @click=\${add}>\${${'clicks'.repeat(20)}} \${next()} \${draft()}</p>\`;
});`,
  ],
  // What was read before the `await`, written back as it was
  [
    ErrorCode.STALE_WRITE_AFTER_AWAIT,
    `import { action, signal } from 'thane';
const ${'items'.repeat(20)} = signal([0]);
export const drop = action(async () => {
  const ${'before'.repeat(20)} = ${'items'.repeat(20)}();
  await send(1);
  ${'items'.repeat(20)}(${'before'.repeat(20)});
});`,
  ],
  // An optimistic value worked out from its computed through a name: a `const`, and a computed that is called
  [
    ErrorCode.OPTIMISTIC_READS_ITS_COMPUTED,
    `import { action, computed } from 'thane';
const ${'profile'.repeat(20)} = computed(async () => 1);
const ${'shown'.repeat(20)} = computed(() => ${'profile'.repeat(20)}() + 1);
export const save = action(async () => {
  const ${'next'.repeat(20)} = ${'profile'.repeat(20)}() + ${LONG_CALL};
  ${'profile'.repeat(20)}.optimistic(${'next'.repeat(20)});
  ${'profile'.repeat(20)}.optimistic(${'shown'.repeat(20)}());
});`,
  ],
];

/** Templates of `App`, with what its setup declares for them, that the compiler stops at */
/** A setup that declares an async computed, which `when()` is given itself */
const ASYNC = 'const user = computed(async () => 1);';

/** A template whose when() gives options with a condition (THANE014), which only the type of the condition says */
const OPTIONS_WITH_A_CONDITION = `<div>\${when(${LONG_CALL}, html\`a\`, { loading: html\`<p>${LONG_TEXT}</p>\` })}</div>`;

const TEMPLATE: readonly (readonly [code: ErrorCode, template: string, setup?: string])[] = [
  [ErrorCode.FOREIGN_NAME, '<img :src=${open()} />'],
  [ErrorCode.FOREIGN_NAME, '<input .value=${label()} />'],
  [ErrorCode.FOREIGN_NAME, '<button ?disabled=${open()}>Save</button>'],
  // The two attributes JSX has another name for
  [ErrorCode.FOREIGN_NAME, `<${'section-'.repeat(8)}x className="wide">\${open()}</${'section-'.repeat(8)}x>`],
  [ErrorCode.FOREIGN_NAME, '<label htmlFor="name">${open()}</label>'],
  [ErrorCode.FOREIGN_NAME, `<button @click="${LONG_CALL}">\${open()}</button>`],
  [ErrorCode.FOREIGN_NAME, `<form @submit.prevent><button @click>\${open()}</button></form>`],
  [ErrorCode.FOREIGN_NAME, '<button @click>${open()}</button>'],
  [ErrorCode.FOREIGN_NAME, `<p v-${'if'.repeat(40)}="open">\${open()}</p>`],
  [ErrorCode.TEMPLATE_STRUCTURE, '<div><slot></slot>${open()}</div>'],
  [ErrorCode.TEMPLATE_STRUCTURE, '<p>${open()}<div>${open()}</div></p>'],
  // A two-way binding of a radio button, and the value of a checkbox
  [ErrorCode.DIRECTIVE_ATTRIBUTE, '<input type="radio" bind:checked=${open} />'],
  [ErrorCode.DIRECTIVE_ATTRIBUTE, '<input type="checkbox" bind:value=${label} />'],
  [ErrorCode.DIRECTIVE_ATTRIBUTE, '<input type="radio" bind:group=${label} />'],
  [ErrorCode.DIRECTIVE_ATTRIBUTE, '<div bind:this=${label}>${open()}</div>'],
  // A value bound to an attribute the browser runs as a script
  [ErrorCode.FOREIGN_NAME, '<button onDeviceOrientationAbsolute=${label()}>Save</button>'],
  [ErrorCode.REPEAT_ROW_ROOT, '<ul>${repeat(items(), (item) => html`<li>${item.label}</li><li>${item.id}</li>`)}</ul>'],
  [
    ErrorCode.REPEAT_ROW_ROOT,
    '<ul>${repeat(items(), (item) => html`${when(item.on, html`<li>on</li>`, html`<li>off</li>`)}`)}</ul>',
  ],
  [
    ErrorCode.REPEAT_ROW_ROOT,
    '<ul>${repeat(items(), (item) => html`<li>${item.label}</li>${when(item.on, html`<b>on</b>`)}`)}</ul>',
  ],
  [ErrorCode.TEMPLATE_STRUCTURE, '<div><b>${open()}</div>after'],
  [ErrorCode.TEMPLATE_STRUCTURE, '<table><div>${open()}</div></table>'],
  [ErrorCode.TEMPLATE_STRUCTURE, '<table>text<tr><td>${open()}</td></tr></table>'],
  [ErrorCode.TEMPLATE_STRUCTURE, '<select><div>${open()}</div></select>'],
  [ErrorCode.TEMPLATE_STRUCTURE, '<a href="/one"><a href="/two">${open()}</a></a>'],
  [ErrorCode.TEMPLATE_STRUCTURE, '<b><i>${open()}</b>after'],
  [ErrorCode.TEMPLATE_STRUCTURE, '<button>Home</button><tr @click=${go}><td>x</td></tr>'],
  [ErrorCode.TEMPLATE_STRUCTURE, '<body title=${open()}><p>x</p></body>'],
  [ErrorCode.TEMPLATE_STRUCTURE, '<form><form @submit=${go}><input /></form></form>'],
  [ErrorCode.TEMPLATE_STRUCTURE, '<col /><div title=${open()}>x</div>'],
  [ErrorCode.TEMPLATE_STRUCTURE, '<button @click=${go} @click=${go}>x</button>'],
  [ErrorCode.TEMPLATE_STRUCTURE, '<input value="x" value=${open()} />'],
  [ErrorCode.TEMPLATE_STRUCTURE, '<p title="a" title=${open()}>x</p>'],
  // An end tag that ends nothing, the end of a fragment as JSX writes one, an element that is not void closed
  // with `/>`, and a component written as an element
  [ErrorCode.TEMPLATE_STRUCTURE, `<div><${'section-'.repeat(8)}x>\${open()}</div></${'section-'.repeat(8)}x>`],
  [ErrorCode.TEMPLATE_STRUCTURE, '<><p>${open()}</p></>'],
  // HTML in a branch that stands in an svg, and in one that stands in MathML
  [ErrorCode.TEMPLATE_STRUCTURE, '<svg>${when(open(), html`<div>${open()}</div>`)}</svg>'],
  [ErrorCode.TEMPLATE_STRUCTURE, '<math>${when(open(), html`<div>${open()}</div>`)}</math>'],
  [ErrorCode.TEMPLATE_STRUCTURE, `<p title="&${'zwnj'.repeat(20)};\${open()}">x</p>`],
  [ErrorCode.TEMPLATE_STRUCTURE, `<section><${'section-'.repeat(8)}x class="spacer" /><p>\${open()}</p></section>`],
  [ErrorCode.TEMPLATE_STRUCTURE, `<p><${'Badge'.repeat(12)} count=\${open()} /></p>`],
  // A template that ends inside a quoted value, a tag and a comment
  [ErrorCode.TEMPLATE_STRUCTURE, `<p ${'data-label'.repeat(8)}="one>\${open()}</p>`],
  [ErrorCode.TEMPLATE_STRUCTURE, `<p>\${open()}</p><section class="${'wide '.repeat(40)}" @click=\${go}`],
  [ErrorCode.TEMPLATE_STRUCTURE, `<p>\${open()}</p><!-- ${'a note '.repeat(40)}`],
  [ErrorCode.REPEAT_ARGUMENTS, list(LONG_CALL)],
  [ErrorCode.REPEAT_ARGUMENTS, list('{ ...options }')],
  [ErrorCode.REPEAT_ARGUMENTS, list(`{ key: ${LONG_CALL} }`)],
  [ErrorCode.REPEAT_ARGUMENTS, list(`{ empty: ${LONG_CALL} }`)],
  [ErrorCode.REPEAT_ARGUMENTS, list(`{ ${'trackBy'.repeat(30)}: (item) => item.id }`)],
  [ErrorCode.REPEAT_ARGUMENTS, list('null, (item) => item.id')],
  // A repeat() without a row, and a row in each way that is not an arrow function of two names and a template
  [ErrorCode.REPEAT_ARGUMENTS, `<ul>\${repeat(${LONG_CALL})}</ul>`],
  [ErrorCode.REPEAT_ARGUMENTS, `<ul>\${repeat(items(), ${LONG_CALL})}</ul>`],
  [
    ErrorCode.REPEAT_ARGUMENTS,
    `<ul>\${repeat(items(), (item) => { const label = ${LONG_CALL}; return html\`<li>\${label}</li>\`; })}</ul>`,
  ],
  [
    ErrorCode.REPEAT_ARGUMENTS,
    `<ul>\${repeat(items(), (item, index, ${'everyItemOfTheList'.repeat(5)}) => html\`<li>\${item.label}</li>\`)}</ul>`,
  ],
  [
    ErrorCode.REPEAT_ARGUMENTS,
    `<ul>\${repeat(items(), ({ ${'label'.repeat(12)}: text, id }) => html\`<li>\${text}</li>\`)}</ul>`,
  ],
  [
    ErrorCode.REPEAT_ARGUMENTS,
    `<ul>\${repeat(items(), (item = ${LONG_CALL}) => html\`<li>\${item.label}</li>\`)}</ul>`,
  ],
  [ErrorCode.REPEAT_EMPTY_TEMPLATE_SHAPE, list(`{ empty: html\`<li>\${${LONG_CALL}}</li>\` }`)],
  [ErrorCode.REPEAT_EMPTY_TEMPLATE_SHAPE, list(`{ empty: html\`<li>no</li><li>${'items '.repeat(40)}</li>\` }`)],
  [ErrorCode.BINDING_NAME_COLLISION, '<p>${_subs()}</p>', 'const _subs = signal(1);'],
  [
    ErrorCode.BINDING_NAME_COLLISION,
    '<p title=${_b0()}>${_subs()}</p>',
    'const _subs = signal(1);\nconst _b0 = signal(2);',
  ],
  [ErrorCode.WHEN_ARGUMENTS, `<div>\${when(${LONG_CALL})}</div>`],
  [ErrorCode.WHEN_ARGUMENTS, `<div>\${when(open(), html\`a\`, html\`b\`, html\`c\`, ${LONG_CALL})}</div>`],
  [ErrorCode.WHEN_ARGUMENTS, `<div>\${when(open(), ${LONG_TEXT})}</div>`],
  [ErrorCode.WHEN_ARGUMENTS, '<div>${when(open(), html`a`, "b")}</div>'],
  [ErrorCode.WHEN_ARGUMENTS, `<div>\${when(open(), html\`a\`, html\`\${when(${LONG_CALL}, html\`b\`)}\`)}</div>`],
  [ErrorCode.WHEN_ARGUMENTS, `<div>\${when(${LONG_CALL}, (a, b) => html\`<p>\${a}</p>\`)}</div>`],
  [ErrorCode.WHEN_ARGUMENTS, '<div>${when(open(), (value) => { return html`<p>${value}</p>`; })}</div>'],
  [ErrorCode.WHEN_ARGUMENTS, `<div>\${when(${LONG_CALL}, () => html\`<p>a</p>\`)}</div>`],
  // A function that takes nothing and gives one when(): its fix is that when() as the branch
  [ErrorCode.WHEN_ARGUMENTS, `<div>\${when(${LONG_CALL}, () => html\`\${when(open(), html\`<p>a</p>\`)}\`)}</div>`],
  // when() for an async computed, in each wording: an option it does not have (with and without one close to
  // it), options not written out, a third argument that is no options, a state and a ready that are no
  // templates, and a ready that is a function of two parameters
  [ErrorCode.WHEN_ARGUMENTS, `<div>\${when(user, html\`a\`, { ${'pending'.repeat(20)}: html\`b\` })}</div>`, ASYNC],
  [ErrorCode.WHEN_ARGUMENTS, '<div>${when(user, html`a`, { loadin: html`b` })}</div>', ASYNC],
  [ErrorCode.WHEN_ARGUMENTS, `<div>\${when(user, html\`a\`, { ...${LONG_CALL} })}</div>`, ASYNC],
  [ErrorCode.WHEN_ARGUMENTS, `<div>\${when(user, html\`a\`, ${LONG_CALL})}</div>`, ASYNC],
  [ErrorCode.WHEN_ARGUMENTS, `<div>\${when(user, html\`a\`, { loading: ${LONG_CALL} })}</div>`, ASYNC],
  [ErrorCode.WHEN_ARGUMENTS, `<div>\${when(user, ${LONG_CALL}, { failed: html\`b\` })}</div>`, ASYNC],
  [ErrorCode.WHEN_ARGUMENTS, `<div>\${when(user, (a, b) => html\`<p>\${${LONG_CALL}}</p>\`)}</div>`, ASYNC],
  [ErrorCode.EVENT_MODIFIER, '<a @click.prevnet=${go}>x</a>'],
  [ErrorCode.EVENT_MODIFIER, '<a @click.=${go}>x</a>'],
  [ErrorCode.EVENT_MODIFIER, '<a @=${go}>x</a>'],
  [ErrorCode.TEMPLATE_STRUCTURE, '<button@click=${go}>x</button>'],
  [ErrorCode.EVENT_MODIFIER, '<div @wheel.passive.prevent=${go}></div>'],
  [ErrorCode.TAG_VALUE, `<input \${${LONG_CALL}} />`],
  [ErrorCode.TAG_VALUE, '<ul>${repeat(items(), (item) => html`<li ${input}>${item.id}</li>`)}</ul>'],
  // A when() in a tag, in each wording: with the line to write, with a line cut short, and with the form to write
  [ErrorCode.TAG_VALUE, '<p class="a" ${when(open())}>Hello</p>'],
  [ErrorCode.TAG_VALUE, `<div class="${'panel '.repeat(40)}" \${when(${LONG_CALL})}><p>${LONG_TEXT}</p></div>`],
  [ErrorCode.TAG_VALUE, '<p ${when(open(), html`<b>x</b>`)}>Hello</p>'],
  [ErrorCode.DIRECTIVE_ATTRIBUTE, `<input bind:${'text'.repeat(40)}=\${open} />`],
  [ErrorCode.DIRECTIVE_ATTRIBUTE, '<p class:on>x</p>'],
  [
    ErrorCode.DIRECTIVE_ATTRIBUTE,
    `<${'section-'.repeat(8)}x class="wide \${label()}" class:${'on'.repeat(40)}=\${open()}>x</${'section-'.repeat(8)}x>`,
  ],
  [ErrorCode.FOREIGN_NAME, '<input onChange=${go} />'],
  [ErrorCode.EVENT_MODIFIER, '<input @keyDown=${go} />'],
  // A row and a branch that call something
  [
    ErrorCode.REPEAT_ROW_ROOT,
    `<ul>\${repeat(items(), (item) => ${'row'.repeat(20)}(item))}</ul>`,
    `const ${'row'.repeat(20)} = (item) => A;`,
  ],
  [ErrorCode.WHEN_ARGUMENTS, `<div>\${when(open(), (on) => Card({ on, title: ${LONG_TEXT} }))}</div>`],
  [ErrorCode.MAYBE_MISSING_SIGNAL, '<p>${found?.().title}</p>'],
  [ErrorCode.MAYBE_MISSING_SIGNAL, '<p>${found && found().title}</p>'],
  [ErrorCode.TEMPLATE_STRUCTURE, `<textarea>\${${LONG_CALL}}</textarea>`],
  [ErrorCode.TEMPLATE_STRUCTURE, `<title>\${${LONG_CALL}}</title>`],
  [ErrorCode.TEMPLATE_STRUCTURE, `<style>p { color: \${${LONG_CALL}}; }</style>`],
  [ErrorCode.TEMPLATE_STRUCTURE, `<script>\${${LONG_CALL}}</script>`],
  // JavaScript control flow of templates, in each wording: the line to write, and the form to write when the
  // line would be too long for a sentence
  [ErrorCode.NO_NESTED_HTML_TAGS, '<div>${open() && html`<p>on</p>`}</div>'],
  // Text written after && in content: a fix that fits its line, and one that does not
  [ErrorCode.NO_NESTED_HTML_TAGS, '<div>${open() && "on"}</div>'],
  [ErrorCode.NO_NESTED_HTML_TAGS, `<div>\${${LONG_CALL} && ${LONG_TEXT}}</div>`],
  [ErrorCode.NO_NESTED_HTML_TAGS, `<div>\${${LONG_CALL} ? html\`<p>on</p>\` : ${LONG_TEXT}}</div>`],
  [ErrorCode.NO_NESTED_HTML_TAGS, '<ul>${items().map((item) => html`<li>${item.label}</li>`)}</ul>'],
  [
    ErrorCode.NO_NESTED_HTML_TAGS,
    `<ul>\${items().filter(() => ${LONG_CALL}).map((item) => html\`<li>\${item.label}</li>\`)}</ul>`,
  ],
];

/**
 * A module the type check reports as the build's own (THANE419), in each wording: a computed over two signals,
 * over one and over none, and a read-only signal that is no computed
 */
const WRITES = `import { signal, computed, type ReadonlySignal } from 'thane';
const price = signal(1);
const quantity = signal(2);
const ${'total'.repeat(20)} = computed(() => price() * quantity());
const double = computed(() => price() * 2);
const more = computed(() => double() + 1);
const exposed: ReadonlySignal<number> = price;
${'total'.repeat(20)}(1);
double(2);
more(3);
exposed(4);
`;

/**
 * A component the type check reports as the build's own (THANE414), in each wording it has: a value, the
 * condition of a `when()` and the list of a `repeat()`, each a signal that only its type makes one
 */
const UNCALLED = `import { defineComponent, signal, when, repeat, html } from 'thane';
const store = { ${'total'.repeat(20)}: signal(1), open: signal(false), names: signal<string[]>([]) };
export const App = defineComponent(
  () => html\`<p>\${store.${'total'.repeat(20)}}</p>\${when(store.open, html\`<b>x</b>\`)}<ul>\${repeat(store.names, (name) => html\`<li>\${name}</li>\`)}</ul>\`,
);
`;

/**
 * An app the type check reports links of (THANE437), in each wording: a path that no route has, written out and as
 * one of several a value may have, and a route's pattern
 */
const DEAD_LINKS: Readonly<Record<string, string>> = {
  'src/main.ts': `import { defineComponent, html, mount } from 'thane';
import { routes } from './routes.js';
const to = Math.random() > 1 ? '/${'nowhere-'.repeat(20)}' : '/gone';
const Shell = defineComponent(
  () => html\`<a href="/${'nowhere-'.repeat(20)}">a</a><a href=\${to}>b</a><a href="/users/:id/${'posts-'.repeat(20)}">c</a>\`,
);
mount(Shell, { routes });
`,
  'src/routes.ts': `import { defineComponent, html } from 'thane';
import { defineRoutes } from 'thane/router';
const Page = defineComponent(() => html\`<p>x</p>\`);
export const routes = defineRoutes({ '/users/:id': { component: Page }, notFound: { component: Page } });
`,
  '.thane/types/routes.d.ts':
    "import 'thane/router';\ndeclare global { namespace ThaneTypeRegistry { interface RouteTables { a: { routePaths: '/users/:id' } } } }\n",
};

/** A module that means a component's element and does not name it (THANE438), in each wording */
const [PLACED, OWN] = ['Panel'.repeat(20), 'Shell'.repeat(20)];
const selectorOf = (name: string): string => name.replace(/(?<=[a-z])(?=[A-Z])/g, '-').toLowerCase();
const SELECTORS = `const ${OWN} = defineComponent(() => ({
  template: html\`<p class="_${selectorOf(PLACED)}">\${${PLACED}()}</p>\`,
  styles: css\`._${selectorOf(PLACED)} {} .${selectorOf(PLACED)} {} ${selectorOf(OWN)} {}\`,
}));`;

/**
 * Modules with an async computed the compiler stops at (THANE426), in each wording: a `for await` and an
 * `await using` in one, and a generator given to one with a name and to one without
 */
const STREAMS: readonly string[] = [
  `const ${'prices'.repeat(20)} = computed(async () => {\n  for await (const price of feed()) return price;\n});`,
  'const rows = computed(async () => {\n  await using connection = await open();\n  return connection.rows();\n});',
  'const prices = computed(async function* () {\n  yield 1;\n});',
  'use(computed(async function* () {\n  yield 1;\n}));',
];

/** Modules with an optimistic value that is not given in the function of an action (THANE425): the compiler stops at it */
const OUTSIDE_ACTION: readonly string[] = [
  `const ${'profile'.repeat(8)} = computed(async () => api.user());\n${'profile'.repeat(8)}.optimistic('Ada');`,
  "const user = computed(async () => api.user());\nconst guess = (name: string) => user.optimistic(name);\nconst rename = action(async () => guess('Ada'));",
];

/** A module that passes `computed` a function by name (THANE429), which only the type of the call says */
const BY_NAME = `import { computed } from 'thane';\nconst user = computed(loadUser);\nconst other = computed(${LONG_CALL});`;

/** Effects that return what only its type says is a function (THANE428): a call as the body, and a function by name */
const BY_TYPE = `import { effect } from 'thane';\neffect(() => source.subscribe(${LONG_CALL}));\neffect(${LONG_CALL});`;

/** An action whose failure a `catch` waits for (THANE421), known for one by its declaration */
const CAUGHT = `import { action } from 'thane';
const ${'rename'.repeat(20)} = action(async () => {});
export const save = async () => {
  try {
    await ${'rename'.repeat(20)}(${LONG_TEXT});
  } catch {
    say('Not saved');
  }
};`;

/** Values that are templates by their type alone (THANE403): a name, and a call */
const TEMPLATE_VALUES = `<p>\${${'panel'.repeat(20)}}</p><p>\${${LONG_CALL}}</p>`;

/**
 * Changes of what a signal holds (THANE434), which only the type of each value says, in each wording: a method of
 * each kind, an assignment to the value, to an item and further down, and a change of what a computed holds
 */
const IN_PLACE = `import { computed, signal } from 'thane';
const ${'rows'.repeat(20)} = signal([{ done: false, by: { name: '' } }]);
const ${'shown'.repeat(20)} = computed(() => ${'rows'.repeat(20)}());
export const change = (key) => {
${['sort', 'push', 'unshift', 'pop', 'shift', 'splice', 'set'].map((name) => `  ${'rows'.repeat(20)}().${name}(${LONG_CALL});`).join('\n')}
  ${'rows'.repeat(20)}()[key] = 1;
  ${'rows'.repeat(20)}().at(0).done = true;
  ${'rows'.repeat(20)}().at(0).by.name = ${LONG_TEXT};
  ${'shown'.repeat(20)}().push(1);
};`;

/** Every diagnostic the fixtures made the compiler report, and the ones that were located by the compiler */
const reported: Diagnostic[] = [];
const located: Diagnostic[] = [];
/** A fixture that did not report under its code, as `code: what it did instead` */
const missed: string[] = [];

const FILE = join(process.cwd(), 'src', 'pages', 'home.ts');

/** A type check that read the file and has no kind for anything in it: a rule then decides from syntax */
const NO_KINDS: CalleeKinds = {
  ...UNTYPED,
  has: () => true,
};

const lint = (source: string): Diagnostic[] => {
  const file = parse(FILE, source);
  return allRules.flatMap((rule) => rule.check(file, FILE, NO_KINDS));
};

/** `run` with the console quiet: the compiler also prints what it reports */
const quietly = async <T>(run: () => T | Promise<T>): Promise<T> => {
  const saved = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  console.log = console.info = console.warn = console.error = () => {};
  try {
    return await run();
  } finally {
    Object.assign(console, saved);
  }
};

let compiled = 0;
const compile = (source: string, types?: CalleeKinds): Promise<Diagnostic[]> =>
  quietly(() => {
    const file = join(process.cwd(), 'src', 'pages', `shape-${compiled++}.ts`);
    try {
      transformDefineComponentSource(source, file, { components: new Map(), fragments: new Map() }, { types });
      return [];
    } catch (error) {
      if (!(error instanceof TemplateError)) throw error;
      return error.all().map((one) => one.toDiagnostic(file));
    }
  });

/** What `run` hands the logger; a build that fails rejects, after it has logged why */
const logged = async (run: () => Promise<unknown>, rejects: boolean): Promise<Diagnostic[]> => {
  const seen: Diagnostic[] = [];
  const diagnostic = logger.diagnostic.bind(logger);
  logger.diagnostic = (d) => void seen.push(d);
  try {
    const outcome = await quietly(() =>
      run().then(
        () => 'resolved',
        () => 'rejected',
      ),
    );
    expect(outcome).toBe(rejects ? 'rejected' : 'resolved');
  } finally {
    logger.diagnostic = diagnostic;
  }
  return seen;
};

/** A build of two pages with one name, in two files: each one's selector is derived from it */
const sharedPageSelector = (): Promise<unknown> => {
  const page = (pattern: string): string =>
    `import { definePage } from 'thane';\nexport const UserPage = definePage('${pattern}', () => html\`<p></p>\`);\n`;
  return buildAndReadJs(
    "import { mount } from 'thane';\nimport { defineRoutes } from 'thane/router';\n" +
      "import { UserPage as First } from './first.js';\nimport { UserPage as Second } from './second.js';\n" +
      "mount(defineRoutes({ '/a': { component: First }, '/b': { component: Second }, notFound: { component: First } }));\n",
    {
      extraFiles: { 'src/first.ts': page('/a'), 'src/second.ts': page('/b') },
      config: { strictTypeCheck: false },
    },
  );
};

/** A build of a component that is placed by its tag, as Angular places one */
const placedByTag = (): Promise<unknown> =>
  buildAndReadJs(
    "import { defineComponent, mount } from 'thane';\nimport { TodoItem } from './item.js';\n" +
      'export const App = defineComponent(() => html`<ul>${TodoItem()}<li><todo-item></todo-item></li></ul>`);\nmount(App);\n',
    {
      extraFiles: {
        'src/item.ts':
          "import { defineComponent } from 'thane';\nexport const TodoItem = defineComponent(() => html`<p>a</p>`);\n",
      },
      config: { strictTypeCheck: false },
    },
  );

/** A build of a component that stands in an svg, or in MathML, whose name is too long for its message */
const placedIn = (root: string): Promise<unknown> =>
  buildAndReadJs(
    "import { defineComponent, html, mount } from 'thane';\n" +
      `const ${'Kid'.repeat(20)} = defineComponent(() => html\`<p>a</p>\`);\n` +
      `const App = defineComponent(() => html\`<${root}>\${${'Kid'.repeat(20)}()}</${root}>\`);\nmount(App);\n`,
    { config: { strictTypeCheck: false } },
  );

/** A build of two components with one selector: the one derived from the name both have, in two files */
const sharedSelector = (): Promise<unknown> => {
  const card = (name: string): string =>
    "import { defineComponent } from 'thane';\n" +
    'const Row = defineComponent(() => ({ template: html`<i></i>` }));\n' +
    `export const ${name} = defineComponent(() => ({ template: html\`<p>\${Row()}</p>\` }));\n`;
  return buildAndReadJs(
    "import { defineComponent, mount } from 'thane';\nimport { First } from './first.js';\nimport { Second } from './second.js';\n" +
      'export const Both = defineComponent(() => ({ template: html`${First()}${Second()}` }));\nmount(Both);\n',
    {
      extraFiles: { 'src/first.ts': card('First'), 'src/second.ts': card('Second') },
      config: { strictTypeCheck: false },
    },
  );
};

let scratch = '';

beforeAll(async () => {
  const take = (code: ErrorCode, found: Diagnostic[], into: Diagnostic[][]): void => {
    if (!found.some((d) => d.code === code)) {
      missed.push(`${code}: ${found.map((d) => `${d.code} ${d.message}`).join(' | ') || 'nothing reported'}`);
    }
    for (const pool of into) pool.push(...found);
  };
  for (const [code, source] of LINT) take(code, lint(source), [reported, located]);
  for (const [code, template, setup] of TEMPLATE) {
    take(code, await compile(component(template, { setup })), [reported, located]);
  }

  // The type check's word for the condition: no async computed
  take(ErrorCode.WHEN_ARGUMENTS, await compile(component(OPTIONS_WITH_A_CONDITION), NO_KINDS), [reported, located]);

  for (const statements of STREAMS) {
    const source = `import { computed } from 'thane';\n${statements}`;
    const file = parse(FILE, source);
    let found: Diagnostic[] = [];
    try {
      asyncComputedEdits(file, FILE);
    } catch (error) {
      if (!(error instanceof TemplateError)) throw error;
      found = [error.toDiagnostic(FILE)];
    }
    take(ErrorCode.ASYNC_COMPUTED_STREAM, found, [reported, located]);
  }
  for (const statements of OUTSIDE_ACTION) {
    const source = `import { action, computed } from 'thane';\n${statements}`;
    const file = parse(FILE, source);
    let found: Diagnostic[] = [];
    try {
      optimisticEdits(file, FILE);
    } catch (error) {
      if (!(error instanceof TemplateError)) throw error;
      found = [error.toDiagnostic(FILE)];
    }
    take(ErrorCode.OPTIMISTIC_OUTSIDE_ACTION, found, [reported, located]);
  }
  // The type check's word for each call: an async computed
  const asyncCalls: CalleeKinds = { ...NO_KINDS, kindAt: () => 'async-computed' };
  const byName = parse(FILE, BY_NAME);
  take(ErrorCode.ASYNC_COMPUTED_BY_NAME, asyncComputedByName.check(byName, FILE, asyncCalls), [reported, located]);
  // Without a type check: what the file declares as an action is one
  const caught = parse(FILE, CAUGHT);
  take(ErrorCode.UNHANDLED_ACTION_FAILURE, unhandledActionFailure.check(caught, FILE, UNTYPED), [reported, located]);
  // The type check's word for a value of a template: a template
  const templates: CalleeKinds = { ...NO_KINDS, isTemplate: () => true };
  take(ErrorCode.REQUIRE_CONST_TAGGED_TEMPLATES, await compile(component(TEMPLATE_VALUES), templates), [
    reported,
    located,
  ]);
  // The type check's word for what is changed: plain data, which one name holds as a signal and one as a computed
  const inPlace = parse(FILE, IN_PLACE);
  const held: CalleeKinds = {
    ...NO_KINDS,
    isData: () => true,
    kindAt: (_file, start, end) => {
      const name = IN_PLACE.slice(start, end);
      return /^(?:rows)+$/.test(name) ? 'signal' : /^(?:shown)+$/.test(name) ? 'readonly-signal' : 'unknown';
    },
  };
  take(ErrorCode.NO_CHANGE_IN_PLACE, noChangeInPlace.check(inPlace, FILE, held), [reported, located]);
  // The type check's word for what each effect returns: a function
  const functions: CalleeKinds = { ...NO_KINDS, mayBeFunction: () => true };
  const byType = parse(FILE, BY_TYPE);
  take(ErrorCode.NO_RETURNED_CLEANUP, noReturnedCleanup.check(byType, FILE, functions), [reported, located]);

  // The scan's word for the components of the project: the one the module declares, and the one it places
  const project = [PLACED, OWN].map((name): ComponentDefinition => ({
    name,
    selector: selectorOf(name),
    filePath: FILE,
    exported: true,
  }));
  const selectors = await componentSelectors(parse(FILE, SELECTORS), componentNames(project), async () => undefined);
  take(ErrorCode.COMPONENT_SELECTOR, selectors, [reported, located]);

  take(ErrorCode.SHARED_SELECTOR, await logged(sharedSelector, true), [reported, located]);
  take(ErrorCode.SHARED_SELECTOR, await logged(sharedPageSelector, true), [reported, located]);
  take(ErrorCode.TEMPLATE_STRUCTURE, await logged(placedByTag, true), [reported, located]);
  for (const root of ['svg', 'math'])
    take(ErrorCode.TEMPLATE_STRUCTURE, await logged(() => placedIn(root), true), [reported, located]);

  // The type check without a tsconfig.json, and with one that cannot be read: both stop the build
  scratch = mkdtempSync(join(tmpdir(), 'thane-shape-'));
  const unreadable = join(scratch, 'unreadable');
  mkdirSync(unreadable);
  writeFileSync(join(unreadable, 'tsconfig.json'), '{ "compilerOptions": ');
  for (const projectRoot of [join(scratch, 'none'), unreadable]) {
    mkdirSync(projectRoot, { recursive: true });
    const run = (): Promise<void> => runTypeCheck({ strict: false, projectRoot });
    take(ErrorCode.FILE_NOT_FOUND, await logged(run, true), [reported]);
  }

  // A build whose entry the type check did not read: its tsconfig.json includes another folder
  const unread = (): Promise<unknown> =>
    buildAndReadJs('export const n = 1;\n', {
      extraFiles: {
        'tsconfig.json': TEST_TSCONFIG.replace('./src/**/*.ts', './lib/**/*.ts'),
        'lib/a.ts': 'export const a = 1;\n',
      },
    });
  take(ErrorCode.UNCHECKED_SOURCE, await logged(unread, true), [reported]);

  // The type check of a project that writes its computeds
  const writes = await createTempProject(WRITES);
  try {
    const run = (): Promise<void> => runTypeCheck({ strict: true, projectRoot: writes.root });
    take(ErrorCode.NO_WRITE_TO_COMPUTED, await logged(run, true), [reported, located]);
  } finally {
    await removeTempProject(writes);
  }

  // The type check of a project whose template is given signals without their calls
  const uncalled = await createTempProject(UNCALLED);
  try {
    const run = (): Promise<void> => runTypeCheck({ strict: true, projectRoot: uncalled.root });
    take(ErrorCode.NO_UNCALLED_SIGNAL, await logged(run, true), [reported, located]);
  } finally {
    await removeTempProject(uncalled);
  }

  // The type check of an app with links that go nowhere
  const { 'src/main.ts': shell, ...others } = DEAD_LINKS;
  const dead = await createTempProject(shell!, others);
  try {
    const run = (): Promise<void> => runTypeCheck({ strict: true, projectRoot: dead.root });
    take(ErrorCode.NO_DEAD_LINK, await logged(run, true), [reported, located]);
  } finally {
    await removeTempProject(dead);
  }
}, 120_000);

afterAll(() => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

describe('every diagnostic', () => {
  test('each fixture is reported under its code', () => {
    expect(missed).toEqual([]);
  });

  test(`says what is wrong and what to write instead, a sentence each, of at most ${MAX} characters`, () => {
    const faults: string[] = [];
    for (const { code, message, fix } of reported) {
      for (const [name, sentence] of [
        ['message', message],
        ['fix', fix],
      ] as const) {
        const fault = !sentence
          ? 'is missing'
          : sentence.length > MAX
            ? `is ${sentence.length} characters long`
            : !/[.…]$/.test(sentence)
              ? 'does not end as a sentence'
              : /[.!?] [A-Z]/.test(sentence)
                ? 'is more than one sentence'
                : '';
        if (fault) faults.push(`${code}: the ${name} ${fault}: ${sentence}`);
      }
    }
    expect(faults).toEqual([]);
    expect(reported.length).toBeGreaterThanOrEqual(LINT.length + TEMPLATE.length + 4);
  });

  test('quotes a long expression cut short', () => {
    // An ellipsis where the quoted text stops, and not one a message writes itself (`export { … }`)
    const quoted = reported.filter((d) => d.message.includes('…`'));
    expect(new Set(quoted.map((d) => d.code))).toEqual(
      new Set([
        ErrorCode.REQUIRE_CONST_TAGGED_TEMPLATES,
        ErrorCode.NO_NESTED_HTML_TAGS,
        ErrorCode.DUPLICATE_MOUNT_TARGET,
        ErrorCode.SINGLE_RETURN_OBJECT,
        ErrorCode.NO_UNCALLED_SIGNAL,
        ErrorCode.NO_UNKNOWN_COMPONENT_KEY,
        ErrorCode.NO_SNAPSHOT_IN_TEMPLATE,
        ErrorCode.NO_WRITE_IN_COMPUTED,
        ErrorCode.NO_WRITE_TO_COMPUTED,
        ErrorCode.UNHANDLED_ASYNC_FAILURE,
        ErrorCode.UNHANDLED_ACTION_FAILURE,
        ErrorCode.STALE_WRITE_AFTER_AWAIT,
        ErrorCode.ASYNC_WRITE_OUTSIDE_ACTION,
        ErrorCode.FETCH_WITHOUT_SIGNAL,
        ErrorCode.PLAIN_READ_IN_ASYNC_COMPUTED,
        ErrorCode.OPTIMISTIC_OUTSIDE_ACTION,
        ErrorCode.ASYNC_COMPUTED_STREAM,
        ErrorCode.ASYNC_COMPUTED_BY_NAME,
        ErrorCode.NO_RETURNED_CLEANUP,
        ErrorCode.NO_ENDLESS_EFFECT,
        ErrorCode.LOAD_IN_ACTION,
        ErrorCode.COMPUTED_READS_LATER_DECLARATION,
        ErrorCode.NO_SIGNAL_IN_COMPUTED,
        ErrorCode.OPTIMISTIC_READS_ITS_COMPUTED,
        ErrorCode.NO_CHANGE_IN_PLACE,
        ErrorCode.NO_DEAD_LINK,
        ErrorCode.COMPONENT_SELECTOR,
        ErrorCode.REPEAT_ROW_ROOT,
        ErrorCode.VALUE_AS_TEXT,
        ErrorCode.FOREIGN_NAME,
        ErrorCode.TEMPLATE_STRUCTURE,
        ErrorCode.REPEAT_ARGUMENTS,
        ErrorCode.REPEAT_EMPTY_TEMPLATE_SHAPE,
        ErrorCode.WHEN_ARGUMENTS,
        ErrorCode.TAG_VALUE,
        ErrorCode.DIRECTIVE_ATTRIBUTE,
      ]),
    );
  });

  test("has its code, and the address of the code's entry in the docs", () => {
    for (const d of reported) {
      expect(d.code).toMatch(/^THANE\d{3}$/);
      expect(d.docs).toBe(`https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#${d.code.toLowerCase()}`);
      expect(d.docs).toBe(docsFor(d.code));
    }
  });

  test('of a lint rule, a template or a selector is at a line and a column of its file', () => {
    const lost = located.filter((d) => !d.location || d.location.line < 1 || d.location.column < 1);
    expect(lost.map((d) => `${d.code}: ${d.message}`)).toEqual([]);
  });

  test("every code has a fixture, the compiler's own faults aside", () => {
    const codes = new Set(reported.map((d) => d.code));
    const without = Object.values(ErrorCode).filter((code) => code !== ErrorCode.PLUGIN_ERROR && !codes.has(code));
    expect(without).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The places the compiler reports from, read from its source
// ---------------------------------------------------------------------------------------------------------------

/** Stands for text a place computes: an identifier it quotes, a count, a path */
const COMPUTED = '\u0000';

interface Place {
  where: string;
  /** A fault of the compiler's own (THANE202): no source should reach it */
  own: boolean;
  /** Each text the place can report, with COMPUTED where it computes a part */
  messages: string[];
  fixes: string[];
  fixIsReportIt: boolean;
}

const COMPILER = join(import.meta.dir, '..');

const sourcesOf = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? entry.name === 'testing'
        ? []
        : sourcesOf(join(dir, entry.name))
      : entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')
        ? [join(dir, entry.name)]
        : [],
  );

/** The initializer of the `const` a module declares under `name`, at its top level */
const constantOf = (name: string, file: ts.SourceFile): ts.Expression | undefined =>
  file.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => statement.declarationList.declarations)
    .find((declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === name)?.initializer;

/** Every text an expression can be: its literals as written, each branch of a conditional, COMPUTED for the rest */
const textsOf = (node: ts.Expression, file: ts.SourceFile): string[] => {
  if (ts.isParenthesizedExpression(node)) return textsOf(node.expression, file);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isTemplateExpression(node)) {
    return node.templateSpans.reduce(
      (starts, span) =>
        starts.flatMap((start) => textsOf(span.expression, file).map((middle) => start + middle + span.literal.text)),
      [node.head.text],
    );
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return textsOf(node.left, file).flatMap((left) => textsOf(node.right, file).map((right) => left + right));
  }
  if (ts.isConditionalExpression(node)) return [...textsOf(node.whenTrue, file), ...textsOf(node.whenFalse, file)];
  if (ts.isIdentifier(node)) {
    const constant = constantOf(node.text, file);
    return constant ? textsOf(constant, file) : [COMPUTED];
  }
  return [COMPUTED];
};

/** The code, message and fix arguments of a call that reports, by the name it is called under */
const reportOf = (
  node: ts.Node,
): { code?: ts.Expression | undefined; message: ts.Expression; fix: ts.Expression } | null => {
  if (!ts.isNewExpression(node) && !ts.isCallExpression(node)) return null;
  if (!ts.isIdentifier(node.expression)) return null;
  const name = node.expression.text;
  const args = node.arguments ?? [];
  if (ts.isNewExpression(node)) {
    return name === 'TemplateError' && args.length >= 3 ? { code: args[0], message: args[1]!, fix: args[2]! } : null;
  }
  if (name === 'createDiagnostic' && args.length >= 4) return { code: args[1], message: args[2]!, fix: args[3]! };
  if (name === 'report' && args.length === 3) return { message: args[1]!, fix: args[2]! };
  if ((name === 'problem' || name === 'fail') && args.length === 2) return { message: args[0]!, fix: args[1]! };
  if (name === 'drop' && args.length === 4) return { message: args[2]!, fix: args[3]! };
  return null;
};

const places: Place[] = sourcesOf(COMPILER).flatMap((path) => {
  const file = parse(path, readFileSync(path, 'utf8'));
  const found: Place[] = [];
  const visit = (node: ts.Node): void => {
    const report = reportOf(node);
    if (report) {
      found.push({
        where: `${relative(COMPILER, path).replaceAll('\\', '/')}:${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1}`,
        own: report.code?.getText(file) === 'ErrorCode.PLUGIN_ERROR',
        messages: textsOf(report.message, file),
        fixes: textsOf(report.fix, file),
        fixIsReportIt: report.fix.getText(file) === 'REPORT_IT',
      });
    }
    node.forEachChild(visit);
  };
  visit(file);
  return found;
});

const written = (text: string): string => text.replaceAll(COMPUTED, '');
const shown = (text: string): string => text.replaceAll(COMPUTED, '…');
const matcher = (text: string): RegExp =>
  new RegExp(
    `^${text
      .split(COMPUTED)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('[\\s\\S]*')}$`,
  );

describe('every place the compiler reports from', () => {
  test('is found in its source', () => {
    // The 20 rules, the template errors of the parser and the binding compiler, the async computed's, the
    // selector check and the type check
    expect(places.length).toBeGreaterThan(62);
    // THANE202: a file the compiler failed on, three lost positions in a template, a list that needs what the
    // build’s read of the lists left out, and a list that the read did not find
    expect(places.filter((place) => place.own)).toHaveLength(6);
  });

  test('is reached by a fixture, in each wording it has', () => {
    const unreached: string[] = [];
    for (const place of places.filter((p) => !p.own)) {
      for (const [texts, of] of [
        [place.messages, (d: Diagnostic) => d.message],
        [place.fixes, (d: Diagnostic) => d.fix],
      ] as const) {
        for (const text of texts.filter((t) => written(t) !== '')) {
          if (!reported.some((d) => matcher(text).test(of(d)))) unreached.push(`${place.where}: ${shown(text)}`);
        }
      }
    }
    expect(unreached).toEqual([]);
  });

  test(`is written within ${MAX} characters, and as a sentence`, () => {
    const faults: string[] = [];
    for (const place of places) {
      for (const text of [...place.messages, ...place.fixes].filter((t) => written(t) !== '')) {
        if (written(text).length > MAX)
          faults.push(`${place.where}: ${written(text).length} characters: ${shown(text)}`);
        if (!text.endsWith(COMPUTED) && !text.endsWith('.'))
          faults.push(`${place.where}: no full stop: ${shown(text)}`);
      }
    }
    expect(faults).toEqual([]);
  });

  test("a fault of the compiler's own says so, and says to report it", () => {
    for (const place of places.filter((p) => p.own)) {
      expect({ where: place.where, fixIsReportIt: place.fixIsReportIt }).toEqual({
        where: place.where,
        fixIsReportIt: true,
      });
      for (const text of place.messages) {
        expect(shown(text)).toMatch(/^(Internal compiler error: |The compiler failed on this file: )/);
      }
    }
    expect(REPORT_IT.length).toBeLessThanOrEqual(MAX);
    expect(REPORT_IT).toMatch(/^This is a bug in Thane: report it .*\.$/);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// How a diagnostic is printed
// ---------------------------------------------------------------------------------------------------------------

describe('a diagnostic as it is printed', () => {
  const DOCS = 'https://github.com/timlouw/thane/blob/master/docs/lint-rules.md#thane403';
  const at = { file: FILE, line: 12, column: 9 };
  const diagnostic = createDiagnostic('error', 'THANE403', 'What is wrong.', 'What to write instead.', at);

  test('where and what is wrong on the first line, then the fix, then the docs', () => {
    expect(formatDiagnostic(diagnostic).split('\n')).toEqual([
      'src/pages/home.ts:12:9 - error THANE403: What is wrong.',
      '  fix: What to write instead.',
      `  docs: ${DOCS}`,
    ]);
    expect(formatDiagnostic({ ...diagnostic, severity: 'warning' })).toStartWith(
      'src/pages/home.ts:12:9 - warning THANE403: What is wrong.\n',
    );
  });

  test('a file alone when there is no line, and nothing before the severity when there is no file', () => {
    expect(formatDiagnostic({ ...diagnostic, location: { ...at, line: 0, column: 0 } })).toStartWith(
      'src/pages/home.ts - error THANE403: What is wrong.\n',
    );
    expect(formatDiagnostic({ ...diagnostic, location: undefined })).toStartWith('error THANE403: What is wrong.\n');
  });

  test('a file outside the working directory is named in full', () => {
    const outside = join(tmpdir(), 'elsewhere', 'main.ts');
    expect(formatDiagnostic({ ...diagnostic, location: { ...at, file: outside } })).toStartWith(
      `${outside.replaceAll('\\', '/')}:12:9 - error THANE403: `,
    );
  });

  test('to the bundler it is the code and what is wrong, and a column counted from 0', () => {
    expect(toBuildMessage(diagnostic)).toEqual({
      text: 'THANE403: What is wrong.',
      location: { file: FILE, line: 12, column: 8 },
      detail: { reported: true },
    });
    // The plugin that returns it has printed it: at the build's end it is counted, and not printed again
    expect(reportedCount(toBuildMessage(diagnostic).detail)).toBe(1);
    expect(reportedCount(new ReportedFailure('TypeScript type check failed with 3 error(s)', 3))).toBe(3);
    expect([reportedCount(undefined), reportedCount({ reported: true }), reportedCount(new Error('x'))]).toEqual([
      null,
      null,
      null,
    ]);
    expect(toBuildMessage({ ...diagnostic, location: { ...at, line: 0 } }).location).toEqual({ file: FILE });
    expect(toBuildMessage({ ...diagnostic, location: undefined }).location).toBeNull();
  });
});

describe('a template error', () => {
  test('carries its code and both sentences, and reads as one message', () => {
    const error = new TemplateError(ErrorCode.FOREIGN_NAME, 'What is wrong.', 'What to write instead.', ':src');
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('THANE006: What is wrong. What to write instead.');
    expect([error.code, error.problem, error.fix, error.near]).toEqual([
      'THANE006',
      'What is wrong.',
      'What to write instead.',
      ':src',
    ]);
  });

  test('is located once it has an offset, and keeps the first location it is given', () => {
    const source = parse('a.ts', 'one\ntwo three\n');
    const error = new TemplateError(ErrorCode.FOREIGN_NAME, 'What is wrong.', 'What to write instead.');
    expect(error.locatedIn('a.ts', source).location).toBeUndefined();
    expect(error.toDiagnostic('a.ts').location).toEqual({ file: 'a.ts', line: 0, column: 0 });
    expect(error.at(8).locatedIn('a.ts', source).location).toEqual({ file: 'a.ts', line: 2, column: 5 });
    expect(error.at(0).locatedIn('b.ts', source).location).toEqual({ file: 'a.ts', line: 2, column: 5 });
    expect(error.toDiagnostic('c.ts')).toEqual({
      severity: 'error',
      code: 'THANE006',
      message: 'What is wrong.',
      fix: 'What to write instead.',
      docs: docsFor('THANE006'),
      location: { file: 'a.ts', line: 2, column: 5 },
    });
  });

  test('is located in the template, at the text it is about', async () => {
    const source = component('<p>one</p>\n<img :src=${open()} />');
    const [diagnostic] = await compile(source);
    const lines = source.split('\n');
    const line = lines.findIndex((text) => text.includes(':src'));
    expect(diagnostic!.location).toMatchObject({ line: line + 1, column: lines[line]!.indexOf(':src') + 1 });
  });
});

describe('snippet', () => {
  test('source text on one line, cut to a length with an ellipsis', () => {
    expect(snippet('  count()  ')).toBe('count()');
    expect(snippet('a\n  + b\t+ c')).toBe('a + b + c');
    expect(snippet('x'.repeat(48))).toBe('x'.repeat(48));
    expect(snippet('x'.repeat(49))).toBe(`${'x'.repeat(47)}…`);
    expect(snippet('abcdefgh', 4)).toBe('abc…');
  });
});
