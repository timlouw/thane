/**
 * The browser of `thane build --prerender` (browser.ts) on the ways it can end: that it leaves no process and no
 * profile folder behind, and that nothing waits for an answer from a browser that is gone. These start the
 * machine's browser, and are skipped where there is none.
 */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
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
  test('reaches the server of its build, and no other one on this machine', async () => {
    const asked: string[] = [];
    const serve = (name: string) =>
      Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch: (request) => {
          asked.push(name);
          return new Response(new URL(request.url).pathname, { headers: { 'Access-Control-Allow-Origin': '*' } });
        },
      });
    const own = serve('own');
    const other = serve('other');
    // WebRTC asks a server for the page's address over UDP, past what a proxy sees, and WebTransport is UDP alone
    const udp = await Bun.udpSocket({ hostname: '127.0.0.1', socket: { data: () => void asked.push('udp') } });
    const browser = await launchBrowser(findBrowser()!, own.url.origin);
    try {
      const tab = await browser.newTab();
      await tab.send('Page.navigate', { url: own.url.href });
      const read = async (url: string): Promise<unknown> => {
        const { result } = (await tab.send('Runtime.evaluate', {
          expression: `fetch(${JSON.stringify(url)}, { mode: 'cors' }).then((r) => r.text(), () => 'refused')`,
          awaitPromise: true,
        })) as { result: { value: unknown } };
        return result.value;
      };
      expect(await read(`${own.url.origin}/mine`)).toBe('/mine');

      expect(await read(`http://127.0.0.1:${other.port}/theirs`)).not.toBe('/theirs');
      expect(await read(`http://localhost:${other.port}/theirs`)).toBe('refused');
      await tab.send('Runtime.evaluate', {
        expression: `new Promise((done) => {
          const connection = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${udp.port}' }] });
          connection.onicegatheringstatechange = () => connection.iceGatheringState === 'complete' && done();
          connection.createDataChannel('x');
          connection.createOffer().then((offer) => connection.setLocalDescription(offer));
          setTimeout(done, 1500);
        })`,
        awaitPromise: true,
      });
      const { result } = (await tab.send('Runtime.evaluate', {
        expression: `new WebTransport('https://127.0.0.1:${udp.port}/').ready.then(() => 'open', () => 'refused')`,
        awaitPromise: true,
      })) as { result: { value: unknown } };
      expect(result.value).toBe('refused');
      expect(asked).not.toContain('other');
      expect(asked).not.toContain('udp');
    } finally {
      await browser.close();
      own.stop(true);
      other.stop(true);
      udp.close();
    }
  }, 30_000);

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
        await expect(launchBrowser(findBrowser()!, 'http://127.0.0.1:9')).rejects.toThrow(
          '--prerender could not reach the browser at ws://',
        );
      });
      expect(left).toEqual([]);
    } finally {
      globalThis.WebSocket = Socket;
    }
  }, 30_000);

  test('a build that is interrupted ends its browser, removes the profile, and then ends', async () => {
    const left = await leftIn(async () => {
      const module = pathToFileURL(join(import.meta.dir, 'browser.ts')).href;
      const script = `import { findBrowser, launchBrowser } from ${JSON.stringify(module)};
        await launchBrowser(findBrowser(), 'http://127.0.0.1:9');
        // Windows has no signal to send: what Ctrl+C gives the process there is this event
        if (process.platform === 'win32') process.emit('SIGINT', 'SIGINT');
        else process.kill(process.pid, 'SIGINT');
        setTimeout(() => process.exit(1), 10_000);`;
      const build = Bun.spawn([process.execPath, '-e', script], { env: { ...process.env }, stderr: 'inherit' });
      expect(await build.exited).toBe(130);
    });
    expect(left).toEqual([]);
  }, 30_000);

  test('a command waiting for its answer, and one sent later, fail at once when the browser is gone', async () => {
    const left = await leftIn(async () => {
      const browser = await launchBrowser(findBrowser()!, 'http://127.0.0.1:9');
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
