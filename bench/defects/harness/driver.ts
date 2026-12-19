/**
 * Drives a built app in Chromium: serves its `dist`, opens a fresh page for each test and hands the test the
 * `app` of harness/app.ts. A test fails on its first expectation that does not hold, and on any error the page
 * did not catch (an unhandled rejection is one).
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { type Browser, type Page, chromium } from '@playwright/test';
import type { App, Test } from './app.ts';

const TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.json': 'application/json',
  '.map': 'application/json',
};
const collapse = (text: string | null): string => (text ?? '').replace(/\s+/g, ' ').trim();

/** An expectation that did not hold, in words an agent can act on */
export class Failure extends Error {}

export interface Served {
  url: string;
  close(): void;
}

export function serve(distArg: string): Served {
  const dist = resolve(distArg);
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(request) {
      const path = decodeURIComponent(new URL(request.url).pathname);
      const file = join(dist, path === '/' ? 'index.html' : path);
      if (!(file === dist || file.startsWith(dist + sep)) || !existsSync(file) || !statSync(file).isFile()) {
        return new Response('not found', { status: 404 });
      }
      return new Response(readFileSync(file), {
        headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' },
      });
    },
  });
  return { url: `http://127.0.0.1:${server.port}/`, close: () => void server.stop(true) };
}

export const launch = (): Promise<Browser> => chromium.launch();

export interface Outcome {
  ok: boolean;
  error?: string;
  /** the warnings and errors the page wrote to its console */
  logs: string[];
}

declare global {
  var __backend: {
    pending(): string[];
    asked(): string[];
    land(key: string, value: unknown): void;
    fail(key: string, message: string): void;
    feeding(): string[];
    push(key: string, value: unknown): number;
  };
}

const makeApp = (page: Page): App => {
  const at = (id: string): string => `[data-testid="${id}"]`;
  // Two frames and a task: the page has painted what it was going to, however busy the machine is
  const settle = (): Promise<void> =>
    page.evaluate(
      () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 30)))),
    );
  const pending = (): Promise<string[]> => page.evaluate(() => globalThis.__backend.pending());
  const shown = (text: string | null): string => (text === null ? 'nothing (no such element)' : `"${text}"`);
  const startsWith = (text: string): RegExp => new RegExp(`^\\s*${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);

  const app: App = {
    async click(id, nth = 0) {
      await page.locator(at(id)).nth(nth).click();
      await settle();
    },
    async clickText(id, text) {
      await page.locator(at(id), { hasText: text }).first().click();
      await settle();
    },
    async clickNear(anchor, text, id) {
      // the nearest ancestor of the anchor that holds no other element of the anchor's kind
      await page
        .locator(at(anchor), { hasText: startsWith(text) })
        .first()
        .locator(`xpath=ancestor-or-self::*[count(.//*[@data-testid="${anchor}"]) <= 1][.//*[@data-testid="${id}"]][1]`)
        .locator(at(id))
        .first()
        .click();
      await settle();
    },
    async type(id, value) {
      await page.locator(at(id)).first().fill(value);
      await settle();
    },
    async text(id) {
      await settle();
      const found = page.locator(at(id));
      return (await found.count()) > 0 ? collapse(await found.first().textContent()) : null;
    },
    async see(id, ...parts) {
      const text = await app.text(id);
      for (const part of parts) {
        if (text === null || !text.includes(part)) {
          throw new Failure(`expected [${id}] to show "${part}", it shows ${shown(text)}`);
        }
      }
    },
    async notSee(id, ...parts) {
      const text = await app.text(id);
      for (const part of parts) {
        if (text !== null && text.includes(part)) {
          throw new Failure(`expected [${id}] not to show "${part}", it shows "${text}"`);
        }
      }
    },
    async reads(id, expected) {
      const text = await app.text(id);
      if (text !== expected) throw new Failure(`expected [${id}] to read "${expected}", it shows ${shown(text)}`);
    },
    async rows(id, expected) {
      await settle();
      const rows = (await page.locator(at(id)).allTextContents()).map(collapse);
      if (JSON.stringify(rows) !== JSON.stringify(expected)) {
        throw new Failure(`expected [${id}] rows ${JSON.stringify(expected)}, got ${JSON.stringify(rows)}`);
      }
    },
    async gone(id) {
      const text = await app.text(id);
      if (text !== null) throw new Failure(`expected no [${id}], there is one showing "${text}"`);
    },
    async attribute(id, text, name, expected) {
      await settle();
      const found = page.locator(at(id), { hasText: text });
      if ((await found.count()) === 0) throw new Failure(`expected a [${id}] showing "${text}", there is none`);
      const value = await found.first().getAttribute(name);
      if (value !== expected) {
        throw new Failure(
          `expected the [${id}] showing "${text}" to have ${expected === null ? `no ${name}` : `${name}="${expected}"`}, it has ${value === null ? `no ${name}` : `${name}="${value}"`}`,
        );
      }
    },
    async countWith(id, name, value, expected) {
      await settle();
      const count = await page.locator(`${at(id)}[${name}="${value}"]`).count();
      if (count !== expected) {
        throw new Failure(`expected ${expected} [${id}] with ${name}="${value}", there are ${count}`);
      }
    },
    async value(id, expected) {
      await settle();
      const found = page.locator(at(id));
      if ((await found.count()) === 0) throw new Failure(`expected a [${id}] field, there is none`);
      const value = await found.first().inputValue();
      if (value !== expected) throw new Failure(`expected [${id}] to hold "${expected}", it holds "${value}"`);
    },
    async enabled(id, expected) {
      await settle();
      const found = page.locator(at(id));
      const state = expected ? 'enabled' : 'disabled';
      if ((await found.count()) === 0) throw new Failure(`expected an ${state} [${id}], there is none`);
      if ((await found.first().isEnabled()) !== expected) {
        throw new Failure(`expected [${id}] to be ${state}, it is ${expected ? 'disabled' : 'enabled'}`);
      }
    },
    async land(key, value) {
      await settle();
      await page.evaluate(([k, v]) => globalThis.__backend.land(k as string, v), [key, value] as const);
      await settle();
    },
    async fail(key, message) {
      await settle();
      await page.evaluate(([k, m]) => globalThis.__backend.fail(k, m), [key, message] as const);
      await settle();
    },
    async landIfAsked(key, value) {
      await settle();
      if ((await pending()).includes(key)) await app.land(key, value);
    },
    async inAir(key) {
      await settle();
      const flying = await pending();
      if (!flying.includes(key)) {
        throw new Failure(`expected a request ${key} in the air; in the air: ${JSON.stringify(flying)}`);
      }
    },
    async nothingInAir() {
      await settle();
      const flying = await pending();
      if (flying.length > 0) throw new Failure(`expected no request in the air; in the air: ${JSON.stringify(flying)}`);
    },
    async askedTimes(key, times) {
      await settle();
      const asked = (await page.evaluate(() => globalThis.__backend.asked())).filter((k) => k === key).length;
      if (asked !== times) throw new Failure(`expected ${key} asked ${times} time(s), it was asked ${asked}`);
    },
    async push(key, value) {
      await settle();
      await page.evaluate(([k, v]) => globalThis.__backend.push(k as string, v), [key, value] as const);
      await settle();
    },
    async feeding(expected) {
      await settle();
      const open = await page.evaluate(() => globalThis.__backend.feeding());
      if (JSON.stringify([...open].sort()) !== JSON.stringify([...expected].sort())) {
        throw new Failure(
          `expected the open feeds to be ${JSON.stringify(expected)}, they are ${JSON.stringify(open)}`,
        );
      }
    },
  };
  return app;
};

/**
 * One test on a fresh page of the app. `caught` matches the console error by which a framework reports an error
 * that it caught and the app did not handle (ArmFacts.caught): such an error counts as one the page did not catch
 */
export async function runTest(browser: Browser, url: string, test: Test, caught?: RegExp): Promise<Outcome> {
  const page = await browser.newPage();
  page.setDefaultTimeout(3000);
  const uncaught: string[] = [];
  const logs: string[] = [];
  page.on('pageerror', (error) => uncaught.push(`uncaught: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'warning' && message.type() !== 'error') return;
    const text = message.text();
    logs.push(`${message.type()}: ${text.split('\n').slice(0, 6).join('\n  ')}`);
    if (message.type() === 'error' && caught?.test(text)) uncaught.push(`uncaught: ${text.split('\n')[0]}`);
  });
  try {
    await page.goto(url);
    await page
      .waitForFunction(() => globalThis.__backend !== undefined, null, { timeout: 5000 })
      .catch(() => undefined);
    await test.run(makeApp(page));
    if (uncaught.length > 0) throw new Failure(uncaught.join(' | '));
    return { ok: true, logs };
  } catch (thrown) {
    const message = thrown instanceof Failure ? thrown.message : String((thrown as Error).message).split('\n')[0]!;
    const also = thrown instanceof Failure || uncaught.length === 0 ? '' : ` (page: ${uncaught.join(' | ')})`;
    return { ok: false, logs, error: `${message}${also}` };
  } finally {
    await page.close();
  }
}
