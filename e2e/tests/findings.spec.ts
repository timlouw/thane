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
  test('Finding 1: a signal read into a setup variable follows the signal', async ({ page }) => {
    const probe = await mountProbe(page, 'finding1');
    await expect(page.locator('.f1-hoisted')).toHaveText('Ada');
    await expect(page.locator('.f1-direct')).toHaveText('Ada');

    await setStore(page, 'user', { name: 'Grace' });
    await expect(page.locator('.f1-direct')).toHaveText('Grace');
    expect(probe.pageErrors).toEqual([]);

    test.fail(true, 'Finding 1 is open: the variable is a snapshot and the build says nothing (task 11)');
    expect(await textNow(page, '.f1-hoisted')).toBe('Grace');
  });

  test('Finding 2: a prop expression over a signal the file declares updates the child', async ({ page }) => {
    const probe = await mountProbe(page, 'finding2Local');
    await expect(page.locator('.f2-local')).toHaveText('small');

    await setLocal(page, 'finding2Local', 'count', 7);
    expect(probe.pageErrors).toEqual([]);

    test.fail(true, 'Finding 2 is open: the prop is evaluated once, at the child call (task 10)');
    expect(await textNow(page, '.f2-local')).toBe('big');
  });

  test('Finding 2: a prop expression over a store signal updates the child', async ({ page }) => {
    const probe = await mountProbe(page, 'finding2Store');
    await expect(page.locator('.f2-store')).toHaveText('small');

    await setStore(page, 'count', 7);
    expect(probe.pageErrors).toEqual([]);

    test.fail(true, 'Finding 2 is open: the prop is evaluated once, at the child call (task 10)');
    expect(await textNow(page, '.f2-store')).toBe('big');
  });

  test('Finding 3: a helper that multiplies a store signal is followed', async ({ page }) => {
    const probe = await mountProbe(page, 'finding3Multiply');
    await expect(page.locator('.f3-total')).toHaveText('30');

    await setStore(page, 'price', 20);
    expect(probe.pageErrors).toEqual([]);

    test.fail(true, 'Finding 3 is open: a helper reading an imported signal is not followed (task 9)');
    expect(await textNow(page, '.f3-total')).toBe('60');
  });

  test('Finding 3: a helper that picks between store signals is followed', async ({ page }) => {
    const probe = await mountProbe(page, 'finding3Ternary');
    await expect(page.locator('.f3-picked')).toHaveText('A0');

    await setStore(page, 'b', 'B1');
    await setStore(page, 'flag', false);
    expect(probe.pageErrors).toEqual([]);

    test.fail(true, 'Finding 3 is open: a helper reading an imported signal is not followed (task 9)');
    expect(await textNow(page, '.f3-picked')).toBe('B1');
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
    expect(probe.pageErrors).toEqual([]);

    test.fail(true, 'Finding 5 is open: only the argument is followed, not what the helper reads (task 8)');
    expect(await textNow(page, '.f5-formatted')).toBe('10 USD');
  });

  test('Finding 6: an imported plain function called with no arguments renders and updates', async ({ page }) => {
    const probe = await openProbe(page, 'finding6');
    expect(probe.mountErrors.join('\n')).not.toContain('unknown probe');

    test.fail(true, 'Finding 6 is open: the function is taken for a signal and the mount throws (task 9)');
    expect(probe.mountErrors).toEqual([]);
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
    await page.waitForFunction(() => (window as any).__counts?.finding9?.settled === 2);
    expect(probe.pageErrors).toEqual([]);

    test.fail(true, 'Finding 9 is open: the older result overwrites the newer one (tasks 18 and 21)');
    expect(await textNow(page, '.f9-result')).toBe('second-request');
  });

  test('Finding 10: a load that fails shows as failed', async ({ page }) => {
    const probe = await mountProbe(page, 'finding10');
    await expect(page.locator('.f10-status')).toHaveText('loading');
    // The rejection has happened by the time two timers have run
    await page.evaluate(() => new Promise<void>((done) => setTimeout(() => setTimeout(done, 20), 20)));

    test.fail(true, 'Finding 10 is open: the page stays on "loading" with an uncaught error (tasks 18 and 21)');
    expect(await textNow(page, '.f10-status')).toBe('failed');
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
});
