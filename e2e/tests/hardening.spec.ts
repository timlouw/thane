import { expect, test, type Page } from '@playwright/test';

// ═══════════════════════════════════════════════════════════════════════
// Hardening probes: one test per defect found by probing the compiler and runtime, run against
// e2e/hardening-app.
//
// Each defect is fixed, and its test asserts the correct behaviour. Every page mounts one probe
// (`/?probe=<id>`), so a test sees only its own component, styles and errors. A few probes check
// shapes that never failed and are kept as regression tests.
// ═══════════════════════════════════════════════════════════════════════

type Probe = {
  /** Uncaught page errors since the page was opened. */
  pageErrors: string[];
  /** Errors thrown by mounting the probe (main.ts records them instead of letting them escape). */
  mountErrors: () => Promise<string[]>;
};

const openProbe = async (
  page: Page,
  id: string,
  options: { manual?: boolean; target?: 'body' } = {},
): Promise<Probe> => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(
    `/?probe=${id}${options.manual ? '&manual=1' : ''}${options.target ? `&target=${options.target}` : ''}`,
  );
  await page.waitForFunction(() => (window as any).__ready === true);
  return { pageErrors, mountErrors: () => page.evaluate(() => (window as any).__mountErrors as string[]) };
};

/** Opens a probe and checks that it mounted without an error. */
const mountProbe = async (page: Page, id: string): Promise<Probe> => {
  const probe = await openProbe(page, id);
  expect(await probe.mountErrors()).toEqual([]);
  return probe;
};

/** Live subscribers of a store signal from e2e/hardening-app/shared/store.ts (non-null subscriber slots). */
const liveSubscribers = (page: Page, name: 'destroyRowsTick' | 'hiddenRowsTick'): Promise<number> =>
  page.evaluate((signalName) => {
    const slots = (window as any).__probe.store[signalName]._s;
    if (!Array.isArray(slots)) throw new Error('signal internals changed: update liveSubscribers in hardening.spec.ts');
    return slots.filter((callback: unknown) => callback != null).length;
  }, name);

const kidDestroyCounts = (page: Page): Promise<Record<string, number>> =>
  page.evaluate(() => ({ ...((window as any).__counts?.kidDestroy ?? {}) }));

test.describe('hardening probes', () => {
  test('a method call on the row item renders in row text', async ({ page }) => {
    const probe = await mountProbe(page, 'rowMethodCall');
    await expect(page.locator('.method-row')).toHaveText(['ALPHA', 'BETA']);

    await page.evaluate(() => (window as any).__probe.rowMethodCall.items([{ id: 3, name: 'gamma' }]));
    await expect(page.locator('.method-row')).toHaveText(['GAMMA']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('click handlers in nested repeat() rows fire', async ({ page }) => {
    const probe = await mountProbe(page, 'nestedRowEvent');
    await expect(page.locator('.nested-event-picked')).toHaveText('none');

    await page.locator('.nested-event-inner', { hasText: 'b' }).click();
    await expect(page.locator('.nested-event-picked')).toHaveText('b');
    await page.locator('.nested-event-inner', { hasText: 'a' }).click();
    await expect(page.locator('.nested-event-picked')).toHaveText('a');
    expect(probe.pageErrors).toEqual([]);
  });

  test('a when() in a nested repeat() row renders the inner item', async ({ page }) => {
    const probe = await mountProbe(page, 'nestedRowWhen');
    await expect(page.locator('.nested-when-w')).toHaveText(['a-shown']);

    await page.evaluate(() => (window as any).__probe.nestedRowWhen.show(false));
    await expect(page.locator('.nested-when-w')).toHaveCount(0);
    await page.evaluate(() => (window as any).__probe.nestedRowWhen.show(true));
    await expect(page.locator('.nested-when-w')).toHaveText(['a-shown']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('click handlers in a when() branch inside a row fire', async ({ page }) => {
    const probe = await mountProbe(page, 'rowWhenElseEvent');
    await expect(page.locator('.branch-event-clicks')).toHaveText('0');

    await page.locator('.branch-event-then').click();
    await expect(page.locator('.branch-event-clicks')).toHaveText('1');
    await page.locator('.branch-event-then').click();
    await expect(page.locator('.branch-event-clicks')).toHaveText('2');
    expect(probe.pageErrors).toEqual([]);
  });

  test('a child component in a when() nested in a when() is mounted', async ({ page }) => {
    const probe = await mountProbe(page, 'nestedWhenElseChild');
    await expect(page.locator('.nested-branch-then .card')).toHaveText(['branch-card']);

    await page.evaluate(() => (window as any).__probe.nestedWhenElseChild.flag(false));
    await expect(page.locator('.nested-branch-else')).toHaveText('no');
    await expect(page.locator('.card')).toHaveCount(0);
    await page.evaluate(() => (window as any).__probe.nestedWhenElseChild.flag(true));
    await expect(page.locator('.nested-branch-then .card')).toHaveText(['branch-card']);

    await page.evaluate(() => (window as any).__probe.nestedWhenElseChild.show(false));
    await expect(page.locator('.nested-branch-when')).toHaveCount(0);
    await page.evaluate(() => (window as any).__probe.nestedWhenElseChild.show(true));
    await expect(page.locator('.nested-branch-then .card')).toHaveText(['branch-card']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('child-component rows inside a when() mount when it shows', async ({ page }) => {
    const probe = await mountProbe(page, 'componentRowsInWhen');
    await expect(page.locator('.card')).toHaveCount(0);

    await page.evaluate(() => (window as any).__probe.componentRowsInWhen.show(true));
    await expect(page.locator('.component-rows-when .card')).toHaveText(['x', 'y']);
    await page.evaluate(() => (window as any).__probe.componentRowsInWhen.show(false));
    await expect(page.locator('.card')).toHaveCount(0);
    await page.evaluate(() => (window as any).__probe.componentRowsInWhen.show(true));
    await expect(page.locator('.component-rows-when .card')).toHaveText(['x', 'y']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a child component in a when() inside a row is mounted', async ({ page }) => {
    const probe = await mountProbe(page, 'rowWhenChild');
    await expect(page.locator('.when-child-row .card')).toHaveText(['row-card']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('onMount runs when the setup declares a helper that returns an object', async ({ page }) => {
    const probe = await mountProbe(page, 'helperReturn');
    await expect(page.locator('.helper-return')).toHaveText('helper');
    await expect(page.locator('#app')).toHaveAttribute('data-mounted', 'yes');
    expect(probe.pageErrors).toEqual([]);
  });

  test('whitespace inside <pre> is kept', async ({ page }) => {
    const probe = await mountProbe(page, 'preWhitespace');
    expect(await page.locator('.whitespace-pre').textContent()).toBe('line1\n    line2');
    expect(probe.pageErrors).toEqual([]);
  });

  test('a backslash and an escaped interpolation in template text render literally', async ({ page }) => {
    const probe = await mountProbe(page, 'backslashEscape');
    expect(await page.locator('.escape-bs').textContent()).toBe('C:\\dir');
    expect(await page.locator('.escape-dollar').textContent()).toBe('${notExpr}');
    expect(probe.pageErrors).toEqual([]);
  });

  test("a template literal that reads a signal is part of its binding's expression", async ({ page }) => {
    const probe = await mountProbe(page, 'literalInText');
    await expect(page.locator('.literal-ternary')).toHaveText('1 item');
    await expect(page.locator('.literal-bare')).toHaveText('1 left');
    await expect(page.locator('.literal-attr')).toHaveAttribute('title', '1 in title');
    await expect(page.locator('.literal-when')).toHaveText('1 shown of 1');
    await page.click('.literal-more');
    await expect(page.locator('.literal-ternary')).toHaveText('2 items');
    await expect(page.locator('.literal-bare')).toHaveText('2 left');
    await expect(page.locator('.literal-attr')).toHaveAttribute('title', '2 in title');
    await expect(page.locator('.literal-when')).toHaveText('2 shown of 2');
    expect(probe.pageErrors).toEqual([]);
  });

  test('hyphenated tags keep their name as the root of a when() branch', async ({ page }) => {
    const probe = await mountProbe(page, 'hyphenatedTag');
    await expect(page.locator('.hyphenated-we-else')).toHaveText('B');
    await expect(page.locator('section.hyphenated my-tag')).toHaveCount(0);

    await page.evaluate(() => {
      (window as any).__probe.hyphenatedTag.flag(true);
      (window as any).__probe.hyphenatedTag.show(true);
    });
    await expect(page.locator('section.hyphenated my-tag.hyphenated-we')).toHaveText('A');
    await expect(page.locator('section.hyphenated my-tag.hyphenated-w')).toHaveText('W');
    await expect(page.locator('.hyphenated-we-else')).toHaveCount(0);
    await expect(page.locator('section.hyphenated my')).toHaveCount(0);
    expect(
      await page.locator('section.hyphenated my-tag').evaluateAll((els) => els.flatMap((el) => el.getAttributeNames())),
    ).not.toContain('-tag');

    await page.evaluate(() => {
      (window as any).__probe.hyphenatedTag.flag(false);
      (window as any).__probe.hyphenatedTag.show(false);
    });
    await expect(page.locator('section.hyphenated my-tag')).toHaveCount(0);
    await expect(page.locator('.hyphenated-we-else')).toHaveText('B');
    expect(probe.pageErrors).toEqual([]);
  });

  test('a nested list in the row root does not reorder the outer rows', async ({ page }) => {
    const probe = await mountProbe(page, 'nestedListRowRoot');
    const rowIds = () =>
      page.locator('.row-root-list-row').evaluateAll((els) => els.map((el) => el.getAttribute('data-id')));
    expect(await rowIds()).toEqual(['A', 'B']);

    await page.evaluate(() => (window as any).__probe.nestedListRowRoot.inner(['A1']));
    await expect(page.locator('.row-root-list-row[data-id="A"] .row-root-list-inner')).toHaveText(['A1']);
    expect(await rowIds()).toEqual(['A', 'B']);

    await page.evaluate(() => (window as any).__probe.nestedListRowRoot.inner(['A1', 'B1', 'B2']));
    await expect(page.locator('.row-root-list-row[data-id="B"] .row-root-list-inner')).toHaveText(['B1', 'B2']);
    expect(await rowIds()).toEqual(['A', 'B']);

    await page.evaluate(() => (window as any).__probe.nestedListRowRoot.inner([]));
    await expect(page.locator('.row-root-list-inner')).toHaveCount(0);
    expect(await rowIds()).toEqual(['A', 'B']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('static siblings survive clearing a list', async ({ page }) => {
    const probe = await mountProbe(page, 'staticSibling');
    await expect(page.locator('ul.static-sibling > li')).toHaveText(['H', 'a', 'b']);

    await page.evaluate(() => (window as any).__probe.staticSibling.items([]));
    await expect(page.locator('ul.static-sibling > li')).toHaveText(['H']);
    await page.evaluate(() => (window as any).__probe.staticSibling.items(['c']));
    await expect(page.locator('ul.static-sibling > li')).toHaveText(['H', 'c']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a repeat() inside a when() inside a row renders', async ({ page }) => {
    const probe = await mountProbe(page, 'rowWhenRepeat');
    await expect(page.locator('.when-list-tag')).toHaveText(['t1', 't2']);

    await page.evaluate(() => (window as any).__probe.rowWhenRepeat.show(false));
    await expect(page.locator('.when-list-wrap')).toHaveCount(0);
    await page.evaluate(() => (window as any).__probe.rowWhenRepeat.show(true));
    await expect(page.locator('.when-list-tag')).toHaveText(['t1', 't2']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('host() with a compound argument applies only while the host matches it', async ({ page }) => {
    const probe = await mountProbe(page, 'hostCompound');
    const text = page.locator('.host-compound-a');
    const setHostClasses = (classes: string[]) =>
      page.evaluate((list) => {
        const host = document.getElementById('app')!;
        host.classList.remove('x', 'y');
        host.classList.add(...list);
      }, classes);
    const green = 'rgb(0, 128, 0)';

    await expect(text).not.toHaveCSS('color', green);
    await setHostClasses(['y']);
    await expect(text).toHaveCSS('color', green);
    await setHostClasses(['x', 'y']);
    await expect(text).not.toHaveCSS('color', green);
    await setHostClasses(['x']);
    await expect(text).not.toHaveCSS('color', green);
    expect(probe.pageErrors).toEqual([]);
  });

  test('host-context() applies inside a matching ancestor', async ({ page }) => {
    const probe = await mountProbe(page, 'hostContext');
    const text = page.locator('.host-context-a');
    const red = 'rgb(255, 0, 0)';

    await expect(text).not.toHaveCSS('color', red);
    await page.evaluate(() => document.body.classList.add('host-context-dark'));
    await expect(text).toHaveCSS('color', red);
    await page.evaluate(() => document.body.classList.remove('host-context-dark'));
    await expect(text).not.toHaveCSS('color', red);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a quote in a CSS comment leaves the following rules scoped (dev build)', async ({ page }) => {
    const probe = await mountProbe(page, 'cssCommentQuote');
    await expect(page.locator('#app .comment-quote-a')).toHaveCSS('color', 'rgb(0, 0, 255)');
    await expect(page.locator('#app .comment-quote-leak')).toHaveCSS('color', 'rgb(1, 2, 3)');
    await expect(page.getByTestId('comment-quote-outside')).not.toHaveCSS('color', 'rgb(1, 2, 3)');
    expect(probe.pageErrors).toEqual([]);
  });

  test("destroying a component releases its rows' subscriptions and destroys row children", async ({ page }) => {
    const probe = await openProbe(page, 'destroyRows', { manual: true });
    const before = await liveSubscribers(page, 'destroyRowsTick');
    expect(await page.evaluate(() => (window as any).__mountProbe())).toBe(true);
    expect(await probe.mountErrors()).toEqual([]);
    await expect(page.locator('.destroy-row .kid')).toHaveText(['a', 'b']);
    expect(await liveSubscribers(page, 'destroyRowsTick')).toBeGreaterThan(before);

    await page.evaluate(() => (window as any).__probe.store.destroyRowsTick(1));
    await expect(page.locator('.destroy-m')).toHaveText(['a-1', 'b-1']);

    await page.evaluate(() => (window as any).__handle.destroy());
    await expect(page.locator('.destroy-row')).toHaveCount(0);
    expect(await liveSubscribers(page, 'destroyRowsTick')).toBe(before);
    expect(await kidDestroyCounts(page)).toEqual({ a: 1, b: 1 });
    expect(probe.pageErrors).toEqual([]);
  });

  test("hiding a when() releases its rows' subscriptions and showing it again adds no second set", async ({ page }) => {
    const probe = await openProbe(page, 'hiddenRows', { manual: true });
    const before = await liveSubscribers(page, 'hiddenRowsTick');
    expect(await page.evaluate(() => (window as any).__mountProbe())).toBe(true);
    expect(await probe.mountErrors()).toEqual([]);
    await expect(page.locator('.hidden-m')).toHaveText(['a-0', 'b-0']);
    await expect(page.locator('.hidden-row .kid')).toHaveText(['a', 'b']);
    const mounted = await liveSubscribers(page, 'hiddenRowsTick');
    expect(mounted).toBeGreaterThan(before);

    for (let round = 1; round <= 3; round++) {
      await page.evaluate(() => (window as any).__probe.hiddenRows.show(false));
      await expect(page.locator('.hidden-row')).toHaveCount(0);
      expect(await liveSubscribers(page, 'hiddenRowsTick')).toBe(before);
      // each hide destroys each row's child once (the rows mount them, and clean them up)
      expect(await kidDestroyCounts(page)).toEqual({ a: round, b: round });

      await page.evaluate(() => (window as any).__probe.hiddenRows.show(true));
      expect(await liveSubscribers(page, 'hiddenRowsTick')).toBe(mounted);
      await expect(page.locator('.hidden-row .kid')).toHaveText(['a', 'b']);
      await page.evaluate((tick) => (window as any).__probe.store.hiddenRowsTick(tick), round);
      await expect(page.locator('.hidden-m')).toHaveText([`a-${round}`, `b-${round}`]);
    }
    expect(probe.pageErrors).toEqual([]);
  });

  test('a child component in a row may use a named index in its props', async ({ page }) => {
    const probe = await mountProbe(page, 'indexChildProps');
    await expect(page.locator('.index-props-row .kid')).toHaveText(['x0', 'y1']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('multi-root and text-only when() branches show and hide completely', async ({ page }) => {
    const probe = await mountProbe(page, 'multiRootBranch');
    const two = page.locator('section.multi-root-two');
    const text = page.locator('section.multi-root-text');
    const set = (key: 'two' | 'text' | 'n', value: boolean | number) =>
      page.evaluate((arg) => (window as any).__probe.multiRootBranch[arg.key](arg.value), { key, value });

    await expect(two.locator('.multi-root-a')).toHaveText('A');
    await expect(two.locator('.multi-root-b')).toHaveText('1');
    await expect(two.locator('.multi-root-e')).toHaveCount(0);
    await expect(text).toHaveText('text-1');
    await expect(text.locator('.multi-root-text-else')).toHaveCount(0);

    for (let n = 2; n <= 4; n++) {
      await set('two', false);
      await set('text', false);
      await expect(two.locator('.multi-root-a')).toHaveCount(0);
      await expect(two.locator('.multi-root-b')).toHaveCount(0);
      await expect(two).toHaveText('E');
      await expect(text).toHaveText('else');

      await set('two', true);
      await set('text', true);
      await set('n', n);
      await expect(two.locator('.multi-root-a')).toHaveCount(1);
      await expect(two.locator('.multi-root-b')).toHaveText(String(n));
      await expect(two.locator('.multi-root-e')).toHaveCount(0);
      await expect(two).toHaveText(`A${n}`);
      await expect(text).toHaveText(`text-${n}`);
      await expect(text.locator('.multi-root-text-else')).toHaveCount(0);
    }
    expect(probe.pageErrors).toEqual([]);
  });

  test("attribute bindings in a row's when() land on that row's elements", async ({ page }) => {
    // A shape that never failed, kept as a regression test. Four shapes: the
    // attribute on the branch's root element (A), on an element inside it (B), bound to a component
    // signal (C), and inside a when() branch (D). Row 2 starts hidden.
    const probe = await mountProbe(page, 'rowWhenAttribute');
    const toggle = (id: number) => page.evaluate((rowId) => (window as any).__probe.rowWhenAttribute.toggle(rowId), id);
    const titles = (shape: 'a' | 'b' | 'd') =>
      page
        .locator(`.when-attr-${shape}-row`)
        .evaluateAll(
          (rows, cls) => rows.map((row) => row.querySelector(`.${cls}`)?.getAttribute('title') ?? null),
          `when-attr-${shape}`,
        );
    const tags = () =>
      page
        .locator('.when-attr-c-row')
        .evaluateAll((rows) => rows.map((row) => row.querySelector('.when-attr-c')?.getAttribute('data-tag') ?? null));

    for (const shape of ['a', 'b', 'd'] as const) expect(await titles(shape)).toEqual(['one', null, 'three']);
    expect(await tags()).toEqual(['t0', null, 't0']);

    await toggle(2);
    for (const shape of ['a', 'b', 'd'] as const) expect(await titles(shape)).toEqual(['one', 'two', 'three']);
    await page.evaluate(() => (window as any).__probe.rowWhenAttribute.tag('t1'));
    expect(await tags()).toEqual(['t1', 't1', 't1']);

    await toggle(2);
    await toggle(2);
    await page.evaluate(() => {
      const handles = (window as any).__probe.rowWhenAttribute;
      handles.rows(handles.rows().map((r: { label: string }) => ({ ...r, label: r.label.toUpperCase() })));
      handles.tag('t2');
    });
    for (const shape of ['a', 'b', 'd'] as const) expect(await titles(shape)).toEqual(['ONE', 'TWO', 'THREE']);
    expect(await tags()).toEqual(['t2', 't2', 't2']);

    await toggle(1);
    for (const shape of ['a', 'b', 'd'] as const) expect(await titles(shape)).toEqual([null, 'TWO', 'THREE']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('child components in the rows of a repeat() inside a when() mount', async ({ page }) => {
    const probe = await mountProbe(page, 'rowChildInWhen');
    await expect(page.locator('.when-rows-row .kid')).toHaveText(['a', 'b']);

    await page.evaluate(() => (window as any).__probe.rowChildInWhen.show(false));
    await expect(page.locator('.when-rows-row')).toHaveCount(0);
    await page.evaluate(() => (window as any).__probe.rowChildInWhen.show(true));
    await expect(page.locator('.when-rows-row .kid')).toHaveText(['a', 'b']);
    expect(probe.pageErrors).toEqual([]);
  });

  test("bindings in a row's when() on a component signal apply while it is first shown", async ({ page }) => {
    const probe = await mountProbe(page, 'rowWhenSignal');
    const titles = () => page.locator('.when-signal-b').evaluateAll((els) => els.map((el) => el.getAttribute('title')));
    expect(await titles()).toEqual(['one', 'two', 'three']);

    await page.evaluate(() => {
      const handles = (window as any).__probe.rowWhenSignal;
      handles.rows(handles.rows().map((r: { label: string }) => ({ ...r, label: r.label.toUpperCase() })));
    });
    expect(await titles()).toEqual(['ONE', 'TWO', 'THREE']);

    await page.evaluate(() => (window as any).__probe.rowWhenSignal.show(false));
    await expect(page.locator('.when-signal-b')).toHaveCount(0);
    await page.evaluate(() => (window as any).__probe.rowWhenSignal.show(true));
    expect(await titles()).toEqual(['ONE', 'TWO', 'THREE']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a list from a computed is not updated again inside its own update', async ({ page }) => {
    const probe = await mountProbe(page, 'rowWhenComputed');
    const rows = page.locator('.when-computed-row');
    await expect(rows).toHaveText(['one 1', 'two 1', 'three 1']);

    // A row fewer: the effect writes what the list reads, which is a second update of the list
    await page.evaluate(() => {
      const handles = (window as any).__probe.rowWhenComputed;
      handles.loaded(handles.loaded().slice(0, 2));
    });
    await expect(rows).toHaveText(['one 2', 'two 2']);

    // The same rows again, and one more
    await page.evaluate(() => {
      const handles = (window as any).__probe.rowWhenComputed;
      handles.loaded([...handles.loaded()]);
      handles.marked(2);
    });
    await expect(rows).toHaveText(['one 3', 'two 3 marked']);
    await page.evaluate(() => {
      const handles = (window as any).__probe.rowWhenComputed;
      handles.loaded([...handles.loaded(), { id: 4, label: 'four' }]);
    });
    await expect(rows).toHaveText(['one 4', 'two 4 marked', 'four 4']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a row that is a component call may hold a template literal in its props', async ({ page }) => {
    const probe = await mountProbe(page, 'componentRowTemplate');
    await expect(page.locator('.component-row .card')).toHaveText(['x-a', 'x-b']);

    await page.evaluate(() =>
      (window as any).__probe.componentRowTemplate.rows([
        { id: 1, label: 'a' },
        { id: 2, label: 'b' },
        { id: 3, label: 'c' },
      ]),
    );
    await expect(page.locator('.component-row .card')).toHaveText(['x-a', 'x-b', 'x-c']);
    expect(probe.pageErrors).toEqual([]);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Element lookups and directive branches: developer ids, text positions, browser-normalised markup,
// branches at every position and depth, and two instances of one component. They pinned the
// behaviour that path-based lookup and comment-anchored branches had to keep.
// ═══════════════════════════════════════════════════════════════════════

/** A probe's exposed signal setter: `window.__probe[id][key](value)`. */
const setProbe = (page: Page, id: string, key: string, value: unknown) =>
  page.evaluate((arg) => (window as any).__probe[arg.id][arg.key](arg.value), { id, key, value });

const countingKidCounts = (page: Page): Promise<{ mount: Record<string, number>; destroy: Record<string, number> }> =>
  page.evaluate(() => ({
    mount: { ...((window as any).__counts?.countingKidMount ?? {}) },
    destroy: { ...((window as any).__counts?.countingKidDestroy ?? {}) },
  }));

test.describe('lookups and branches', () => {
  test('developer ids: two instances of one component and a second component each bind their own elements', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'duplicateIds');
    const one = page.locator('.ids-one');
    const two = page.locator('.ids-two');
    const three = page.locator('.ids-three');

    for (const [scope, t] of [
      [one, 'a1'],
      [two, 'a2'],
    ] as const) {
      await expect(scope.locator('p#dev-attr')).toHaveAttribute('title', t);
      await expect(scope.locator('div#dev-when > b')).toHaveAttribute('title', t);
      await expect(scope.locator('i#dev-then')).toHaveAttribute('title', t);
      await expect(scope.locator('i#dev-else')).toHaveCount(0);
      await expect(scope.locator('ul#dev-list > li')).toHaveText(['x', 'y']);
      await expect(scope.locator('span#dev-inner')).toHaveCount(0);
      await expect(scope.locator('button#dev-btn')).toHaveText('0');
    }
    await expect(three.locator('p#dev-attr')).toHaveAttribute('title', 'b');
    await expect(three.locator('span#dev-inner')).toHaveAttribute('title', 'b');

    // Each instance's signals reach only its own elements
    await setProbe(page, 'idsA2', 't', 'a2b');
    await expect(two.locator('p#dev-attr')).toHaveAttribute('title', 'a2b');
    await expect(two.locator('div#dev-when > b')).toHaveAttribute('title', 'a2b');
    await expect(two.locator('i#dev-then')).toHaveAttribute('title', 'a2b');
    await expect(one.locator('p#dev-attr')).toHaveAttribute('title', 'a1');
    await expect(three.locator('p#dev-attr')).toHaveAttribute('title', 'b');

    await two.locator('button#dev-btn').click();
    await two.locator('button#dev-btn').click();
    await expect(two.locator('button#dev-btn')).toHaveText('2');
    await expect(one.locator('button#dev-btn')).toHaveText('0');

    await setProbe(page, 'idsA1', 'items', ['z']);
    await expect(one.locator('ul#dev-list > li')).toHaveText(['z']);
    await expect(two.locator('ul#dev-list > li')).toHaveText(['x', 'y']);

    // Directive roots keep their ids through hide and show
    for (let round = 1; round <= 3; round++) {
      await setProbe(page, 'idsA1', 'show', false);
      await expect(one.locator('div#dev-when')).toHaveCount(0);
      await expect(one.locator('i#dev-then')).toHaveCount(0);
      await expect(one.locator('i#dev-else')).toHaveAttribute('title', round === 1 ? 'a1' : `a1-${round - 1}`);
      await setProbe(page, 'idsA1', 't', `a1-${round}`);
      await expect(one.locator('i#dev-else')).toHaveAttribute('title', `a1-${round}`);
      await setProbe(page, 'idsA1', 'show', true);
      await expect(one.locator('div#dev-when > b')).toHaveAttribute('title', `a1-${round}`);
      await expect(one.locator('i#dev-then')).toHaveAttribute('title', `a1-${round}`);
      await expect(one.locator('i#dev-else')).toHaveCount(0);
    }
    await expect(two.locator('i#dev-then')).toHaveAttribute('title', 'a2b');

    // An element with a developer id inside a branch that starts hidden
    await setProbe(page, 'idsA2', 'hidden', true);
    await expect(two.locator('span#dev-inner')).toHaveAttribute('title', 'a2b');
    await setProbe(page, 'idsA2', 't', 'a2c');
    await expect(two.locator('span#dev-inner')).toHaveAttribute('title', 'a2c');
    await expect(three.locator('span#dev-inner')).toHaveAttribute('title', 'b');
    await expect(one.locator('span#dev-inner')).toHaveCount(0);
    expect(probe.pageErrors).toEqual([]);
  });

  test("a when() that shows later binds its own element, not a child component's element with the same id", async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'childSameId');
    await setProbe(page, 'childSameId', 'show', true);
    await expect(page.locator('.ids-own-p')).toHaveAttribute('title', 'own');
    await expect(page.locator('.ids-child-p')).toHaveAttribute('title', 'child');
    await setProbe(page, 'childSameId', 't', 'own2');
    await expect(page.locator('.ids-own-p')).toHaveAttribute('title', 'own2');
    await expect(page.locator('.ids-child-p')).toHaveAttribute('title', 'child');
    expect(probe.pageErrors).toEqual([]);
  });

  test('text bindings at the start, middle and end of text, next to comments, in <pre> and at the top level', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'textPositions');
    const check = async (a: string, b: string) => {
      await expect(page.locator('.text-start')).toHaveText(`${a} tail`);
      await expect(page.locator('.text-mid')).toHaveText(`head ${a} tail`);
      await expect(page.locator('.text-end')).toHaveText(`head ${a}`);
      await expect(page.locator('.text-two')).toHaveText(`${a}${b}`);
      await expect(page.locator('.text-expr')).toHaveText(`${a}-${b}!`);
      await expect(page.locator('.text-cmt')).toHaveText(`${a} x ${b}`);
      expect(await page.locator('.text-pre').textContent()).toBe(`line1\n  ${a} line2\n${b}`);
      await expect(page.locator('.text-sole')).toHaveText(b);
      const text = (await page.locator('#app').textContent())!.replace(/\s+/g, ' ').trim();
      const squash = (value: string) => value.replace(/\s+/g, ' ');
      expect(text.startsWith(squash(`top ${a} level `))).toBe(true);
      expect(text.endsWith(squash(` ${b} end`))).toBe(true);
    };
    await check('A', 'B');
    await setProbe(page, 'textPositions', 'a', 'A2');
    await setProbe(page, 'textPositions', 'b', 'B2');
    await check('A2', 'B2');
    await setProbe(page, 'textPositions', 'a', '');
    await check('', 'B2');
    await setProbe(page, 'textPositions', 'a', 'A3');
    await check('A3', 'B2');
    expect(probe.pageErrors).toEqual([]);
  });

  test('markup the parser rebuilds: a table without <tbody>, a <p> before a block, unclosed <li>, a <select> list', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'rebuiltMarkup');
    const check = async (t: string, x: string) => {
      await expect(page.locator('table.rebuilt-table > tbody > tr.rebuilt-tr')).toHaveAttribute('title', t);
      await expect(page.locator('tr.rebuilt-tr > td.rebuilt-td')).toHaveText(x);
      await expect(page.locator('tr.rebuilt-tr > td.rebuilt-td2')).toHaveAttribute('title', t);
      await expect(page.locator('.rebuilt-pwrap > p')).toHaveCount(1);
      await expect(page.locator('.rebuilt-pwrap > p.rebuilt-p')).toHaveText('intro');
      await expect(page.locator('.rebuilt-pwrap > div.rebuilt-div')).toHaveAttribute('title', t);
      await expect(page.locator('.rebuilt-pwrap > div.rebuilt-div')).toHaveText(x);
      await expect(page.locator('.rebuilt-pwrap > span.rebuilt-after')).toHaveAttribute('title', t);
      await expect(page.locator('.rebuilt-pwrap > span.rebuilt-after')).toHaveText(x);
      await expect(page.locator('ul.rebuilt-list > li')).toHaveCount(2);
      await expect(page.locator('ul.rebuilt-list > li.rebuilt-li')).toHaveAttribute('title', t);
      await expect(page.locator('ul.rebuilt-list > li.rebuilt-li2')).toHaveAttribute('title', t);
      await expect(page.locator('ul.rebuilt-list > li.rebuilt-li2')).toHaveText(x);
    };
    await check('t1', 'x1');
    await setProbe(page, 'rebuiltMarkup', 't', 't2');
    await setProbe(page, 'rebuiltMarkup', 'x', 'x2');
    await check('t2', 'x2');

    await page.locator('td.rebuilt-td2').click();
    await expect(page.locator('.rebuilt-picks')).toHaveText('1');

    const options = page.locator('select.rebuilt-select > option');
    await expect(options).toHaveText(['Choose', 'o1', 'o2']);
    await setProbe(page, 'rebuiltMarkup', 'opts', ['o3']);
    await expect(options).toHaveText(['Choose', 'o3']);
    await setProbe(page, 'rebuiltMarkup', 'opts', []);
    await expect(options).toHaveText(['Choose']);
    await setProbe(page, 'rebuiltMarkup', 'opts', ['o4', 'o5']);
    await expect(options).toHaveText(['Choose', 'o4', 'o5']);
    await expect(page.locator('select.rebuilt-select > option.rebuilt-opt').first()).toHaveAttribute('value', 'o4');
    expect(probe.pageErrors).toEqual([]);
  });

  test('a repeat() whose container is the component root', async ({ page }) => {
    const probe = await mountProbe(page, 'rootList');
    const rows = page.locator('#app > p.root-list-row');
    await expect(rows).toHaveText(['r1', 'r2']);
    await setProbe(page, 'rootList', 'items', ['r3']);
    await expect(rows).toHaveText(['r3']);
    await setProbe(page, 'rootList', 'items', []);
    await expect(rows).toHaveCount(0);
    await setProbe(page, 'rootList', 'items', ['r4', 'r5', 'r6']);
    await expect(rows).toHaveText(['r4', 'r5', 'r6']);
    await setProbe(page, 'rootList', 'items', ['r6', 'r4']);
    await expect(rows).toHaveText(['r6', 'r4']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('when() / when() alone in an element, next to text and three deep, toggled five times', async ({ page }) => {
    const probe = await mountProbe(page, 'branchPositions');
    const set = (key: string, value: unknown) => setProbe(page, 'branchPositions', key, value);
    const clicks = page.locator('.branches-clicks');
    let clickCount = 0;
    const click = async (selector: string) => {
      await page.locator(selector).click();
      await expect(clicks).toHaveText(String(++clickCount));
    };

    await expect(page.locator('.branches-only-w')).toHaveAttribute('title', 't0');
    await expect(page.locator('.branches-only-w')).toHaveText('t0+only');
    await expect(page.locator('.branches-text')).toHaveText('before t0+then after');
    await expect(page.locator('.branches-l3')).toHaveText('L3:t0+l3');
    expect(await countingKidCounts(page)).toEqual({ mount: { only: 1, then: 1, l3: 1 }, destroy: {} });
    await click('.branches-only-btn');
    await click('.branches-then-btn');
    await click('.branches-l3-btn');

    for (let round = 1; round <= 5; round++) {
      // when() as the only child of its element
      await set('only', false);
      await expect(page.locator('.branches-only')).toHaveText('');
      await set('t', `o${round}`);
      await set('only', true);
      await expect(page.locator('.branches-only-w')).toHaveAttribute('title', `o${round}`);
      await expect(page.locator('.branches-only-w')).toHaveText(`o${round}+only`);
      await click('.branches-only-btn');

      // when() between text
      await set('text', false);
      await expect(page.locator('.branches-text')).toHaveText(`before o${round} after`);
      await expect(page.locator('.branches-else')).toHaveAttribute('title', `o${round}`);
      await set('t', `x${round}`);
      await expect(page.locator('.branches-else')).toHaveText(`x${round}`);
      await set('text', true);
      await expect(page.locator('.branches-text')).toHaveText(`before x${round}+then after`);
      await expect(page.locator('.branches-then')).toHaveAttribute('title', `x${round}`);
      await click('.branches-then-btn');

      // three deep: hide the innermost, the middle, then the outer level, and show them back
      await set('l3', false);
      await expect(page.locator('.branches-l3')).toHaveCount(0);
      await set('l2', false);
      await expect(page.locator('.branches-l2')).toHaveCount(0);
      await expect(page.locator('.branches-l2-else')).toHaveText('no');
      await set('l1', false);
      await expect(page.locator('.branches-l1')).toHaveCount(0);
      await set('t', `d${round}`);
      await set('l1', true);
      await expect(page.locator('.branches-l1')).toHaveAttribute('title', `d${round}`);
      await expect(page.locator('.branches-l2-else')).toHaveText('no');
      await set('l2', true);
      await expect(page.locator('.branches-l2')).toHaveAttribute('title', `d${round}`);
      await set('l3', true);
      await expect(page.locator('.branches-l3')).toHaveAttribute('title', `d${round}`);
      await expect(page.locator('.branches-l3')).toHaveText(`L3:d${round}+l3`);
      await expect(page.locator('.branches-l1')).toContainText(`L1:d${round}`);
      await click('.branches-l3-btn');

      // l3's child also mounts and is destroyed again each time an outer level shows: l1's and l2's
      // templates carry l3's content pre-rendered (its compile-time value is true), and a pre-rendered
      // branch whose condition is false when it binds is initialised, then hidden
      expect(await countingKidCounts(page)).toEqual({
        mount: { only: round + 1, then: round + 1, l3: 3 * round + 1 },
        destroy: { only: round, then: round, l3: 3 * round },
      });
    }

    // Hiding an outer level destroys the children of every level inside it once
    await set('l1', false);
    expect((await countingKidCounts(page)).destroy.l3).toBe(16);
    await set('l1', true);
    expect((await countingKidCounts(page)).mount.l3).toBe(17);
    await expect(page.locator('.branches-l3')).toHaveText('L3:d5+l3');
    expect(probe.pageErrors).toEqual([]);
  });

  test('when() and when() at the top level of the template, between static nodes', async ({ page }) => {
    const probe = await mountProbe(page, 'topLevelBranches');
    const set = (key: string, value: unknown) => setProbe(page, 'topLevelBranches', key, value);
    const children = () =>
      page
        .locator('#app')
        .evaluate((app) =>
          [...app.children]
            .filter((el) => el.tagName !== 'TEMPLATE')
            .map((el) => `${el.tagName.toLowerCase()}.${el.className}`),
        );

    expect(await children()).toEqual(['b.top-w', 'u.top-else', 'span.top-static']);
    for (let round = 1; round <= 5; round++) {
      await set('a', false);
      await set('b', true);
      expect(await children()).toEqual(['i.top-then', 'span.top-static']);
      await set('t', `t${round}`);
      await expect(page.locator('.top-then')).toHaveAttribute('title', `t${round}`);
      await expect(page.locator('.top-then')).toHaveText(`t${round}`);
      await set('a', true);
      await set('b', false);
      expect(await children()).toEqual(['b.top-w', 'u.top-else', 'span.top-static']);
      await expect(page.locator('.top-w')).toHaveAttribute('title', `t${round}`);
      await expect(page.locator('.top-else')).toHaveText(`t${round}`);
    }
    expect(probe.pageErrors).toEqual([]);
  });

  test('a component mounted into document.body after the nodes the page already holds', async ({ page }) => {
    const probe = await openProbe(page, 'bodyMount', { target: 'body' });
    expect(await probe.mountErrors()).toEqual([]);
    const bodyChildren = () =>
      page.evaluate(() =>
        [...document.body.children]
          .filter((el) => el.tagName !== 'SCRIPT')
          .map((el) => el.className || el.id || el.tagName),
      );
    expect(await bodyChildren()).toEqual(['H1', 'app', 'comment-quote-leak', 'body-mount']);
    await expect(page.getByTestId('hardening-title')).toHaveText('Thane Hardening App');
    await expect(page.locator('#app')).toBeEmpty();

    await expect(page.locator('body > .body-mount')).toHaveAttribute('title', 't0');
    await expect(page.locator('.body-mount-row')).toHaveText(['a', 'b']);
    await setProbe(page, 'bodyMount', 't', 't1');
    await setProbe(page, 'bodyMount', 'items', ['c', 'a', 'b']);
    await expect(page.locator('body > .body-mount')).toHaveAttribute('title', 't1');
    await expect(page.locator('.body-mount-row')).toHaveText(['c', 'a', 'b']);
    await page.locator('.body-mount-btn').click();
    await expect(page.locator('.body-mount-btn')).toHaveText('1');
    const bodyText = await page.evaluate(() => document.body.textContent!.replace(/\s+/g, ' '));
    // The component's text follows the page's own content (a production build drops the whitespace)
    expect(bodyText).toMatch(/outside every component ?body t1/);
    expect(await bodyChildren()).toEqual(['H1', 'app', 'comment-quote-leak', 'body-mount']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a text-only when() branch that starts hidden shows its text and toggles', async ({ page }) => {
    const probe = await mountProbe(page, 'hiddenTextBranch');
    const section = page.locator('section.hidden-text');
    await expect(section).toHaveText('else');
    for (let n = 1; n <= 5; n++) {
      await setProbe(page, 'hiddenTextBranch', 'on', true);
      await expect(section).toHaveText(`text-${n}`);
      await setProbe(page, 'hiddenTextBranch', 'n', n + 1);
      await expect(section).toHaveText(`text-${n + 1}`);
      await setProbe(page, 'hiddenTextBranch', 'on', false);
      await expect(section).toHaveText('else');
      await expect(section.locator('.hidden-text-else')).toHaveCount(1);
    }
    expect(probe.pageErrors).toEqual([]);
  });

  test('a child component after a row when() of unknown initial value mounts in its own place', async ({ page }) => {
    const probe = await mountProbe(page, 'rowChildAfterWhen');
    const shape = (rowClass: string) =>
      page
        .locator(rowClass)
        .evaluateAll((rows) =>
          rows.map((row) => [...row.children].map((el) => `${el.tagName.toLowerCase()}:${el.textContent}`)),
        );
    const card = 'hardening-probe-card';
    expect(await shape('.after-when-row')).toEqual([[`${card}:g1`], [`${card}:g2`]]);
    await setProbe(page, 'rowChildAfterWhen', 'on', true);
    expect(await shape('.after-when-row')).toEqual([
      ['b:L', `${card}:g1`],
      ['b:L', `${card}:g2`],
    ]);
    await setProbe(page, 'rowChildAfterWhen', 'on', false);
    expect(await shape('.after-when-row')).toEqual([[`${card}:g1`], [`${card}:g2`]]);
    // A nested list before the child: its rows go before its own anchor, the child stays after them
    expect(await shape('.after-list-row')).toEqual([
      ['i:t1', 'i:t2', `${card}:g1`],
      ['i:t3', `${card}:g2`],
    ]);
    await setProbe(page, 'rowChildAfterWhen', 'rows', [
      { id: 1, g: 'g1', tags: ['t4'] },
      { id: 2, g: 'g2', tags: ['t5', 't6'] },
    ]);
    expect(await shape('.after-list-row')).toEqual([
      ['i:t4', `${card}:g1`],
      ['i:t5', 'i:t6', `${card}:g2`],
    ]);
    // No placeholder element is left anywhere
    await expect(page.locator('.after-when template, .after-list template')).toHaveCount(0);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a list anchor is a comment: static siblings and the list survive clearing', async ({ page }) => {
    // The anchor is the container's last node, a comment; no placeholder element is left
    const lastNode = (container: string) =>
      page.locator(container).evaluate((el) => ({
        type: el.lastChild?.nodeType,
        templates: el.querySelectorAll('template').length,
      }));
    const probe = await mountProbe(page, 'staticSibling');
    expect(await lastNode('ul.static-sibling')).toEqual({ type: 8, templates: 0 });
    await setProbe(page, 'staticSibling', 'items', []);
    await expect(page.locator('ul.static-sibling > li')).toHaveText(['H']);
    expect(await lastNode('ul.static-sibling')).toEqual({ type: 8, templates: 0 });
    await setProbe(page, 'staticSibling', 'items', ['c', 'd']);
    await expect(page.locator('ul.static-sibling > li')).toHaveText(['H', 'c', 'd']);
    expect(probe.pageErrors).toEqual([]);

    // A list alone in its container (the component root holds only the rows and the anchor), which
    // clearing empties at once and gives the anchor back
    const root = await mountProbe(page, 'rootList');
    await setProbe(page, 'rootList', 'items', []);
    await expect(page.locator('#app > p.root-list-row')).toHaveCount(0);
    expect(await page.locator('#app').evaluate((el) => [...el.childNodes].map((n) => n.nodeType))).toEqual([8]);
    await setProbe(page, 'rootList', 'items', ['r7', 'r8']);
    await expect(page.locator('#app > p.root-list-row')).toHaveText(['r7', 'r8']);
    expect(await lastNode('#app')).toEqual({ type: 8, templates: 0 });
    expect(root.pageErrors).toEqual([]);
  });

  test('child hosts: in the template where the parser keeps them, replacing a comment where it would not', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'childHosts');
    const card = 'hardening-probe-card';
    // One host per child, in its place, with the child mounted into it
    const children = (selector: string) =>
      page
        .locator(selector)
        .evaluateAll((els) =>
          els.map((el) => [...el.children].map((c) => `${c.tagName.toLowerCase()}:${c.textContent}`)),
        );
    expect(await children('.hosts-p')).toEqual([[`${card}:p`]]);
    // a table row: the host replaces a comment anchor, inside the row
    expect(await children('.hosts-tbody > tr')).toEqual([
      ['td:g1', `${card}:tr-g1`],
      ['td:g2', `${card}:tr-g2`],
    ]);
    // a row that is only the child: the host is the row
    expect(await children('.hosts-list')).toEqual([[`${card}:row-g1`, `${card}:row-g2`]]);
    // in the HTML an svg holds, the host is an HTML element
    const svgHost = await page
      .locator('.hosts-svg')
      .evaluate((svg) => [...svg.children].map((c) => [c.localName, c.namespaceURI, c.textContent]));
    expect(svgHost).toEqual([[card, 'http://www.w3.org/1999/xhtml', 'svg']]);
    // rows that move and go keep their children
    await setProbe(page, 'childHosts', 'rows', [
      { id: 2, g: 'g2' },
      { id: 3, g: 'g3' },
    ]);
    expect(await children('.hosts-tbody > tr')).toEqual([
      ['td:g2', `${card}:tr-g2`],
      ['td:g3', `${card}:tr-g3`],
    ]);
    expect(await children('.hosts-list')).toEqual([[`${card}:row-g2`, `${card}:row-g3`]]);
    await setProbe(page, 'childHosts', 'rows', []);
    expect(await children('.hosts-list')).toEqual([[]]);
    await expect(page.locator('.hosts-tbody > tr')).toHaveCount(0);
    expect(probe.pageErrors).toEqual([]);
  });

  test('no generated id reaches the DOM', async ({ page }) => {
    for (const id of [
      'duplicateIds',
      'childSameId',
      'textPositions',
      'rebuiltMarkup',
      'rootList',
      'branchPositions',
      'topLevelBranches',
      'rowChildAfterWhen',
      'childHosts',
      'staticSibling',
    ]) {
      const probe = await mountProbe(page, id);
      const markup = await page.locator('#app').evaluate((el) => el.innerHTML);
      expect(markup.match(/\bid="[bi]\d+"|<template|<!--[bi]\d|data-thane-ref/g) ?? [], id).toEqual([]);
      expect(probe.pageErrors, id).toEqual([]);
    }
  });

  test('an event on an element with an empty id attribute is bound', async ({ page }) => {
    const probe = await mountProbe(page, 'emptyIdEvent');
    await page.locator('.empty-id-btn').click();
    await expect(page.locator('.empty-id-btn')).toHaveText('1');
    expect(probe.pageErrors).toEqual([]);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// The text between row text bindings, rendered. Text is compared exactly (textContent), not
// whitespace-normalised.
// ═══════════════════════════════════════════════════════════════════════

type TextRow = { id: number; first: string; mid: string; last: string };

const TEXT_ROWS: TextRow[] = [{ id: 1, first: 'John', mid: 'Q', last: 'Doe' }];
const TEXT_ROWS_UPDATED: TextRow[] = [
  { id: 2, first: 'Jane', mid: 'R', last: 'Roe' },
  { id: 1, first: 'Max', mid: 'S', last: 'Mu' },
];

/** The exact text of every row of the probe's list `.row-text-<shape>`. */
const rowTexts = (page: Page, shape: string): Promise<string[]> =>
  page.locator(`.row-text-${shape} li`).allTextContents();

test.describe('row text bindings', () => {
  test('row text bindings separated by whitespace show one space, and update', async ({ page }) => {
    const probe = await mountProbe(page, 'rowTextSpace');
    const check = async (rows: TextRow[], label: string) => {
      for (const shape of ['space', 'two', 'newline', 'padded']) {
        await expect.poll(() => rowTexts(page, shape), shape).toEqual(rows.map((r) => `${r.first} ${r.last}`));
      }
      await expect.poll(() => rowTexts(page, 'three')).toEqual(rows.map((r) => `${r.first} ${r.mid} ${r.last}`));
      await expect.poll(() => rowTexts(page, 'signal')).toEqual(rows.map((r) => `${r.first} ${label}`));
    };
    await check(TEXT_ROWS, 'L');
    await setProbe(page, 'rowTextSpace', 'items', TEXT_ROWS_UPDATED);
    await setProbe(page, 'rowTextSpace', 'label', 'M');
    await check(TEXT_ROWS_UPDATED, 'M');
    expect(probe.pageErrors).toEqual([]);
  });

  test('row shapes that already show their text as written: -, adjacent, around, in a when(), and component level', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'rowTextSpace');
    const check = async (rows: TextRow[], a: string, b: string) => {
      await expect.poll(() => rowTexts(page, 'dash')).toEqual(rows.map((r) => `${r.first}-${r.last}`));
      await expect.poll(() => rowTexts(page, 'adjacent')).toEqual(rows.map((r) => `${r.first}${r.last}`));
      await expect.poll(() => rowTexts(page, 'around')).toEqual(rows.map((r) => `x ${r.first} y`));
      await expect.poll(() => rowTexts(page, 'when')).toEqual(rows.map((r) => `${r.first} ${r.last}`));
      await expect.poll(() => page.locator('.row-text-component').textContent()).toBe(`${a} ${b}`);
    };
    await check(TEXT_ROWS, 'A', 'B');
    await setProbe(page, 'rowTextSpace', 'items', TEXT_ROWS_UPDATED);
    await setProbe(page, 'rowTextSpace', 'a', 'A2');
    await check(TEXT_ROWS_UPDATED, 'A2', 'B');
    expect(probe.pageErrors).toEqual([]);
  });

  test('the space between a text binding and an element shows, in rows and at component level', async ({ page }) => {
    const probe = await mountProbe(page, 'rowTextSpace');
    await expect.poll(() => rowTexts(page, 'before')).toEqual(['John b']);
    await expect.poll(() => rowTexts(page, 'after')).toEqual(['b John']);
    await expect.poll(() => page.locator('.row-text-cbefore').textContent()).toBe('A b');
    await expect.poll(() => page.locator('.row-text-cafter').textContent()).toBe('b A');
    expect(probe.pageErrors).toEqual([]);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// The whitespace between a text binding and an element or
// directive next to it, rendered. Text is compared exactly (textContent): a hidden when() leaves the
// space on each side of its anchors, as static text around a removed element would.
// ═══════════════════════════════════════════════════════════════════════

/** The exact text of every row of the probe's list `.next-to-<shape>`. */
const nextToRows = (page: Page, shape: string): Promise<string[]> =>
  page.locator(`.next-to-${shape} li`).allTextContents();
const nextToText = (page: Page, shape: string): Promise<string | null> =>
  page.locator(`.next-to-${shape}`).textContent();

test.describe('text bindings next to elements and directives', () => {
  test('whitespace between a text binding and an element or directive shows as one space', async ({ page }) => {
    const probe = await mountProbe(page, 'textNextToElements');
    await expect.poll(() => nextToRows(page, 'label')).toEqual(['Name: John']);
    await expect.poll(() => nextToRows(page, 'check')).toEqual([' John']);
    await expect.poll(() => nextToRows(page, 'before')).toEqual(['John x']);
    await expect.poll(() => nextToRows(page, 'when')).toEqual(['John w Doe']);
    await expect.poll(() => nextToRows(page, 'whenelse')).toEqual(['John y Doe']);
    await expect.poll(() => nextToText(page, 'cbefore')).toBe('A x');
    await expect.poll(() => nextToText(page, 'cwhen')).toBe('A w B');
    await expect.poll(() => nextToText(page, 'cwhenelse')).toBe('A y B');
    await expect.poll(() => nextToText(page, 'branch')).toBe('A x');

    await setProbe(page, 'textNextToElements', 'items', [
      { id: 2, first: 'Jane', last: 'Roe', on: false },
      { id: 1, first: 'Max', last: 'Mu', on: true },
    ]);
    await setProbe(page, 'textNextToElements', 'a', 'A2');
    await expect.poll(() => nextToRows(page, 'label')).toEqual(['Name: Jane', 'Name: Max']);
    await expect.poll(() => nextToRows(page, 'before')).toEqual(['Jane x', 'Max x']);
    await expect.poll(() => nextToRows(page, 'when')).toEqual(['Jane  Roe', 'Max w Mu']);
    await expect.poll(() => nextToRows(page, 'whenelse')).toEqual(['Jane n Roe', 'Max y Mu']);
    await expect.poll(() => nextToText(page, 'cbefore')).toBe('A2 x');
    await expect.poll(() => nextToText(page, 'branch')).toBe('A2 x');

    await setProbe(page, 'textNextToElements', 'on', false);
    await expect.poll(() => nextToText(page, 'cwhen')).toBe('A2  B');
    await expect.poll(() => nextToText(page, 'cwhenelse')).toBe('A2 n B');
    await expect.poll(() => nextToText(page, 'branch')).toBe('none');
    await setProbe(page, 'textNextToElements', 'on', true);
    await expect.poll(() => nextToText(page, 'cwhen')).toBe('A2 w B');
    await expect.poll(() => nextToText(page, 'branch')).toBe('A2 x');
    expect(probe.pageErrors).toEqual([]);
  });

  test('a space between two elements on one line stays; with a line break it goes', async ({ page }) => {
    const probe = await mountProbe(page, 'textNextToElements');
    await expect.poll(() => nextToText(page, 'elements')).toBe('x y');
    await expect.poll(() => nextToText(page, 'lines')).toBe('xy');
    expect(probe.pageErrors).toEqual([]);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Nested directives inside repeat() rows: everything a component-level list or branch can contain
// also works inside a row, at any depth.
// ═══════════════════════════════════════════════════════════════════════

type DirectiveRow = { id: number; first: string; last: string; on: boolean; tags: string[] };

const texts = (page: Page, selector: string): Promise<string[]> => page.locator(selector).allTextContents();
const directivesLog = (page: Page): Promise<string[]> =>
  page.evaluate(() => [...(window as any).__probe.rowDirectives.log()]);

test.describe('nested directives in rows', () => {
  test('a when() pre-rendered in a row binds its content: two bindings with a space, an attribute', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'rowDirectives');
    await expect.poll(() => texts(page, '.row-dirs-pre-w')).toEqual(['John Doe', 'Jane Roe']);
    await expect(page.locator('.row-dirs-pre-w').first()).toHaveAttribute('title', 'John');

    const rows: DirectiveRow[] = [
      { id: 2, first: 'Max', last: 'Mu', on: true, tags: [] },
      { id: 1, first: 'Ann', last: 'Lee', on: false, tags: ['z'] },
    ];
    await setProbe(page, 'rowDirectives', 'rows', rows);
    await expect.poll(() => texts(page, '.row-dirs-pre-w')).toEqual(['Max Mu', 'Ann Lee']);
    await setProbe(page, 'rowDirectives', 'show', false);
    await expect(page.locator('.row-dirs-pre-w')).toHaveCount(0);
    await setProbe(page, 'rowDirectives', 'show', true);
    await expect.poll(() => texts(page, '.row-dirs-pre-w')).toEqual(['Max Mu', 'Ann Lee']);
    await expect(page.locator('.row-dirs-pre-w').first()).toHaveAttribute('title', 'Max');
    expect(probe.pageErrors).toEqual([]);
  });

  test('handlers in both when() branches of a row fire; .stop keeps a click from the row handler', async ({ page }) => {
    const probe = await mountProbe(page, 'rowDirectives');
    await page.locator('.row-dirs-then').click();
    await page.locator('.row-dirs-else').click();
    await expect.poll(() => directivesLog(page)).toEqual(['then1', 'row1', 'else2']);

    // Swap the branches: each row's other branch is bound when it shows
    await setProbe(page, 'rowDirectives', 'rows', [
      { id: 1, first: 'John', last: 'Doe', on: false, tags: [] },
      { id: 2, first: 'Jane', last: 'Roe', on: true, tags: [] },
    ]);
    await page.locator('.row-dirs-then').click();
    await page.locator('.row-dirs-else').click();
    await expect.poll(() => directivesLog(page)).toEqual(['then1', 'row1', 'else2', 'then2', 'row2', 'else1']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('child components in a row when() and when() mount, and go and come back with their branch', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'rowDirectives');
    await expect.poll(() => texts(page, '.row-dirs-kw .ckid')).toEqual(['w1', 'w2']);
    await expect.poll(() => texts(page, '.row-dirs-kr .ckid')).toEqual(['r1']);
    await expect.poll(() => texts(page, '.row-dirs-kt .ckid')).toEqual(['t1']);
    await expect.poll(() => texts(page, '.row-dirs-ke .ckid')).toEqual(['e2']);
    expect((await countingKidCounts(page)).mount).toEqual({ w1: 1, w2: 1, r1: 1, t1: 1, e2: 1 });

    // Swap the rows' conditions: each child goes with its branch, the other branch's child comes
    await setProbe(page, 'rowDirectives', 'rows', [
      { id: 1, first: 'John', last: 'Doe', on: false, tags: [] },
      { id: 2, first: 'Jane', last: 'Roe', on: true, tags: [] },
    ]);
    await expect.poll(() => texts(page, '.row-dirs-kr .ckid')).toEqual(['r2']);
    await expect.poll(() => texts(page, '.row-dirs-kt .ckid')).toEqual(['t2']);
    await expect.poll(() => texts(page, '.row-dirs-ke .ckid')).toEqual(['e1']);
    expect(await countingKidCounts(page)).toEqual({
      mount: { w1: 1, w2: 1, r1: 1, t1: 1, e2: 1, r2: 1, t2: 1, e1: 1 },
      destroy: { r1: 1, t1: 1, e2: 1 },
    });

    await setProbe(page, 'rowDirectives', 'show', false);
    await expect(page.locator('.row-dirs-kw')).toHaveCount(0);
    await setProbe(page, 'rowDirectives', 'show', true);
    await expect.poll(() => texts(page, '.row-dirs-kw .ckid')).toEqual(['w1', 'w2']);
    expect((await countingKidCounts(page)).destroy).toEqual({ r1: 1, t1: 1, e2: 1, w1: 1, w2: 1 });

    await setProbe(page, 'rowDirectives', 'rows', []);
    await expect(page.locator('.ckid')).toHaveCount(0);
    expect((await countingKidCounts(page)).destroy).toEqual({ r1: 1, t1: 1, e2: 1, w1: 2, w2: 2, r2: 1, t2: 1, e1: 1 });
    expect(probe.pageErrors).toEqual([]);
  });

  test('a when() and a list inside a row when(), and a list inside a row when() branch', async ({ page }) => {
    const probe = await mountProbe(page, 'rowDirectives');
    await expect.poll(() => texts(page, '.row-dirs-in-then')).toEqual(['John']);
    await expect.poll(() => texts(page, '.row-dirs-in-else')).toEqual(['off']);
    await expect.poll(() => texts(page, '.row-dirs-in-tag')).toEqual(['a', 'b', 'c']);
    await expect.poll(() => texts(page, '.row-dirs-we-tag')).toEqual(['John:a', 'John:b']);
    await expect.poll(() => texts(page, '.row-dirs-we-none')).toEqual(['none']);

    await setProbe(page, 'rowDirectives', 'rows', [
      { id: 1, first: 'Jo', last: 'Doe', on: true, tags: ['a', 'x', 'b'] },
      { id: 2, first: 'Ja', last: 'Roe', on: true, tags: ['c'] },
    ]);
    await expect.poll(() => texts(page, '.row-dirs-in-then')).toEqual(['Jo', 'Ja']);
    await expect.poll(() => texts(page, '.row-dirs-in-tag')).toEqual(['a', 'x', 'b', 'c']);
    await expect.poll(() => texts(page, '.row-dirs-we-tag')).toEqual(['Jo:a', 'Jo:x', 'Jo:b', 'Ja:c']);
    await expect(page.locator('.row-dirs-we-none')).toHaveCount(0);

    await setProbe(page, 'rowDirectives', 'show', false);
    await expect(page.locator('.row-dirs-in')).toHaveCount(0);
    await setProbe(page, 'rowDirectives', 'show', true);
    await expect.poll(() => texts(page, '.row-dirs-in-tag')).toEqual(['a', 'x', 'b', 'c']);
    await expect.poll(() => texts(page, '.row-dirs-in-then')).toEqual(['Jo', 'Ja']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('rows whose items are signals: a when() on the item signal and a binding in it', async ({ page }) => {
    const probe = await mountProbe(page, 'signalRows');
    await expect.poll(() => texts(page, '.signal-row')).toEqual(['s1', '']);
    await page.evaluate(() => (window as any).__probe.signalRows.set(1, { on: true }));
    await expect.poll(() => texts(page, '.signal-row')).toEqual(['s1', 's2']);
    await page.evaluate(() => (window as any).__probe.signalRows.set(0, { name: 's1b' }));
    await expect.poll(() => texts(page, '.signal-row')).toEqual(['s1b', 's2']);
    await page.evaluate(() => (window as any).__probe.signalRows.set(0, { on: false }));
    await expect.poll(() => texts(page, '.signal-row')).toEqual(['', 's2']);
    expect(probe.pageErrors).toEqual([]);
  });
});

type SignalItem = { id: number; on: boolean; name: string; tags?: string[] };
type SignalItemList = 'keyed' | 'placed' | 'cards' | 'nested';

/** Each row of a list of the signalItemBindings probe, as `class|title or data-on|text`. */
const signalItemRows = (page: Page, list: SignalItemList): Promise<string[]> =>
  page.evaluate(
    (selector) =>
      [...document.querySelectorAll(selector)].map(
        (row) => `${row.className}|${row.getAttribute('title') ?? row.getAttribute('data-on')}|${row.textContent}`,
      ),
    `.sig-${list} > li`,
  );

/** Each row of the signalItemBindings probe's `nested` list, as `branch|inner rows|child in a branch` */
const nestedSignalRows = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll('.sig-nested > li')].map((row) =>
      ['.sig-nest-state', '.sig-nest-tags', '.sig-nest-card']
        .map((part) => row.querySelector(part)!.textContent!.trim())
        .join('|'),
    ),
  );

/**
 * Writes `patch` to the item at `index` of a list of the signalItemBindings probe. Returns the positions of
 * the rows the write touched (an attribute, a text or a child of theirs); -1 is the list element itself.
 */
const writeSignalItem = (
  page: Page,
  list: SignalItemList,
  index: number,
  patch: Partial<SignalItem>,
): Promise<number[]> =>
  page.evaluate(
    (arg) => {
      const listElement = document.querySelector(`.sig-${arg.list}`)!;
      const rows = [...listElement.children];
      const observer = new MutationObserver(() => {});
      observer.observe(listElement, { subtree: true, childList: true, attributes: true, characterData: true });
      const item = (window as any).__probe.signalItemBindings[arg.list]()[arg.index];
      item({ ...item(), ...arg.patch });
      const touched = new Set<number>();
      for (const record of observer.takeRecords()) touched.add(rows.findIndex((row) => row.contains(record.target)));
      observer.disconnect();
      return [...touched].sort((a, b) => a - b);
    },
    { list, index, patch },
  );

/**
 * Takes the item at `index` out of a list of the signalItemBindings probe, a new signal of `put` in its place
 * when one is given, and keeps the item taken out on `window.__held`.
 */
const takeSignalItem = (page: Page, list: SignalItemList, index: number, put?: SignalItem): Promise<void> =>
  page.evaluate(
    (arg) => {
      const win = window as any;
      const probe = win.__probe.signalItemBindings;
      const items = [...probe[arg.list]()];
      const replacement = arg.put ? [probe.item(arg.put.id)] : [];
      if (arg.put) replacement[0](arg.put);
      (win.__held ??= []).push(...items.splice(arg.index, 1, ...replacement));
      probe[arg.list](items);
    },
    { list, index, put },
  );

/** Writes `patch` to a held item (see takeSignalItem), and returns how many changes the page saw. */
const writeHeldSignalItem = (page: Page, held: number, patch: Partial<SignalItem>): Promise<number> =>
  page.evaluate(
    (arg) => {
      const observer = new MutationObserver(() => {});
      observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      const item = (window as any).__held[arg.held];
      item({ ...item(), ...arg.patch });
      const seen = observer.takeRecords().length;
      observer.disconnect();
      return seen;
    },
    { held, patch },
  );

/** Live subscribers of each item of the signalItemBindings probe's lists, and of each held item. */
const signalItemSubscribers = (
  page: Page,
): Promise<{ keyed: number[]; placed: number[]; cards: number[]; nested: number[]; held: number[] }> =>
  page.evaluate(() => {
    const live = (item: any): number => {
      if (!Array.isArray(item._s)) {
        throw new Error('signal internals changed: update signalItemSubscribers in hardening.spec.ts');
      }
      return item._s.filter((callback: unknown) => callback != null).length;
    };
    const win = window as any;
    const probe = win.__probe.signalItemBindings;
    return {
      keyed: probe.keyed().map(live),
      placed: probe.placed().map(live),
      cards: probe.cards().map(live),
      nested: probe.nested().map(live),
      held: (win.__held ?? []).map(live),
    };
  });

test.describe('rows whose items are signals, bound in the row itself', () => {
  test("writing one item writes its row's class, attribute and texts, and no other row", async ({ page }) => {
    const probe = await mountProbe(page, 'signalItemBindings');
    await expect
      .poll(() => signalItemRows(page, 'keyed'))
      .toEqual(['sig-row|n1|n1 #1 n1!', 'sig-row|n2|n2 #2 n2!', 'sig-row|n3|n3 #3 n3!']);

    expect(await writeSignalItem(page, 'keyed', 1, { name: 'two', on: true })).toEqual([1]);
    expect(await signalItemRows(page, 'keyed')).toEqual([
      'sig-row|n1|n1 #1 n1!',
      'sig-row on|two|two #2 two!',
      'sig-row|n3|n3 #3 n3!',
    ]);
    // The values it already shows write nothing
    expect(await writeSignalItem(page, 'keyed', 1, { name: 'two' })).toEqual([]);

    // A binding beside another signal reads the item as it is now
    await setProbe(page, 'signalItemBindings', 'suffix', '?');
    await expect
      .poll(() => signalItemRows(page, 'keyed'))
      .toEqual(['sig-row|n1|n1 #1 n1?', 'sig-row on|two|two #2 two?', 'sig-row|n3|n3 #3 n3?']);

    // After the rows move, a write reaches the row that has the item
    await page.evaluate(() => {
      const { keyed } = (window as any).__probe.signalItemBindings;
      keyed([...keyed()].reverse());
    });
    await expect
      .poll(() => signalItemRows(page, 'keyed'))
      .toEqual(['sig-row|n3|n3 #3 n3?', 'sig-row on|two|two #2 two?', 'sig-row|n1|n1 #1 n1?']);
    expect(await writeSignalItem(page, 'keyed', 0, { name: 'three' })).toEqual([0]);
    expect(await signalItemRows(page, 'keyed')).toEqual([
      'sig-row|three|three #3 three?',
      'sig-row on|two|two #2 two?',
      'sig-row|n1|n1 #1 n1?',
    ]);

    // An index beside the item, and items that are plain functions
    expect(await writeSignalItem(page, 'placed', 2, { name: 'last', on: true })).toEqual([2]);
    expect(await signalItemRows(page, 'placed')).toEqual(['sig-at|no|0: n1', 'sig-at|no|1: n2', 'sig-at|yes|2: last']);
    expect(await texts(page, '.sig-fn')).toEqual(['f1', 'f2']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a child whose props call the item is given the props of the item as written', async ({ page }) => {
    const probe = await mountProbe(page, 'signalItemBindings');
    await expect.poll(() => texts(page, '.sig-card .card')).toEqual(['n1', 'n2']);
    await expect.poll(() => texts(page, '.sig-card-rows .card')).toEqual(['row n1', 'row n2']);
    // One subscription of the row that holds the child, one of the row that is the child
    expect((await signalItemSubscribers(page)).cards).toEqual([2, 2]);

    // The child in the row's markup, and no other row's
    expect(await writeSignalItem(page, 'cards', 1, { name: 'two' })).toEqual([1]);
    expect(await texts(page, '.sig-card .card')).toEqual(['n1', 'two']);
    expect(await texts(page, '.sig-card-rows .card')).toEqual(['row n1', 'row two']);
    // Props that come out the same keep the child
    expect(await writeSignalItem(page, 'cards', 1, { on: true })).toEqual([]);

    await takeSignalItem(page, 'cards', 0);
    await expect.poll(() => texts(page, '.sig-card-rows .card')).toEqual(['row two']);
    expect(await writeHeldSignalItem(page, 0, { name: 'gone' })).toBe(0);
    const { cards, held } = await signalItemSubscribers(page);
    expect({ cards, held }).toEqual({ cards: [2], held: [0] });
    expect(probe.pageErrors).toEqual([]);
  });

  test('a row follows the item it has now, and lets go of the one it had', async ({ page }) => {
    const probe = await mountProbe(page, 'signalItemBindings');
    await expect.poll(() => signalItemRows(page, 'placed')).toHaveLength(3);
    const followed = async (): Promise<{ keyed: number[]; placed: number[]; held: number[] }> => {
      const { keyed, placed, held } = await signalItemSubscribers(page);
      return { keyed, placed, held };
    };
    expect(await followed()).toEqual({ keyed: [1, 1, 1], placed: [1, 1, 1], held: [] });

    // A new signal under the same key: the row shows it and follows it
    await takeSignalItem(page, 'keyed', 0, { id: 1, on: true, name: 'new' });
    await expect
      .poll(() => signalItemRows(page, 'keyed'))
      .toEqual(['sig-row on|new|new #1 new!', 'sig-row|n2|n2 #2 n2!', 'sig-row|n3|n3 #3 n3!']);
    expect(await writeHeldSignalItem(page, 0, { name: 'gone' })).toBe(0);
    expect(await writeSignalItem(page, 'keyed', 0, { name: 'newer' })).toEqual([0]);
    expect((await signalItemRows(page, 'keyed'))[0]).toBe('sig-row on|newer|newer #1 newer!');

    // A row that is removed
    await takeSignalItem(page, 'keyed', 2);
    await expect.poll(() => signalItemRows(page, 'keyed')).toHaveLength(2);
    expect(await writeHeldSignalItem(page, 1, { name: 'gone' })).toBe(0);

    // Without a key, the row at a position is given the item now there
    await takeSignalItem(page, 'placed', 0);
    await expect.poll(() => signalItemRows(page, 'placed')).toEqual(['sig-at|no|0: n2', 'sig-at|no|1: n3']);
    expect(await writeHeldSignalItem(page, 2, { name: 'gone', on: true })).toBe(0);
    expect(await writeSignalItem(page, 'placed', 0, { name: 'two', on: true })).toEqual([0]);
    expect(await signalItemRows(page, 'placed')).toEqual(['sig-at|yes|0: two', 'sig-at|no|1: n3']);
    expect(await followed()).toEqual({ keyed: [1, 1], placed: [1, 1], held: [0, 0, 0] });

    // The component's rows let go of every item when it is destroyed
    await page.evaluate(() => (window as any).__handle.destroy());
    expect(await signalItemSubscribers(page)).toEqual({
      keyed: [0, 0],
      placed: [0, 0],
      cards: [0, 0],
      nested: [0, 0, 0],
      held: [0, 0, 0],
    });
    expect(probe.pageErrors).toEqual([]);
  });

  test('what a row nests follows the item the row has now: a branch, an inner list, a child in a branch', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'signalItemBindings');
    await expect.poll(() => nestedSignalRows(page)).toEqual(['off n1|n1/t1|', 'off n2|n2/t2|', 'off n3|n3/t3|']);
    // Each item has one subscriber, its row: what the row nests reads the row
    expect((await signalItemSubscribers(page)).nested).toEqual([1, 1, 1]);

    // Writing one item: its row's branch, inner rows and child, and no other row
    expect(await writeSignalItem(page, 'nested', 1, { name: 'two', on: true })).toEqual([1]);
    expect(await nestedSignalRows(page)).toEqual(['off n1|n1/t1|', 'two|two/t2|in two', 'off n3|n3/t3|']);
    // The child in the branch is given its props again, and the inner list its items
    expect(await writeSignalItem(page, 'nested', 1, { name: 'deux', tags: ['t2', 'u2'] })).toEqual([1]);
    expect(await nestedSignalRows(page)).toEqual(['off n1|n1/t1|', 'deux|deux/t2deux/u2|in deux', 'off n3|n3/t3|']);

    // A handler in the branch writes the item
    await page.locator('.sig-nest-flip').click();
    await expect
      .poll(() => nestedSignalRows(page))
      .toEqual(['off n1|n1/t1|', 'off deux|deux/t2deux/u2|', 'off n3|n3/t3|']);

    // Without a key, the row at a position is given the item now there: what it nests shows that item, follows
    // it, and has let go of the one before
    await takeSignalItem(page, 'nested', 0);
    await expect.poll(() => nestedSignalRows(page)).toEqual(['off deux|deux/t2deux/u2|', 'off n3|n3/t3|']);
    expect(await writeHeldSignalItem(page, 0, { name: 'gone', on: true })).toBe(0);
    expect(await writeSignalItem(page, 'nested', 0, { name: 'two', on: true })).toEqual([0]);
    expect(await nestedSignalRows(page)).toEqual(['two|two/t2two/u2|in two', 'off n3|n3/t3|']);
    // The handler writes the item the row has now
    await page.locator('.sig-nest-flip').click();
    await expect.poll(() => nestedSignalRows(page)).toEqual(['off two|two/t2two/u2|', 'off n3|n3/t3|']);
    const { nested, held } = await signalItemSubscribers(page);
    expect({ nested, held }).toEqual({ nested: [1, 1], held: [0] });
    expect(probe.pageErrors).toEqual([]);
  });
});

type NestedMid = { id: number; name: string; on: boolean; leaves: { id: number; n: string }[] };
type NestedTop = { id: number; title: string; mids: NestedMid[] };

/** The nestedLists probe's starting data (e2e/hardening-app/probes/nested-lists.ts), changed by `edit`. */
const nestedTops = (edit: (tops: NestedTop[]) => void = () => {}): NestedTop[] => {
  const tops: NestedTop[] = [
    {
      id: 1,
      title: 'A',
      mids: [
        {
          id: 11,
          name: 'a1',
          on: true,
          leaves: [
            { id: 111, n: 'x' },
            { id: 112, n: 'y' },
          ],
        },
        { id: 12, name: 'a2', on: false, leaves: [] },
      ],
    },
    { id: 2, title: 'B', mids: [{ id: 21, name: 'b1', on: true, leaves: [{ id: 211, n: 'z' }] }] },
    { id: 3, title: 'C', mids: [] },
  ];
  edit(tops);
  return tops;
};
const nestedLog = (page: Page): Promise<string[]> =>
  page.evaluate(() => [...(window as any).__probe.nestedLists.log()]);

test.describe('nested lists in rows', () => {
  test('three levels of lists: each row reads the rows above it and follows their updates', async ({ page }) => {
    const probe = await mountProbe(page, 'nestedLists');
    await expect.poll(() => texts(page, '.lists-top-title')).toEqual(['A', 'B', 'C']);
    await expect.poll(() => texts(page, '.lists-mid-name')).toEqual(['A/a1', 'A/a2', 'B/b1']);
    await expect.poll(() => texts(page, '.lists-leaf-btn')).toEqual(['A/a1/x', 'A/a1/y', 'B/b1/z']);

    await setProbe(
      page,
      'nestedLists',
      'tops',
      nestedTops((t) => {
        t[0]!.title = 'A2';
        t[0]!.mids[0]!.leaves.pop();
        t[0]!.mids[1]!.leaves.push({ id: 121, n: 'w' });
      }),
    );
    await expect.poll(() => texts(page, '.lists-mid-name')).toEqual(['A2/a1', 'A2/a2', 'B/b1']);
    await expect.poll(() => texts(page, '.lists-leaf-btn')).toEqual(['A2/a1/x', 'A2/a2/w', 'B/b1/z']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('handlers on every level of nested lists fire in bubbling order; .stop keeps a click in its row', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'nestedLists');
    await page.locator('.lists-leaf-btn', { hasText: 'A/a1/y' }).click();
    await expect.poll(() => nestedLog(page)).toEqual(['leaf112', 'mid11', 'top1']);
    await page.locator('.lists-leaf-stop').last().click();
    await expect.poll(() => nestedLog(page)).toEqual(['leaf112', 'mid11', 'top1', 'stop211']);
    await page.locator('.lists-mid-name', { hasText: 'B/b1' }).click();
    await expect.poll(() => nestedLog(page)).toEqual(['leaf112', 'mid11', 'top1', 'stop211', 'mid21', 'top2']);

    // Rows created by an update are bound like the first ones
    await setProbe(
      page,
      'nestedLists',
      'tops',
      nestedTops((t) => t[2]!.mids.push({ id: 31, name: 'c1', on: true, leaves: [{ id: 311, n: 'v' }] })),
    );
    await page.locator('.lists-leaf-btn', { hasText: 'C/c1/v' }).click();
    await expect
      .poll(() => nestedLog(page))
      .toEqual(['leaf112', 'mid11', 'top1', 'stop211', 'mid21', 'top2', 'leaf311', 'mid31', 'top3']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('index bindings in inner rows follow a reorder and an insert', async ({ page }) => {
    const probe = await mountProbe(page, 'nestedLists');
    await expect.poll(() => texts(page, '.lists-idx-row')).toEqual(['0:a1', '1:a2', '0:b1']);
    await setProbe(
      page,
      'nestedLists',
      'tops',
      nestedTops((t) => t[0]!.mids.reverse()),
    );
    await expect.poll(() => texts(page, '.lists-idx-row')).toEqual(['0:a2', '1:a1', '0:b1']);
    await setProbe(
      page,
      'nestedLists',
      'tops',
      nestedTops((t) => t[0]!.mids.reverse().unshift({ id: 10, name: 'a0', on: true, leaves: [] })),
    );
    await expect.poll(() => texts(page, '.lists-idx-row')).toEqual(['0:a0', '1:a2', '2:a1', '0:b1']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('child components in inner rows mount with the outer row in their props, and go with their row', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'nestedLists');
    await expect.poll(() => texts(page, '.lists-kid-row .ckid')).toEqual(['A/a1', 'A/a2', 'B/b1']);
    expect((await countingKidCounts(page)).mount).toEqual({ 'A/a1': 1, 'A/a2': 1, 'B/b1': 1 });

    await setProbe(
      page,
      'nestedLists',
      'tops',
      nestedTops((t) => {
        t[0]!.mids.pop();
        t.splice(1, 1);
      }),
    );
    await expect.poll(() => texts(page, '.lists-kid-row .ckid')).toEqual(['A/a1']);
    expect((await countingKidCounts(page)).destroy).toEqual({ 'A/a2': 1, 'B/b1': 1 });

    await setProbe(page, 'nestedLists', 'tops', []);
    await expect(page.locator('.ckid')).toHaveCount(0);
    expect(await countingKidCounts(page)).toEqual({
      mount: { 'A/a1': 1, 'A/a2': 1, 'B/b1': 1 },
      destroy: { 'A/a1': 1, 'A/a2': 1, 'B/b1': 1 },
    });
    expect(probe.pageErrors).toEqual([]);
  });

  test("an inner list's empty template shows while it is empty", async ({ page }) => {
    const probe = await mountProbe(page, 'nestedLists');
    await expect.poll(() => texts(page, '.lists-e-row')).toEqual(['a1', 'a2', 'b1']);
    await expect.poll(() => texts(page, '.lists-e-none')).toEqual(['none']);
    await setProbe(
      page,
      'nestedLists',
      'tops',
      nestedTops((t) => {
        t[1]!.mids = [];
        t[2]!.mids.push({ id: 31, name: 'c1', on: true, leaves: [] });
      }),
    );
    await expect.poll(() => texts(page, '.lists-e-row')).toEqual(['a1', 'a2', 'c1']);
    await expect.poll(() => texts(page, '.lists-e-none')).toEqual(['none']);
    await expect(page.locator('.lists-empty > li').nth(1).locator('.lists-e-none')).toHaveCount(1);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a when() and a when() in inner rows', async ({ page }) => {
    const probe = await mountProbe(page, 'nestedLists');
    await expect.poll(() => texts(page, '.lists-branch-on')).toEqual(['a1', 'b1']);
    await expect.poll(() => texts(page, '.lists-branch-t')).toEqual(['A', 'B']);
    await expect.poll(() => texts(page, '.lists-branch-f')).toEqual(['off']);
    await setProbe(
      page,
      'nestedLists',
      'tops',
      nestedTops((t) => {
        t[0]!.title = 'A2';
        t[0]!.mids[1]!.on = true;
      }),
    );
    await expect.poll(() => texts(page, '.lists-branch-on')).toEqual(['a1', 'a2', 'b1']);
    await expect.poll(() => texts(page, '.lists-branch-t')).toEqual(['A2', 'A2', 'B']);
    await expect(page.locator('.lists-branch-f')).toHaveCount(0);
    expect(probe.pageErrors).toEqual([]);
  });

  test('repeat › whenElse › repeat › when() and when()', async ({ page }) => {
    const probe = await mountProbe(page, 'nestedLists');
    await expect.poll(() => texts(page, '.lists-mx-row')).toEqual(['A:a1on', 'off', 'B:b1on']);
    await setProbe(page, 'nestedLists', 'show', false);
    await expect.poll(() => texts(page, '.lists-mx-hidden')).toEqual(['hidden', 'hidden', 'hidden']);
    await setProbe(
      page,
      'nestedLists',
      'tops',
      nestedTops((t) => (t[0]!.mids[1]!.on = true)),
    );
    await setProbe(page, 'nestedLists', 'show', true);
    await expect.poll(() => texts(page, '.lists-mx-row')).toEqual(['A:a1on', 'A:a2on', 'B:b1on']);
    expect(probe.pageErrors).toEqual([]);
  });

  test("an inner list whose item has the outer item's name reads its own item", async ({ page }) => {
    const probe = await mountProbe(page, 'nestedLists');
    await expect.poll(() => texts(page, '.lists-sh-row')).toEqual(['a1', 'a2', 'b1']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a handler of the outer row on an element after an inner list, in its container', async ({ page }) => {
    const probe = await mountProbe(page, 'nestedLists');
    await expect.poll(() => texts(page, '.lists-af-row')).toEqual(['a1', 'a2', 'b1']);
    await page.locator('.lists-af-btn').first().click();
    await page.locator('.lists-af-btn').last().click();
    await expect.poll(() => nestedLog(page)).toEqual(['after1', 'after3']);
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('nested lists in rows: an outer item named item', () => {
  test("a child in an inner row reads an outer row's item named `item`", async ({ page }) => {
    const probe = await mountProbe(page, 'nestedLists');
    await expect.poll(() => texts(page, '.lists-oi-row .card')).toEqual(['A:a1', 'A:a2', 'B:b1']);
    await setProbe(
      page,
      'nestedLists',
      'tops',
      nestedTops((t) => t[2]!.mids.push({ id: 31, name: 'c1', on: true, leaves: [] })),
    );
    await expect.poll(() => texts(page, '.lists-oi-row .card')).toEqual(['A:a1', 'A:a2', 'B:b1', 'C:c1']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('rows whose items are signals and are named `item`: inner rows read item() and follow it', async ({ page }) => {
    // Row factories used to call every row's item `item`, so an inner row's own item hid the outer one
    // and item() threw. They keep the source's names now, and scoping works as in the source.
    const probe = await mountProbe(page, 'nestedLists');
    await expect.poll(() => texts(page, '.lists-si-row')).toEqual(['A/x', 'A/y', 'B/z']);
    await page.evaluate(() => (window as any).__probe.nestedLists.sigRows()[0]({ id: 1, name: 'C', tags: ['x', 'y'] }));
    await expect.poll(() => texts(page, '.lists-si-row')).toEqual(['C/x', 'C/y', 'B/z']);
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('double quotes inside attribute expressions', () => {
  test('row and component attributes whose expression holds double quotes render and update', async ({ page }) => {
    const probe = await mountProbe(page, 'quotesInAttrs');
    const rows = page.locator('.hardening-quotes-in-attrs li');
    await expect(page.locator('.quotes-top')).toHaveAttribute('title', 'one');
    await expect(rows.nth(0)).toHaveAttribute('class', 'on');
    await expect(rows.nth(0)).toHaveAttribute('title', 'yes');
    await expect(rows.nth(0)).toHaveAttribute('data-x', 'A!');
    await expect(rows.nth(1)).toHaveAttribute('title', 'no');

    await page.evaluate(() => {
      const q = (window as any).__probe.quotesInAttrs;
      q.sel(2);
      q.flag(false);
      q.items([
        { id: 1, on: false, label: 'A' },
        { id: 2, on: true, label: 'C' },
      ]);
    });
    await expect(page.locator('.quotes-top')).toHaveAttribute('title', 'two');
    await expect(rows.nth(1)).toHaveAttribute('class', 'on');
    await expect(rows.nth(0)).toHaveAttribute('title', 'no');
    await expect(rows.nth(1)).toHaveAttribute('data-x', 'C!');
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('@namespace in a component stylesheet', () => {
  test('the namespace applies, and the rule after the statement stays scoped to the component', async ({ page }) => {
    const probe = await mountProbe(page, 'cssNamespace');
    await page.evaluate(() => {
      const outside = document.createElement('p');
      outside.className = 'ns-leak';
      outside.dataset.testid = 'ns-outside';
      outside.textContent = 'outside';
      document.body.appendChild(outside);
    });
    await expect(page.locator('#app .ns-rect')).toHaveCSS('fill', 'rgb(255, 0, 0)');
    await expect(page.locator('#app .ns-leak')).toHaveCSS('color', 'rgb(1, 2, 3)');
    await expect(page.getByTestId('ns-outside')).not.toHaveCSS('color', 'rgb(1, 2, 3)');
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('calls to the component’s own functions in a template', () => {
  test('a function follows the signals it reads, a plain one renders once, a helper follows its body', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'helperCalls');
    await expect(page.locator('.calls-label')).toHaveText('Total');
    await expect(page.locator('.calls-total')).toHaveText('6');
    await expect(page.locator('.calls-formatted')).toHaveText('2 EUR');
    await setProbe(page, 'helperCalls', 'qty', 4);
    await expect(page.locator('.calls-total')).toHaveText('8');
    await expect(page.locator('.calls-total')).toHaveAttribute('title', '8');
    await setProbe(page, 'helperCalls', 'price', 5);
    await expect(page.locator('.calls-total')).toHaveText('20');
    await expect(page.locator('.calls-formatted')).toHaveText('5 EUR');
    await setProbe(page, 'helperCalls', 'currency', 'USD');
    await expect(page.locator('.calls-formatted')).toHaveText('5 USD');
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('several components in one file', () => {
  test("the file's components mount one another, each with its own signals and styles", async ({ page }) => {
    const probe = await mountProbe(page, 'severalComponents');
    const green = 'rgb(0, 128, 0)';
    await expect(page.locator('.several-own')).toHaveText('1');
    await expect(page.locator('.exported-count-value')).toHaveText('3');
    await expect(page.locator('.local-pill-text')).toHaveText(['top 2', 'a 2', 'b 2']);
    await expect(page.locator('.local-pill-text').first()).toHaveCSS('color', green);
    await expect(page.locator('.several-plain')).not.toHaveCSS('color', green);

    await setProbe(page, 'severalComponents', 'items', [
      { id: 2, label: 'b' },
      { id: 3, label: 'c' },
    ]);
    await expect(page.locator('.several-rows .local-pill-text')).toHaveText(['b 2', 'c 2']);
    await setProbe(page, 'exportedCount', 'count', 4);
    await expect(page.locator('.exported-count-value')).toHaveText('4');
    await setProbe(page, 'severalComponents', 'count', 5);
    await expect(page.locator('.several-own')).toHaveText('5');
    await expect(page.locator('.exported-count-value')).toHaveText('4');
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('fragments', () => {
  test('fragments go wherever a template goes: branches, twice with a child, an empty template', async ({ page }) => {
    const probe = await mountProbe(page, 'fragments');
    await expect(page.locator('.fragments-busy')).toHaveText('busy');
    await expect(page.locator('.fragments-done')).toHaveCount(0);
    await expect(page.locator('.fragments-count')).toHaveText(['1', '1']);
    await expect(page.locator('.fragment-kid-n')).toHaveText(['7', '7']);
    await expect(page.locator('.fragments-empty')).toHaveText('none');

    await setProbe(page, 'fragments', 'loading', false);
    await expect(page.locator('.fragments-busy')).toHaveCount(0);
    await expect(page.locator('.fragments-done')).toHaveText('done');
    await setProbe(page, 'fragments', 'count', 2);
    await expect(page.locator('.fragments-count')).toHaveText(['2', '2']);
    await setProbe(page, 'fragments', 'rows', [1, 2]);
    await expect(page.locator('.fragments-row')).toHaveText(['1', '2']);
    await expect(page.locator('.fragments-empty')).toHaveCount(0);
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('fragments another module exports', () => {
  test('a static one is written out; one with bindings is mounted at the top, in a branch and in rows', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'importedFragments');
    await expect(page.locator('.exported-static')).toHaveText('static');
    await expect(page.locator('.exported-badge')).toHaveText(['calm', 'calm', 'calm']);
    await expect(page.locator('.exported-kid-n')).toHaveText(['3', '3', '3']);
    await expect(page.locator('.exported-tag')).toHaveText(['a', 'b']);

    await setProbe(page, 'importedFragments', 'tone', 'loud');
    await expect(page.locator('.exported-badge')).toHaveText(['loud', 'loud', 'loud']);
    await expect(page.locator('.imported-top .exported-badge')).toHaveAttribute('data-tone', 'loud');
    await setProbe(page, 'importedFragments', 'tags', ['c']);
    await expect(page.locator('.exported-tag')).toHaveText(['c']);

    await setProbe(page, 'importedFragments', 'open', false);
    await expect(page.locator('.exported-tags')).toHaveCount(0);
    await setProbe(page, 'importedFragments', 'open', true);
    await expect(page.locator('.exported-tag')).toHaveText(['c']);

    await setProbe(page, 'importedFragments', 'rows', [2]);
    await expect(page.locator('.imported-row .exported-badge')).toHaveCount(1);
    await setProbe(page, 'importedFragments', 'tone', 'calm');
    await expect(page.locator('.exported-badge')).toHaveText(['calm', 'calm']);
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('a keyed list reordered while a row goes', () => {
  test('the rows stay before the list anchor, so a later append goes last', async ({ page }) => {
    const probe = await mountProbe(page, 'reorderBeforeAnchor');
    const rows = page.locator('ul.reorder > li');
    await expect(rows).toHaveText(['A', 'B', 'C', 'T']);
    await setProbe(page, 'reorderBeforeAnchor', 'items', [{ id: 'C' }, { id: 'A' }]);
    await expect(rows).toHaveText(['C', 'A', 'T']);
    await setProbe(page, 'reorderBeforeAnchor', 'items', [{ id: 'C' }, { id: 'A' }, { id: 'D' }]);
    await expect(rows).toHaveText(['C', 'A', 'D', 'T']);
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('conditionals and lists in the shapes JavaScript writes with ?:, && and .map()', () => {
  test('a when() with two branches, with one and in an else-branch, and repeat() rows without a key', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'controlFlow');
    const set = (key: string, value: unknown) => setProbe(page, 'controlFlow', key, value);
    await expect(page.locator('.flow-ternary')).toHaveText('off');
    await expect(page.locator('.flow-and')).toHaveText('');
    await expect(page.locator('.flow-chain')).toHaveText('none');
    await expect(page.locator('.flow-row')).toHaveText(['0:a', '1:b']);
    await expect(page.locator('.flow-cards .card')).toHaveText(['a', 'b']);
    await expect(page.locator('.flow-text')).toHaveText('no');

    await set('open', true);
    await set('n', 1);
    await expect(page.locator('.flow-on')).toHaveText('on 1');
    await expect(page.locator('.flow-and-on')).toHaveText('shown');
    await expect(page.locator('.flow-chain')).toHaveText('some');
    await expect(page.locator('.flow-text')).toHaveText('yes');
    await set('n', 3);
    await expect(page.locator('.flow-on')).toHaveText('on 3');
    await expect(page.locator('.flow-chain')).toHaveText('many');

    // Rows without a key are keyed by index: the rows stay, and show the items now at their positions
    await set('items', ['c', 'a', 'b']);
    await expect(page.locator('.flow-row')).toHaveText(['0:c', '1:a', '2:b']);
    await expect(page.locator('.flow-cards .card')).toHaveText(['c', 'a', 'b']);
    await set('items', []);
    await expect(page.locator('.flow-row')).toHaveCount(0);

    await set('open', false);
    await expect(page.locator('.flow-ternary')).toHaveText('off');
    await expect(page.locator('.flow-and-on')).toHaveCount(0);
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe("when()'s narrowing form", () => {
  test('the branch gets the value: its bindings, handlers and child props read it, and follow it', async ({ page }) => {
    const probe = await mountProbe(page, 'narrowing');
    const set = (key: string, value: unknown) => setProbe(page, 'narrowing', key, value);
    await expect(page.locator('.narrow-none')).toHaveText('none');
    await expect(page.locator('.narrow-tag')).toHaveText(['x']);

    await set('user', { name: 'Ada', tags: ['a', 'b'] });
    await expect(page.locator('.narrow-name')).toHaveText('Ada (2)');
    await expect(page.locator('.narrow-name')).toHaveAttribute('title', 'Ada');
    await expect(page.locator('.narrow .card')).toHaveText('Ada');
    await page.locator('.narrow-greet').click();
    await expect(page.locator('.narrow-greeted')).toHaveText('Ada');

    // Another value while the branch shows: its bindings and handlers read the new one
    await set('user', { name: 'Grace', tags: [] });
    await expect(page.locator('.narrow-name')).toHaveText('Grace (0)');
    await page.locator('.narrow-greet').click();
    await expect(page.locator('.narrow-greeted')).toHaveText('Grace');

    await set('user', null);
    await expect(page.locator('.narrow-name')).toHaveCount(0);
    await expect(page.locator('.narrow-none')).toHaveText('none');

    // In rows, the condition reads the row's item
    await set('rows', [
      { id: 1, tag: null },
      { id: 2, tag: 'y' },
    ]);
    await expect(page.locator('.narrow-tag')).toHaveText(['y']);
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('a child component in a row reads the row in its props', () => {
  test("a row's new item mounts its child again; the same item keeps it", async ({ page }) => {
    const probe = await mountProbe(page, 'rowChildProps');
    await expect(page.locator('.child-props-in-row .ckid')).toHaveText(['a', 'b']);
    await expect(page.locator('.child-props-as-row .ckid')).toHaveText(['row-a', 'row-b']);

    // Row 1 gets a new object with the same key; row 2 keeps its object
    await page.evaluate(() => {
      const { rows } = (window as any).__probe.rowChildProps;
      rows([{ id: 1, label: 'c' }, rows()[1]]);
    });
    await expect(page.locator('.child-props-in-row .ckid')).toHaveText(['c', 'b']);
    await expect(page.locator('.child-props-as-row .ckid')).toHaveText(['row-c', 'row-b']);
    expect(await countingKidCounts(page)).toEqual({
      mount: { 'a': 1, 'b': 1, 'c': 1, 'row-a': 1, 'row-b': 1, 'row-c': 1 },
      destroy: { 'a': 1, 'row-a': 1 },
    });

    await setProbe(page, 'rowChildProps', 'rows', []);
    await expect(page.locator('.ckid')).toHaveCount(0);
    expect((await countingKidCounts(page)).destroy).toEqual({
      'a': 1,
      'b': 1,
      'c': 1,
      'row-a': 1,
      'row-b': 1,
      'row-c': 1,
    });
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('bindings that call a function of another module', () => {
  /** What the trackedBindings probe shows, each part as text */
  const shown = (page: Page) =>
    page.evaluate(() => {
      const text = (node: Element | null): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
      const all = (selector: string): string[] => [...document.querySelectorAll(selector)].map(text);
      const paragraph = document.querySelector('.tb-text')!;
      return {
        text: `${text(paragraph)}|${paragraph.getAttribute('title')}|${paragraph.classList.contains('tb-over')}`,
        fixed: text(document.querySelector('.tb-static')),
        when: text(document.querySelector('.tb-when')),
        else: text(document.querySelector('.tb-else')),
        list: all('.tb-list li'),
        rows: [...document.querySelectorAll('.tb-rows li')].map(
          (li) => `${li.getAttribute('title')}|${text(li.querySelector('b'))}|${text(li.querySelector('em'))}`,
        ),
        kid: all('.tb-kid'),
      };
    });
  /** Live subscribers of the two signals the imported functions read */
  const followers = (page: Page): Promise<{ unit: number; limit: number }> =>
    page.evaluate(() => {
      const live = (signal: any): number => {
        if (!Array.isArray(signal._s))
          throw new Error('signal internals changed: update followers in hardening.spec.ts');
        return signal._s.filter((callback: unknown) => callback != null).length;
      };
      const { unit, limit } = (window as any).__probe.trackedBindings;
      return { unit: live(unit), limit: live(limit) };
    });

  test('follow what the function reads, at every kind of binding', async ({ page }) => {
    const probe = await mountProbe(page, 'trackedBindings');
    expect(await shown(page)).toEqual({
      text: '1m t/m 2m|1m|false',
      fixed: '7m',
      when: '',
      else: '0m',
      list: ['1: 1m', '2: 2m'],
      rows: ['1m|0m|', '2m|1m|', '3m|2m|3m'],
      kid: ['4m'],
    });

    // A signal that only the functions read
    await setProbe(page, 'trackedBindings', 'unit', 'cm');
    expect(await shown(page)).toEqual({
      text: '1cm t/cm 2cm|1cm|false',
      fixed: '7cm',
      when: '',
      else: '0cm',
      list: ['1: 1cm', '2: 2cm'],
      rows: ['1cm|0cm|', '2cm|1cm|', '3cm|2cm|3cm'],
      kid: ['4cm'],
    });

    // The other one: a class, both forms of when(), a list's source and a when() in each row
    await setProbe(page, 'trackedBindings', 'limit', 0);
    expect(await shown(page)).toEqual({
      text: '1cm t/cm 2cm|1cm|true',
      fixed: '7cm',
      when: '1cm',
      else: 'over',
      list: [],
      rows: ['1cm|0cm|1cm', '2cm|1cm|2cm', '3cm|2cm|3cm'],
      kid: ['4cm'],
    });

    // The signal in the call's argument is followed as before
    await setProbe(page, 'trackedBindings', 'size', 5);
    expect((await shown(page)).text).toBe('5cm t/cm 10cm|5cm|true');
    expect((await shown(page)).when).toBe('5cm');

    await setProbe(page, 'trackedBindings', 'limit', 9);
    expect(await shown(page)).toEqual({
      text: '5cm t/cm 10cm|5cm|false',
      fixed: '7cm',
      when: '',
      else: '0cm',
      list: ['1: 1cm', '2: 2cm', '3: 3cm'],
      rows: ['1cm|0cm|', '2cm|1cm|', '3cm|2cm|'],
      kid: ['4cm'],
    });
    expect(probe.pageErrors).toEqual([]);
  });

  test('a row follows its item and index, and what goes stops following', async ({ page }) => {
    const probe = await mountProbe(page, 'trackedBindings');
    await setProbe(page, 'trackedBindings', 'unit', 'cm');
    await setProbe(page, 'trackedBindings', 'limit', 9);
    await setProbe(page, 'trackedBindings', 'size', 5);

    // Row 3 gets a new item under its key and moves to the front; row 2 goes
    await setProbe(page, 'trackedBindings', 'rows', [
      { id: 3, n: 30 },
      { id: 1, n: 1 },
    ]);
    const now = await shown(page);
    expect(now.list).toEqual(['3: 30cm', '1: 1cm']);
    expect(now.rows).toEqual(['30cm|0cm|30cm', '1cm|1cm|']);

    // One subscription for each binding that is there: the paragraph's four, the fixed text, the else branch,
    // two list rows, two rows with a title and an index each and one with its when() content, and the child
    expect(await followers(page)).toEqual({ unit: 14, limit: 6 });

    // A destroyed child, removed rows and a hidden branch follow nothing any more
    await setProbe(page, 'trackedBindings', 'kid', false);
    expect(await followers(page)).toEqual({ unit: 13, limit: 6 });
    await setProbe(page, 'trackedBindings', 'rows', []);
    expect(await followers(page)).toEqual({ unit: 6, limit: 4 });
    await setProbe(page, 'trackedBindings', 'limit', 0);
    // The else branch went with its text, and the when() content came with one
    expect(await followers(page)).toEqual({ unit: 6, limit: 4 });
    expect((await shown(page)).else).toBe('over');

    await setProbe(page, 'trackedBindings', 'unit', 'km');
    expect((await shown(page)).text).toBe('5km t/km 10km|5km|true');
    expect(probe.pageErrors).toEqual([]);
  });

  test('a function that throws as the component mounts is reported, and the binding follows it when it returns', async ({
    page,
  }) => {
    const parts = () =>
      page.evaluate(() => {
        const text = (selector: string): string =>
          (document.querySelector(selector)?.textContent ?? '').replace(/\s+/g, ' ').trim();
        return [text('.tt-text'), text('.tt-when'), text('.tt-list'), text('.tt-after')];
      });
    const probe = await openProbe(page, 'trackedThrows');
    // The component is mounted: what comes after the three bindings is there, and each of them is empty
    expect(await probe.mountErrors()).toEqual([]);
    expect(await parts()).toEqual(['', '', '', 'after']);
    // One report for each binding, after the mount
    await expect.poll(() => [...probe.pageErrors].sort()).toEqual(['fragile: list', 'fragile: text', 'fragile: when']);

    await setProbe(page, 'trackedThrows', 'broken', false);
    expect(await parts()).toEqual(['text', 'shown', '12', 'after']);
    await setProbe(page, 'trackedThrows', 'rows', [{ id: 3 }]);
    expect((await parts())[2]).toBe('3');
    expect(probe.pageErrors).toHaveLength(3);
  });
});

test.describe('signals and functions told apart by their types', () => {
  /** What the signalsByType probe shows, each part as text */
  const shown = (page: Page) =>
    page.evaluate(() => {
      const text = (node: Element | null): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
      const names = document.querySelector('.st-names')!;
      const members = document.querySelector('.st-members')!;
      return {
        names: `${text(names)}|${names.getAttribute('title')}`,
        members: `${text(members)}|${members.classList.contains('st-low')}`,
        form: text(document.querySelector('.st-form')),
        when: text(document.querySelector('.st-when')),
        badge: text(document.querySelector('.st-badge')),
        owner: text(document.querySelector('.st-owner')),
        rows: [...document.querySelectorAll('.st-rows li')].map(
          (li) => `${text(li)}|${li.classList.contains('st-done')}`,
        ),
      };
    });
  /** Live subscribers of the `done` signal that `window[name]` holds, or of the first item's */
  const followers = (page: Page, name?: string): Promise<number> =>
    page.evaluate((held) => {
      const done = held ? (window as any)[held] : (window as any).__probe.signalsByType.todos()[0].done;
      if (!Array.isArray(done._s)) throw new Error('signal internals changed: update followers in hardening.spec.ts');
      return done._s.filter((callback: unknown) => callback != null).length;
    }, name);

  test('an imported signal, computed and function, the members of objects, and helpers over them', async ({ page }) => {
    const probe = await mountProbe(page, 'signalsByType');
    expect(await shown(page)).toEqual({
      names: '3 false 3 left 30 6|3 left',
      members: '3 1 6 cart of 3 a,b|false',
      form: 'ada ADA',
      when: '',
      badge: '3 left 1',
      owner: 'ann',
      rows: ['a open|false', 'b done|true'],
    });

    // One write reaches the signal by its name, through the namespace, the computeds, and each function
    await setProbe(page, 'signalsByType', 'stock', 1);
    expect(await shown(page)).toEqual({
      names: '1 true 1 left 10 2|1 left',
      members: '1 1 2 cart of 1 a,b|true',
      form: 'ada ADA',
      when: 'low',
      badge: '1 left 1',
      owner: 'ann',
      rows: ['a open|false', 'b done|true'],
    });
    await setProbe(page, 'signalsByType', 'stock', 0);
    expect((await shown(page)).when).toBe('lownone');

    // A signal that an imported object holds, and one that an object of the setup holds
    await setProbe(page, 'signalsByType', 'count', 5);
    expect((await shown(page)).members).toBe('0 5 0 cart of 0 a,b|true');
    // The child's function prop followed the signal the function reads, and its signal prop its signal
    expect((await shown(page)).badge).toBe('0 left 5');
    await setProbe(page, 'signalsByType', 'name', 'bo');
    expect((await shown(page)).form).toBe('bo BO');
    // A signal held by the value a `when()` branch is given
    await setProbe(page, 'signalsByType', 'nick', 'bob');
    expect((await shown(page)).owner).toBe('bob');
    expect(probe.pageErrors).toEqual([]);
  });

  test("a signal in a row's item is followed in its row, and let go with the item", async ({ page }) => {
    const probe = await mountProbe(page, 'signalsByType');
    await page.evaluate(() => ((window as any).__firstRow = document.querySelector('.st-rows li')));
    const sameRow = () => page.evaluate(() => (window as any).__firstRow === document.querySelector('.st-rows li'));

    // The signal is written, not the list: the row's class and text follow it, in the row that is there
    expect(await followers(page)).toBe(2);
    await page.evaluate(() => (window as any).__probe.signalsByType.todos()[0].done(true));
    expect((await shown(page)).rows).toEqual(['a done|true', 'b done|true']);
    expect(await sameRow()).toBe(true);

    // Another item under the row's key: the row follows that item's signal, and the first one's no longer
    await page.evaluate(() => {
      const { todos } = (window as any).__probe.signalsByType;
      (window as any).__oldDone = todos()[0].done;
    });
    await setProbe(page, 'signalsByType', 'renew', ' c ');
    expect((await shown(page)).rows).toEqual(['c open|false', 'b done|true']);
    expect(await sameRow()).toBe(true);
    expect(await followers(page, '__oldDone')).toBe(0);
    expect(await followers(page)).toBe(2);
    await page.evaluate(() => (window as any).__probe.signalsByType.todos()[0].done(true));
    expect((await shown(page)).rows).toEqual(['c done|true', 'b done|true']);

    // A removed row follows nothing
    await page.evaluate(() => {
      const { todos } = (window as any).__probe.signalsByType;
      (window as any).__oldDone = todos()[0].done;
      todos([]);
    });
    expect(await followers(page, '__oldDone')).toBe(0);
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('a value in a row that reads neither the item nor a signal', () => {
  /** Each row of a list of the rowConstants probe, as `class|title|text|disabled buttons` */
  const rows = (page: Page, list: string) =>
    page.evaluate(
      (selector) =>
        [...document.querySelectorAll(`${selector} li`)].map((li) =>
          [
            li.className,
            li.getAttribute('title'),
            li.textContent,
            [...li.querySelectorAll('button')].filter((button) => button.disabled).length,
          ].join('|'),
        ),
      list,
    );

  test('is written in every row, and stays when the rows change', async ({ page }) => {
    const probe = await mountProbe(page, 'rowConstants');
    await expect
      .poll(() => rows(page, '.rk-mixed'))
      .toEqual(['rk-row calm|Edit|no. 1 Edit GO!a|1', 'rk-row calm|Edit|no. 2 Edit GO!b|1']);
    expect(await rows(page, '.rk-only')).toEqual(['|Edit|no. EDIT!|0', '|Edit|no. EDIT!|0']);
    expect(await rows(page, '.rk-none')).toEqual(['|Edit|no. EDIT!|0', '|Edit|no. EDIT!|0']);

    // A new item under a key, a row that moves and a row that is new
    await setProbe(page, 'rowConstants', 'items', [
      { id: 3, name: 'c' },
      { id: 2, name: 'b' },
      { id: 1, name: 'z' },
    ]);
    await expect
      .poll(() => rows(page, '.rk-mixed'))
      .toEqual([
        'rk-row calm|Edit|no. 3 Edit GO!c|1',
        'rk-row calm|Edit|no. 2 Edit GO!b|1',
        'rk-row calm|Edit|no. 1 Edit GO!z|1',
      ]);
    expect(await rows(page, '.rk-only')).toEqual(['|Edit|no. EDIT!|0', '|Edit|no. EDIT!|0', '|Edit|no. EDIT!|0']);
    expect(await rows(page, '.rk-none')).toEqual(['|Edit|no. EDIT!|0', '|Edit|no. EDIT!|0', '|Edit|no. EDIT!|0']);
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe("a row's code reads its item and index as they are now", () => {
  /** Row 1 gets a new object with the label 'c' under its key; row 2 keeps its object */
  const relabel = (page: Page) =>
    page.evaluate(() => {
      const { rows } = (window as any).__probe.rowClosures;
      rows([{ ...rows()[0], label: 'c' }, rows()[1]]);
    });
  const swap = (page: Page) =>
    page.evaluate(() => {
      const { rows } = (window as any).__probe.rowClosures;
      rows([rows()[1], rows()[0]]);
    });
  const picked = (page: Page) => page.evaluate(() => (window as any).__probe.rowClosures.picked());

  test('a binding that reads the item and another signal', async ({ page }) => {
    const probe = await mountProbe(page, 'rowClosures');
    await expect(page.locator('.rc-mixed li')).toHaveText(['a!', 'b!']);
    await relabel(page);
    await expect(page.locator('.rc-mixed li')).toHaveText(['c!', 'b!']);
    await setProbe(page, 'rowClosures', 'suffix', '?');
    await expect(page.locator('.rc-mixed li')).toHaveText(['c?', 'b?']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a text beside other text that reads the item and another signal', async ({ page }) => {
    const probe = await mountProbe(page, 'rowClosures');
    await expect(page.locator('.rc-beside li')).toHaveText(['1: a!', '2: b!']);
    await setProbe(page, 'rowClosures', 'suffix', '?');
    await expect(page.locator('.rc-beside li')).toHaveText(['1: a?', '2: b?']);
    await relabel(page);
    await expect(page.locator('.rc-beside li')).toHaveText(['1: c?', '2: b?']);
    await setProbe(page, 'rowClosures', 'suffix', '.');
    await expect(page.locator('.rc-beside li')).toHaveText(['1: c.', '2: b.']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a text beside other text that reads a signal alone, with a fallback', async ({ page }) => {
    const probe = await mountProbe(page, 'rowClosures');
    await expect(page.locator('.rc-signal li')).toHaveText(['1: !', '2: !']);
    await setProbe(page, 'rowClosures', 'suffix', '');
    await expect(page.locator('.rc-signal li')).toHaveText(['1: none', '2: none']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a listener on a row element (.self) reads the new item', async ({ page }) => {
    const probe = await mountProbe(page, 'rowClosures');
    await relabel(page);
    await page.locator('.rc-self li').first().click();
    expect(await picked(page)).toBe('self c');
    expect(probe.pageErrors).toEqual([]);
  });

  test('a delegated handler and a listener read the index after the rows move', async ({ page }) => {
    const probe = await mountProbe(page, 'rowClosures');
    await page.locator('.rc-index li').nth(1).click();
    expect(await picked(page)).toBe('index 1');
    await page.locator('.rc-self-index li').nth(1).click();
    expect(await picked(page)).toBe('self index 1');
    await swap(page);
    await expect(page.locator('.rc-index li')).toHaveText(['b', 'a']);
    await page.locator('.rc-index li').nth(1).click();
    expect(await picked(page)).toBe('index 1');
    await page.locator('.rc-index li').first().click();
    expect(await picked(page)).toBe('index 0');
    await page.locator('.rc-self-index li').first().click();
    expect(await picked(page)).toBe('self index 0');
    expect(probe.pageErrors).toEqual([]);
  });

  test("a child in a row's when() branch, and in an inner row, gets the row's new item", async ({ page }) => {
    const probe = await mountProbe(page, 'rowClosures');
    await expect(page.locator('.rc-branch-kid .ckid')).toHaveText(['branch a', 'branch b']);
    await expect(page.locator('.rc-inner-kid .ckid')).toHaveText(['a/k', 'b/k']);
    // The branch stays (on is still true) and the inner row's item is the same object
    await relabel(page);
    await expect(page.locator('.rc-branch-kid .ckid')).toHaveText(['branch c', 'branch b']);
    await expect(page.locator('.rc-inner-kid .ckid')).toHaveText(['c/k', 'b/k']);
    expect(await countingKidCounts(page)).toEqual({
      mount: { 'branch a': 1, 'branch b': 1, 'branch c': 1, 'a/k': 1, 'b/k': 1, 'c/k': 1 },
      destroy: { 'branch a': 1, 'a/k': 1 },
    });
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('event modifiers', () => {
  const log = (page: Page) => page.evaluate(() => (window as any).__probe.eventModifiers.log());
  const clear = (page: Page) => page.evaluate(() => (window as any).__probe.eventModifiers.log([]));

  test('.once runs the handler on the first event only: at component level, in a branch and in each row', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'eventModifiers');
    for (let i = 0; i < 2; i++) {
      await page.locator('.em-once').click();
      await page.locator('.em-branch-once').click();
      await page.locator('.em-rows button').first().click();
      await page.locator('.em-rows button').nth(1).click();
    }
    expect(await log(page)).toEqual(['once', 'branch once', 'row once 1', 'row once 2']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('.capture runs before the handlers of the element clicked', async ({ page }) => {
    await mountProbe(page, 'eventModifiers');
    await page.locator('.em-capture-inner').click();
    expect(await log(page)).toEqual(['outer capture', 'inner', 'outer bubble']);
  });

  test('.passive: the handler cannot prevent the default; .prevent does', async ({ page }) => {
    await mountProbe(page, 'eventModifiers');
    await page.locator('.em-passive').click();
    await page.locator('.em-prevent').click();
    expect(await log(page)).toEqual(['passive prevented false', 'prevented true']);
    // The passive link followed its href; the prevented one did not
    await expect(page).toHaveURL(/#passive$/);
  });

  test('key modifiers run on their keys only, with .once on the first of them', async ({ page }) => {
    await mountProbe(page, 'eventModifiers');
    await page.locator('.em-keys').press('a');
    await page.locator('.em-keys').press('Enter');
    await page.locator('.em-keys').press('Escape');
    await clear(page);
    await page.locator('.em-key-once').press('a');
    await page.locator('.em-key-once').press('Enter');
    await page.locator('.em-key-once').press('Enter');
    expect(await log(page)).toEqual(['enter once']);
  });
});

test.describe('events in list rows', () => {
  const log = (page: Page) => page.evaluate(() => (window as any).__probe.rowEvents.log());
  const clear = (page: Page) => page.evaluate(() => (window as any).__probe.rowEvents.log([]));

  test('a key modifier with .prevent lets every other key through', async ({ page }) => {
    const probe = await mountProbe(page, 'rowEvents');
    const input = page.locator('.re-keys input').first();
    await input.pressSequentially('ab');
    await expect(input).toHaveValue('ab');
    expect(await log(page)).toEqual([]);
    await input.press('Enter');
    expect(await log(page)).toEqual(['enter 1']);
    // The element's other key has its own handler
    await input.press('Escape');
    expect(await log(page)).toEqual(['enter 1', 'esc 1']);
    expect(probe.pageErrors).toEqual([]);
  });

  test("a key on the row's own element leaves the handler of an element inside it to its key", async ({ page }) => {
    await mountProbe(page, 'rowEvents');
    const input = page.locator('.re-root-key input').nth(1);
    await input.press('Escape');
    expect(await log(page)).toEqual(['inner esc 2']);
    await input.press('Enter');
    expect(await log(page)).toEqual(['inner esc 2', 'root enter 2']);
  });

  test('handlers of nested elements run from the inside out, then the handler of the list itself', async ({ page }) => {
    await mountProbe(page, 'rowEvents');
    await page.locator('.re-nested .re-inner').first().click();
    expect(await log(page)).toEqual(['inner 1', 'outer 1', 'root 1', 'list']);
  });

  test('a handler that returns early leaves the handlers around it to run', async ({ page }) => {
    await mountProbe(page, 'rowEvents');
    await page.locator('.re-return button').first().click();
    await page.locator('.re-return button').nth(1).click();
    expect(await log(page)).toEqual(['row 1', 'button 2', 'row 2']);
  });

  test('.stop keeps the handlers of the elements around it from running, the list’s own too', async ({ page }) => {
    await mountProbe(page, 'rowEvents');
    await page.locator('.re-nested .re-stop').nth(1).click();
    expect(await log(page)).toEqual(['stop 2']);
  });

  test('a handler inside an element whose handler has .stop runs first', async ({ page }) => {
    await mountProbe(page, 'rowEvents');
    await page.locator('.re-own-outer button').first().click();
    expect(await log(page)).toEqual(['inner plain 1', 'outer stop 1']);
  });

  test('an event that does not bubble reaches its handler', async ({ page }) => {
    await mountProbe(page, 'rowEvents');
    await page.locator('.re-no-bubble input').first().focus();
    await page.locator('.re-no-bubble input').nth(1).focus();
    expect(await log(page)).toEqual(['focus 1', 'blur 1', 'focus 2']);
    await clear(page);
    await page.locator('.re-no-bubble span').nth(1).hover();
    expect(await log(page)).toEqual(['mouseenter 2']);
  });
});

test.describe('ownership', () => {
  const state = (page: Page) =>
    page.evaluate(() => {
      const w = window as any;
      return { subscribers: w.__probe.ownership.subscribers(), counts: { ...(w.__counts?.ownership ?? {}) } };
    });

  test("a page's computed, effect and listener go with it: five visits leave nothing on the store", async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'ownership');
    await expect(page.locator('.own-count')).toHaveText('3');
    expect(await state(page)).toEqual({ subscribers: 1, counts: { 'effect 3': 1 } });

    for (let visit = 0; visit < 5; visit++) {
      await setProbe(page, 'ownership', 'open', false);
      await expect(page.locator('.own-count')).toHaveCount(0);
      await setProbe(page, 'ownership', 'open', true);
      await expect(page.locator('.own-count')).toHaveText('3');
    }
    // The page on screen holds the one subscription; the five destroyed ones ran their effect's cleanup
    expect(await state(page)).toEqual({ subscribers: 1, counts: { 'effect 3': 6, 'effect cleanup': 5 } });

    // The store changes: only the page on screen follows it
    await setProbe(page, 'ownership', 'products', [1, 2, 3, 4]);
    await expect(page.locator('.own-count')).toHaveText('4');
    expect((await state(page)).counts).toEqual({ 'effect 3': 6, 'effect cleanup': 6, 'effect 4': 1 });

    // The listener onMount added is removed with the page
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await setProbe(page, 'ownership', 'open', false);
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    expect(await state(page)).toEqual({
      subscribers: 0,
      counts: { 'effect 3': 6, 'effect cleanup': 7, 'effect 4': 1, 'resize': 1 },
    });
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('element refs', () => {
  test('onMount reaches the element through its ref, and a handler reads one', async ({ page }) => {
    const probe = await mountProbe(page, 'elementRefs');
    await expect(page.locator('.refs-input')).toBeFocused();
    await page.locator('.refs-input').fill('changed');
    await page.locator('.refs-copy').click();
    await expect(page.locator('.refs-copied')).toHaveText('changed');
    // The ref is the element itself: a canvas ref has the canvas's API
    expect(
      await page.evaluate(() => {
        const { canvas } = (window as any).__probe.elementRefs;
        return [canvas.el.tagName, typeof canvas.el.getContext, canvas.el.width];
      }),
    ).toEqual(['CANVAS', 'function', 20]);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a ref in a when() branch is its element while the branch shows, and null while it is hidden', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'elementRefs');
    const panel = () =>
      page.evaluate(() => {
        const el = (window as any).__probe.elementRefs.panel.el as HTMLElement | null;
        return el && { connected: el.isConnected, className: el.className };
      });
    expect(await panel()).toEqual({ connected: true, className: 'refs-panel' });
    await setProbe(page, 'elementRefs', 'open', false);
    await expect(page.locator('.refs-panel')).toHaveCount(0);
    expect(await panel()).toBeNull();
    await setProbe(page, 'elementRefs', 'open', true);
    await expect(page.locator('.refs-panel')).toHaveCount(1);
    expect(await panel()).toEqual({ connected: true, className: 'refs-panel' });
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('slots', () => {
  test("a template passed as a prop renders in the child, follows the parent's signals and calls its handlers", async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'slots');
    const panel = page.locator('.slot-panel').first();
    await expect(panel.locator('h3')).toHaveText('Panel');
    await expect(panel.locator('.slot-body .slot-count')).toHaveText('count 1');
    await expect(panel.locator('.slot-footer .slot-note')).toHaveText('few');
    await panel.locator('.slot-bump').click();
    await panel.locator('.slot-bump').click();
    await expect(panel.locator('.slot-count')).toHaveText('count 3');
    await expect(panel.locator('.slot-note')).toHaveText('many');
    expect(probe.pageErrors).toEqual([]);
  });

  test("a slot in the child's when() branch goes and comes back with it; a slot left out renders nothing", async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'slots');
    await page.evaluate(() => (window as any).__probe.slotPanelPanel.expanded(false));
    await expect(page.locator('.slot-note')).toHaveCount(0);
    await page.evaluate(() => (window as any).__probe.slotPanelPanel.expanded(true));
    await expect(page.locator('.slot-note')).toHaveCount(1);
    // The bare panel has no footer slot: its footer is empty
    await expect(page.locator('.slot-bare .slot-body')).toHaveText('bare');
    await expect(page.locator('.slot-bare .slot-footer')).toHaveText('');
    expect(probe.pageErrors).toEqual([]);
  });

  test("the slots' bindings go with the child", async ({ page }) => {
    const probe = await mountProbe(page, 'slots');
    const subscribers = () => page.evaluate(() => (window as any).__probe.slots.subscribers());
    const shown = await subscribers();
    await setProbe(page, 'slots', 'shown', false);
    await expect(page.locator('.slot-count')).toHaveCount(0);
    // The body's and the footer's bindings on count are released
    expect(await subscribers()).toBe(shown - 2);
    await setProbe(page, 'slots', 'shown', true);
    await expect(page.locator('.slot-count')).toHaveText('count 1');
    expect(await subscribers()).toBe(shown);
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('bind: and class:', () => {
  test('a field shows its signal, and what is typed, ticked or chosen writes it', async ({ page }) => {
    const probe = await mountProbe(page, 'bindAndClass');
    await expect(page.locator('.bc-name')).toHaveValue('ada');
    await expect(page.locator('.bc-size')).toHaveValue('m');
    await page.locator('.bc-name').fill('grace');
    await page.locator('.bc-agree').check();
    await page.locator('.bc-size').selectOption('l');
    await expect(page.locator('.bc-out')).toHaveText('grace agreed l');
    // The signals written from code show in the fields
    await setProbe(page, 'bindAndClass', 'name', 'lin');
    await setProbe(page, 'bindAndClass', 'agree', false);
    await setProbe(page, 'bindAndClass', 'size', 's');
    await expect(page.locator('.bc-name')).toHaveValue('lin');
    await expect(page.locator('.bc-agree')).not.toBeChecked();
    await expect(page.locator('.bc-size')).toHaveValue('s');
    expect(probe.pageErrors).toEqual([]);
  });

  test('a handler beside a binding runs after the binding has written its signal', async ({ page }) => {
    const probe = await mountProbe(page, 'bindAndClass');
    // The handler is written before the binding in the tag, and after it on the checkbox
    await page.locator('.bc-name').fill('grace');
    await expect(page.locator('.bc-seen')).toHaveText('typed grace');
    await page.locator('.bc-agree').check();
    await expect(page.locator('.bc-seen')).toHaveText('ticked true');
    await expect(page.locator('.bc-out')).toHaveText('grace agreed m');
    expect(probe.pageErrors).toEqual([]);
  });

  test("a row's field shows the row's signal and writes it, and a handler beside it reads what was typed", async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'bindAndClass');
    const fields = page.locator('.bc-row');
    await expect(fields.nth(0)).toHaveValue('one');
    await expect(fields.nth(1)).toHaveValue('two');
    await fields.nth(1).fill('deux');
    await expect(page.locator('.bc-row-out').nth(1)).toHaveText('deux');
    await expect(page.locator('.bc-row-out').nth(0)).toHaveText('one');
    await expect(page.locator('.bc-seen')).toHaveText('row deux');
    expect(probe.pageErrors).toEqual([]);
  });

  test('class:name toggles one class, next to the static ones', async ({ page }) => {
    await mountProbe(page, 'bindAndClass');
    const field = page.locator('.bc-name');
    await expect(field).toHaveClass('bc-name field');
    await field.fill('');
    await expect(field).toHaveClass('bc-name field empty');
    await field.fill('margaret');
    await expect(field).toHaveClass('bc-name field long');
  });
});

test.describe('linked()', () => {
  test('a bound field starts from the source, keeps what is typed, and goes back when the source changes', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'linkedField');
    const field = page.locator('.lf-name');
    await expect(field).toHaveValue('ada');
    await field.fill('ada l');
    // What is typed is in the linked signal, and the source is as it was
    await expect(page.locator('.lf-out')).toHaveText('ada / ada l');
    // Another user is loaded: the field is that user's name
    await setProbe(page, 'linkedField', 'user', { id: 2, name: 'grace' });
    await expect(field).toHaveValue('grace');
    await expect(page.locator('.lf-out')).toHaveText('grace / grace');
    // The same user loaded again, after saving: what was typed gives way though the name is the one it was
    await field.fill('g');
    await expect(page.locator('.lf-out')).toHaveText('grace / g');
    await setProbe(page, 'linkedField', 'user', { id: 2, name: 'grace' });
    await expect(field).toHaveValue('grace');
    // Written from code, it shows in the field
    await setProbe(page, 'linkedForm', 'name', 'hopper');
    await expect(field).toHaveValue('hopper');
    await expect(page.locator('.lf-out')).toHaveText('grace / hopper');
    expect(probe.pageErrors).toEqual([]);
  });

  test('one that starts from a prop goes back when a signal the prop reads changes', async ({ page }) => {
    const probe = await mountProbe(page, 'linkedField');
    const direct = page.locator('.lf-direct .lf-nick');
    const throughComputed = page.locator('.lf-computed .lf-nick');
    await expect(direct).toHaveValue('ad');
    await expect(throughComputed).toHaveValue('ad');
    await direct.fill('addie');
    await throughComputed.fill('addie');
    await expect(page.locator('.lf-direct .lf-nick-out')).toHaveText('addie');
    // Another user with the same first letters. The prop written over `user` reads a signal that changed, and its
    // field starts again; the prop written over a computed reads one that did not, and its field keeps what was typed
    await setProbe(page, 'linkedField', 'user', { id: 3, name: 'adele' });
    await expect(page.locator('.lf-name')).toHaveValue('adele');
    await expect(direct).toHaveValue('ad');
    await expect(throughComputed).toHaveValue('addie');
    await direct.fill('x');
    await setProbe(page, 'linkedField', 'user', { id: 2, name: 'grace' });
    await expect(direct).toHaveValue('gr');
    await expect(throughComputed).toHaveValue('gr');
    await expect(page.locator('.lf-computed .lf-nick-out')).toHaveText('gr');
    expect(probe.pageErrors).toEqual([]);
  });
  test('it stops following its source when its component is destroyed', async ({ page }) => {
    const probe = await mountProbe(page, 'linkedField');
    const subscribers = () => page.evaluate(() => (window as any).__probe.linkedField.subscribers());
    // The linked signal, the text that shows the user's name, the computed, and the linked signal of the child
    // whose prop reads the user
    expect(await subscribers()).toBe(4);
    await setProbe(page, 'linkedField', 'open', false);
    await expect(page.locator('.lf-name')).toHaveCount(0);
    expect(await subscribers()).toBe(0);
    await setProbe(page, 'linkedField', 'open', true);
    await expect(page.locator('.lf-name')).toHaveValue('ada');
    expect(await subscribers()).toBe(4);
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('row attributes that read a signal of the component', () => {
  test('a boolean attribute and a property are written as properties; a class keeps the next attribute', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'rowSignalAttributes');
    // disabled=${off()} with off() false: enabled (the row template once kept a bare disabled=)
    await expect(page.locator('.rsa-box')).toHaveCount(2);
    for (const box of await page.locator('.rsa-box').all()) await expect(box).toBeEnabled();
    await setProbe(page, 'rowSignalAttributes', 'off', true);
    for (const box of await page.locator('.rsa-box').all()) await expect(box).toBeDisabled();
    await setProbe(page, 'rowSignalAttributes', 'off', false);
    for (const box of await page.locator('.rsa-box').all()) await expect(box).toBeEnabled();
    // class=${tone()} before type="checkbox": the input is a checkbox with the class
    await expect(page.locator('input.calm[type="checkbox"]')).toHaveCount(2);
    await setProbe(page, 'rowSignalAttributes', 'tone', 'loud');
    await expect(page.locator('input.loud[type="checkbox"]')).toHaveCount(2);
    // value=${note()}: the field's value, written again when the signal changes
    for (const note of await page.locator('.rsa-note').all()) await expect(note).toHaveValue('n');
    await setProbe(page, 'rowSignalAttributes', 'note', 'm');
    for (const note of await page.locator('.rsa-note').all()) await expect(note).toHaveValue('m');
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('props that read a signal stay live', () => {
  /** What one LiveLabel shows: its text, helper, computed, title, class, branch and list rows */
  const label = (page: Page, id: string) =>
    page.evaluate((key) => {
      const root = document.querySelector(`.lp[data-id="${key}"]`);
      if (!root) return null;
      const text = (selector: string): string =>
        (root.querySelector(selector)?.textContent ?? '').replace(/\s+/g, ' ').trim();
      return [
        text('.lp-text'),
        text('.lp-loud'),
        text('.lp-length'),
        root.getAttribute('title'),
        root.classList.contains('lp-on') ? 'on' : 'off',
        text('.lp-when'),
        [...root.querySelectorAll('.lp-items li')].map((li) => li.textContent).join(','),
      ].join('|');
    }, id);
  const mounts = (page: Page): Promise<Record<string, number>> =>
    page.evaluate(() => ({ ...((window as any).__counts?.livePropsMount ?? {}) }));
  const subscribers = (page: Page): Promise<number> =>
    page.evaluate(() => (window as any).__probe.liveProps.subscribers());

  test('a child follows the signals its props read: a signal of the parent, of a store, and a function', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'liveProps');
    expect(await label(page, 'local')).toBe('small|SMALL|5|small|off||a:small');
    expect(await label(page, 'store')).toBe('3 in stock|3 IN STOCK|10|3 in stock|off||a:3 in stock,b:3 in stock');
    expect(await label(page, 'tracked')).toBe('3 left|3 LEFT|6|3 left|off||');
    await expect(page.locator('.lp-card h4')).toHaveText('card 1');
    await expect(page.locator('.lp-slot')).toHaveText('1');

    await setProbe(page, 'liveProps', 'count', 7);
    expect(await label(page, 'local')).toBe('big|BIG|3|big|on|on|a:big');
    await expect(page.locator('.lp-card h4')).toHaveText('card 7');
    await expect(page.locator('.lp-slot')).toHaveText('7');
    await setProbe(page, 'liveProps', 'names', ['a', 'b']);
    expect(await label(page, 'local')).toBe('big|BIG|3|big|on|on|a:big,b:big');
    await setProbe(page, 'liveProps', 'count', 1);
    expect(await label(page, 'local')).toBe('small|SMALL|5|small|off||a:small,b:small');

    await setProbe(page, 'liveProps', 'stock', 1);
    expect(await label(page, 'store')).toBe('1 in stock|1 IN STOCK|10|1 in stock|on|on|a:1 in stock,b:1 in stock');
    expect(await label(page, 'tracked')).toBe('1 left|1 LEFT|6|1 left|off||');
    await setProbe(page, 'liveProps', 'stock', 3);

    // Every child was updated where it stands: none was mounted again
    expect(await mounts(page)).toMatchObject({ local: 1, store: 1, tracked: 1, wrap: 1 });
    expect(probe.pageErrors).toEqual([]);
  });

  test('a child that hands its props on, and a child in a branch, which lets go of what it followed', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'liveProps');
    expect(await label(page, 'wrap')).toBe('n1!|N1!|3|n1!|off||a:n1!');
    await setProbe(page, 'liveProps', 'count', 3);
    await setProbe(page, 'liveProps', 'names', ['x', 'y']);
    expect(await label(page, 'wrap')).toBe('n3!|N3!|3|n3!|on|on|x:n3!,y:n3!');

    const before = await subscribers(page);
    expect(await label(page, 'branch')).toBeNull();
    await setProbe(page, 'liveProps', 'shown', true);
    expect(await label(page, 'branch')).toBe('b3|B3|2|b3|on|on|x:b3,y:b3');
    expect(await subscribers(page)).toBeGreaterThan(before);
    await setProbe(page, 'liveProps', 'count', 4);
    expect(await label(page, 'branch')).toBe('b4|B4|2|b4|on|on|x:b4,y:b4');
    await setProbe(page, 'liveProps', 'shown', false);
    expect(await label(page, 'branch')).toBeNull();
    expect(await subscribers(page)).toBe(before);
    expect(await mounts(page)).toMatchObject({ wrap: 1, branch: 1 });
    expect(probe.pageErrors).toEqual([]);
  });

  test("a child in a list row: a prop that reads a signal is live, and one that reads the row's item mounts it again", async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'liveProps');
    expect(await label(page, 'row-one')).toBe('0 open 1|0 OPEN 1|8|0 open 1|off||');
    expect(await label(page, 'row-two')).toBe('1 done 1|1 DONE 1|8|1 done 1|off||');
    expect(await label(page, 'direct-1')).toBe('one1|ONE1|4|one1|off||');
    expect(await label(page, 'direct-2')).toBe('two1|TWO1|4|two1|on|on|');

    // A signal the row's item holds, and one of the component
    await page.evaluate(() => (window as any).__probe.liveProps.todos()[0].done(true));
    await setProbe(page, 'liveProps', 'count', 3);
    expect(await label(page, 'row-one')).toBe('0 done 3|0 DONE 3|8|0 done 3|on|on|');
    expect(await label(page, 'direct-1')).toBe('one3|ONE3|4|one3|on|on|');
    expect(await mounts(page)).toMatchObject({ 'row-one': 1, 'row-two': 1, 'direct-1': 1, 'direct-2': 1 });

    // The rows change places: the index each row's prop reads is the row's new one
    await page.evaluate(() => {
      const { todos } = (window as any).__probe.liveProps;
      todos([...todos()].reverse());
    });
    expect(await label(page, 'row-one')).toBe('1 done 3|1 DONE 3|8|1 done 3|on|on|');
    expect(await label(page, 'row-two')).toBe('0 done 3|0 DONE 3|8|0 done 3|on|on|');
    expect(await mounts(page)).toMatchObject({ 'row-one': 1, 'row-two': 1 });

    // Another item under the first key. The row child's `id` is a value that reads the item: it comes out
    // different, so that child is mounted again. The child that is the row itself has no such prop: its
    // props follow the new item where it stands.
    await setProbe(page, 'liveProps', 'renew', 'uno');
    expect(await label(page, 'row-one')).toBeNull();
    expect(await label(page, 'row-uno')).toBe('1 open 3|1 OPEN 3|8|1 open 3|on|on|');
    expect(await label(page, 'direct-1')).toBe('uno3|UNO3|4|uno3|off||');
    expect(await mounts(page)).toMatchObject({ 'row-uno': 1, 'direct-1': 1 });

    // Rows that go let go of the signals their props followed
    const before = await subscribers(page);
    await setProbe(page, 'liveProps', 'todos', []);
    expect(await subscribers(page)).toBeLessThan(before);
    expect(probe.pageErrors).toEqual([]);
  });

  test('props that are spread are given again as the value changes, and the child mounts again', async ({ page }) => {
    const probe = await mountProbe(page, 'liveProps');
    expect(await label(page, 'spread')).toBe('first|FIRST|5|first|off||');
    await setProbe(page, 'liveProps', 'options', { id: 'spread', label: 'second', on: true, items: ['s'] });
    expect(await label(page, 'spread')).toBe('second|SECOND|6|second|on|on|s:second');
    expect(await mounts(page)).toMatchObject({ spread: 2 });
    // The same values in another object: the child stays
    await page.evaluate(() => {
      const { options } = (window as any).__probe.liveProps;
      options({ ...options() });
    });
    expect(await mounts(page)).toMatchObject({ spread: 2 });
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('a computed that fails', () => {
  test('as it computes again for a binding: the last value stays, and the error is reported', async ({ page }) => {
    const probe = await mountProbe(page, 'computedThrows');
    await expect(page.locator('.ct-half')).toHaveText('0.5');

    await setProbe(page, 'computedThrows', 'count', -1);
    await expect.poll(() => probe.pageErrors).toEqual(['negative: -1']);
    await expect(page.locator('.ct-half')).toHaveText('0.5');

    // It gives a value again, and nothing more is reported
    await setProbe(page, 'computedThrows', 'count', 4);
    await expect(page.locator('.ct-half')).toHaveText('2');
    expect(probe.pageErrors).toEqual(['negative: -1']);
  });
});

test.describe('a computed that changed while nothing read it', () => {
  test('tells the branch that then shows it of a change back to its first value', async ({ page }) => {
    const probe = await mountProbe(page, 'computedShownLate');
    await page.click('.csl-start');
    await expect(page.locator('.csl-text')).toHaveText('busy');
    await expect(page.locator('.csl-when')).toHaveText('waiting');

    await page.click('.csl-done');
    await expect(page.locator('.csl-text')).toHaveText('idle');
    await expect(page.locator('.csl-when')).toHaveText('ready');
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('a signal written while a computed works out its value', () => {
  const development = (): boolean => !test.info().project.name.includes('-prod-');
  /** The error a development build gives a write made while a computed's function runs */
  const written = (derivation: string, component: string): string =>
    `[thane] A signal is written while the computed \`${derivation}\` of the component \`${component}\` works out ` +
    'its value. A computed only reads signals: make what is written a computed of its own, or write it in the handler or action that makes the change.';

  test('as the component mounts: a development build does not mount it, a production build has no check', async ({
    page,
  }) => {
    const probe = await openProbe(page, 'writeInComputed');
    if (development()) {
      expect(await probe.mountErrors()).toEqual([
        `Error: ${written('() => record(count()) * 2', 'hardening-write-in-computed')}`,
      ]);
      // Nothing was written
      await expect(page.locator('.wc-last')).toHaveText('0');
      return;
    }
    expect(await probe.mountErrors()).toEqual([]);
    await expect(page.locator('.wc-double')).toHaveText('2');
    await expect(page.locator('.wc-last')).toHaveText('1');
    expect(probe.pageErrors).toEqual([]);
  });

  test('after the mount: a development build reports it and keeps the value, a production build has no check', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'writeInComputedLater');
    await expect(page.locator('.wc-double')).toHaveText('2');
    await expect(page.locator('.wc-last')).toHaveText('0');

    await setProbe(page, 'writeInComputedLater', 'count', 2);
    if (development()) {
      await expect
        .poll(() => probe.pageErrors)
        .toEqual([written('() => (count() > 1 ? record(count()) : count()) * 2', 'hardening-write-in-computed-later')]);
      await expect(page.locator('.wc-double')).toHaveText('2');
      await expect(page.locator('.wc-last')).toHaveText('0');
      // The computed gives a value again once its function no longer writes
      await setProbe(page, 'writeInComputedLater', 'count', 0);
      await expect(page.locator('.wc-double')).toHaveText('0');
      expect(probe.pageErrors).toHaveLength(1);
      return;
    }
    await expect(page.locator('.wc-double')).toHaveText('4');
    await expect(page.locator('.wc-last')).toHaveText('2');
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe("a signal's literal first value", () => {
  /** An element as the page holds it: its text, every attribute it has, and how many elements are in it */
  const held = (page: Page, name: string) =>
    page.locator(`.fv-${name}`).evaluate((el) => ({
      text: el.textContent,
      attributes: Object.fromEntries(
        el.getAttributeNames().map((attribute) => [attribute, el.getAttribute(attribute)]),
      ),
      elements: el.children.length,
    }));

  test('markup characters, quotes and whitespace in a value show as the value, and update', async ({ page }) => {
    const probe = await mountProbe(page, 'firstValues');
    const shows = async (name: string, text: string, attributes: Record<string, string>) =>
      expect(await held(page, name)).toEqual({ text, attributes: { class: `fv-${name}`, ...attributes }, elements: 0 });

    await shows('tag', '<b>x</b> & more', { title: '<b>x</b> & more' });
    await shows('said', 'say "hi" now it\'s', { 'title': 'say "hi" now', 'data-a': 'say "hi" now', 'data-b': "it's" });
    await shows('wide', 'a  b', { title: 'a  b' });
    await shows('lines', 'one\ntwo', {});
    await shows('pad', '[ x ]', { title: ' x ' });
    await shows('ent', '&lt; &amp;', { title: '&lt; &amp;' });
    await shows('tick', '`${1}` C:\\dir', { title: '`${1}` C:\\dir' });
    await shows('count', '0', { 'data-n': '0' });

    await page.locator('.fv-change').click();
    await shows('tag', '<i>y</i>', { title: '<i>y</i>' });
    await shows('said', '" \'', { 'title': '"', 'data-a': '"', 'data-b': "'" });
    await shows('wide', 'c   d', { title: 'c   d' });
    await shows('lines', '1\n2', {});
    await shows('pad', '[  ]', { title: '  ' });
    await shows('ent', '&gt;', { title: '&gt;' });
    await shows('tick', '`', { title: '`' });
    await shows('count', '1', { 'data-n': '1' });
    expect(probe.pageErrors).toEqual([]);
  });

  test('a signal written before the bindings start, or as they do, shows what was written', async ({ page }) => {
    const probe = await mountProbe(page, 'heldFirstValues');
    // Nothing wrote it: the page shows what the template holds
    await expect(page.locator('.hf-held')).toHaveText('first');
    await expect(page.locator('.hf-held')).toHaveAttribute('title', 'first');
    // Written by the setup, by an effect, and by a function the setup calls
    await expect(page.locator('.hf-early')).toHaveText('setup');
    await expect(page.locator('.hf-early')).toHaveAttribute('title', 'setup');
    await expect(page.locator('.hf-effect')).toHaveText('effect after setup');
    await expect(page.locator('.hf-call')).toHaveText('call');
    // Written by onMount, and by a child's setup as the child mounts
    await expect(page.locator('.hf-mount')).toHaveText('mount');
    await expect(page.locator('.hf-mount')).toHaveAttribute('title', 'mount');
    await expect(page.locator('.hf-child')).toHaveText('child');

    await page.locator('.hf-change').click();
    await page.locator('.hf-write').click();
    await expect(page.locator('.hf-held')).toHaveText('next');
    await expect(page.locator('.hf-held')).toHaveAttribute('title', 'next');
    await expect(page.locator('.hf-mount')).toHaveText('click');
    await expect(page.locator('.hf-mount')).toHaveAttribute('title', 'click');
    await expect(page.locator('.hf-call')).toHaveText('click');
    expect(probe.pageErrors).toEqual([]);
  });

  test('a select shows its value among options that a list makes, then or later; a radio group is one signal', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'selectOptions');
    const set = (name: string, value: unknown) =>
      page.evaluate(([n, v]) => (window as any).__probe.selectOptions[n as string](v), [name, value] as const);
    const values = (selector: string) =>
      page.locator(selector).evaluateAll((all) => all.map((select) => (select as HTMLSelectElement).value));
    const options = (ids: string) => [...ids].map((id) => ({ id, name: id.toUpperCase() }));

    // The options that are there are chosen from; without options a select shows nothing
    expect(await values('.so')).toEqual(['b', '', '', 'b']);
    expect(await values('.so-row')).toEqual(['b', 'c']);
    await set('late', options('abc'));
    expect(await values('.so')).toEqual(['b', 'b', 'b', 'b']);

    // The chosen option goes, and comes back; the signal is what it was
    await set('now', options('ax'));
    expect(await values('.so')).toEqual(['', 'b', 'b', '']);
    await set('now', options('xcba'));
    expect(await values('.so')).toEqual(['b', 'b', 'b', 'b']);
    expect(await values('.so-row')).toEqual(['b', 'c']);

    // What the user picks stays chosen as the options change
    await page.locator('.so').nth(1).selectOption('c');
    await set('now', options('cb'));
    await set('late', options('zc'));
    expect(await values('.so')).toEqual(['c', 'c', 'c', 'c']);
    await set('rows', [{ id: 1, pick: 'c' }]);
    expect(await values('.so-row')).toEqual(['c']);
    await set('show', false);
    await set('show', true);
    expect(await values('.so')).toEqual(['c', 'c', 'c', 'c']);

    const size = page.locator('.so-size');
    await size.nth(1).check();
    expect(await page.evaluate(() => (window as any).__probe.selectOptions.size())).toBe('l');
    await expect(size.nth(0)).not.toBeChecked();
    await set('size', 's');
    await expect(size.nth(0)).toBeChecked();
    await expect(size.nth(1)).not.toBeChecked();
    expect(probe.pageErrors).toEqual([]);
  });

  test('a binding that gives null or undefined leaves its attribute out, and writes it again for a value', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'attributeLeftOut');
    const set = (name: string, value: unknown) =>
      page.evaluate(([n, v]) => (window as any).__probe.attributeLeftOut[n as string](v), [name, value] as const);
    const attr = (selector: string, name: string) => page.locator(selector).getAttribute(name);
    const rows = page.getByTestId('alo-row');

    // At mount: no attribute, not an empty one and not the word
    expect(await attr('.alo-signal', 'title')).toBeNull();
    expect(await attr('.alo-expr', 'title')).toBeNull();
    expect(await attr('.alo-first', 'data-first')).toBeNull();
    expect(await attr('.alo-cond', 'aria-current')).toBeNull();
    // false is a value some attributes take: it is written as the word
    expect(await attr('.alo-pressed', 'aria-pressed')).toBe('false');
    await expect(rows).toHaveCount(3);
    expect(await rows.nth(0).getAttribute('title')).toBe('one');
    expect(await rows.nth(1).getAttribute('title')).toBeNull();
    expect(await rows.nth(0).getAttribute('aria-current')).toBeNull();
    expect(await rows.nth(1).getAttribute('aria-current')).toBe('true');
    expect(await rows.nth(2).getAttribute('aria-current')).toBeNull();

    // A value writes the attribute
    await set('note', 'hello');
    await set('first', 'now');
    await set('on', true);
    await set('pressed', true);
    await expect(page.locator('.alo-signal')).toHaveAttribute('title', 'hello');
    await expect(page.locator('.alo-expr')).toHaveAttribute('title', 'hello');
    await expect(page.locator('.alo-first')).toHaveAttribute('data-first', 'now');
    await expect(page.locator('.alo-cond')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('.alo-pressed')).toHaveAttribute('aria-pressed', 'true');

    // And null or undefined takes it away again
    await set('note', null);
    await set('first', undefined);
    await set('on', false);
    await expect(page.locator('.alo-cond')).not.toHaveAttribute('aria-current');
    expect(await attr('.alo-signal', 'title')).toBeNull();
    expect(await attr('.alo-expr', 'title')).toBeNull();
    expect(await attr('.alo-first', 'data-first')).toBeNull();
    // The empty text is a value: the attribute is there, and empty
    await set('note', '');
    await expect(page.locator('.alo-signal')).toHaveAttribute('title', '');

    // class and value are properties that hold text: null and undefined are no class and an empty field
    const look = page.getByTestId('alo-look');
    const lookExpr = page.getByTestId('alo-look-expr');
    const field = page.locator('.alo-field');
    expect(await look.evaluate((el) => el.className)).toBe('');
    expect(await lookExpr.evaluate((el) => el.className)).toBe('');
    await expect(field).toHaveValue('');
    expect(await rows.nth(0).evaluate((el) => el.className)).toBe('first');
    expect(await rows.nth(1).evaluate((el) => el.className)).toBe('');
    await set('look', 'bright');
    await set('field', 'typed');
    await set('on', true);
    await expect(look).toHaveClass('bright');
    await expect(lookExpr).toHaveClass('bright');
    await expect(field).toHaveValue('typed');
    await set('look', undefined);
    await set('field', null);
    await expect(field).toHaveValue('');
    expect(await look.evaluate((el) => el.className)).toBe('');
    expect(await lookExpr.evaluate((el) => el.className)).toBe('');
    await set('field', 'again');
    await expect(field).toHaveValue('again');
    await set('field', undefined);
    await expect(field).toHaveValue('');
    await set('on', false);

    // In rows: the selection moves, and an item's value comes and goes
    await set('selected', 3);
    await expect(rows.nth(2)).toHaveAttribute('aria-current', 'true');
    expect(await rows.nth(1).getAttribute('aria-current')).toBeNull();
    await page.evaluate(() => {
      const { rows } = (window as any).__probe.attributeLeftOut;
      rows(
        rows().map((row: { id: number; note: string | null }) =>
          row.id === 1 ? { id: 1, note: null } : row.id === 2 ? { ...row, note: 'two', look: 'second' } : row,
        ),
      );
    });
    await expect(rows.nth(1)).toHaveAttribute('title', 'two');
    expect(await rows.nth(0).getAttribute('title')).toBeNull();
    expect(await rows.nth(2).getAttribute('title')).toBe('three');
    await expect(rows.nth(1)).toHaveClass('second');
    expect(await rows.nth(0).evaluate((el) => el.className)).toBe('');
    expect(probe.pageErrors).toEqual([]);
  });

  test('a when() as a branch of a when(): a chain, a branch that reads its value, loading on every run, and what loaded kept', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'whenChain');
    const call = (name: string, ...args: unknown[]) =>
      page.evaluate(([n, a]) => (window as any).__probe.whenChain[n as string](...(a as unknown[])), [
        name,
        args,
      ] as const);
    const html = (selector: string) => page.locator(selector).evaluate((el) => el.innerHTML.replace(/<!--.*?-->/g, ''));

    // One branch of the chain is on the page at a time
    expect(await html('.wc-chain')).toBe('<b>A</b>');
    await call('step', 'b');
    await expect(page.locator('.wc-chain')).toHaveText('B');
    expect(await html('.wc-chain')).toBe('<i>B</i>');
    expect(await html('.wc-then')).toBe('<i>nobody</i>');
    await call('user', { name: 'Ada' });
    await expect(page.locator('.wc-then')).toHaveText('Ada');
    expect(await html('.wc-then')).toBe('<b>Ada</b>');
    // A when() as the body of a branch function reads the value the function is given
    expect(await html('.wc-body')).toBe('<i>Ada!</i>');
    await call('user', { name: 'Grace' });
    await expect(page.locator('.wc-body')).toHaveText('Grace');
    expect(await html('.wc-body')).toBe('<b>Grace</b>');
    await call('user', null);
    await expect(page.locator('.wc-body')).toHaveText('nobody');
    await call('user', { name: 'Ada' });
    await expect(page.locator('.wc-body')).toHaveText('Ada!');
    await call('step', 'c');
    await expect(page.locator('.wc-chain')).toHaveText('C');
    expect(await html('.wc-chain')).toBe('<u>C</u>');
    expect(await html('.wc-then')).toBe('<u>off</u>');
    await call('step', 'a');
    await expect(page.locator('.wc-then')).toHaveText('Ada');
    expect(await html('.wc-chain')).toBe('<b>A</b>');

    // The async computed: loading on every run, then the value or the failure
    await expect(page.locator('.wc-async')).toHaveText('loading 1');
    expect(await html('.wc-kept')).toBe('<i>first</i>');
    await call('settle', 'one');
    await expect(page.locator('.wc-async')).toHaveText('one 1');
    expect(await html('.wc-async')).toBe('<b>one 1</b>');
    expect(await html('.wc-kept')).toBe('<b>one 1</b>');
    await call('id', 2);
    await expect(page.locator('.wc-async')).toHaveText('loading 2');
    expect(await html('.wc-async')).toBe('<i>loading 2</i>');
    await call('fail', 'boom');
    await expect(page.locator('.wc-async')).toHaveText('boom');
    expect(await html('.wc-async')).toBe('<u>boom</u>');
    // As a condition on its value, what loaded stays through the reload that failed, and the failure shows beside it
    expect(await html('.wc-kept')).toBe('<b>one 1</b>');
    expect(await html('.wc-note')).toBe('<u>not refreshed: boom</u>');
    await call('reload');
    await expect(page.locator('.wc-async')).toHaveText('loading 2');
    expect(await html('.wc-kept')).toBe('<b>one 1</b>');
    expect(await html('.wc-note')).toBe('');
    await call('settle', 'two');
    await expect(page.locator('.wc-async')).toHaveText('two 2');
    expect(await html('.wc-async')).toBe('<b>two 2</b>');
    expect(await html('.wc-kept')).toBe('<b>two 2</b>');
    // Reading the same thing again and failing. Loading on every run had nothing of it on screen through the
    // run, and shows the failure; the condition on the value keeps what loaded
    await call('reload');
    await expect(page.locator('.wc-async')).toHaveText('loading 2');
    await call('fail', 'again');
    await expect(page.locator('.wc-note')).toHaveText('not refreshed: again');
    expect(await html('.wc-async')).toBe('<u>again</u>');
    expect(await html('.wc-kept')).toBe('<b>two 2</b>');
    expect(probe.pageErrors).toEqual([]);
  });
});

/** An element's markup as the DOM holds it, comments left out */
const markup = (page: Page, selector: string): Promise<string> =>
  page.locator(selector).evaluate((el) => el.innerHTML.replace(/<!--[\s\S]*?-->/g, ''));

test.describe('compiled markup', () => {
  test('rows, branches, fragments and slots in an svg or in MathML are elements of it', async ({ page }) => {
    const probe = await mountProbe(page, 'foreignContent');
    /** The elements of HTML in the svgs and the math, by selector and name */
    const html = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('svg *, math *')]
          .filter((el) => el.namespaceURI === 'http://www.w3.org/1999/xhtml')
          .map((el) => `${el.parentElement!.localName} > ${el.localName}`),
      );
    const shown = async () => ({
      rows: await markup(page, '.fc-rows'),
      branch: await markup(page, '.fc-branch'),
      text: await markup(page, '.fc-text'),
      fragments: await markup(page, '.fc-fragments'),
      slot: await markup(page, '.fc-slot'),
      html: await markup(page, '.fc-html foreignObject'),
      math: await markup(page, '.fc-math'),
    });
    const first = {
      rows: '<g id="a"><rect width="1"></rect></g><g id="b"><rect width="1"></rect></g>',
      branch: '<line x1="1"></line><path d="M0"></path>',
      text: '<text>size <tspan>1</tspan></text>',
      fragments: '<circle r="1"></circle><path d="M2" fill="red"></path>',
      slot: '<path d="M1" stroke-width="1"></path>',
      html: '<p class="s1">1</p>',
      math: '<mi>a</mi><mi>b</mi><mn>1</mn>',
    };
    expect(await shown()).toEqual(first);
    expect(await html()).toEqual(['foreignObject > p']);

    await setProbe(page, 'foreignContent', 'open', false);
    await setProbe(page, 'foreignContent', 'size', 2);
    expect(await shown()).toEqual({
      ...first,
      rows: '<g id="a"></g><g id="b"></g>',
      branch: '<ellipse rx="2"></ellipse>',
      text: '<text></text>',
      fragments: '<circle r="2"></circle><path d="M2" fill="red"></path>',
      slot: '<path d="M1" stroke-width="2"></path>',
      html: '',
      math: '<mi>a</mi><mi>b</mi>',
    });
    await setProbe(page, 'foreignContent', 'open', true);
    expect(await markup(page, '.fc-branch')).toBe('<line x1="2"></line><path d="M0"></path>');
    expect(await markup(page, '.fc-rows')).toBe(
      '<g id="a"><rect width="2"></rect></g><g id="b"><rect width="2"></rect></g>',
    );
    await setProbe(page, 'foreignContent', 'items', []);
    expect(await markup(page, '.fc-rows')).toBe('<text>none</text>');
    await setProbe(page, 'foreignContent', 'items', ['c']);
    expect(await markup(page, '.fc-rows')).toBe('<g id="c"><rect width="2"></rect></g>');
    expect(await html()).toEqual(['foreignObject > p']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('comments, quotes, parentheses, constants, helpers and getters in the code of a template', async ({ page }) => {
    const probe = await mountProbe(page, 'templateCode');
    await expect(page.locator('.tc-comment')).toHaveText('1 items');
    await expect(page.locator('.tc-regex')).toHaveText('fixed ab');
    expect(await markup(page, '.tc-parens')).toBe('<i>1</i><u>x</u>');
    expect(await markup(page, '.tc-row')).toBe('<li title="2"><a title="fixed">Ann 2 x</a></li>');
    await expect(page.locator('.tc-getters')).toHaveText('5 2 11');
    expect(await markup(page, '.tc-names')).toBe('<b>head</b><li>x</li>');
    expect(await markup(page, '.tc-dropped')).toBe('1');

    await page.locator('.tc-handler').click();
    await expect(page.locator('.tc-handler')).toHaveText('2');
    await expect(page.locator('.tc-comment')).toHaveText('2 items');
    expect(await markup(page, '.tc-parens')).toBe('<i>2</i><u>x</u>');
    expect(await markup(page, '.tc-row')).toBe('<li title="4" class="big"><a title="fixed">Ann 4 x</a></li>');
    await setProbe(page, 'templateCode', 'cart', [4, 5]);
    await expect(page.locator('.tc-getters')).toHaveText('9 3 12');
    await expect(page.locator('.tc-getters')).toHaveClass(/many/);
    expect(probe.pageErrors).toEqual([]);
  });

  test('spaces, character references, styles and the value of a range are what the template writes', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'markupText');
    const text = (selector: string) => page.locator(selector).evaluate((el) => el.textContent);
    const attribute = (selector: string, name: string) => page.locator(selector).getAttribute(name);
    expect(await text('.mt-before')).toBe('3 items (selected)');
    expect(await text('.mt-after')).toBe('Note: text');
    expect(await text('.mt-words')).toBe('one 1 two three');
    expect(await attribute('.mt-reference', 'href')).toBe('/s?a=1&b=1');
    expect(await attribute('.mt-reference', 'title')).toBe('<1>');
    expect(await text('.mt-reference')).toBe('<1>');
    expect(await attribute('.mt-placeholder', 'placeholder')).toBe('Enter a value here');
    await expect(page.locator('.mt-placeholder')).toHaveValue('1');
    expect(await attribute('.mt-important', 'style')).toBe('color: blue !important;');
    expect(await attribute('.mt-declarations', 'style')).toBe('width: 10px; height: 1px;');
    await expect(page.locator('.mt-range')).toHaveValue('150');
    await expect(page.locator('.mt-row-range')).toHaveValue('150');
    expect(await text('.mt-pre')).toBe('a\n  b\n    c');

    await setProbe(page, 'markupText', 'open', false);
    await setProbe(page, 'markupText', 'count', 2);
    await setProbe(page, 'markupText', 'volume', 180);
    await setProbe(page, 'markupText', 'rows', [{ id: 1, at: 250, max: 300 }]);
    expect(await text('.mt-before')).toBe('3 items');
    expect(await text('.mt-after')).toBe('text');
    expect(await attribute('.mt-reference', 'href')).toBe('/s?a=1&b=2');
    expect(await attribute('.mt-important', 'style')).toBe('color: red !important;');
    expect(await attribute('.mt-declarations', 'style')).toBe('width: 10px; height: 2px;');
    await expect(page.locator('.mt-range')).toHaveValue('180');
    await expect(page.locator('.mt-row-range')).toHaveValue('250');
    expect(probe.pageErrors).toEqual([]);
  });

  test('a setup may write what it returns with a shorthand, parentheses or satisfies', async ({ page }) => {
    const probe = await mountProbe(page, 'returnedShapes');
    await expect(page.locator('.returned i')).toHaveText(['1', '1', '1']);
    await setProbe(page, 'returnedShapes', 'count', 2);
    await expect(page.locator('.returned i')).toHaveText(['2', '2', '2']);
    expect(probe.pageErrors).toEqual([]);
  });
});
