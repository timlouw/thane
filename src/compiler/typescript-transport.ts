/**
 * How the TypeScript compiler is asked under Bun on Linux and macOS.
 *
 * TypeScript's own way there writes a question to the compiler's input and waits on its output, through the
 * descriptors that Node keeps on a child's streams (`stdout._handle.fd`). Bun's streams have none
 * (https://github.com/oven-sh/bun/issues/39747), so the API cannot start. It takes a transport of the caller's
 * in that case, and this is one: the compiler gets a socket as its input and its output, whose other end Bun gives
 * as a descriptor (`stdio[3]` of `Bun.spawn`). When Bun has the handles, this file goes, and nothing else changes.
 *
 * A message is what TypeScript's own channel writes, a MessagePack array of three: its kind, the method, and the
 * payload. TypeScript is pinned to one version in package.json, and so is this.
 */
import { closeSync, readSync, writeSync } from 'node:fs';
import * as fs from 'node:fs';
import * as module from 'node:module';
import * as path from 'node:path';
import * as url from 'node:url';
import type { SyncTransport } from 'typescript/sync/transport';

const REQUEST = 1;
const RESPONSE = 4;

const ARRAY_OF_3 = 0x93;
const BYTES_8 = 0xc4;
const BYTES_16 = 0xc5;
const BYTES_32 = 0xc6;

/** The native compiler of this platform, found as TypeScript's own `tsc` finds it */
const compilerPath = (): string => {
  const require = module.createRequire(import.meta.url);
  const typescript = path.dirname(require.resolve('typescript/package.json'));
  return require(path.join(typescript, 'lib', 'getExePath.js')).default({ fs, module, path, url });
};

/** A pause of `ms` milliseconds that holds this thread */
const pause = (ms: number): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Bun's end of the socket does not wait: a read before the answer is there is refused (EAGAIN). An answer takes
 * a tenth of a millisecond, so it is asked for again at once, and with pauses only when it takes longer.
 */
const waiting = (io: () => number): number => {
  for (let refused = 0; ; refused++) {
    try {
      return io();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') throw error;
      if (refused > 200) pause(refused > 1000 ? 1 : 0.05);
    }
  }
};

export const openTransport = (cwd: string, caseSensitive: boolean): SyncTransport => {
  const child = Bun.spawn(
    // `exec` makes the shell the compiler, with the socket as its input and its output
    [
      '/bin/sh',
      '-c',
      'exec "$0" "$@" <&3 >&3 3>&-',
      compilerPath(),
      '--api',
      '--cwd',
      cwd,
      `--useCaseSensitiveFileNames=${caseSensitive}`,
    ],
    { stdio: ['ignore', 'ignore', 'inherit', 'pipe'] },
  );
  // The command ends when its work is done, and the compiler with it: its input closes
  child.unref();
  const socket = child.stdio[3] as unknown as number;

  // What has been read and not yet asked for
  const buffer = Buffer.allocUnsafe(65_536);
  let from = 0;
  let to = 0;

  /** The next `length` bytes, in memory of their own: a syntax tree is read out of them for as long as it lives */
  const read = (length: number): Buffer => {
    const bytes = Buffer.allocUnsafeSlow(length);
    let filled = 0;
    while (filled < length) {
      if (from === to) {
        from = 0;
        to = waiting(() => readSync(socket, buffer));
        if (to === 0) throw new Error('The TypeScript compiler ended before it answered.');
      }
      const copied = buffer.copy(bytes, filled, from, to);
      from += copied;
      filled += copied;
    }
    return bytes;
  };

  const readBytes = (): Buffer => {
    const kind = read(1)[0];
    if (kind === BYTES_8) return read(read(1)[0]!);
    if (kind === BYTES_16) return read(read(2).readUInt16BE());
    if (kind === BYTES_32) return read(read(4).readUInt32BE());
    throw new Error(`The TypeScript compiler answered with a message of an unknown form (0x${kind?.toString(16)}).`);
  };

  const write = (bytes: Uint8Array): void => {
    for (let written = 0; written < bytes.length;) {
      written += waiting(() => writeSync(socket, bytes, written, bytes.length - written));
    }
  };

  const request = (method: string, payload: Uint8Array): Buffer => {
    // The method's name is shorter than 256 characters
    const head = Buffer.alloc(9 + method.length);
    head.set([ARRAY_OF_3, REQUEST, BYTES_8, method.length]);
    head.write(method, 4);
    head[4 + method.length] = BYTES_32;
    head.writeUInt32BE(payload.length, 5 + method.length);
    write(head);
    write(payload);

    const [form, kind] = read(2);
    if (form !== ARRAY_OF_3) throw new Error('The TypeScript compiler answered with a message of an unknown form.');
    readBytes(); // the method again
    const answer = readBytes();
    if (kind !== RESPONSE) throw new Error(answer.toString());
    return answer;
  };

  return {
    lastBytesSent: 0,
    lastBytesReceived: 0,
    requestSync: (method, payload) => request(method, Buffer.from(payload)).toString(),
    requestBinarySync: request,
    close() {
      child.kill();
      closeSync(socket);
    },
  };
};
