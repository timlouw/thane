/**
 * Runs a tool of this folder on another computer of the network, one that does nothing else, over SSH.
 *
 *   bun bench/remote.ts setup <user@host>              once: finds Bun and Chrome there, and remembers the address
 *   bun bench/remote.ts run --label a --interleave b   as bench/run.ts, and so on for micro and first-paint
 *
 * The builds are made here. One connection takes the builds that the arguments name and the harness there, in a
 * folder of their own, prints what the tool prints as it prints it, and brings its results back into
 * `bench/results/remote/<time>-<tool>-<id>/`. A run waits there until the one before it has ended and the computer is idle,
 * so several can be started at once. The other computer needs an SSH server, Bun and Chrome (README.md, "On another
 * computer").
 *
 * This file is both sides: `bun remote.ts --there` is what runs over there.
 */
import { spawn, spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { cpus, homedir, release } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultChromePath } from './chrome.ts';

const benchDir = dirname(fileURLToPath(import.meta.url));

/** What `setup` found, kept out of the repository: the address is this network's */
interface Remote {
  /** The command that runs a command line over there: `ssh` with the address */
  connect: string[];
  /** Bun over there, as its shell reads it */
  bun: string;
}
const REMOTE_FILE = join(benchDir, '.remote.json');

/** What a run sends: the name of its folder, its files by path, and the tool with its arguments */
interface Job {
  name: string;
  files: Record<string, string>;
  playwright: string;
  tool: string;
  args: string[];
}

const TOOLS = ['run', 'micro', 'first-paint'];
/** The line that the results come back in, after everything the tool printed */
const RESULTS = '\u0001thane-results ';

const fail = (message: string): never => {
  console.error(`✖ ${message}`);
  process.exit(1);
};

/** Every file below `folder`, by its path from `from`, as text that a line of JSON can hold */
const filesOf = (folder: string, from: string): Record<string, string> => {
  if (!existsSync(folder)) return {};
  return Object.fromEntries(
    readdirSync(folder, { recursive: true, encoding: 'utf8' })
      .map((name) => join(folder, name))
      .filter((file) => statSync(file).isFile())
      .map((file) => [relative(from, file).replaceAll('\\', '/'), readFileSync(file).toString('base64')]),
  );
};

const writeFiles = (files: Record<string, string>, to: string): void => {
  for (const [name, content] of Object.entries(files)) {
    const file = join(to, name);
    // The names come from the other computer: none of them leaves the folder
    if (relative(to, file).startsWith('..')) throw new Error(`${name} is outside ${to}`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(content, 'base64'));
  }
};

// ---------------------------------------------------------------------------
// Here
// ---------------------------------------------------------------------------

/**
 * `source` as a command line that every shell reads the same way (sh, cmd and PowerShell): `bun -e` with the code in
 * base64, which holds no character that one of them changes
 */
const bunCommand = (bun: string, source: string): string =>
  `${bun} -e "eval(Buffer.from('${Buffer.from(source).toString('base64')}','base64').toString())"`;

/**
 * Puts a job's files in place and starts this file over there. The job is the first line of its input, which stays open
 * for as long as somebody here waits: its end ends the run
 */
const RECEIVE = `(async () => {
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const { dirname, join } = await import('node:path');
  const { homedir } = await import('node:os');
  const input = Bun.stdin.stream().getReader();
  const decoder = new TextDecoder();
  let text = '';
  while (!text.endsWith('\\n')) {
    const { value, done } = await input.read();
    if (done) return;
    text += decoder.decode(value, { stream: true });
  }
  const job = JSON.parse(text);
  const folder = join(homedir(), 'thane-bench', 'jobs', job.name);
  for (const [name, content] of Object.entries(job.files)) {
    const file = join(folder, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(content, 'base64'));
  }
  writeFileSync(join(folder, 'job.json'), JSON.stringify({ ...job, files: {} }));
  const run = Bun.spawn([process.execPath, 'bench/remote.ts', '--there'], { cwd: folder, stdio: ['ignore', 'inherit', 'inherit'] });
  void (async () => {
    while (!(await input.read()).done);
    run.kill();
  })();
  process.exit(await run.exited);
})()`;

const setup = (address: string[]): void => {
  const host = address.at(-1);
  if (!host) return void fail('usage: bun bench/remote.ts setup [options of ssh] <user@host>');
  // BatchMode: an unattended run fails where SSH would ask for a password or about a new host
  const connect = ['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=30', ...address];
  const ask = `import('node:os').then(({ cpus }) => console.log(JSON.stringify([Bun.version, process.platform, cpus()[0].model])))`;
  // A shell without a login does not read the file that Bun's installer adds its folder to
  for (const bun of ['bun', '~/.bun/bin/bun', '%USERPROFILE%\\.bun\\bin\\bun.exe']) {
    const { status, stdout, stderr } = spawnSync(connect[0]!, [...connect.slice(1), bunCommand(bun, ask)], {
      encoding: 'utf8',
    });
    if (status === 255) return void fail(`no connection to ${host}: ${stderr.trim()}`);
    const line = stdout.split('\n').find((text) => text.startsWith('['));
    if (status !== 0 || !line) continue;
    const [version, platform, processor] = JSON.parse(line) as string[];
    writeFileSync(REMOTE_FILE, `${JSON.stringify({ connect, bun } satisfies Remote, null, 2)}\n`);
    console.log(`✓ ${host}: ${processor}, ${platform}, Bun ${version}. Kept in bench/.remote.json`);
    if (version !== Bun.version) console.log(`⚠ Bun here is ${Bun.version}: install the same one there`);
    return;
  }
  fail(`${host} answers, and has no Bun where one is installed: https://bun.sh/docs/installation`);
};

const measure = async (tool: string, given: string[]): Promise<void> => {
  if (!existsSync(REMOTE_FILE)) fail('no computer is set up: bun bench/remote.ts setup <user@host>');
  const { connect, bun } = JSON.parse(readFileSync(REMOTE_FILE, 'utf8')) as Remote;
  const root = join(benchDir, '..');
  let args = given;
  if (tool === 'run' && !args.includes('--no-build')) {
    const built = spawnSync(process.execPath, [join(benchDir, 'run.ts'), ...args, '--build-only'], {
      cwd: root,
      stdio: 'inherit',
    });
    if (built.status !== 0) process.exit(1);
    args = [...args, '--no-build'];
  }
  const labels = args
    .flatMap((arg) => arg.split(','))
    .filter((name) => existsSync(join(benchDir, '.build', name, 'build-info.json')));
  if (!labels.length) fail('the arguments name no build of bench/.build');

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  // Two runs can start in one second, and each has a folder of its own over there
  const name = `${stamp}-${tool}-${crypto.randomUUID().slice(0, 4)}`;
  const sources = readdirSync(benchDir).filter((file) => file.endsWith('.ts'));
  const job: Job = {
    name,
    tool,
    args,
    playwright: JSON.parse(readFileSync(join(root, 'node_modules/@playwright/test/package.json'), 'utf8')).version,
    files: Object.assign(
      Object.fromEntries(
        sources.map((file) => [`bench/${file}`, readFileSync(join(benchDir, file)).toString('base64')]),
      ),
      filesOf(join(benchDir, 'css'), root),
      ...labels.map((label) => filesOf(join(benchDir, '.build', label), root)),
    ),
  };

  const out = join(benchDir, 'results', 'remote', name);
  mkdirSync(out, { recursive: true });
  const log = openSync(join(out, 'log.txt'), 'w');
  const child = spawn(connect[0]!, [...connect.slice(1), bunCommand(bun, RECEIVE)], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  child.stdin.write(`${JSON.stringify(job)}\n`);
  // Whole lines alone are printed, and the line of the results is kept
  let rest = '';
  let results: Record<string, string> | undefined;
  const line = (text: string): void => {
    if (text.startsWith(RESULTS)) return void (results = JSON.parse(text.slice(RESULTS.length)));
    writeSync(log, `${text}\n`);
    console.log(text);
  };
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    const lines = (rest + text).split('\n');
    rest = lines.pop()!;
    lines.forEach(line);
  });
  const printed = new Promise((done) => child.stdout.once('close', done));
  const code = await new Promise<number | null>((done) => child.once('error', () => done(255)).once('exit', done));
  await printed;
  if (rest) line(rest);
  closeSync(log);
  if (results) writeFiles(results, out);
  if (code !== 0) fail(`the run over there ended with ${code}; what it printed is in ${join(out, 'log.txt')}`);
  console.log(`\nResults: ${relative(root, out).replaceAll('\\', '/')}/`);
};

// ---------------------------------------------------------------------------
// There
// ---------------------------------------------------------------------------

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** The share of all processors that was busy over `ms` */
const busy = async (ms: number): Promise<number> => {
  const read = (): [number, number] => {
    let idle = 0;
    let all = 0;
    for (const { times } of cpus()) {
      idle += times.idle;
      all += times.user + times.nice + times.sys + times.irq + times.idle;
    }
    return [idle, all];
  };
  const [idle, all] = read();
  await sleep(ms);
  const [idleNow, allNow] = read();
  return allNow === all ? 0 : 1 - (idleNow - idle) / (allNow - all);
};

/** Waits for the run before this one: a file holds the number of the process that measures */
const takeTurn = async (root: string): Promise<() => void> => {
  const file = join(root, 'measuring');
  for (let told = false; ; told = true) {
    try {
      writeFileSync(file, String(process.pid), { flag: 'wx' });
      return () => rmSync(file, { force: true });
    } catch {
      try {
        process.kill(Number(readFileSync(file, 'utf8')), 0);
      } catch {
        // Its process is gone, or the file is: a run that was cut off
        rmSync(file, { force: true });
        continue;
      }
      if (!told) console.log('Waiting for the run before this one');
      await sleep(2000);
    }
  }
};

const there = async (): Promise<void> => {
  const folder = process.cwd();
  const root = join(homedir(), 'thane-bench');
  const job = JSON.parse(readFileSync(join(folder, 'job.json'), 'utf8')) as Job;
  let code = 1;
  let run: Bun.Subprocess | undefined;
  let done = (): void => {};
  const leave = (): void => {
    process.chdir(root);
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    done();
  };
  // Nobody waits for this run any more
  process.once('SIGTERM', () => {
    if (run) return run.kill();
    leave();
    process.exit(143);
  });
  done = await takeTurn(root);
  try {
    // One install for every run, in the folder above theirs
    const wanted = JSON.stringify({
      private: true,
      type: 'module',
      dependencies: { '@playwright/test': job.playwright },
    });
    const manifest = join(root, 'package.json');
    const installed = join(root, 'node_modules/@playwright/test/package.json');
    if (!existsSync(installed) || !existsSync(manifest) || readFileSync(manifest, 'utf8') !== wanted) {
      writeFileSync(manifest, wanted);
      const install = spawnSync(process.execPath, ['install', '--silent'], { cwd: root, stdio: 'inherit' });
      if (install.status !== 0) throw new Error('bun install failed');
    }
    const chrome = defaultChromePath();
    if (!chrome) throw new Error('no Chrome is installed here: https://www.google.com/chrome/, or set BENCH_CHROME');
    console.log(`${cpus()[0]?.model.trim()}, ${process.platform} ${release()}, Bun ${Bun.version}, ${chrome}`);

    // An idle computer is what this one is for. One that stays busy measures noise, and says so
    let load = await busy(2000);
    for (let tries = 0; load > 0.05 && tries < 60; tries++) {
      if (!tries) console.log(`Waiting for the computer to be idle: ${(load * 100).toFixed(0)}% of it is busy`);
      load = await busy(5000);
    }
    if (load > 0.05)
      throw new Error(`the computer has not been idle for five minutes: ${(load * 100).toFixed(0)}% busy`);

    run = Bun.spawn([process.execPath, `bench/${job.tool}.ts`, ...job.args], {
      cwd: folder,
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    code = await run.exited;
    console.log(`${RESULTS}${JSON.stringify(filesOf(join(folder, 'bench', 'results'), join(folder, 'bench')))}`);
  } catch (error) {
    console.log(`✖ ${error instanceof Error ? error.message : error}`);
  } finally {
    leave();
  }
  process.exitCode = code;
};

const [command = '', ...rest] = process.argv.slice(2);
if (command === '--there') await there();
else if (command === 'setup') setup(rest);
else if (TOOLS.includes(command)) await measure(command, rest);
else fail(`usage: bun bench/remote.ts setup <user@host>, or ${TOOLS.join(', ')} with the arguments of that tool`);
