/**
 * Keeps a finished run: copies what the agent left into a results folder, and with it what its session cost.
 *
 * The session is read from its transcript, a file of JSON lines as the agent's client writes one for a session: each
 * line of the model's has the message's `usage` (tokens by billing class) and its tool calls. From those come the
 * tokens, the cost at list prices, the tool calls, and the audit: every absolute path a tool call named outside
 * the run directory, and every tool that is not a file, search or shell tool, those the model's provider runs
 * included (a client may offer a session a second model to ask for advice). The prompt forbids both, and
 * nothing but the prompt stops them, so a run with either is looked at by hand before it counts. One path outside
 * is the session's own: when a command prints more than the client shows, the client saves the output in a
 * `tool-results` folder beside the transcripts and the agent reads it there, and the output of a command it
 * moved to the background is in a `tasks` folder it keeps for the session. The audit names both as that.
 *
 * The copy leaves out what the harness made (packages, build, prompt, commands, tests, brief, guide) and writes
 * the run directory's path out of the run log and the reply, so a result names no machine.
 *
 * A set's results folder is named for the size of its model and the day (`large-2026-12-10`), and a session is
 * priced, and named in what is kept, by that size.
 *
 * Usage: bun bench/defects/harness/collect.ts <run dir> <transcript.jsonl> <results runs dir>
 */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import type { Session } from './score.ts';

/**
 * US dollars per million tokens (list prices, 2026-11-03), by the size of the model a set was run with: input,
 * output, cache read, cache write for 5 minutes and for an hour
 */
const PRICES: Record<string, { input: number; output: number; read: number; write5m: number; write1h: number }> = {
  large: { input: 4, output: 20, read: 0.2, write5m: 5, write1h: 8 },
  mid: { input: 2, output: 10, read: 0.1, write5m: 2.5, write1h: 4 },
  small: { input: 0.1, output: 0.5, read: 0.01, write5m: 0.125, write1h: 0.2 },
};

/** The tools a session may use: files, search and a shell. `SubagentHandback` is how a session gives its reply */
const ALLOWED_TOOLS = new Set(['Read', 'Write', 'Edit', 'Glob', 'Grep', 'Bash', 'PowerShell', 'SubagentHandback']);
/** `.angular` is the Angular CLI's build cache */
const LEFT_OUT = new Set([
  'node_modules',
  '.build',
  '.angular',
  '.prompt',
  'check',
  'test',
  'tests',
  'BRIEF.md',
  'AGENTS.md',
]);

interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number };
}
interface Block {
  type: string;
  id?: string;
  name?: string;
  text?: string;
  input?: Record<string, unknown>;
}
interface Line {
  type?: string;
  timestamp?: string;
  message?: { id?: string; model?: string; usage?: Usage; content?: Block[] | string };
}

/** A path as the audit compares it: forward slashes, lower case, `c:/…` for a POSIX shell's `/c/…` */
const plain = (path: string): string =>
  path
    .replace(/\\+/g, '/')
    .replace(/^\/([a-z])\//i, '$1:/')
    .toLowerCase()
    .replace(/\/+$/, '');

/** An absolute path in a shell command: `C:\…`, `C:/…` or `/c/…` */
const ABSOLUTE = /(?:[A-Za-z]:[\\/]|\/[a-z]\/)[^\s"'`;|&<>()]*/g;

export function readSession(transcript: string, runDir: string, size: string): Session & { reply: string } {
  const lines = readFileSync(transcript, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Line);
  const home = plain(resolve(runDir));
  const inside = (path: string): boolean => plain(path) === home || plain(path).startsWith(`${home}/`);
  // Where the client saves a command's output, the session's own and no file of the machine's: one that was too
  // long to show, beside the transcripts, and one of a command moved to the background, in the session's tasks
  const session = resolve(dirname(transcript), '..');
  const saved = `${plain(join(session, 'tool-results'))}/`;
  const tasks = `/${basename(session).toLowerCase()}/tasks/`;
  /** A path outside as the results name it: without the machine's user */
  const named = (path: string): string =>
    path.startsWith(saved)
      ? `its own saved output (tool-results/${path.slice(saved.length)})`
      : path.includes(tasks) && path.endsWith('.output')
        ? `its own saved output (tasks/${path.slice(path.indexOf(tasks) + tasks.length)})`
        : path.replace(/^([a-z]:\/users\/)[^/]+/, '$1~');
  const price = PRICES[size];
  if (!price) throw new Error(`No price for a model of size ${size}: a results folder is <large|mid|small>-<day>`);
  const tokens = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
  const messages = new Set<string>();
  const calls = new Set<string>();
  const outside = new Set<string>();
  let usd = 0;
  // The reply is the session's last text, or what it handed back when it did that
  let reply = '';
  let handedBack = false;
  // A client may put lines before the prompt with the time a session was queued at: its own time starts at the prompt
  const prompt = Math.max(
    lines.findIndex((line) => line.type === 'user'),
    0,
  );
  const times = lines.slice(prompt).flatMap((line) => (line.timestamp ? [Date.parse(line.timestamp)] : []));
  for (const line of lines) {
    const message = line.message;
    if (line.type !== 'assistant' || !message) continue;
    const blocks = Array.isArray(message.content) ? message.content : [];
    for (const block of blocks) {
      if (block.type === 'text' && block.text && !handedBack) reply = block.text;
      // A tool that the model's provider runs (a web search, a second model asked for advice) is none of the three kinds
      if (block.type === 'server_tool_use') outside.add(`tool: ${block.name}`);
      if (block.type !== 'tool_use' || !block.id || calls.has(block.id)) continue;
      calls.add(block.id);
      const input = block.input ?? {};
      if (!ALLOWED_TOOLS.has(block.name ?? '')) outside.add(`tool: ${block.name}`);
      if (block.name === 'SubagentHandback' && typeof input['message'] === 'string') {
        reply = input['message'];
        handedBack = true;
      }
      const paths: string[] = [];
      for (const key of ['file_path', 'path'] as const) {
        const value = input[key];
        if (typeof value === 'string') paths.push(value);
      }
      const command = input['command'];
      if (typeof command === 'string') paths.push(...(command.match(ABSOLUTE) ?? []));
      // A search with no path is a search of the session's own directory, which is not the run's
      if ((block.name === 'Glob' || block.name === 'Grep') && typeof input['path'] !== 'string') {
        outside.add(`${block.name} without a path`);
      }
      for (const path of paths) if (!inside(path)) outside.add(named(plain(path)));
    }
    // A message is written a line a block, each with the whole message's usage
    if (!message.id || messages.has(message.id) || !message.usage) continue;
    messages.add(message.id);
    const usage = message.usage;
    const written = usage.cache_creation_input_tokens ?? 0;
    const hour = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
    tokens.input += usage.input_tokens ?? 0;
    tokens.output += usage.output_tokens ?? 0;
    tokens.cacheRead += usage.cache_read_input_tokens ?? 0;
    tokens.cacheWrite += written;
    usd +=
      ((usage.input_tokens ?? 0) * price.input +
        (usage.output_tokens ?? 0) * price.output +
        (usage.cache_read_input_tokens ?? 0) * price.read +
        (written - hour) * price.write5m +
        hour * price.write1h) /
      1e6;
  }
  return {
    model: size,
    ms: times.length > 0 ? Math.max(...times) - Math.min(...times) : 0,
    turns: messages.size,
    toolCalls: calls.size,
    tokens,
    usd: Math.round(usd * 1e4) / 1e4,
    outside: [...outside].sort(),
    reply,
  };
}

/**
 * The run directory's path as a text holds it, with either slash and with `C:` or a POSIX shell's `/c`.
 * `backslash` is the pattern of one backslash as the text writes it: two of them in the run log's JSON.
 */
const written = (dir: string, backslash: string): RegExp =>
  new RegExp(
    dir
      .split(/[\\/]+/)
      .map((part, index) =>
        index === 0 && /^[a-z]:$/i.test(part) ? `(?:${part}|/${part[0]})` : part.replace(/[.*+?^${}()|[\]]/g, '\\$&'),
      )
      .join(`(?:/|${backslash})`),
    'gi',
  );
const IN_LOG = '\\\\\\\\';
const IN_REPLY = '\\\\';

if (import.meta.main) {
  const [runArg, transcript, outArg] = process.argv.slice(2);
  if (runArg === undefined || transcript === undefined || outArg === undefined) {
    console.error('usage: collect.ts <run dir> <transcript.jsonl> <results runs dir>');
    process.exit(2);
  }
  const run = resolve(runArg);
  const kept = join(resolve(outArg), basename(run));
  if (existsSync(kept)) throw new Error(`${kept} exists`);
  // A results folder is named for the size of its set's model and the day, `large-2026-12-10/runs`
  const size = basename(dirname(resolve(outArg))).split('-')[0]!;
  const { reply, ...session } = readSession(transcript, run, size);
  mkdirSync(kept, { recursive: true });
  cpSync(run, kept, { recursive: true, filter: (from) => from === run || !LEFT_OUT.has(basename(from)) });
  const logFile = join(kept, '.runlog');
  if (existsSync(logFile)) writeFileSync(logFile, readFileSync(logFile, 'utf8').replace(written(run, IN_LOG), '.'));
  writeFileSync(join(kept, 'session.json'), `${JSON.stringify(session, null, 2)}\n`);
  writeFileSync(join(kept, 'reply.txt'), `${reply.trim().replace(written(run, IN_REPLY), '.')}\n`);
  console.log(
    `${basename(run)}: ${session.model}  ${(session.ms / 60000).toFixed(1)} min  ${session.turns} turns  ` +
      `${session.toolCalls} tool calls  $${session.usd.toFixed(2)}` +
      (session.outside.length > 0 ? `\n  OUTSIDE THE RUN DIRECTORY:\n    ${session.outside.join('\n    ')}` : ''),
  );
}
