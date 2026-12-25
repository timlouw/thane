/**
 * The browser of `thane build --prerender`: one that is on the machine already, started headless and driven over
 * its DevTools protocol. Thane depends on no browser package, and an app that does not prerender needs no browser.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { isInside, realPathOf } from '../../utils/index.js';

/** The variable that names the browser to use, for a machine whose browser is in no usual place */
export const BROWSER_VARIABLE = 'THANE_BROWSER';

/** Where Chrome, Edge and Chromium are installed, most usual first */
const usualPlaces = (env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string[] => {
  if (platform === 'win32') {
    const roots = [env['PROGRAMFILES'], env['PROGRAMFILES(X86)'], env['LOCALAPPDATA']].filter(Boolean) as string[];
    return [
      ...roots.map((root) => join(root, 'Google', 'Chrome', 'Application', 'chrome.exe')),
      ...roots.map((root) => join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
      ...roots.map((root) => join(root, 'Chromium', 'Application', 'chrome.exe')),
    ];
  }
  if (platform === 'darwin') {
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ];
  }
  const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'];
  const folders = [...(env['PATH'] ?? '').split(delimiter).filter(Boolean), '/snap/bin'];
  return names.flatMap((name) => folders.map((folder) => join(folder, name)));
};

/**
 * The browser a prerender uses: the one `THANE_BROWSER` names, else the first of Chrome, Edge and Chromium that
 * is installed where it usually is. Undefined when the machine has none.
 *
 * The variable is the machine's word, and Bun also reads one from the project's `.env`. So it names a program of
 * this machine by its whole path, and none in the project or on another machine (`\\\\server\\share`).
 */
export const findBrowser = (
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  exists: (file: string) => boolean = existsSync,
  projectRoot: string = process.cwd(),
): string | undefined => {
  const named = env[BROWSER_VARIABLE];
  if (named) {
    if (!isAbsolute(named) || /^[\\/]{2}/.test(named) || isInside(realPathOf(projectRoot), realPathOf(named))) {
      throw new Error(
        `${BROWSER_VARIABLE} is '${named}': give it the whole path of a browser installed on this machine, outside the project.`,
      );
    }
    return named;
  }
  return usualPlaces(env, platform).find(exists);
};

/** What a build says when it was asked to prerender on a machine without a browser */
export const NO_BROWSER =
  `--prerender needs Chrome, Edge or Chromium on this machine, and found none: install one, or set ` +
  `${BROWSER_VARIABLE} to a browser's executable.`;

type Listener = (params: any) => void;

/** One page of the browser */
export interface Tab {
  /**
   * Sends a DevTools command to the page, or to one of its workers by the session `Target.attachedToTarget`
   * gave it, and gives its result
   */
  send(method: string, params?: Record<string, unknown>, session?: string): Promise<any>;
  /** Hears an event of the page, or of a worker of it */
  on(event: string, listener: Listener): void;
  /** Why the browser is gone, once it is: the page went with it, and each command to it fails at once */
  readonly lost: Error | undefined;
  close(): Promise<void>;
}

export interface Browser {
  newTab(): Promise<Tab>;
  /** Ends the browser and removes its profile folder. Each command still waiting for an answer fails at once. */
  close(): Promise<void>;
}

const START_TIMEOUT = 20_000;

/** How long the browser gets to answer a command: a page busy with a script that does not end answers none */
const ANSWER_TIMEOUT = 10_000;

/** A command the browser did not answer in time */
export class NoAnswer extends Error {}

/** Waits for `promise` for up to `ms`, whatever it gives; the timer does not keep the build running after it */
const within = (promise: Promise<unknown>, ms: number): Promise<void> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.then(
      () => undefined,
      () => undefined,
    ),
    new Promise<void>((done) => {
      timer = setTimeout(done, ms);
    }),
  ]).finally(() => clearTimeout(timer));
};

/** The exit codes of a build that is interrupted, as a shell has them */
const INTERRUPTS = { SIGINT: 130, SIGTERM: 143 } as const;

/** A started browser process, and the folder of its profile */
interface Started {
  child: ChildProcess;
  profile: string;
  /** Settles when the process has ended, or never started */
  ended: Promise<void>;
  running(): boolean;
  /** Stops waiting for an interrupt of the build (endWithBuild) */
  release(): void;
}

/**
 * Ends the browser, after `grace` for it to end by itself, and removes its profile folder: on every way out of a
 * build, so that no process and no folder stay behind.
 */
const stop = async ({ child, profile, ended, running, release }: Started, grace: number): Promise<void> => {
  if (running()) await within(ended, grace);
  if (running()) {
    child.kill();
    await within(ended, 3000);
  }
  removeProfile(profile);
  release();
};

/**
 * Ends the browser first when the build is interrupted (Ctrl+C), and then the build. A second interrupt ends the
 * build at once.
 */
const endWithBuild = (started: Omit<Started, 'release'>): Started => {
  const signals = Object.keys(INTERRUPTS) as (keyof typeof INTERRUPTS)[];
  const release = (): void => signals.forEach((signal) => process.off(signal, interrupted));
  const interrupted = (signal: keyof typeof INTERRUPTS): void => {
    release();
    void stop(whole, 0).finally(() => process.exit(INTERRUPTS[signal]));
  };
  const whole: Started = { ...started, release };
  signals.forEach((signal) => process.on(signal, interrupted));
  return whole;
};

/** The browser's DevTools address, which it writes into its profile folder once it listens */
const devToolsAddress = async (profile: string, gone: () => boolean): Promise<string | null> => {
  const file = join(profile, 'DevToolsActivePort');
  for (let waited = 0; waited < START_TIMEOUT; waited += 50) {
    if (gone()) return null;
    if (existsSync(file)) {
      const [port, path] = readFileSync(file, 'utf8').split('\n');
      if (port && path) return `ws://127.0.0.1:${port.trim()}${path.trim()}`;
    }
    await Bun.sleep(50);
  }
  return null;
};

/** The longest path a socket can have on Linux and macOS, and what the browser puts after its temporary folder */
const SOCKET_PATH = 103;
const SOCKET = '/org.chromium.Chromium.XXXXXX/SingletonSocket';

/**
 * Where the browser puts its temporary files: in its profile, so that they go with it however the browser ends.
 * Outside Windows a socket is among them, whose path has to be short: a browser that cannot make it does not start,
 * so in a longer folder it keeps the system's.
 */
const temporaryFiles = (profile: string): NodeJS.ProcessEnv => {
  if (process.platform === 'win32') return { TEMP: profile, TMP: profile };
  return Buffer.byteLength(profile + SOCKET) <= SOCKET_PATH ? { TMPDIR: profile } : {};
};

const start = async (
  executable: string,
  origin: string,
  sandbox: boolean,
): Promise<(Started & { address: string }) | null> => {
  const profile = mkdtempSync(join(tmpdir(), 'thane-prerender-'));
  const child = spawn(
    executable,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-sync',
      '--disable-background-networking',
      '--disable-default-apps',
      '--mute-audio',
      '--window-size=1280,800',
      // The pages are the app's own files from the build's server: no other host has an address, and everything
      // else, a server on another port of this machine among it, is asked of a proxy that is not there
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--proxy-server=http://127.0.0.1:9',
      `--proxy-bypass-list=<-loopback>;${new URL(origin).host}`,
      // WebRTC goes past a proxy unless it is told not to
      '--webrtc-ip-handling-policy=disable_non_proxied_udp',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      ...(sandbox ? [] : ['--no-sandbox']),
      'about:blank',
    ],
    { stdio: 'ignore', env: { ...process.env, ...temporaryFiles(profile) } },
  );
  // An executable that is not there, or is no program, does not start
  let running = true;
  const ended = new Promise<void>((done) => {
    child.once('exit', () => done());
    child.once('error', () => done());
  }).then(() => {
    running = false;
  });
  const started = endWithBuild({ child, profile, ended, running: () => running });
  const address = await devToolsAddress(profile, () => !running);
  if (address) return { ...started, address };
  await stop(started, 0);
  return null;
};

/** The socket to the browser's DevTools, once it is open */
const connect = (address: string): Promise<WebSocket> =>
  new Promise((opened, failed) => {
    const socket = new WebSocket(address);
    const fail = (): void => {
      clearTimeout(timer);
      socket.close();
      failed(new Error(`--prerender could not reach the browser at ${address}.`));
    };
    const timer = setTimeout(fail, START_TIMEOUT);
    socket.addEventListener(
      'open',
      () => {
        clearTimeout(timer);
        opened(socket);
      },
      { once: true },
    );
    socket.addEventListener('error', fail, { once: true });
  });

/** The profile folder goes with the browser. Windows frees its files a moment after the process has ended. */
const removeProfile = (profile: string): void => {
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch {
    /* a folder of the system's temporary files, which the system clears */
  }
};

/**
 * Starts the browser, headless, with a profile of its own that is removed with it, for the pages of `origin`, the
 * build's own server, and no other address. On Linux a browser that does
 * not start in its sandbox (a container, a kernel without user namespaces) is started again without one: the only
 * pages it opens are the app's own, from this machine.
 */
export const launchBrowser = async (executable: string, origin: string): Promise<Browser> => {
  const started =
    (await start(executable, origin, true)) ??
    (process.platform === 'linux' ? await start(executable, origin, false) : null);
  if (!started) throw new Error(`--prerender could not start the browser at ${executable}.`);
  let socket: WebSocket;
  try {
    socket = await connect(started.address);
  } catch (error) {
    await stop(started, 0);
    throw error;
  }

  let nextId = 0;
  const waiting = new Map<number, { done: (result: any) => void; failed: (error: Error) => void }>();
  /** Each attached page's listeners, by its session and the event's name */
  const listeners = new Map<string, Listener[]>();
  /** The page each session of a worker (or a worker's worker) belongs to, by the session */
  const pageOf = new Map<string, string>();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data)) as {
      id?: number;
      result?: unknown;
      error?: { message: string };
      method?: string;
      params?: unknown;
      sessionId?: string;
    };
    if (message.id !== undefined) {
      const call = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) call?.failed(new Error(message.error.message));
      else call?.done(message.result);
    } else if (message.method) {
      const page = pageOf.get(message.sessionId ?? '') ?? message.sessionId ?? '';
      // A target attached to a page (a worker), and not a page the build attached to itself
      if (message.method === 'Target.attachedToTarget' && message.sessionId) {
        pageOf.set((message.params as { sessionId: string }).sessionId, page);
      }
      for (const listener of listeners.get(`${page} ${message.method}`) ?? []) {
        listener(message.params);
      }
    }
  });
  /** Why the browser is gone: from then on each command fails at once, as no answer can come */
  let lost: Error | undefined;
  const lose = (error: Error): void => {
    lost ??= error;
    for (const call of waiting.values()) call.failed(lost);
    waiting.clear();
  };
  socket.addEventListener('close', () => lose(new Error('--prerender lost its browser.')));
  void started.ended.then(() => lose(new Error('--prerender lost its browser: it ended.')));

  const send = (method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<any> =>
    new Promise((done, failed) => {
      if (lost) {
        failed(lost);
        return;
      }
      const id = ++nextId;
      const timer = setTimeout(() => {
        waiting.delete(id);
        failed(new NoAnswer(`the browser did not answer ${method} in ${ANSWER_TIMEOUT / 1000} s`));
      }, ANSWER_TIMEOUT);
      waiting.set(id, {
        done: (result) => {
          clearTimeout(timer);
          done(result);
        },
        failed: (error) => {
          clearTimeout(timer);
          failed(error);
        },
      });
      socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });

  let closing: Promise<void> | undefined;
  return {
    async newTab() {
      // A context of its own, as a new private window has: the page meets no storage, cookie or cache that
      // another page of the build left, and is opened as a first visit sees it
      const { browserContextId } = (await send('Target.createBrowserContext')) as { browserContextId: string };
      const dispose = (): Promise<void> =>
        send('Target.disposeBrowserContext', { browserContextId }).then(
          () => undefined,
          () => undefined,
        );
      let targetId: string;
      let sessionId: string;
      try {
        ({ targetId } = (await send('Target.createTarget', { url: 'about:blank', browserContextId })) as {
          targetId: string;
        });
        ({ sessionId } = (await send('Target.attachToTarget', { targetId, flatten: true })) as {
          sessionId: string;
        });
      } catch (error) {
        await dispose();
        throw error;
      }
      return {
        send: (method, params, session = sessionId) => send(method, params, session),
        on(event, listener) {
          const key = `${sessionId} ${event}`;
          listeners.set(key, [...(listeners.get(key) ?? []), listener]);
        },
        get lost() {
          return lost;
        },
        async close() {
          for (const key of [...listeners.keys()]) if (key.startsWith(`${sessionId} `)) listeners.delete(key);
          for (const [worker, page] of pageOf) if (page === sessionId) pageOf.delete(worker);
          await send('Target.closeTarget', { targetId }).catch(() => undefined);
          await dispose();
        },
      };
    },
    close() {
      closing ??= (async () => {
        await within(send('Browser.close'), 2000);
        lose(new Error('--prerender closed its browser.'));
        socket.close();
        await stop(started, 3000);
      })();
      return closing;
    },
  };
};
