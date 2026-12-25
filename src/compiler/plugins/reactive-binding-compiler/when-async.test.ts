/**
 * `when()` for an async computed: `${when(user, ready, { loading, failed })}` is given the computed itself, and
 * shows what the computed has to show. The compiler writes it as the conditionals it means, each over two anchors
 * of its own: `loading` until a run has given a value, `ready` from then on and through every reload, `failed`
 * while the latest run has failed. Whether a value has loaded is the computed's `_l`, which its run sets, so a
 * loaded `null` is ready. What is wrong with the form is THANE014.
 */
import { describe, expect, test } from 'bun:test';
import { ErrorCode, TemplateError } from '../../errors.js';
import { UNTYPED, type CalleeKind, type CalleeKinds } from '../../utils/callee-kinds.js';
import { ASYNC_LOADED, WHEN_STATES } from '../../../contracts/index.js';
import { PROD_BUILD, buildAndReadJs } from '../../testing/build-project.js';
import { checkFiles } from '../../testing/examples.js';
import { transformDefineComponentSource } from './index.js';

let fileId = 0;

/** What a fake type check answers for a text of the source: its kind, and whether it may be missing */
type Typed = Record<string, { kind: CalleeKind; missing?: boolean }>;

/** Compiles a component with `template` and `setup`; with `typed`, as a build whose type check read the file */
const compile = (template: string, setup = '', typed?: Typed): string => {
  const source = `import { computed, defineComponent, html, signal, when, repeat } from 'thane';
import { profile, maybe } from './store.js';
const Badge = defineComponent(() => html\`<b>!</b>\`);
export const App = defineComponent<{ label: string; rows: { id: number; user: typeof profile }[] }>(({ props }) => {
  const id = signal(1);
  const open = signal(false);
  const user = computed(async () => ({ name: 'Ada', id: id() }));
  ${setup}
  return { template: html\`${template}\` };
});
`;
  const types: CalleeKinds | undefined = typed && {
    ...UNTYPED,
    has: () => true,
    kindAt: (_file, start, end, members = []) =>
      typed[[source.slice(start, end), ...members].join('.')]?.kind ?? 'unknown',
    mayBeMissing: (_file, start, end) => typed[source.slice(start, end)]?.missing ?? false,
  };
  const out = transformDefineComponentSource(
    source,
    `/virtual/when-async-${fileId++}.ts`,
    undefined,
    types ? { types } : {},
  );
  if (out === null) throw new Error('not compiled');
  return out;
};

/** The App component's template, as it is emitted */
const templateOf = (out: string): string => [...out.matchAll(/const __tpl\d* = __T\(`([^`]*)`\)/g)].at(-1)?.[1] ?? '';

/** The template error a template is refused with */
const refused = (template: string, setup = '', typed?: Typed): TemplateError => {
  try {
    compile(template, setup, typed);
  } catch (error) {
    if (error instanceof TemplateError) return error;
    throw error;
  }
  throw new Error(`compiled: ${template}`);
};

const LOADING = 'user.error() === undefined && user.loading() && !user._l';
const READY = '(user.error() === undefined || user._l > 1) && (!user.loading() || user._l)';
const FAILED = 'user.error() !== undefined && !(user._l > 1)';

describe('when() for an async computed', () => {
  test('the contract: the options it takes, and the property that says a value has loaded', () => {
    expect([...WHEN_STATES]).toEqual(['loading', 'failed']);
    expect(ASYNC_LOADED).toBe('_l');
  });

  test('three states are three conditionals, each over two anchors of its own', () => {
    const out = compile(
      '<div>${when(user, html`<p>${user()?.name}</p>`, { loading: html`<i>wait</i>`, failed: html`<b>no</b>` })}</div>',
    );
    expect(templateOf(out)).toBe('<div><!----><!----><!----><!----><!----><!----></div>');
    expect(out.match(/__bindIf\(/g)).toHaveLength(3);
    expect(out).toContain(`[user.error, user.loading], () => ${LOADING}, \`<i>wait</i>\``);
    expect(out).toContain(`[user.error, user.loading], () => ${READY}, \`<p>`);
    expect(out).toContain(`[user.error], () => ${FAILED}, \`<b>no</b>\``);
  });

  test('an option that is left out is a conditional that is not written', () => {
    const ready = compile('<div>${when(user, html`<p>a</p>`)}</div>');
    expect(templateOf(ready)).toBe('<div><!----><!----></div>');
    expect(ready.match(/__bindIf\(/g)).toHaveLength(1);
    expect(ready).toContain(`() => ${READY}, \`<p>a</p>\``);

    const withLoading = compile('<div>${when(user, html`<p>a</p>`, { loading: html`<i>wait</i>` })}</div>');
    expect(templateOf(withLoading)).toBe('<div><!----><!----><!----><!----></div>');
    expect(withLoading).toContain(`() => ${LOADING}, \`<i>wait</i>\``);
    expect(withLoading).not.toContain(FAILED);

    const withFailed = compile('<div>${when(user, html`<p>a</p>`, { failed: html`<b>no</b>` })}</div>');
    expect(templateOf(withFailed)).toBe('<div><!----><!----><!----><!----></div>');
    expect(withFailed).toContain(`() => ${FAILED}, \`<b>no</b>\``);
    expect(withFailed).not.toContain(LOADING);

    const none = compile('<div>${when(user, html`<p>a</p>`, {})}</div>');
    expect(none.match(/__bindIf\(/g)).toHaveLength(1);
  });

  test("a function as ready reads the computed's value wherever it reads its parameter", () => {
    const out = compile(
      '<div>${when(user, (u) => html`<h1 class:stale=${user.loading()}>${u.name}</h1>`, { failed: html`<b>${String(user.error())}</b>` })}</div>',
    );
    expect(out).toContain('= user().name)');
    expect(out).toContain('user.subscribe(');
    expect(out).toContain('= user.loading())');
    expect(out).toContain('user.loading.subscribe(');
    expect(out).toContain('user.error.subscribe(');
    expect(out).not.toMatch(/\bu\.name/);
  });

  test('a function as ready whose body is a `when()` is the template that holds it', () => {
    const written = compile(
      '<div>${when(user, (u) => when(u.id > 1, html`<b>${u.name}</b>`, html`<i>first</i>`), { failed: html`<u>no</u>` })}</div>',
    );
    // The template around it is refused: the when() itself is the one way to write it
    expect(() =>
      compile(
        '<div>${when(user, (u) => html`${when(u.id > 1, html`<b>${u.name}</b>`, html`<i>first</i>`)}`, { failed: html`<u>no</u>` })}</div>',
      ),
    ).toThrow('is a template that holds one `when()` and nothing else');
    expect(() =>
      compile('<div>${when(user, html`<b>ok</b>`, { failed: html`${when(user.error(), html`<u>no</u>`)}` })}</div>'),
    ).toThrow('is a template that holds one `when()` and nothing else');
    expect(written).toContain('user().id > 1');
    expect(written).toContain('= user().name)');
  });

  test('a fragment, an option named as its fragment, and a component call are templates', () => {
    const out = compile(
      '<div>${when(user, body, { loading, failed: Badge() })}</div>',
      'const body = html`<p>${user()?.name}</p>`;\n  const loading = html`<i>wait</i>`;',
    );
    expect(out).toContain(`() => ${LOADING}, \`<i>wait</i>\``);
    expect(out).toContain(`() => ${READY}, \`<p>`);
    expect(out).toContain(`() => ${FAILED}, \`<badge></badge>\``);
    expect(out).toContain('Badge.__f(');
  });

  test('a child in ready is given the value where it was given the parameter', () => {
    const out = compile('<div>${when(user, (u) => html`${Badge({ of: u })}`)}</div>');
    expect(out).toContain('Badge.__f(');
    expect(out).toMatch(/\bof\b[^,}]*user\(\)/);
    expect(out).not.toMatch(/\bof: u\b/);
  });

  test('in a row and in a branch, it is of what the row or the branch reads', () => {
    const out = compile(
      '<ul>${repeat(props.rows, (row) => html`<li>${when(row.user, (u) => html`<b>${u.name}</b>`, { loading: html`<i>wait</i>` })}</li>`, { key: "id" })}</ul>' +
        '${when(open(), html`<div>${when(user, html`<p>a</p>`, { failed: html`<b>no</b>` })}</div>`)}',
    );
    expect(out).toMatch(/\.user\.error\(\) === undefined && \S*\.user\.loading\(\) && !\S*\.user\._l/);
    expect(out).toContain(`() => ${READY}, \`<p>a</p>\``);
    expect(out).toContain(`() => ${FAILED}, \`<b>no</b>\``);
  });

  test('a computed that is not a name is read in parentheses', () => {
    const out = compile('<div>${when(open() ? user : profile, html`<p>a</p>`, { loading: html`<i>wait</i>` })}</div>');
    expect(out).toContain('(open() ? user : profile).error() === undefined && (open() ? user : profile).loading()');
  });

  test('a condition stays a conditional', () => {
    const out = compile('<div>${when(open(), html`<p>a</p>`)}${when(user(), (u) => html`<p>${u.name}</p>`)}</div>');
    expect(out).toMatch(/__bindIf\(_ws_b\d+, _we_b\d+, \[open\], open, `<p>a<\/p>`/);
    expect(out).toMatch(/__bindIf\(_ws_b\d+, _we_b\d+, \[user\], user, `<p>/);
    expect(out).not.toContain('_l');
  });
});

describe('what tells an async computed', () => {
  test('without a type check: a name the file declares as computed(async …), and options written in the call', () => {
    // Declared in the file: known with two arguments
    expect(compile('<div>${when(user, html`<p>a</p>`)}</div>')).toContain(`() => ${READY}`);
    // Imported: the options say so
    const imported = compile('<div>${when(profile, html`<p>a</p>`, { loading: html`<i>wait</i>` })}</div>');
    expect(imported).toContain('profile.error() === undefined && profile.loading() && !profile._l');
    // Imported, without options: nothing says so
    expect(compile('<div>${when(profile, html`<p>a</p>`)}</div>')).not.toContain('_l');
  });

  test('with a type check: an AsyncComputed, under any name and with two arguments', () => {
    const out = compile('<div>${when(profile, html`<p>a</p>`)}</div>', '', { profile: { kind: 'async-computed' } });
    expect(out).toContain('(profile.error() === undefined || profile._l > 1) && (!profile.loading() || profile._l)');
  });

  test('with a type check: one that may be missing is a condition, and shows while there is one', () => {
    const out = compile('<div>${when(maybe, (m) => html`<p>${m()?.name}</p>`)}</div>', '', {
      maybe: { kind: 'async-computed', missing: true },
    });
    expect(out).not.toContain('_l');
    expect(out).toContain('maybe()?.name');
  });

  test("the state of an async computed the file declares is followed without a type check: it is the computed's signals", () => {
    const out = compile('<p class:busy=${user.loading()}>${String(user.error())}</p>');
    expect(out).toContain('user.loading.subscribe(');
    expect(out).toContain('user.error.subscribe(');
  });
});

describe('THANE014: what is wrong with the form', () => {
  const STATES = 'Write `{ loading: html`…`, failed: html`…` }`: either can be left out, and shows nothing then.';

  test('options without an async computed', () => {
    const error = refused('<div>${when(open(), html`<p>a</p>`, { loading: html`<i>wait</i>` })}</div>', '', {
      open: { kind: 'signal' },
    });
    expect(error.code).toBe(ErrorCode.WHEN_ARGUMENTS);
    expect(error.problem).toBe(
      '`when()` is given the options `{ loading: html`<i>wait</i>` }` with `open()`, which is not an async computed.',
    );
    expect(error.fix).toBe(
      'Give it the async computed itself, `when(user, …)`, or a template as the else-branch: `when(c, html`…`, html`…`)`.',
    );
  });

  test('an option when() does not have, with the one it is close to', () => {
    const error = refused('<div>${when(user, html`<p>a</p>`, { pending: html`<i>wait</i>` })}</div>');
    expect(error.code).toBe(ErrorCode.WHEN_ARGUMENTS);
    expect(error.problem).toBe(
      '`when()` has no option `pending`: for an async computed it takes `loading` and `failed`.',
    );
    expect(error.fix).toBe(STATES);
    expect(refused('<div>${when(user, html`<p>a</p>`, { Loading: html`<i>wait</i>` })}</div>').fix).toBe(
      'Write `loading`.',
    );
    expect(refused('<div>${when(user, html`<p>a</p>`, { fail: html`<b>no</b>` })}</div>').fix).toBe('Write `failed`.');
  });

  test('options that are not written out', () => {
    const error = refused('<div>${when(user, html`<p>a</p>`, { ...states })}</div>', 'const states = {};');
    expect(error.problem).toBe(
      "`...states` in `when()`'s options is not an option written out, and the compiler reads them in the call.",
    );
    expect(error.fix).toBe(STATES);
    expect(refused('<div>${when(user, html`<p>a</p>`, { ["loading"]: html`<i>wait</i>` })}</div>').fix).toBe(STATES);
  });

  test('a third argument of an async computed that is not its options', () => {
    const error = refused('<div>${when(user, html`<p>a</p>`, html`<p>b</p>`)}</div>');
    expect(error.problem).toBe(
      "`when()`'s third argument, `html`<p>b</p>``, is not the options of the async computed `user`.",
    );
    expect(error.fix).toBe(
      'Write them in the call, `{ loading: html`…`, failed: html`…` }`; a conditional on its value is `when(user(), …)`.',
    );
  });

  test("an option's value that is not a template", () => {
    const error = refused('<div>${when(user, html`<p>a</p>`, { loading: "Loading" })}</div>');
    expect(error.problem).toBe('`when()`\'s `loading` option, `"Loading"`, is not a template.');
    expect(error.fix).toBe('Make it an `html` template, a fragment or a component call: `loading: html`<p>…</p>``.');
    const failed = refused('<div>${when(user, html`<p>a</p>`, { failed: () => html`<b>no</b>` })}</div>');
    expect(failed.problem).toBe("`when()`'s `failed` option, `() => html`<b>no</b>``, is not a template.");
    expect(failed.fix).toBe('Make it an `html` template, a fragment or a component call: `failed: html`<p>…</p>``.');
  });

  test('a ready that is not a template', () => {
    const error = refused('<div>${when(user, props.label, { loading: html`<i>wait</i>` })}</div>');
    expect(error.problem).toBe("`when()`'s second argument, `props.label`, is not a template.");
    expect(error.fix).toBe(
      'Make it an `html` template, a fragment, a component call, or a function `(value) => html`…`` of what it loaded.',
    );
  });

  test('a ready that is a function of anything but one name, or with a body in braces', () => {
    const error = refused('<div>${when(user, (a, b) => html`<p>${a.name}</p>`)}</div>');
    expect(error.code).toBe(ErrorCode.WHEN_ARGUMENTS);
    expect(error.problem).toBe(
      'The then-branch of `when(user, (a, b) => html`<p>${a.name}</p>`)` is a function that does not take one named parameter.',
    );
    expect(error.fix).toBe('Write it `(value) => html`…``: it receives what the async computed has loaded.');
  });

  test('more than three arguments', () => {
    const error = refused('<div>${when(user, html`a`, { loading: html`b` }, html`c`)}</div>');
    expect(error.code).toBe(ErrorCode.WHEN_ARGUMENTS);
    expect(error.problem).toContain('gives `when()` 4 arguments');
  });

  test('each is located at what it is about', () => {
    const at = (error: TemplateError): string => {
      const diagnostic = error.toDiagnostic('/virtual/when.ts');
      return `${diagnostic.location?.line}:${diagnostic.location?.column}`;
    };
    // The component's template is on line 9 of the module, after `  return { template: html\``
    expect(at(refused('<div>${when(user, html`a`, { pending: html`b` })}</div>'))).toBe('9:56');
    expect(at(refused('<div>${when(user, html`a`, { loading: 5 })}</div>'))).toBe('9:65');
    expect(at(refused('<div>${when(user, html`a`, html`b`)}</div>'))).toBe('9:54');
  });
});

describe("with the build's type check", () => {
  const STORE = `import { computed, signal, type AsyncComputed } from 'thane';

export type User = { name: string } | null;
export const id = signal(1);
export const user = computed(async (signal) => {
  const response = await fetch('/api/users/' + id(), { signal });
  return (await response.json()) as User;
});
export const maybe: AsyncComputed<User> | undefined = id() > 1 ? user : undefined;
export const open = signal(false);
`;
  const main = (template: string): string => `import { defineComponent, html, mount, when } from 'thane';
import { maybe, open, user } from './store.js';

export const App = defineComponent(() => html\`
  ${template}
\`);
mount(App);
export const used = [maybe, open, user];
`;
  const ALL = main(
    '${when(user, (u) => html`<h1 class:stale=${user.loading()}>${u?.name ?? "nobody"}</h1>`, {\n' +
      '    loading: html`<p>Loading</p>`,\n' +
      '    failed: html`<p>${String(user.error())} <button @click=${user.reload()}>Retry</button></p>`,\n' +
      '  })}\n  ${when(maybe, (m) => html`<p>${m()?.name}</p>`)}',
  );

  test('an imported async computed is shown by its state, and one that may be missing is a condition', async () => {
    const js = await buildAndReadJs(ALL, { extraFiles: { 'src/store.ts': STORE }, config: { strictTypeCheck: true } });
    expect(js).toContain('[user.error, user.loading], () => user.error() === undefined && user.loading() && !user._l');
    expect(js).toContain('() => (user.error() === undefined || user._l > 1) && (!user.loading() || user._l)');
    expect(js).toContain('[user.error], () => user.error() !== undefined && !(user._l > 1)');
    expect(js).not.toContain('maybe._l');
    expect(await checkFiles({ 'src/main.ts': ALL, 'src/store.ts': STORE })).toBe('');
  }, 60000);

  test('given to when() itself, an async computed is no uncalled signal; given to anything else it is', async () => {
    const ready = main('${when(user, html`<p>${user()?.name}</p>`)}');
    expect(await checkFiles({ 'src/main.ts': ready, 'src/store.ts': STORE })).toBe('');
    const shown = main('<p>${user}</p>');
    expect(await checkFiles({ 'src/main.ts': shown, 'src/store.ts': STORE })).toContain(
      'error THANE414: `${user}` is the signal `user` itself, a function, and not its value.',
    );
  }, 60000);

  test('options with a condition, and an option it does not have, fail the build under THANE014', async () => {
    const condition = main('${when(open(), html`<p>a</p>`, { loading: html`<p>b</p>` })}');
    expect(await checkFiles({ 'src/main.ts': condition, 'src/store.ts': STORE })).toContain(
      'error THANE014: `when()` is given the options `{ loading: html`<p>b</p>` }` with `open()`, which is not an async computed.',
    );
    const called = main('${when(user(), html`<p>a</p>`, { loading: html`<p>b</p>` })}');
    expect(await checkFiles({ 'src/main.ts': called, 'src/store.ts': STORE })).toContain(
      'error THANE014: `when()` is given the options `{ loading: html`<p>b</p>` }` with `user()`, which is not an async computed.',
    );
    const option = main('${when(user, html`<p>a</p>`, { pending: html`<p>b</p>` })}');
    expect(await checkFiles({ 'src/main.ts': option, 'src/store.ts': STORE })).toContain(
      'error THANE014: `when()` has no option `pending`: for an async computed it takes `loading` and `failed`.',
    );
  }, 90000);

  test('a production build keeps the property that says a value has loaded: the run writes it, the three conditions read it', async () => {
    const js = await buildAndReadJs(ALL, { extraFiles: { 'src/store.ts': STORE }, config: PROD_BUILD });
    // The run: `_l = 2` with a value, and `_l && (_l = 1)` when a signal it read changes. The conditions: one
    // read for `loading`, two for `ready`, one for `failed`
    expect(js.match(/\._l\b/g)).toHaveLength(7);
    expect(js).toContain('._l=2');
  }, 60000);
});

describe('as a branch of a condition', () => {
  test('`when(user.loading(), A, when(user, ready, { failed }))` is the template that holds the states', () => {
    const states = 'when(user, (u) => html`<h1>${u.name}</h1>`, { failed: html`<p>Failed</p>` })';
    const written = compile(`<div>\${when(user.loading(), html\`<p>Loading</p>\`, ${states})}</div>`);
    expect(() => compile(`<div>\${when(user.loading(), html\`<p>Loading</p>\`, html\`\${${states}}\`)}</div>`)).toThrow(
      'is a template that holds one `when()` and nothing else',
    );
    // Loading on every run, and then the value or the failure: nothing of it was on screen through the run, so
    // a reload that fails has nothing to leave there
    expect(written).toContain('user.loading()');
    expect(written).toContain('user.error() === undefined && (!user.loading() || user._l)');
    expect(written).toContain('user.error() !== undefined,');
    expect(written).not.toContain('user._l > 1');
  });

  const STATES = 'when(user, (u) => html`<h1>${u.name}</h1>`, { failed: html`<p>Failed</p>` })';
  const OTHER = 'html`<p>Other</p>`';

  test('a condition on something else, or on its own value, leaves it as anywhere else', () => {
    for (const condition of ['open()', 'user()', 'other.loading()']) {
      const written = compile(`<div>\${when(${condition}, ${OTHER}, ${STATES})}</div>`);
      expect(written).toContain(READY);
      expect(written).toContain(FAILED);
    }
  });

  test('a condition that takes the branch away on every run is one on its `loading()`, and no other is', () => {
    const plain = 'user.error() === undefined && (!user.loading() || user._l)';
    for (const branches of [
      `user.loading() || open(), ${OTHER}, ${STATES}`,
      `!(open() && !user.loading()), ${OTHER}, ${STATES}`,
      `!user.loading(), ${STATES}`,
      `open() && !user.loading(), ${STATES}, ${OTHER}`,
    ]) {
      const written = compile(`<div>\${when(${branches})}</div>`);
      expect(written).toContain(plain);
      expect(written).not.toContain('user._l > 1');
    }
    // What has loaded is on screen through a run here, so a run that fails leaves it there
    for (const branches of [
      `user.loading() && !user(), ${OTHER}, ${STATES}`,
      `user.loading() && open(), ${OTHER}, ${STATES}`,
      `!user.loading() || !!user(), ${STATES}, ${OTHER}`,
      `user.loading(), ${STATES}, ${OTHER}`,
      `busy(user.loading()), ${OTHER}, ${STATES}`,
    ]) {
      const written = compile(`<div>\${when(${branches})}</div>`);
      expect(written).toContain(READY);
      expect(written).toContain(FAILED);
    }
  });
});
