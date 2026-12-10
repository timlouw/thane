import { expect, test, type Locator, type Page } from '@playwright/test';

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
// ReactiveScript's rejected programs that Thane's build accepts, run against e2e/scenarios-app. Every page
// mounts one port (`/?port=<id>`), and a test drives it as its scenario's frames do: a handler is a click, and
// an answer is `resolve` or `reject` of the question the port asked.
//
// Each test asserts the correct behaviour. A port that misbehaves is marked as an expected failure with
// `test.fail()`, placed after the checks that already hold, so the test fails for what the port gets wrong and
// for nothing else. A marked test that passes fails the suite. The fixtures of
// src/compiler/testing/reactivescript-scenarios say which is which, and their test reads the marks here.
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════

type Opened = {
  /** Uncaught page errors since the page was opened */
  pageErrors: string[];
  /** What mounting the port threw (main.ts records it) */
  mountErrors: string[];
};

const open = async (page: Page, id: string): Promise<Opened> => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(`/?port=${id}`);
  await page.waitForFunction(() => (window as any).__ready === true);
  const mountErrors = await page.evaluate(() => (window as any).__mountErrors as string[]);
  return { pageErrors, mountErrors };
};

/** Opens a port that has to mount without an error. */
const mount = async (page: Page, id: string): Promise<Opened> => {
  const opened = await open(page, id);
  expect(opened.mountErrors).toEqual([]);
  return opened;
};

const app = (page: Page): Locator => page.locator('#app');

/** What the port shows now, as a scenario's frame: its text with each run of whitespace as one space. */
const frame = (page: Page): Promise<string> =>
  page.evaluate(() => document.getElementById('app')!.textContent!.replace(/\s+/g, ' ').trim());

/** Answers a question the port asked, by its key, and lets everything that waited for the answer run. */
const answer = (page: Page, kind: 'resolve' | 'reject', key: string, value: unknown): Promise<void> =>
  page.evaluate(
    ([how, asked, given]) => {
      (window as any).__scenario[how as string](asked, given);
      return new Promise<void>((done) => setTimeout(done, 0));
    },
    [kind, key, value] as const,
  );

/** The lines the port logged */
const logged = (page: Page): Promise<string[]> => page.evaluate(() => [...(window as any).__scenario.logged]);

test('S-core-1.2 W-2: a write in the setup is there when the view is made', async ({ page }) => {
  await mount(page, 'core-1-2');
  await expect(app(page)).toHaveText('1');
});

test('S-core-1.3 C-1: two computeds that each read the other', async ({ page }) => {
  const opened = await open(page, 'core-1-3');
  // Mounting throws: the first computed reads the second before it exists
  test.fail();
  expect(opened.mountErrors).toEqual([]);
});

test('S-check-1.2 CYCLE: two computeds that read each other in branches no run takes together', async ({ page }) => {
  const opened = await open(page, 'check-1-2');
  // Mounting throws, as in S-core-1.3, though no run would close the cycle
  test.fail();
  expect(opened.mountErrors).toEqual([]);
  expect(await frame(page)).toBe('2 2');
});

test('S-check-1.10 ACTION_CALLED_IN_OWNED_SCOPE: a computed that calls a function which writes', async ({ page }) => {
  const opened = await open(page, 'check-1-10');
  // A development build throws when the computed runs, and a production build writes: `n` is 2
  test.fail();
  expect(opened.mountErrors).toEqual([]);
  expect(await frame(page)).toMatch(/ 1$/);
});

test('S-check-1.11 IO_IN_FN: a function the view calls logs once for each value', async ({ page }) => {
  await mount(page, 'check-1-11');
  expect(await logged(page)).toEqual(['1']);
  await page.click('p');
  await expect(app(page)).toHaveText('2');
  expect(await logged(page)).toEqual(['1', '2']);
});

test('S-check-1.12 REACTIVE_WRITE_IN_OWNED_SCOPE: a function made in the setup writes when it is called', async ({
  page,
}) => {
  await mount(page, 'check-1-12');
  await expect(app(page)).toHaveText('1');
  await page.click('p');
  await expect(app(page)).toHaveText('0');
});

test('S-check-2.1 EFFECT_WRITES_OWN_SOURCE: an effect that clamps the signal it reads', async ({ page }) => {
  const opened = await mount(page, 'check-2-1');
  await page.click('p');
  await expect(app(page)).toHaveText('6');
  await page.click('p');
  await expect(app(page)).toHaveText('10');
  expect(opened.pageErrors).toEqual([]);
});

test('S-check-2.2 EFFECT_WRITES_OWN_SOURCE: an effect that writes a signal its computed reads', async ({ page }) => {
  const opened = await mount(page, 'check-2-2');
  await expect(app(page)).toHaveText('1');
  await page.click('p');
  await expect(app(page)).toHaveText('none');
  expect(opened.pageErrors).toEqual([]);
});

test('S-check-2.3 EFFECT_WRITES_OWN_SOURCE: an effect that adds one to the signal it reads runs once', async ({
  page,
}) => {
  const opened = await mount(page, 'check-2-3');
  await expect(app(page)).toHaveText('1');
  expect(opened.pageErrors).toEqual([]);
});

test('S-infer-5.1 STALE_OWN_READ: a handler reads the signal it has just written', async ({ page }) => {
  await mount(page, 'infer-5-1');
  await expect(app(page)).toHaveText('0 0');
  await page.click('button');
  await expect(app(page)).toHaveText('1 1');
});

test('S-infer-5.2 STALE_OWN_READ: after its await, an action reads what it wrote before it', async ({ page }) => {
  await mount(page, 'infer-5-2');
  await page.click('button');
  await expect(app(page)).toHaveText('1 busy');
  await page.click('button');
  await expect(app(page)).toHaveText('2 busy');
  // The first save is not the latest any more: it leaves `busy` as it is
  await answer(page, 'resolve', 'save1', 'ok');
  expect(await frame(page)).toBe('2 busy');
  await answer(page, 'resolve', 'save2', 'ok');
  await expect(app(page)).toHaveText('2 idle');
});

test('S-infer-5.3 STALE_OWN_READ: a handler reads a field of the object it has just written', async ({ page }) => {
  await mount(page, 'infer-5-3');
  await page.click('button');
  await expect(app(page)).toHaveText('Ann');
  expect(await logged(page)).toEqual(['Ann']);
});

test('S-infer-8.1 STALE_NEXT_READ: two clicks before an answer make two ids', async ({ page }) => {
  await mount(page, 'infer-8-1');
  await answer(page, 'resolve', 'cards', 'a');
  await expect(app(page)).toHaveText('0:a');
  await page.click('button');
  await expect(app(page)).toHaveText('1:a/1');
  await page.click('button');
  await expect(app(page)).toHaveText('2:a/1/2');
});

test('S-infer-8.2 STALE_NEXT_READ: an action called again while it waits adds one again', async ({ page }) => {
  await mount(page, 'infer-8-2');
  await page.click('button');
  await expect(app(page)).toHaveText('2');
  await page.click('button');
  await expect(app(page)).toHaveText('3');
});

test('S-infer-8.3 STALE_NEXT_READ: a plain read beside a write of the counter', async ({ page }) => {
  await mount(page, 'infer-8-3');
  await page.click('button');
  await page.click('button');
  await expect(app(page)).toHaveText('2:');
  await answer(page, 'resolve', 'add1', '');
  await answer(page, 'resolve', 'add2', '');
  await expect(app(page)).toHaveText('2:/1/2');
});

test('S-await-1.1 AWAIT_IN_EXPRESSION: an await inside the expression an action writes', async ({ page }) => {
  const opened = await mount(page, 'await-1-1');
  await page.click('button');
  await answer(page, 'resolve', 'checkout', 'r1');
  await expect(page.locator('p')).toHaveText('got r1');
  // A call that fails is caught by the action's own `catch`, as the scenario's program does
  await page.click('button');
  await answer(page, 'reject', 'checkout', 'declined');
  expect(await frame(page)).toBe('placegot r1');
  expect(opened.pageErrors).toEqual([]);
});

test('S-fail-1.1 UNHANDLED_FAILURE: a place for each of two error classes, and none for a third', async ({ page }) => {
  await mount(page, 'fail-1-1');
  await expect(app(page)).toHaveText('#1');
  await answer(page, 'reject', 'u:1', 'offline');
  // The failed template tests the error's class, and shows nothing for this one
  test.fail();
  expect(await frame(page)).not.toBe('#1');
});

test('S-fail-1.2 UNHANDLED_FAILURE: a place for one error class of three', async ({ page }) => {
  await mount(page, 'fail-1-2');
  // No user: the computed throws its NotFound, which the failed template has no place for
  await answer(page, 'resolve', 'u:1', null);
  test.fail();
  expect(await frame(page)).not.toBe('');
});

test('S-fail-2.3 UNHANDLED_FAILURE: a child that shows one error class of the value it is given', async ({ page }) => {
  await mount(page, 'fail-2-3');
  await answer(page, 'reject', 'v:a', 'offline');
  test.fail();
  expect(await frame(page)).not.toBe('');
});

test('S-fail-2.4 UNCAUGHT_ACTION_FAILURE: a handler of a child reads a prop that a loaded value fills', async ({
  page,
}) => {
  const opened = await mount(page, 'fail-2-4');
  await answer(page, 'resolve', 'v:a', 'A');
  await page.click('button');
  expect(await logged(page)).toEqual(['A']);
  // The next value fails to load: the child goes, and the failure is shown in its place
  await page.click('i');
  await answer(page, 'reject', 'v:b', 'offline');
  await expect(page.locator('p')).toHaveText('Error: offline');
  await expect(page.locator('button')).toHaveCount(0);
  expect(opened.pageErrors).toEqual([]);
});

test('S-guess-equation.4 GUESS_WHILE_LOADING: an optimistic value made while its value loads again', async ({
  page,
}) => {
  await mount(page, 'guess-equation-4');
  const likes = page.locator('.send');
  await answer(page, 'resolve', 'likes:1', 5);
  await expect(likes).toHaveText('5');
  await page.click('.next');
  await page.click('.send');
  await expect(likes).toHaveText('6');
  await answer(page, 'resolve', 'likes:2', 40);
  // The optimistic value was worked out from the old answer, and stays over the new one
  test.fail();
  expect(await likes.textContent()).toBe('41');
});

test('S-store-3.1 UNSTABLE_LIST_IDENTITY: rows without a key keep their elements', async ({ page }) => {
  await mount(page, 'store-3-1');
  await expect(app(page)).toHaveText('a!b!');
  await page.evaluate(() => void ((document.querySelector('p') as any).__first = true));
  await page.click('div');
  await expect(app(page)).toHaveText('a!c!');
  expect(await page.evaluate(() => (document.querySelector('p') as any).__first)).toBe(true);
});

test('S-surface-1.1 IO-2: a computed that logs runs once for each value', async ({ page }) => {
  await mount(page, 'surface-1-1');
  expect(await logged(page)).toEqual(['1']);
  await page.click('p');
  await expect(app(page)).toHaveText('2');
  expect(await logged(page)).toEqual(['1', '2']);
});

test('S-surface-1.3 SNAPSHOT_INITIALIZER: a signal that starts from a read of another signal', async ({ page }) => {
  await mount(page, 'surface-1-3');
  await expect(app(page)).toHaveText('a@x');
  await page.click('p');
  // `signal(form().email)` read `form` once
  test.fail();
  expect(await frame(page)).toBe('b@x');
});

test('S-region-6.2 E-9: a function that makes a signal, called in the view', async ({ page }) => {
  await mount(page, 'region-6-2');
  await expect(app(page)).toHaveText('1');
  await page.click('p');
  await expect(app(page)).toHaveText('2');
});
