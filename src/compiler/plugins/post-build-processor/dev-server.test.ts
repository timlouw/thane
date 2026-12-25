import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { resolveRequestPath } from '../../utils/index.js';
import { DevServer, isAllowedHost, readRelayMessage } from './dev-server.js';

describe('Dev server request paths', () => {
  const dist = join(process.cwd(), 'some', 'dist');

  test('percent-encoded characters are decoded, so file names with spaces resolve', () => {
    expect(resolveRequestPath(dist, '/assets/My%20Logo%20-%20Big.png')).toBe(join(dist, 'assets', 'My Logo - Big.png'));
  });

  test('a path that escapes the output directory is refused, encoded or not', () => {
    expect(resolveRequestPath(dist, '/../secret.txt')).toBeNull();
    expect(resolveRequestPath(dist, '/..%2F..%2Fsecret.txt')).toBeNull();
  });

  test('a malformed escape sequence is refused instead of throwing', () => {
    expect(resolveRequestPath(dist, '/assets/%E0%A4%A')).toBeNull();
  });

  test('a path with a NUL in it is refused: the file system throws for one', () => {
    expect(resolveRequestPath(dist, '/%00')).toBeNull();
    expect(resolveRequestPath(dist, '/assets/logo.png%00.js')).toBeNull();
  });
});

describe('the host a request names', () => {
  test('localhost, the names under it and IP addresses', () => {
    for (const host of ['localhost', 'localhost:4200', 'LocalHost:4200', 'app.localhost', 'a.b.localhost:80']) {
      expect([host, isAllowedHost(host)]).toEqual([host, true]);
    }
    for (const host of ['127.0.0.1', '127.0.0.1:4200', '10.0.0.7:4200', '[::1]', '[::1]:4200', '[fe80::1]:4200']) {
      expect([host, isAllowedHost(host)]).toEqual([host, true]);
    }
  });

  test('a name that only looks like one of them is refused', () => {
    const hosts = ['attacker.example', 'localhost.attacker.example', 'notlocalhost', '127.0.0.1.attacker.example'];
    hosts.push('1.2.3.4.attacker.example:4200', 'localhost@attacker.example', 'attacker.example/localhost');
    hosts.push('attacker.example#localhost', 'attacker.example?localhost', 'not a host', '');
    for (const host of hosts) expect([host, isAllowedHost(host)]).toEqual([host, false]);
    expect(isAllowedHost(null)).toBe(false);
  });

  test('a name that was given is answered, written in any case', () => {
    const names = new Set(['my-machine.test']);
    expect(isAllowedHost('my-machine.test:4200', names)).toBe(true);
    expect(isAllowedHost('My-Machine.Test', names)).toBe(true);
    expect(isAllowedHost('sub.my-machine.test', names)).toBe(false);
  });
});

describe('a message a page relays', () => {
  const read = (message: object) => readRelayMessage(JSON.stringify(message));

  test('the fields the server prints, each as the type it has', () => {
    expect(
      read({ level: 'pageerror', message: 'boom', source: 'http://x/a.js', lineno: 3, colno: 4, stack: 'at a' }),
    ).toEqual({ level: 'pageerror', message: 'boom', source: 'http://x/a.js', lineno: 3, colno: 4, stack: 'at a' });
    // A field of another type is not read, and neither is one the server does not know
    expect(
      read({ level: 'error', message: { toString: 'x' }, source: 7, lineno: '3', colno: -1, stack: ['a'], more: 1 }),
    ).toEqual({
      level: 'error',
      message: undefined,
      source: undefined,
      lineno: undefined,
      colno: undefined,
      stack: undefined,
    });
    expect(read({ level: 'error', lineno: 1.5, colno: 1e99 })).toMatchObject({ lineno: undefined, colno: undefined });
  });

  test('what is not a relayed message is none', () => {
    expect(readRelayMessage('not json')).toBeNull();
    expect(readRelayMessage('null')).toBeNull();
    expect(readRelayMessage('"error"')).toBeNull();
    expect(readRelayMessage('[]')).toBeNull();
    expect(read({ message: 'no level' })).toBeNull();
    expect(read({ level: 'info', message: 'another level' })).toBeNull();
    expect(read({ level: ['error'], message: 'a level that is no text' })).toBeNull();
  });

  test('the characters a terminal obeys are removed; the newline and the tab stay', () => {
    const title = '\u001b]0;a title\u0007';
    const clear = '\u001b[2J\u001b[H';
    const message = read({
      level: 'error',
      message: `one${title}\n\ttwo${clear}\r\u0000\u0008\u007f\u009b31m`,
    })!.message;
    expect(message).toBe('one]0;a title\n\ttwo[2J[H31m');
    expect(read({ level: 'error', stack: `at a${clear}\nat b` })!.stack).toBe('at a[2J[H\nat b');
    // A file's address is one line
    expect(read({ level: 'error', source: 'http://x/a.js\n[THANE] forged\tline' })!.source).toBe(
      'http://x/a.js [THANE] forged line',
    );
  });

  test('a text is printed up to 8,000 characters', () => {
    const long = read({ level: 'error', message: 'm'.repeat(200_000), stack: 's'.repeat(8001) })!;
    expect(long.message).toBe('m'.repeat(8000) + '…');
    expect(long.stack).toBe('s'.repeat(8000) + '…');
    expect(read({ level: 'error', message: 'm'.repeat(8000) })!.message).toBe('m'.repeat(8000));
  });
});

describe('the browser-error relay names locations the way requests are resolved', () => {
  const dist = join(process.cwd(), 'some', 'dist');

  /** The lines the relay prints for one page error. */
  const relay = (source: string, stack?: string, message = 'boom'): string[] => {
    const server = new DevServer({ distDir: dist });
    const lines: string[] = [];
    const error = console.error;
    console.error = (...args: unknown[]) => lines.push(args.join(' '));
    try {
      (server as unknown as { logBrowserRelayMessage(message: object): void }).logBrowserRelayMessage({
        level: 'pageerror',
        message,
        source,
        lineno: 3,
        colno: 4,
        stack,
      });
    } finally {
      console.error = error;
    }
    return lines;
  };

  test('a file in the output directory, relative to it and decoded', () => {
    expect(relay('http://localhost:4200/assets/My%20File.js')).toEqual([
      '[THANE_BROWSER_ERROR] Uncaught boom',
      'source assets/My File.js:3:4',
      '',
    ]);
  });

  test('stack locations are shortened the same way', () => {
    expect(
      relay('http://localhost:4200/main.js', 'Error: x\n    at f (http://localhost:4200/chunk%201.js:5:6)'),
    ).toEqual(['[THANE_BROWSER_ERROR] Uncaught boom', 'source main.js:3:4', 'stack at chunk 1.js:5:6', '']);
  });

  test('a script from another origin keeps its file name', () => {
    expect(relay('file:///C:/x/lib.js')).toEqual(['[THANE_BROWSER_ERROR] Uncaught boom', 'source lib.js:3:4', '']);
  });

  test('the further lines of a message are indented, so none reads as a line of the server', () => {
    expect(
      relay('http://localhost:4200/main.js', undefined, 'boom\n[THANE_BROWSER_ERROR] forged\nsource x.js:1:1'),
    ).toEqual([
      '[THANE_BROWSER_ERROR] Uncaught boom\n  [THANE_BROWSER_ERROR] forged\n  source x.js:1:1',
      'source main.js:3:4',
      '',
    ]);
  });

  test('at most thirty lines of a stack are printed', () => {
    const stack = Array.from({ length: 80 }, (_, i) => `    at f (http://localhost:4200/chunk.js:${i + 1}:1)`).join(
      '\n',
    );
    const lines = relay('http://localhost:4200/main.js', stack).filter((line) => line.startsWith('stack '));
    expect(lines).toHaveLength(30);
    expect(lines[29]).toBe('stack at chunk.js:30:1');
  });

  test('the page script sends one text for a console.error, and clips what it sends', () => {
    const script = DevServer.injectBrowserRelayScript('<head></head>');
    expect(script).toContain("send({ level: 'error', message: args.map(serialize).join(' ') });");
    expect(script).toContain('text.length > 8000 ? text.slice(0, 8000)');
    expect(script).not.toContain('pageUrl');
  });
});

describe('a port that is taken', () => {
  test('with no terminal to ask for another, the server names the flag and exits with 1', () => {
    const taken = Bun.serve({ port: 0, fetch: () => new Response('') });
    try {
      const script =
        `import { DevServer } from ${JSON.stringify(join(import.meta.dir, 'dev-server.ts'))};` +
        `void new DevServer({ distDir: ${JSON.stringify(join(process.cwd(), 'some', 'dist'))} }).start(${taken.port});`;
      // Piped, as a script's or an agent's input is: there is no one to type a port
      const { status, stdout, stderr } = spawnSync(process.execPath, ['-e', script], {
        encoding: 'utf8',
        input: '',
        timeout: 30_000,
        env: { ...process.env, NO_COLOR: '1' },
      });
      expect(stdout + stderr).toContain(`Port ${taken.port} is already in use.`);
      expect(stdout + stderr).toContain('Start it on a free port: --port <number>.');
      expect(status).toBe(1);
    } finally {
      void taken.stop(true);
    }
  });
});
