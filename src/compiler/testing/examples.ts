/**
 * Examples of a page that are run as they are written: each is a project of its own, checked by the build
 * (`runCheck`: the type check, the lint rules and the template compiler), and what the build prints for it is
 * compared with what the page shows.
 *
 * An example is a fenced `ts` block that holds whole files. A line that is only `// store.ts` starts the file
 * `src/store.ts`; what comes before the first such line, or a block without one, is `src/main.ts`, the entry.
 * A `text` block right after an example is what the build prints for it, so the example is one that fails;
 * an example without one has to pass the check with nothing reported, warnings included.
 */
import { basename } from 'node:path';
import { formatCheck, runCheck } from '../cli/check.js';
import type { BuildConfig } from '../cli/types.js';
import { createTempProject, createTestBuildConfig, removeTempProject } from './build-project.js';

export interface PageExample {
  /** The id of the rule the example is under (`SG-2`), or null outside every rule */
  rule: string | null;
  /** 1-based line of the example's first line of code */
  line: number;
  code: string;
  /** What the page says the build prints for it; null for an example that builds */
  prints: string | null;
}

export interface PageRule {
  /** `SG-2` */
  id: string;
  /** 1-based line of the rule's heading */
  line: number;
  /** The rule in one line: the text of its heading after the id */
  statement: string;
  /** The heading stands under `<a id="sg-2"></a>` and a blank line, as a link to the rule needs */
  anchored: boolean;
}

export interface ExamplePage {
  rules: PageRule[];
  examples: PageExample[];
  /** What is wrong with the page's layout, one line each */
  problems: string[];
}

const RULE = /^### ([A-Z]{2}-\d+)\. (.+)$/;
const FENCE = /^```(\w*)\s*$/;
const FILE = /^\/\/ ([\w./-]+\.ts)$/;

/** The rules and the examples of a page: a rule is a heading `### SG-2. …`, and runs to the next heading. */
export const readExamplePage = (text: string): ExamplePage => {
  const lines = text.split(/\r?\n/);
  const page: ExamplePage = { rules: [], examples: [], problems: [] };
  let rule: string | null = null;
  // The example a `text` block would belong to: the one just closed, with only blank lines since
  let last: PageExample | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fence = FENCE.exec(line);
    if (fence) {
      let end = i + 1;
      while (end < lines.length && !/^```\s*$/.test(lines[end]!)) end++;
      const body = lines.slice(i + 1, end).join('\n');
      const language = fence[1];
      if (language === 'ts') {
        last = { rule, line: i + 2, code: `${body}\n`, prints: null };
        page.examples.push(last);
      } else if (language === 'text') {
        if (last) last.prints = body;
        else page.problems.push(`line ${i + 1}: a \`text\` block that follows no example`);
        last = null;
      } else {
        page.problems.push(`line ${i + 1}: a block that is neither \`ts\` nor \`text\``);
        last = null;
      }
      i = end;
      continue;
    }
    if (line.trim() !== '') last = null;
    if (!line.startsWith('#')) continue;
    const heading = RULE.exec(line);
    rule = heading ? heading[1]! : null;
    if (heading) {
      const anchored = lines[i - 2] === `<a id="${rule!.toLowerCase()}"></a>` && lines[i - 1] === '';
      page.rules.push({ id: rule!, line: i + 1, statement: heading[2]!, anchored });
    } else if (/^#{1,3} [A-Z]{2}-\d/.test(line)) {
      page.problems.push(`line ${i + 1}: a rule's heading is \`### SG-2. The rule in one line\``);
    }
  }
  return page;
};

/** The files of an example, by their paths from the project's root. */
export const filesOfExample = (code: string): Record<string, string> => {
  const files: Record<string, string[]> = { 'src/main.ts': [] };
  let current = files['src/main.ts']!;
  for (const line of code.replace(/\n$/, '').split('\n')) {
    const file = FILE.exec(line);
    if (file) current = files[`src/${file[1]!}`] ??= [];
    else current.push(line);
  }
  return Object.fromEntries(
    Object.entries(files).map(([path, lines]) => [path, `${lines.join('\n').replace(/^\n+|\n+$/g, '')}\n`]),
  );
};

/**
 * What the build prints for an example: each diagnostic in the layout of a build and of `thane check`, with the
 * files named from the project's root (`src/main.ts:6:3 - error THANE417: …`). An empty string when the
 * example passes with nothing to report. `config` is what the project's thane.config.json would set.
 */
export const checkExample = async (code: string, config: Partial<BuildConfig> = {}): Promise<string> => {
  const { 'src/main.ts': entry, ...others } = filesOfExample(code);
  const project = await createTempProject(entry!, others);
  const saved = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  console.log = console.info = console.warn = console.error = () => {};
  try {
    const found = await runCheck(createTestBuildConfig(project, { strictTypeCheck: true, ...config }));
    const printed = formatCheck(found).split('\n').slice(0, -1).join('\n');
    return printed.replaceAll(`${basename(project.root)}/`, '');
  } finally {
    Object.assign(console, saved);
    await removeTempProject(project);
  }
};
