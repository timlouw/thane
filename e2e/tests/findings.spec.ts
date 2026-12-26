import { expect, test, type Page } from '@playwright/test';

// ═══════════════════════════════════════════════════════════════════════
// Reactivity findings: one test per finding, run against e2e/findings-app. Every page mounts one probe
// (`/?probe=<id>`), written the way a developer would write it.
//
// Each test asserts the correct behaviour. A finding that is still open is marked as an expected failure
// with `test.fail()`, placed after the checks that already hold, so the test fails for the finding and for
// nothing else. The fix removes the marker: a marked test that passes fails the suite.
// ═══════════════════════════════════════════════════════════════════════

type Probe = {
  /** Uncaught page errors since the page was opened. */
  pageErrors: string[];
  /** Errors thrown by mounting the probe (main.ts records them instead of letting them escape). */
  mountErrors: string[];
};

const openProbe = async (page: Page, id: string): Promise<Probe> => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(`/?probe=${id}`);
  await page.waitForFunction(() => (window as any).__ready === true);
  const mountErrors = await page.evaluate(() => (window as any).__mountErrors as string[]);
  return { pageErrors, mountErrors };
};

/** Opens a probe and checks that it mounted without an error. */
const mountProbe = async (page: Page, id: string): Promise<Probe> => {
  const probe = await openProbe(page, id);
  expect(probe.mountErrors).toEqual([]);
  return probe;
};

type StoreSignal = 'price' | 'currency' | 'user' | 'count' | 'flag' | 'a' | 'b';

/** Writes a signal of e2e/findings-app/shared/store.ts, then lets a frame pass. */
const setStore = (page: Page, name: StoreSignal, value: unknown): Promise<void> =>
  page.evaluate(
    ([signalName, next]) => {
      (window as any).__probe.store[signalName as string](next);
      return new Promise<void>((done) => requestAnimationFrame(() => done()));
    },
    [name, value] as const,
  );

/** Writes a signal a probe exposed under `window.__probe.<probe>`, then lets a frame pass. */
const setLocal = (page: Page, probe: string, name: string, value: unknown): Promise<void> =>
  page.evaluate(
    ([probeName, signalName, next]) => {
      (window as any).__probe[probeName as string][signalName as string](next);
      return new Promise<void>((done) => requestAnimationFrame(() => done()));
    },
    [probe, name, value] as const,
  );

/** The text of an element as it is now, without waiting for it to change. */
const textNow = (page: Page, selector: string): Promise<string | null> => page.locator(selector).textContent();

const counts = (page: Page, bucket: string): Promise<Record<string, number>> =>
  page.evaluate((name) => ({ ...((window as any).__counts?.[name] ?? {}) }), bucket);

test.describe('reactivity findings', () => {
  // The variable itself (`const name = user().name`, then `${name}`) fails the build: src/compiler/findings.test.ts
  test('Finding 1: the two forms the build points to follow the signal', async ({ page }) => {
    const probe = await mountProbe(page, 'finding1');
    await expect(page.locator('.f1-computed')).toHaveText('Ada');
    await expect(page.locator('.f1-direct')).toHaveText('Ada');

    await setStore(page, 'user', { name: 'Grace' });
    await expect(page.locator('.f1-direct')).toHaveText('Grace');
    expect(await textNow(page, '.f1-computed')).toBe('Grace');
    expect(probe.pageErrors).toEqual([]);
  });

  test('Finding 2: a prop expression over a signal the file declares updates the child', async ({ page }) => {
    const probe = await mountProbe(page, 'finding2Local');
    await expect(page.locator('.f2-local')).toHaveText('small');

    await setLocal(page, 'finding2Local', 'count', 7);
    expect(probe.pageErrors).toEqual([]);
    expect(await textNow(page, '.f2-local')).toBe('big');
  });

  test('Finding 2: a prop expression over a store signal updates the child', async ({ page }) => {
    const probe = await mountProbe(page, 'finding2Store');
    await expect(page.locator('.f2-store')).toHaveText('small');

    await setStore(page, 'count', 7);
    expect(probe.pageErrors).toEqual([]);
    expect(await textNow(page, '.f2-store')).toBe('big');
  });

  test('Finding 3: a helper that multiplies a store signal is followed', async ({ page }) => {
    const probe = await mountProbe(page, 'finding3Multiply');
    await expect(page.locator('.f3-total')).toHaveText('30');

    await setStore(page, 'price', 20);
    expect(await textNow(page, '.f3-total')).toBe('60');
    expect(probe.pageErrors).toEqual([]);
  });

  test('Finding 3: a helper that picks between store signals is followed', async ({ page }) => {
    const probe = await mountProbe(page, 'finding3Ternary');
    await expect(page.locator('.f3-picked')).toHaveText('A0');

    await setStore(page, 'b', 'B1');
    await setStore(page, 'flag', false);
    expect(await textNow(page, '.f3-picked')).toBe('B1');
    // The signal the helper reads now is followed, and the one it read before is not
    await setStore(page, 'b', 'B2');
    expect(await textNow(page, '.f3-picked')).toBe('B2');
    expect(probe.pageErrors).toEqual([]);
  });

  test('Finding 4: a helper over a signal the component declares is followed', async ({ page }) => {
    const probe = await mountProbe(page, 'finding4');
    await expect(page.locator('.f4-total')).toHaveText('3');

    await setLocal(page, 'finding4', 'local', 5);
    await expect(page.locator('.f4-total')).toHaveText('15');
    expect(probe.pageErrors).toEqual([]);
  });

  test("Finding 5: an imported helper's own signal read updates the binding", async ({ page }) => {
    const probe = await mountProbe(page, 'finding5');
    await expect(page.locator('.f5-formatted')).toHaveText('10 EUR');

    await setStore(page, 'currency', 'USD');
    expect(await textNow(page, '.f5-formatted')).toBe('10 USD');
    await setStore(page, 'price', 12);
    expect(await textNow(page, '.f5-formatted')).toBe('12 USD');
    expect(probe.pageErrors).toEqual([]);
  });

  test('Finding 6: an imported plain function called with no arguments renders and updates', async ({ page }) => {
    const probe = await mountProbe(page, 'finding6');
    expect(await textNow(page, '.f6-label')).toBe('10 EUR');
    await setStore(page, 'currency', 'USD');
    expect(await textNow(page, '.f6-label')).toBe('10 USD');
    await setStore(page, 'price', 20);
    expect(await textNow(page, '.f6-label')).toBe('20 USD');
    expect(probe.pageErrors).toEqual([]);
  });

  test('Finding 7: an effect and a computed created in setup go with the component', async ({ page }) => {
    const probe = await mountProbe(page, 'finding7');
    await expect(page.locator('.f7-scaled')).toHaveText('1000');
    expect(await counts(page, 'finding7')).toEqual({ effect: 1, computed: 1 });

    await setStore(page, 'price', 11);
    await expect(page.locator('.f7-scaled')).toHaveText('1100');
    expect(await counts(page, 'finding7')).toEqual({ effect: 2, computed: 2 });

    await page.evaluate(() => (window as any).__handle.destroy());
    await setStore(page, 'price', 99);
    expect(await counts(page, 'finding7')).toEqual({ effect: 2, computed: 2 });
    expect(probe.pageErrors).toEqual([]);
  });

  test('Finding 9: of two loads, the one started last wins', async ({ page }) => {
    const probe = await mountProbe(page, 'finding9');
    await expect(page.locator('.f9-result')).toHaveText('second-request');
    await expect(page.locator('.f9-state')).toHaveText('idle');

    // The first request answers after the second. Its run was overtaken: what follows its `await` never runs
    await page.waitForFunction(() => (window as any).__counts?.finding9?.answered === 2);
    await page.evaluate(() => new Promise<void>((done) => setTimeout(done, 20)));
    expect(await textNow(page, '.f9-result')).toBe('second-request');
    expect(await textNow(page, '.f9-state')).toBe('idle');
    expect(await counts(page, 'finding9')).toEqual({ started: 2, answered: 2, afterAwait: 1 });
    expect(probe.pageErrors).toEqual([]);
  });

  test('Finding 10: a load that fails shows as failed', async ({ page }) => {
    const probe = await mountProbe(page, 'finding10');
    // As the mount left the page: the load is on its way
    const atMount: string = await page.evaluate(() => (window as any).__atMount);
    expect(atMount.trim()).toBe('loading');

    await expect(page.locator('.f10-status')).toHaveText('failed');
    await expect(page.locator('.f10-status')).toHaveCount(1);
    await expect(page.locator('.f10-error')).toHaveText('Error: boom');
    // The failure is shown, so it is not reported as an error nothing caught
    await page.evaluate(() => new Promise<void>((done) => setTimeout(done, 20)));
    expect(probe.pageErrors).toEqual([]);
  });
  test('a list from a function of the component follows the signals the function reads', async ({ page }) => {
    const probe = await mountProbe(page, 'listOfFunction');
    const rows = (list: string): Promise<string[]> => page.locator(`${list} li`).allTextContents();
    expect(await rows('.fn-rows')).toEqual(['1', '2']);

    await setLocal(page, 'listOfFunction', 'max', 3);
    expect(await rows('.fn-rows')).toEqual(['1', '2', '3']);
    await setLocal(page, 'listOfFunction', 'all', [3, 1]);
    expect(await rows('.fn-rows')).toEqual(['3', '1']);
    expect(await textNow(page, '.fn-count')).toBe('2');

    // The state of an async computed that the function reads: no rows while it loads, its rows once it has
    expect(await rows('.fn-loaded')).toEqual([]);
    await setLocal(page, 'listOfFunction', 'land', [7, 8]);
    await expect(page.locator('.fn-loaded li')).toHaveText(['7', '8']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a list that fills leaves the focus, an open popover and a custom element as they were', async ({ page }) => {
    const probe = await mountProbe(page, 'listFillsInPlace');
    await page.evaluate(() => {
      document.querySelector<HTMLElement>('.focus-rows')!.focus();
      document.querySelector<HTMLElement>('.popover-rows')!.showPopover();
    });
    for (const rows of [[1, 2, 3], [], Array.from({ length: 120 }, (_, i) => i)]) {
      await setLocal(page, 'listFillsInPlace', 'rows', rows);
      for (const list of ['.focus-rows li', '.popover-rows p', '.tray-rows p']) {
        expect(await page.locator(list).allTextContents()).toEqual(rows.map(String));
      }
      expect(
        await page.evaluate(() => [
          document.activeElement?.className,
          document.querySelector('.popover-rows')!.matches(':popover-open'),
        ]),
      ).toEqual(['focus-rows', true]);
    }
    expect(await counts(page, 'tray')).toEqual({ connected: 1 });
    expect(probe.pageErrors).toEqual([]);
  });

  test('a when() branch goes before its value does when the next load starts', async ({ page }) => {
    const probe = await mountProbe(page, 'branchOfLoad');
    await setLocal(page, 'branchOfLoad', 'selected', 1);
    await expect(page.locator('.load-detail')).toHaveText('product 1 R10.00');

    // The next load starts while the branch is on screen: the branch goes, and nothing in it runs on `false`
    await setLocal(page, 'branchOfLoad', 'selected', 2);
    await expect(page.locator('.load-detail')).toHaveText('product 2 R20.00');
    // Read in the step that writes: the page is as the write left it, before the load answers
    const atOnce = await page.evaluate(() => {
      (window as any).__probe.branchOfLoad.selected(3);
      const text = (selector: string): string | null => document.querySelector(selector)?.textContent ?? null;
      return { loading: text('.load-loading'), detail: text('.load-detail') };
    });
    expect(atOnce).toEqual({ loading: 'loading #3', detail: null });
    await expect(page.locator('.load-detail')).toHaveText('product 3 R30.00');
    expect(probe.pageErrors).toEqual([]);
  });

  test('a keyed list changes only the row whose item was replaced', async ({ page }) => {
    const probe = await mountProbe(page, 'keyedList');
    await expect(page.locator('.kl-row')).toHaveText(['one', 'two', 'three']);

    const result = await page.evaluate(() => {
      const list = document.querySelector('.kl-list')!;
      const rows = [...list.querySelectorAll('.kl-row')];
      const observer = new MutationObserver(() => {});
      observer.observe(list, { subtree: true, childList: true, characterData: true, attributes: true });
      const items = (window as any).__probe.keyedList.items;
      items(items().map((item: { id: number; label: string }) => (item.id === 2 ? { ...item, label: 'TWO' } : item)));
      const records = observer.takeRecords();
      observer.disconnect();
      const after = [...list.querySelectorAll('.kl-row')];
      return {
        sameRows: after.length === rows.length && after.every((row, i) => row === rows[i]),
        changes: records.map((r) => `${r.type} in row ${rows.findIndex((row) => row.contains(r.target))}`),
      };
    });
    expect(result).toEqual({ sameRows: true, changes: ['characterData in row 1'] });
    await expect(page.locator('.kl-row')).toHaveText(['one', 'TWO', 'three']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a component declared under the name of an element of HTML shows what it holds', async ({ page }) => {
    const probe = await mountProbe(page, 'namedLikeElements');
    const texts = page.locator('.nl-text');
    await expect(texts).toHaveText(['dialog', 'link', 'input', 'select', 'image', 'header', 'first option']);
    for (let i = 0; i < 7; i++) await expect(texts.nth(i)).toBeVisible();
    // Each host is an element of its own, with the component's class, which scopes its styles
    const hosts = await page.evaluate(() =>
      [...document.querySelectorAll('.nl-text')].map((el) => {
        const host = el.parentElement!;
        return `${host.localName}.${host.className}`;
      }),
    );
    expect(hosts).toEqual([
      'dialog-._dialog',
      'link-._link',
      'input-._input',
      'select-._select',
      'image-._image',
      'header-._header',
      'option-._option',
    ]);
    await expect(texts.nth(5)).toHaveCSS('color', 'rgb(21, 22, 23)');
    expect(await page.locator('dialog, link:not([rel]), input, select, img, header, option').count()).toBe(0);
    expect(probe.pageErrors).toEqual([]);
  });

  test("a class of an app's own that is a component's name gets none of the component's :host rules", async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'classNamedLikeComponent');
    const paddings = await page.evaluate(() =>
      [...document.querySelectorAll('.cn-parent, .cn-parent *')].map(
        (el) => `${el.localName} ${getComputedStyle(el).padding}`,
      ),
    );
    expect(paddings).toEqual(['section 0px', expect.stringMatching(/^\S+-\S+ 7px$/), 'b 0px', 'i 0px']);
    // The component's rule for the class is for its own element of it
    await expect(page.locator('b.price-tag')).toHaveCSS('color', 'rgb(31, 32, 33)');
    await expect(page.locator('i.price-tag')).not.toHaveCSS('color', 'rgb(31, 32, 33)');
    expect(probe.pageErrors).toEqual([]);
  });

  test('a prop that may not be passed is read as its type says inside when(): a function, or a signal', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'optionalFunctionProp');
    // A plain function is called and followed as it runs; it has no subscribe() to call
    await expect(page.locator('.ofp-fn')).toHaveText(['clicks 0', 'none']);
    await expect(page.locator('.ofp-sig')).toHaveText(['0', 'none']);
    await page.locator('.ofp-add').click();
    await expect(page.locator('.ofp-fn')).toHaveText(['clicks 1', 'none']);
    await expect(page.locator('.ofp-sig')).toHaveText(['1', 'none']);
    expect(probe.pageErrors).toEqual([]);
  });

  test('the onMount of a component in a list’s row runs with the row in the document', async ({ page }) => {
    const probe = await mountProbe(page, 'rowMounts');
    const taken = (): Promise<string[]> => page.evaluate(() => (window as any).__probe.rowMounts.log.splice(0));
    // A list that has rows when its component mounts: before the component's own onMount, in the rows' order
    expect(await taken()).toEqual(['start-1 in focused', 'start-2 in focused', 'list mounted']);
    // A list that was empty creates its rows at once
    await setLocal(page, 'rowMounts', 'later', [{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect(await taken()).toEqual(['later-1 in focused', 'later-2 in focused', 'later-3 in focused']);
    await setLocal(page, 'rowMounts', 'later', [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]);
    expect(await taken()).toEqual(['later-4 in focused']);
    // And a list inside each of those rows
    await setLocal(page, 'rowMounts', 'groups', [
      { id: 1, cells: [1, 2] },
      { id: 2, cells: [3] },
    ]);
    expect(await taken()).toEqual(['cell-1 in focused', 'cell-2 in focused', 'cell-3 in focused']);
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('when() over an async computed', () => {
  /** Calls what the probe exposed under `window.__probe.whenStates`, without waiting for anything after it */
  const call = (page: Page, name: 'id' | 'fail' | 'reload', value?: unknown): Promise<void> =>
    page.evaluate(([key, next]) => void (window as any).__probe.whenStates[key as string](next), [
      name,
      value,
    ] as const);

  /** Marks the element that shows the user, and says later whether it is still the one on screen */
  const mark = (page: Page): Promise<void> =>
    page.evaluate(() => void ((window as any).__ready1 = document.querySelector('.ws-ready')));
  const sameElement = (page: Page): Promise<boolean> =>
    page.evaluate(() => (window as any).__ready1 === document.querySelector('.ws-ready'));

  test('loading shows until the first value is in, then ready', async ({ page }) => {
    const probe = await mountProbe(page, 'whenStates');
    // As the mount left the page: every one that has a loading state shows it, and nothing else
    const atMount: string = await page.evaluate(() => (window as any).__atMount);
    expect(atMount.replace(/\s+/g, '')).toBe('Loading…Loading…Loading………Loading…');

    await expect(page.locator('.ws-ready')).toHaveText('user 1');
    await expect(page.locator('.ws-loading')).toHaveCount(0);
    await expect(page.locator('.ws-failed')).toHaveCount(0);
    // Ready alone: the section was empty until the value was in
    await expect(page.locator('.ws-plain')).toHaveText('plain');
    // In each row of a list, and in a child that was given the computed
    await expect(page.locator('.ws-rows b')).toHaveText(['row 1', 'row 2']);
    await expect(page.locator('.ws-rows i')).toHaveCount(0);
    await expect(page.locator('.ws-card-ready')).toHaveText('user 1');
    await expect(page.locator('.ws-card-loading')).toHaveCount(0);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a failure shown by the branch that the end of loading opens is not thrown as uncaught', async ({ page }) => {
    const probe = await mountProbe(page, 'failureShownLate');
    await expect(page.locator('.fsl-failed')).toHaveText('Error: the list is down');
    await expect(page.locator('.fsl-loading')).toHaveCount(0);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a loaded null shows ready: whether it has loaded comes from the run', async ({ page }) => {
    const probe = await mountProbe(page, 'whenStates');
    await expect(page.locator('.ws-null-ready')).toHaveText('loaded null');
    await expect(page.locator('.ws-null-loading')).toHaveCount(0);
    expect(probe.pageErrors).toEqual([]);
  });

  test('ready stays on screen through a reload, with its value until the next one is in', async ({ page }) => {
    const probe = await mountProbe(page, 'whenStates');
    await expect(page.locator('.ws-ready')).toHaveText('user 1');
    await mark(page);

    // Another id loads another user. While it loads, the same element shows the user it has
    const during = await page.evaluate(async () => {
      (window as any).__probe.whenStates.id(2);
      // The run for the new id starts when the write has been notified
      await Promise.resolve();
      const ready = document.querySelector('.ws-ready');
      return {
        text: ready?.textContent,
        stale: ready?.classList.contains('stale'),
        loading: document.querySelectorAll('.ws-loading').length,
      };
    });
    expect(during).toEqual({ text: 'user 1', stale: true, loading: 0 });

    await expect(page.locator('.ws-ready')).toHaveText('user 2');
    await expect(page.locator('.ws-ready')).not.toHaveClass(/stale/);
    expect(await sameElement(page)).toBe(true);
    await expect(page.locator('.ws-card-ready')).toHaveText('user 2');
    expect(probe.pageErrors).toEqual([]);
  });

  test('failed shows while the latest run has failed, and a retry that loads shows ready again', async ({ page }) => {
    const probe = await mountProbe(page, 'whenStates');
    await expect(page.locator('.ws-ready')).toHaveText('user 1');

    await call(page, 'fail', true);
    await call(page, 'id', 2);
    await expect(page.locator('.ws-error')).toHaveText('Error: user is down');
    await expect(page.locator('.ws-ready')).toHaveCount(0);
    await expect(page.locator('.ws-loading')).toHaveCount(0);
    await expect(page.locator('.ws-card-failed')).toHaveText('Failed');
    await expect(page.locator('.ws-card-ready')).toHaveCount(0);

    // A retry that fails again: the value it has shows while it loads, then the failure
    const retried = await page.evaluate(() => {
      document.querySelector<HTMLButtonElement>('.ws-retry')!.click();
      return {
        ready: document.querySelector('.ws-ready')?.textContent,
        failed: document.querySelectorAll('.ws-failed').length,
      };
    });
    expect(retried).toEqual({ ready: 'user 1', failed: 0 });
    await expect(page.locator('.ws-error')).toHaveText('Error: user is down');
    await expect(page.locator('.ws-ready')).toHaveCount(0);

    await call(page, 'fail', false);
    await page.locator('.ws-retry').click();
    await expect(page.locator('.ws-ready')).toHaveText('user 2');
    await expect(page.locator('.ws-failed')).toHaveCount(0);
    await expect(page.locator('.ws-card-ready')).toHaveText('user 2');
    // Each failure was shown, so none was reported as an error nothing caught
    expect(probe.pageErrors).toEqual([]);
  });

  test('reading the same thing again and failing keeps ready on screen, and error() says it failed', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'whenStates');
    await expect(page.locator('.ws-ready')).toHaveText('user 1');
    await mark(page);

    await call(page, 'fail', true);
    await call(page, 'reload');
    await expect(page.locator('.ws-told')).toHaveText('Error: user is down');
    await expect(page.locator('.ws-ready')).toHaveText('user 1');
    await expect(page.locator('.ws-ready')).not.toHaveClass(/stale/);
    expect(await sameElement(page)).toBe(true);
    await expect(page.locator('.ws-failed')).toHaveCount(0);
    // A child that was given the computed keeps it too
    await expect(page.locator('.ws-card-ready')).toHaveText('user 1');
    await expect(page.locator('.ws-card-failed')).toHaveCount(0);

    // Asked for another user while that failure stands: no failure shows on the way, and this one's does
    const during = await page.evaluate(async () => {
      (window as any).__probe.whenStates.id(2);
      await Promise.resolve();
      return {
        ready: document.querySelector('.ws-ready')?.textContent,
        failed: document.querySelectorAll('.ws-failed').length,
      };
    });
    expect(during).toEqual({ ready: 'user 1', failed: 0 });
    await expect(page.locator('.ws-error')).toHaveText('Error: user is down');
    await expect(page.locator('.ws-ready')).toHaveCount(0);

    // A read that loads takes the failure away, and what it loaded is kept from then on
    await call(page, 'fail', false);
    await call(page, 'reload');
    await expect(page.locator('.ws-ready')).toHaveText('user 2');
    await expect(page.locator('.ws-told')).toHaveText('');
    await call(page, 'fail', true);
    await call(page, 'reload');
    await expect(page.locator('.ws-told')).toHaveText('Error: user is down');
    await expect(page.locator('.ws-ready')).toHaveText('user 2');
    await expect(page.locator('.ws-failed')).toHaveCount(0);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a first load that fails shows failed, and loading again while a retry is on its way', async ({ page }) => {
    const probe = await mountProbe(page, 'whenStates');
    await expect(page.locator('.ws-flaky-retry')).toHaveCount(1);
    await expect(page.locator('.ws-flaky-loading')).toHaveCount(0);

    const retried = await page.evaluate(() => {
      document.querySelector<HTMLButtonElement>('.ws-flaky-retry')!.click();
      return document.querySelector('.ws-flaky')!.textContent!.trim();
    });
    // Nothing has loaded yet, so there is no value to show while it loads
    expect(retried).toBe('Loading…');
    await expect(page.locator('.ws-flaky-ready')).toHaveText('attempt 2');
    await expect(page.locator('.ws-flaky-retry')).toHaveCount(0);
    await expect(page.locator('.ws-flaky-loading')).toHaveCount(0);
    expect(probe.pageErrors).toEqual([]);
  });

  test('destroying the component leaves nothing of the three states behind', async ({ page }) => {
    const probe = await mountProbe(page, 'whenStates');
    await expect(page.locator('.ws-ready')).toHaveText('user 1');
    await page.evaluate(() => (window as any).__handle.destroy());
    await call(page, 'id', 3);
    await page.evaluate(() => new Promise<void>((done) => setTimeout(done, 40)));
    await expect(page.locator('.ws-ready')).toHaveCount(0);
    await expect(page.locator('.ws-loading')).toHaveCount(0);
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('async computeds', () => {
  const userRuns = async (page: Page): Promise<number | undefined> => (await counts(page, 'asyncComputed')).user;

  test('an async computed loads when it is read, and one that awaits it follows', async ({ page }) => {
    const probe = await mountProbe(page, 'asyncComputed');
    // As the mount left the page: nothing has loaded, and the user says that it is loading
    const atMount: string = await page.evaluate(() => (window as any).__atMount);
    expect(atMount.replace(/\s+/g, '')).toBe('noneloadingnoerrornoteamnoerrorneithernoerrornoneReload');

    await expect(page.locator('.ac-user')).toHaveText('1 eu');
    await expect(page.locator('.ac-state')).toHaveText('idle');
    await expect(page.locator('.ac-team')).toHaveText('team 10 in eu');
    // The async computed of a module without a template, and one that awaits two
    await expect(page.locator('.ac-settings')).toHaveText('dark 12');
    await expect(page.locator('.ac-both')).toHaveText('1 dark 12');
    // The three that read the user started one run of it
    expect(await userRuns(page)).toBe(1);
    expect(probe.pageErrors).toEqual([]);
  });

  test('a signal read after an await is followed, in a component and in a store', async ({ page }) => {
    const probe = await mountProbe(page, 'asyncComputed');
    await expect(page.locator('.ac-both')).toHaveText('1 dark 12');

    await setLocal(page, 'asyncComputed', 'region', 'us');
    await expect(page.locator('.ac-user')).toHaveText('1 us');
    await expect(page.locator('.ac-team')).toHaveText('team 10 in us');
    expect(await userRuns(page)).toBe(2);

    await setLocal(page, 'asyncComputed', 'size', 14);
    await expect(page.locator('.ac-settings')).toHaveText('dark 14');
    await expect(page.locator('.ac-both')).toHaveText('1 dark 14');
    expect(probe.pageErrors).toEqual([]);
  });

  test('a run that fails keeps the value and sets error(), for it and for what awaits it, and reload() loads again', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'asyncComputed');
    await expect(page.locator('.ac-team')).toHaveText('team 10 in eu');

    await setLocal(page, 'asyncComputed', 'down', true);
    await expect(page.locator('.ac-error')).toHaveText('Error: user is down');
    await expect(page.locator('.ac-team-error')).toHaveText('Error: user is down');
    await expect(page.locator('.ac-both-error')).toHaveText('Error: user is down');
    await expect(page.locator('.ac-state')).toHaveText('idle');
    expect(await textNow(page, '.ac-user')).toBe('1 eu');
    expect(await textNow(page, '.ac-team')).toBe('team 10 in eu');

    // The signal that failed it was read after the `await`: writing it loads again, which clears the error
    await setLocal(page, 'asyncComputed', 'down', false);
    await expect(page.locator('.ac-error')).toHaveText('no error');
    await expect(page.locator('.ac-team-error')).toHaveText('no error');
    await expect(page.locator('.ac-state')).toHaveText('idle');

    const before = (await userRuns(page))!;
    const duringReload = await page.evaluate(() => {
      document.querySelector<HTMLButtonElement>('.ac-reload')!.click();
      return [document.querySelector('.ac-state')!.textContent, document.querySelector('.ac-user')!.textContent];
    });
    expect(duringReload).toEqual(['loading', '1 eu']);
    await expect(page.locator('.ac-state')).toHaveText('idle');
    expect(await userRuns(page)).toBe(before + 1);
    // `unseen` awaits the user and failed with it. Nothing reads its error, so its failure was reported
    expect(probe.pageErrors).toEqual(['user is down']);
  });

  test("destroying the component aborts its async computed's request, and nothing loads after", async ({ page }) => {
    const probe = await mountProbe(page, 'asyncComputed');
    await expect(page.locator('.ac-team')).toHaveText('team 10 in eu');

    const result = await page.evaluate(async () => {
      const { id, signals } = (window as any).__probe.asyncComputed;
      id(2);
      // The run for the new id starts when the write has been notified
      await Promise.resolve();
      const started = signals.length;
      const abortedBefore = signals[started - 1].aborted;
      (window as any).__handle.destroy();
      const abortedAfter = signals[started - 1].aborted;
      id(3);
      await new Promise((done) => setTimeout(done, 50));
      return { started, abortedBefore, abortedAfter, runs: signals.length };
    });
    expect(result).toEqual({ started: 2, abortedBefore: false, abortedAfter: true, runs: 2 });
    expect(probe.pageErrors).toEqual([]);
  });
});

test.describe('actions and optimistic values', () => {
  /**
   * Starts to record every text the element shows, from the one it has now. Each write of its text is in the
   * record, two in one turn of the page too: a value that was on screen for no time at all is still there.
   */
  const recordText = (page: Page, selector: string): Promise<void> =>
    page.evaluate((sel) => {
      const element = document.querySelector(sel)!;
      const before: string[] = [];
      const take = (records: MutationRecord[]): void => {
        for (const record of records) before.push(record.oldValue ?? '');
      };
      const observer = new MutationObserver(take);
      observer.observe(element, { subtree: true, characterData: true, characterDataOldValue: true });
      (window as any).__texts = () => {
        take(observer.takeRecords());
        return [...before, element.textContent ?? ''];
      };
    }, selector);
  const texts = (page: Page): Promise<string[]> => page.evaluate(() => (window as any).__texts());

  test('the expected value is on screen at once, and the saved one takes its place with nothing between', async ({
    page,
  }) => {
    const probe = await mountProbe(page, 'actions');
    await expect(page.locator('.act-name-value')).toHaveText('Ada');
    await recordText(page, '.act-name-value');

    const atClick = await page.evaluate(() => {
      const shown = document.querySelector('.act-name-value')!;
      (window as any).__shown = shown;
      document.querySelector<HTMLElement>('.act-rename')!.click();
      return { text: shown.textContent, saving: shown.classList.contains('saving') };
    });
    expect(atClick).toEqual({ text: 'grace', saving: true });

    // The server keeps the name in its own form: what loads after the save is not what was expected
    await expect(page.locator('.act-name-value')).toHaveText('GRACE');
    await expect(page.locator('.act-name-value')).not.toHaveClass(/saving/);
    expect(await texts(page)).toEqual(['Ada', 'grace', 'GRACE']);
    // The same element showed all three: nothing went back to loading
    expect(await page.evaluate(() => (window as any).__shown === document.querySelector('.act-name-value'))).toBe(true);
    await expect(page.locator('.act-name-loading')).toHaveCount(0);
    await expect(page.locator('.act-name-error')).toHaveCount(0);
    expect(probe.pageErrors).toEqual([]);
  });

  test('when the action throws, the value from before is on screen again and error() says why', async ({ page }) => {
    const probe = await mountProbe(page, 'actions');
    await expect(page.locator('.act-name-value')).toHaveText('Ada');
    await recordText(page, '.act-name-value');

    await page.locator('.act-refuse').click();
    await expect(page.locator('.act-name-error')).toHaveText('Error: The name was refused');
    await expect(page.locator('.act-name-value')).not.toHaveClass(/saving/);
    expect(await texts(page)).toEqual(['Ada', 'refused', 'Ada']);

    // A new call clears the error
    await page.locator('.act-rename').click();
    await expect(page.locator('.act-name-value')).toHaveText('GRACE');
    await expect(page.locator('.act-name-error')).toHaveCount(0);
    expect(await texts(page)).toEqual(['Ada', 'refused', 'Ada', 'grace', 'GRACE']);
    // The failure went to error(): nothing was thrown for the page to catch
    expect(probe.pageErrors).toEqual([]);
  });

  test('two actions in flight on one list both show, each until its own save is in', async ({ page }) => {
    const probe = await mountProbe(page, 'actions');
    await expect(page.locator('.act-item')).toHaveText(['one']);

    const atClicks = await page.evaluate(() => {
      const list = document.querySelector('.act-list ul')!;
      const read = (): string[] => [...list.querySelectorAll('.act-item')].map((item) => item.textContent ?? '');
      // Every state the list is left in, from the one it has now
      const states = [read()];
      const note = (): void => {
        const now = read();
        if (now.join('|') !== states[states.length - 1]!.join('|')) states.push(now);
      };
      new MutationObserver(note).observe(list, { subtree: true, childList: true, characterData: true });
      (window as any).__states = () => (note(), states);

      document.querySelector<HTMLElement>('.act-add-slow')!.click();
      const afterOne = read();
      document.querySelector<HTMLElement>('.act-add-fast')!.click();
      return { afterOne, afterBoth: read(), adding: document.querySelector('.act-adding')!.textContent };
    });
    expect(atClicks).toEqual({
      afterOne: ['one', 'two…'],
      afterBoth: ['one', 'two…', 'three…'],
      adding: 'saving',
    });

    await expect(page.locator('.act-item')).toHaveText(['one', 'three', 'two']);
    await expect(page.locator('.act-adding')).toHaveText('saved');
    // The quick save came in first: its item is the saved one, and the slow one's is still its own
    expect(await page.evaluate(() => (window as any).__states())).toEqual([
      ['one'],
      ['one', 'two…', 'three…'],
      ['one', 'three', 'two…'],
      ['one', 'three', 'two'],
    ]);
    await expect(page.locator('.act-add-error')).toHaveCount(0);
    expect(probe.pageErrors).toEqual([]);
  });

  test('an action that awaits each value of a source shows each one as it arrives', async ({ page }) => {
    const probe = await mountProbe(page, 'actions');
    await recordText(page, '.act-reply-text');

    const atClick = await page.evaluate(() => {
      const button = document.querySelector<HTMLButtonElement>('.act-ask')!;
      button.click();
      return button.disabled;
    });
    expect(atClick).toBe(true);

    await expect(page.locator('.act-reply-text')).toHaveText('Hello there world');
    await expect(page.locator('.act-ask')).toBeEnabled();
    expect(await texts(page)).toEqual(['', 'Hello', 'Hello there', 'Hello there world']);
    expect(probe.pageErrors).toEqual([]);
  });
});
