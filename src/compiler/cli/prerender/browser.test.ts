/**
 * The browser of `thane build --prerender` (browser.ts) on the ways it can end: that it leaves no process and no
 * profile folder behind, and that nothing waits for an answer from a browser that is gone. These start the
 * machine's browser, and are skipped where there is none.
 */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findBrowser, launchBrowser } from './browser.js';

/** Runs `run` with the system's temporary folder one of its own, and gives what is left in it afterwards */
const leftIn = async (run: () => Promise<void>): Promise<string[]> => {
  const temp = mkdtempSync(join(tmpdir(), 'thane-prerender-test-'));
  const saved = { TEMP: process.env['TEMP'], TMP: process.env['TMP'], TMPDIR: process.env['TMPDIR'] };
  try {
    for (const key of Object.keys(saved)) process.env[key] = temp;
    await run();
    return readdirSync(temp);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
};

describe.skipIf(!findBrowser())('the browser of a prerender', () => {
  test('one that cannot be reached is ended, and its profile removed', async () => {
    const Socket = globalThis.WebSocket;
    // A socket that fails to open, as one does to a browser that stopped listening
    globalThis.WebSocket = class extends EventTarget {
      constructor() {
        super();
        setTimeout(() => this.dispatchEvent(new Event('error')));
      }
      close(): void {}
    } as unknown as typeof WebSocket;
    try {
      const left = await leftIn(async () => {
        await expect(launchBrowser(findBrowser()!)).rejects.toThrow('--prerender could not reach the browser at ws://');
      });
      expect(left).toEqual([]);
    } finally {
      globalThis.WebSocket = Socket;
    }
  }, 30_000);

  test('a command waiting for its answer, and one sent later, fail at once when the browser is gone', async () => {
    const left = await leftIn(async () => {
      const browser = await launchBrowser(findBrowser()!);
      const tab = await browser.newTab();
      const waiting = tab.send('Runtime.evaluate', { expression: 'new Promise(() => {})', awaitPromise: true });
      const answer = waiting.then(
        () => 'answered',
        (error: Error) => error.message,
      );
      await browser.close();
      expect(await answer).toBe('--prerender closed its browser.');
      expect(tab.lost?.message).toBe('--prerender closed its browser.');
      const started = Date.now();
      await expect(tab.send('Page.enable')).rejects.toThrow('--prerender closed its browser.');
      expect(Date.now() - started).toBeLessThan(100);
      // A second close has nothing more to do
      await browser.close();
    });
    expect(left).toEqual([]);
  }, 30_000);
});
