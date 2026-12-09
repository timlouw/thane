/// <reference types="node" />

import { expect, test, type Page } from '@playwright/test';
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
// The app is copied into the ignored build folder, so that the test can change its files. It is a project of
// its own there (its tsconfig.json comes with it), so the dev server's type check reads the files as they change
const source = resolve(repoRoot, 'e2e', 'hot-app');
const app = resolve(repoRoot, 'e2e', '.build', 'hot-src');
// E2E_PORT_BASE + 146, next to the browser-error dev server (playwright.config.ts)
const port = (process.env.E2E_PORT_BASE ? Number(process.env.E2E_PORT_BASE) : 4173) + 146;

const waitFor = async (predicate: () => boolean, timeoutMs: number): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for condition');
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 100));
  }
};

/** Change a file of the copied app, as an editor saves it: `from` to `to`, and `also`'s pair in the same save */
const change = (file: string, from: string, to: string, also?: [string, string]): void => {
  const path = resolve(app, file);
  let text = readFileSync(path, 'utf8');
  for (const [a, b] of [[from, to], ...(also ? [also] : [])] as [string, string][]) {
    if (!text.includes(a)) throw new Error(`${file} does not contain ${a}`);
    text = text.replace(a, b);
  }
  writeFileSync(path, text);
};

const marker = (page: Page) => page.evaluate(() => (window as unknown as { __hotMarker?: string }).__hotMarker);

test.describe('hot updates', () => {
  test('a changed component, store or stylesheet is swapped in the open page with its state; the entry reloads it', async ({
    browserName,
    page,
  }) => {
    test.skip(browserName !== 'chromium', 'The dev server is covered once, in chromium.');
    rmSync(app, { recursive: true, force: true });
    cpSync(source, app, { recursive: true });

    const child = spawn(
      'bun',
      [
        './dist/compiler/cli/thane.js',
        'dev',
        '--entry',
        './e2e/.build/hot-src/main.ts',
        '--html',
        './e2e/.build/hot-src/index.html',
        '--out',
        './e2e/.build/hot',
        '--port',
        String(port),
      ],
      { cwd: repoRoot, stdio: 'pipe' },
    );
    let output = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => (output += chunk));
    child.stderr.on('data', (chunk: string) => (output += chunk));

    try {
      await waitFor(() => output.includes(`Server running at http://localhost:${port}/`), 30_000);
      await page.goto(`http://localhost:${port}/`);
      const label = page.locator('.hot-label-text');
      await expect(label).toHaveText('v1 1');
      await expect(label).toHaveCSS('color', 'rgb(0, 0, 255)');

      // State the swap must keep: a value on the page, a signal the app's store holds, the label's own signal
      // and its file's, and the app's own signal
      await page.evaluate(() => ((window as unknown as { __hotMarker: string }).__hotMarker = 'kept'));
      await page.locator('.hot-click').click();
      await page.locator('.hot-click').click();
      await expect(page.locator('.hot-clicks')).toHaveText('2');
      for (let i = 0; i < 3; i++) await page.locator('.hot-tap').click();
      await page.locator('.hot-open').click();
      const state = async (taps: string, total: string, opened: string, clicks = '2'): Promise<void> => {
        await expect(page.locator('.hot-taps')).toHaveText(taps);
        await expect(page.locator('.hot-total')).toHaveText(total);
        await expect(page.locator('.hot-opened')).toHaveText(opened);
        await expect(page.locator('.hot-clicks')).toHaveText(clicks);
      };
      await state('3', '3', '1');

      // The component's file changes: its instance is mounted again with the new code and styles, from its state
      change('label.ts', 'v1 ${props.n}', 'v2 ${props.n}');
      await expect(label).toHaveText('v2 1', { timeout: 15_000 });
      await state('3', '3', '1');
      change('label.ts', 'rgb(0, 0, 255)', 'rgb(255, 0, 0)');
      await expect(label).toHaveCSS('color', 'rgb(255, 0, 0)', { timeout: 15_000 });
      expect(await marker(page)).toBe('kept');
      await state('3', '3', '1');
      await page.locator('.hot-tap').click();
      await state('4', '4', '1');
      expect(output).toContain('Updated label.ts');

      // The label, which ran again, loads a module the page has not loaded: the page loads it for the label
      await page.locator('.hot-more').click();
      await expect(page.locator('.hot-more-text')).toHaveText('m1');

      // The parent's file changes: it is mounted again from its state, and the label it mounts from the label's
      change('app.ts', '>a1<', '>a2<');
      await expect(page.locator('.hot-title')).toHaveText('a2', { timeout: 15_000 });
      await state('4', '4', '1');
      await expect(label).toHaveText('v2 1');
      expect(await marker(page)).toBe('kept');
      await page.locator('.hot-click').click();
      await expect(page.locator('.hot-clicks')).toHaveText('3');
      // The update was compiled with the types of its own build: the binding that calls a plain function of the
      // store still follows the signal the function reads
      await expect(page.locator('.hot-clicks-label')).toHaveText('c3');

      // The store changes: it runs again, keeping its signals' values, and so does the component file that
      // imports it, which reads the new step. The file of the page that is not loaded yet imports it too: that
      // one is left out, and the open page stays
      change('store.ts', 'step = 1', 'step = 5');
      await expect.poll(() => output, { timeout: 15_000 }).toContain('Updated store.ts, app.ts, page.ts');
      await state('4', '4', '1', '3');
      await page.locator('.hot-click').click();
      await state('4', '4', '1', '8');
      await expect(page.locator('.hot-clicks-label')).toHaveText('c8');
      expect(await marker(page)).toBe('kept');

      // That page's own file changes before the page has loaded it: nothing runs, and the open page stays
      change('page.ts', '>p1 ', '>p2 ');
      await expect.poll(() => output, { timeout: 15_000 }).toMatch(/Updated page\.ts\s/);

      // The app's stylesheet file changes: the app's sheet is replaced, and the app keeps its state
      await expect(page.locator('.hot-title')).toHaveCSS('color', 'rgb(0, 128, 0)');
      change('app.css', 'rgb(0, 128, 0)', 'rgb(128, 0, 128)');
      await expect(page.locator('.hot-title')).toHaveCSS('color', 'rgb(128, 0, 128)', { timeout: 15_000 });
      await state('4', '4', '1', '8');
      expect(await marker(page)).toBe('kept');

      // The stylesheet of a module that registers global styles changes: the module runs again and its sheet
      // is replaced, so the rule it no longer has is gone, and the page has as many sheets as it had
      const sheets = () => page.evaluate(() => document.adoptedStyleSheets.length);
      const sheetsAtFirst = await sheets();
      await expect(page.locator('.hot-clicks')).toHaveCSS('letter-spacing', '2px');
      await expect(page.locator('.hot-total')).toHaveCSS('letter-spacing', '1px');
      change('theme.css', '.hot-clicks', '.hot-opened');
      await expect(page.locator('.hot-opened')).toHaveCSS('letter-spacing', '2px', { timeout: 15_000 });
      await expect(page.locator('.hot-clicks')).toHaveCSS('letter-spacing', 'normal');
      await expect(page.locator('.hot-total')).toHaveCSS('letter-spacing', '1px');
      expect(await sheets()).toBe(sheetsAtFirst);
      await state('4', '4', '1', '8');
      expect(await marker(page)).toBe('kept');

      // The module changes, and registers one sheet where it registered two: the second one is gone
      change('theme.ts', '.hot-total {', '.hot-title {', ['  theme,\n', '']);
      await expect(page.locator('.hot-title')).toHaveCSS('letter-spacing', '1px', { timeout: 15_000 });
      await expect(page.locator('.hot-total')).toHaveCSS('letter-spacing', 'normal');
      await expect(page.locator('.hot-opened')).toHaveCSS('letter-spacing', 'normal');
      expect(await sheets()).toBe(sheetsAtFirst - 1);
      await state('4', '4', '1', '8');
      expect(await marker(page)).toBe('kept');

      // The page loads now, from the build the open page came from, and takes its part of the updates that
      // passed it by: it shows its new text, and reads the store the rest of the page reads (its count, its step)
      await page.locator('#load-page').click();
      await expect(page.locator('.hot-page-text')).toHaveText('p2 8 by 5');
      await page.locator('.hot-page-click').click();
      await expect(page.locator('.hot-page-text')).toHaveText('p2 13 by 5');
      await state('4', '4', '1', '13');
      expect(await marker(page)).toBe('kept');
      // Loaded, it is swapped as any component file is
      change('page.ts', '>p2 ', '>p3 ');
      await expect(page.locator('.hot-page-text')).toHaveText('p3 13 by 5', { timeout: 15_000 });
      expect(await marker(page)).toBe('kept');

      // The label now reads a binding of thane that no module of the page imported, which the page does not
      // have: the page reloads, and starts from the new code
      change('label.ts', 'css, signal }', 'css, signal, untrack }', [
        'const taps = signal(0);',
        'const taps = signal(untrack(() => 0));',
      ]);
      await expect(page.locator('.hot-clicks')).toHaveText('0', { timeout: 15_000 });
      expect(await marker(page)).toBeUndefined();
      await expect(label).toHaveText('v2 1');
      await state('0', '0', '0', '0');

      // The entry changes: the page reloads, and starts from the new code
      await page.evaluate(() => ((window as unknown as { __hotMarker: string }).__hotMarker = 'kept'));
      change('main.ts', "'hot 1'", "'hot 2'");
      await expect(page).toHaveTitle('hot 2', { timeout: 15_000 });
      expect(await marker(page)).toBeUndefined();
      await expect(label).toHaveText('v2 1');
      await state('0', '0', '0', '0');
      await expect(page.locator('.hot-title')).toHaveText('a2');
    } finally {
      await stopChild(child);
      rmSync(app, { recursive: true, force: true });
    }
  });
});

const stopChild = async (child: ChildProcessWithoutNullStreams): Promise<void> => {
  if (child.killed || child.exitCode !== null) return;
  await new Promise<void>((resolvePromise) => {
    child.once('exit', () => resolvePromise());
    child.kill();
  });
};
