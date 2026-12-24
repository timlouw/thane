/**
 * The docs check: the pages a reader learns Thane from must show code the compiler accepts.
 *
 * It reads README.md, every page under docs/, and the guide the package ships for agents (AGENTS.md, and its
 * copy llms.txt), and fails when:
 *
 * - a fenced `ts` or `typescript` block does not pass the build's checks that need no types: it parses, the
 *   lint rules report nothing, and its templates and its async computeds compile. A block that shows a mistake on purpose carries the
 *   code it is reported with on the line above it, `<!-- fails: THANE404 -->`, and fails the check when it is
 *   not. No block is exempt: a fragment is checked as what it is. One that starts with markup or `${` is the
 *   content of a template, one that starts with `key:` is the members of an object, and anything else has to
 *   parse as it stands (write a comment where the page leaves something out, not `...`). A block is an excerpt
 *   of a file, so a capitalised name it calls and does not declare (`Card({ card })`) is a component the file
 *   imports. The blocks of docs/reactivity-rules.md are whole files, and reactivity-rules.test.ts builds each
 *   with its types, which checks more: they are left to it. The guide's blocks are the files of one app, which
 *   agents-guide.test.ts builds with its types; they are checked here as well, each on its own;
 * - a page names a THANE code that errors.ts does not have, or errors.ts has one no page under docs/ names;
 * - a code of errors.ts has no entry in docs/lint-rules.md under the anchor its diagnostics link to
 *   (`<a id="thane404"></a>` above a heading that starts with the code);
 * - a block imports a name `thane` or `thane/router` does not export, or an export is missing from
 *   docs/api-reference.md;
 * - a page gives a number of lint rules that is not the number registered in rules/index.ts.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as ts from 'typescript/ast';
import { flattenDiagnosticMessage } from 'typescript/sync';
import { parse, syntaxErrors } from '../typescript.js';
import { ErrorCode, docsFor } from '../errors.js';
import { asyncComputedEdits } from '../plugins/async-computed/async-computed.js';
import { optimisticEdits } from '../plugins/async-computed/optimistic.js';
import { transformDefineComponentSource } from '../plugins/reactive-binding-compiler/index.js';
import type { TemplateNames } from '../plugins/reactive-binding-compiler/types.js';
import { allRules } from '../plugins/thane-linter/rules/index.js';
import { findComponentDeclarations, isHtmlTemplate, pascalToKebab } from '../utils/ast-utils.js';
import { ENTRIES, exportsOf } from './package-entries.js';

const repoRoot = process.cwd();

interface Page {
  /** Path from the repository root, with forward slashes */
  path: string;
  text: string;
}

interface Block {
  page: string;
  /** 1-based line of the block's first line of code */
  line: number;
  code: string;
  /** The codes of `<!-- fails: ... -->` above the fence */
  expects: string[];
}

const readPages = (): Page[] => {
  const files: string[] = [join(repoRoot, 'README.md')];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.md')) files.push(full);
    }
  };
  walk(join(repoRoot, 'docs'));
  files.push(join(repoRoot, 'AGENTS.md'), join(repoRoot, 'llms.txt'));
  return files.map((file) => ({
    path: relative(repoRoot, file).replaceAll('\\', '/'),
    text: readFileSync(file, 'utf8'),
  }));
};

/** The page whose blocks are whole files, each built as a project of its own by reactivity-rules.test.ts */
const RUN_AS_WRITTEN = 'docs/reactivity-rules.md';

const MARKER = /^\s*<!--\s*fails:\s*([A-Z0-9,\s]+?)\s*-->\s*$/;

/** Every fenced `ts` or `typescript` block of a page, with the markers on the lines above its fence. */
const blocksOf = (page: Page): Block[] => {
  const lines = page.text.split(/\r?\n/);
  const blocks: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    const open = /^(\s*)(`{3,})\s*([\w-]*)\s*$/.exec(lines[i]!);
    if (!open) continue;
    const [, indent, ticks, language] = open as unknown as [string, string, string, string];
    let end = i + 1;
    while (end < lines.length && !new RegExp(`^\\s*${ticks}\`*\\s*$`).test(lines[end]!)) end++;
    if (language === 'ts' || language === 'typescript') {
      const marker = i > 0 ? MARKER.exec(lines[i - 1]!) : null;
      const expects = marker ? marker[1]!.split(',').map((code) => code.trim()) : [];
      const code = lines
        .slice(i + 1, end)
        .map((line) => (line.startsWith(indent) ? line.slice(indent.length) : line))
        .join('\n');
      blocks.push({ page: page.path, line: i + 2, code, expects });
    }
    i = end;
  }
  return blocks;
};

const parsed = (source: string): ts.SourceFile => parse('doc.ts', source);

const errorsIn = (source: string): string[] =>
  syntaxErrors('doc.ts', source).map(
    (d) => `line ${(d.startPosition?.line ?? 0) + 1}: ${flattenDiagnosticMessage(d, ' ')}`,
  );

/**
 * The text a block is checked as: itself when it parses, the content of a template when it starts with markup
 * or `${`, the members of an object when it starts with `key:` (after any comment lines). Null when none of
 * them parses.
 */
const sourceOf = (code: string): string | null => {
  if (errorsIn(code).length === 0) return code;
  const start = code.trimStart();
  const pastComments = start.replace(/^(\/\/[^\n]*\n\s*)+/, '');
  const candidates: string[] = [];
  if (start.startsWith('<') || start.startsWith('${')) candidates.push(`html\`${code}\`;`);
  if (/^(['"][^'"\n]*['"]|[A-Za-z_$][\w$]*)\s*:/.test(pastComments)) candidates.push(`({\n${code}\n});`);
  return candidates.find((candidate) => errorsIn(candidate).length === 0) ?? null;
};

interface Found {
  code: string;
  message: string;
}

const isCallTo = (node: ts.Node, name: string): node is ts.CallExpression =>
  ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name;

/** A block that shows two files is one file here: an import of what the block declares itself is taken out */
const asOneFile = (source: string): string => {
  const { statements } = parsed(source);
  const declared = statements.flatMap((statement) =>
    ts.isVariableStatement(statement) ? statement.declarationList.declarations.map(({ name }) => name.getText()) : [],
  );
  return statements
    .filter(ts.isImportDeclaration)
    .filter(({ importClause }) =>
      declared.some((name) => importClause?.namedBindings?.getText().match(/\w+/g)?.includes(name)),
    )
    .reduce((text, statement) => text.replace(statement.getText(), ''), source);
};

/**
 * What a source's templates can call: the components it declares, and the ones it must have imported. A build
 * reads those from the files the imports name; a block names no files, so a component is a capitalised name
 * the block calls, does not declare, and JavaScript does not have (`String(value)` is not one).
 */
const namesOf = (file: ts.SourceFile): TemplateNames => {
  const components = new Map(findComponentDeclarations(file).map((c) => [c.name, { selector: c.selector }]));
  const declared = new Set<string>();
  const called = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (
      (ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node) || ts.isParameterDeclaration(node)) &&
      node.name
    ) {
      if (ts.isIdentifier(node.name)) declared.add(node.name.text);
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) called.add(node.expression.text);
    node.forEachChild(visit);
  };
  visit(file);
  for (const name of called) {
    if (/^[A-Z]/.test(name) && !declared.has(name) && !(name in globalThis)) {
      components.set(name, { selector: pascalToKebab(name) });
    }
  }
  return { components, fragments: new Map() };
};

let virtualFile = 0;

/** What the lint rules and the template compiler report for a source text. */
const checksOf = (block: string): Found[] => {
  const source = asOneFile(block);
  const file = parsed(source);
  const found: Found[] = [];
  const add = (code: string, message: string): void => {
    if (!found.some((f) => f.code === code && f.message === message)) found.push({ code, message });
  };
  for (const rule of allRules) {
    for (const diagnostic of rule.check(file, 'doc.ts')) {
      add(diagnostic.code ?? rule.code, diagnostic.message.split('\n')[0]!);
    }
  }

  /** Runs a step of the compiler, and takes what it throws as what it reports */
  const attempt = (step: () => unknown): void => {
    try {
      step();
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).split('\n')[0]!;
      add(/THANE\d{3}/.exec(message)?.[0] ?? 'error', message.replace(/^THANE\d{3}:\s*/, ''));
    }
  };
  const compile = (text: string): void =>
    attempt(() =>
      transformDefineComponentSource(text, `/virtual/docs-check-${virtualFile++}.ts`, namesOf(parsed(text))),
    );

  // An async computed is compiled in a file that imports `computed`, and an optimistic value in one that imports
  // `action`: a block is an excerpt, which may leave the import out
  attempt(() => asyncComputedEdits(parsed(`import { computed } from 'thane';\n${source}`), 'doc.ts'));
  attempt(() => optimisticEdits(parsed(`import { action } from 'thane';\n${source}`), 'doc.ts'));

  let hasComponent = false;
  const loose: string[] = [];
  const visit = (node: ts.Node, inComponent: boolean): void => {
    if (isCallTo(node, 'defineComponent')) {
      hasComponent = true;
      inComponent = true;
    }
    if (!inComponent && isHtmlTemplate(node)) {
      loose.push(node.getText(file));
      return;
    }
    node.forEachChild((child) => visit(child, inComponent));
  };
  visit(file, false);

  // A template outside every component (a fragment, or a statement of its own) is compiled as the template of
  // a component added to the block, where it still finds the fragments and the components the block declares
  if (loose.length === 0 && hasComponent) compile(source);
  loose.forEach((template, n) =>
    compile(`${source}\nexport const DocsCheck${n} = defineComponent(() => ({ template: ${template} }));\n`),
  );
  return found;
};

/** The problems of a set of pages' code blocks, one line each. */
const checkBlocks = (pages: Page[]): string[] => {
  const problems: string[] = [];
  for (const page of pages) {
    for (const block of blocksOf(page)) {
      const where = `${block.page}:${block.line}`;
      const source = sourceOf(block.code);
      if (source === null) {
        problems.push(`${where}: does not parse (${errorsIn(block.code)[0]})`);
        continue;
      }
      const found = checksOf(source);
      const codes = new Set(found.map((f) => f.code));
      for (const expected of block.expects) {
        if (!codes.has(expected))
          problems.push(`${where}: marked "fails: ${expected}", and the build does not report it`);
      }
      for (const f of found) {
        if (!block.expects.includes(f.code)) problems.push(`${where}: ${f.code}: ${f.message}`);
      }
    }
  }
  return problems;
};

const retiredCodes = (): Set<string> =>
  new Set(
    [
      ...readFileSync(join(repoRoot, 'src/compiler/errors.ts'), 'utf8').matchAll(/(THANE\d{3}) \([^)]*\) is retired/g),
    ].map((match) => match[1]!),
  );

/** Imports from `thane` and `thane/router` in the pages' code blocks that name something the entry does not export. */
const checkImports = (pages: Page[]): string[] => {
  const exported = Object.fromEntries(Object.entries(ENTRIES).map(([name, entry]) => [name, exportsOf(entry)]));
  const problems: string[] = [];
  for (const page of pages) {
    for (const block of blocksOf(page)) {
      const source = sourceOf(block.code);
      if (source === null) continue;
      for (const statement of parsed(source).statements) {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
        const names = exported[statement.moduleSpecifier.text];
        const bindings = statement.importClause?.namedBindings;
        if (!names || !bindings || !ts.isNamedImports(bindings)) continue;
        for (const element of bindings.elements) {
          const name = (element.propertyName ?? element.name).text;
          if (!names.has(name)) {
            problems.push(
              `${block.page}:${block.line}: imports ${name} from '${statement.moduleSpecifier.text}', which does not export it`,
            );
          }
        }
      }
    }
  }
  return problems;
};

describe('the docs show what the compiler accepts', () => {
  const pages = readPages();
  const docs = pages.filter((page) => page.path.startsWith('docs/'));

  test('every TypeScript block passes the lint rules and the template compiler, or says which code it fails with', () => {
    expect(checkBlocks(pages.filter((page) => page.path !== RUN_AS_WRITTEN))).toEqual([]);
    expect(pages.some((page) => page.path === RUN_AS_WRITTEN)).toBe(true);
  });

  test('every THANE code a page names exists', () => {
    const known = new Set<string>([...Object.values(ErrorCode), ...retiredCodes()]);
    const unknown = pages.flatMap((page) =>
      [...new Set([...page.text.matchAll(/THANE\d{3}/g)].map((match) => match[0]))]
        .filter((code) => !known.has(code))
        .map((code) => `${page.path}: ${code} is not a code in errors.ts`),
    );
    expect(unknown).toEqual([]);
  });

  test('every THANE code is named by a page under docs/', () => {
    const undocumented = Object.values(ErrorCode).filter((code) => !docs.some((page) => page.text.includes(code)));
    expect(undocumented).toEqual([]);
  });

  test("every code has an entry in docs/lint-rules.md, under the anchor a diagnostic's docs line links to", () => {
    const rules = pages.find((page) => page.path === 'docs/lint-rules.md')!.text;
    expect(docsFor(ErrorCode.NO_NESTED_HTML_TAGS)).toEndWith('/docs/lint-rules.md#thane404');
    const without = Object.values(ErrorCode).filter((code) => {
      const anchor = docsFor(code).split('#')[1]!;
      return !new RegExp(`<a id="${anchor}"></a>\r?\n\r?\n#{2,3} ${code} — `).test(rules);
    });
    expect(without).toEqual([]);
  });

  test("every import from 'thane' and 'thane/router' in a block names an export", () => {
    expect(checkImports(pages)).toEqual([]);
  });

  test('every export has an entry in docs/api-reference.md', () => {
    const reference = pages.find((page) => page.path === 'docs/api-reference.md')!.text;
    const missing = Object.entries(ENTRIES).flatMap(([name, entry]) =>
      [...exportsOf(entry)]
        .filter((exported) => !new RegExp(`\\b${exported}\\b`).test(reference))
        .map((exported) => `${exported} (from '${name}')`),
    );
    expect(missing).toEqual([]);
  });

  test('a page that counts the lint rules gives the number registered', () => {
    const wrong = pages.flatMap((page) =>
      [...page.text.matchAll(/\b(\d+)\s+lint rules\b/g)]
        .filter((match) => Number(match[1]) !== allRules.length)
        .map((match) => `${page.path}: says "${match[0]}", and rules/index.ts registers ${allRules.length}`),
    );
    expect(wrong).toEqual([]);
  });
});

describe('the docs check itself', () => {
  const page = (...lines: string[]): Page[] => [{ path: 'docs/page.md', text: lines.join('\n') }];
  const DEFAULT_EXPORT = 'export default defineComponent(() => ({ template: html`<p>x</p>` }));';

  test('reports a block a lint rule refuses, with the page and the line', () => {
    const problems = checkBlocks(page('# Page', '', '```ts', DEFAULT_EXPORT, '```'));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toStartWith('docs/page.md:4: THANE400: ');
  });

  test('accepts that block when it is marked with the code it fails with', () => {
    expect(checkBlocks(page('<!-- fails: THANE400 -->', '```ts', DEFAULT_EXPORT, '```'))).toEqual([]);
  });

  test('reports a marked block that does not fail, and one that fails with another code', () => {
    const fine = 'export const App = defineComponent(() => ({ template: html`<p>x</p>` }));';
    expect(checkBlocks(page('<!-- fails: THANE400 -->', '```ts', fine, '```'))).toEqual([
      'docs/page.md:3: marked "fails: THANE400", and the build does not report it',
    ]);
    const other = checkBlocks(page('<!-- fails: THANE404 -->', '```typescript', DEFAULT_EXPORT, '```'));
    expect(other).toHaveLength(2);
    expect(other[1]).toStartWith('docs/page.md:3: THANE400: ');
  });

  test('reports a template the compiler refuses, in a component and in a fragment', () => {
    const inComponent = checkBlocks(
      page('```ts', "export const App = defineComponent(() => ({ template: html`<img :src=${'a.png'}>` }));", '```'),
    );
    expect(inComponent).toHaveLength(1);
    expect(inComponent[0]).toStartWith('docs/page.md:2: THANE006: ');

    const fragment = checkBlocks(page('```ts', '<img :src=${url()}>', '```'));
    expect(fragment).toHaveLength(1);
    expect(fragment[0]).toStartWith('docs/page.md:2: THANE006: ');
  });

  test('reports a block that does not parse, and checks a fragment as what it is', () => {
    expect(checkBlocks(page('```ts', 'const App = defineComponent(() => { ... });', '```'))[0]).toStartWith(
      'docs/page.md:2: does not parse (line 1: ',
    );
    expect(
      checkBlocks(page('```ts', '<ul>${repeat(items(), (item) => html`<li>${item.name}</li>`)}</ul>', '```')),
    ).toEqual([]);
    expect(
      checkBlocks(
        page('```ts', "'/users/:id': { component: () => import('./pages/user.js').then((m) => m.UserPage) },", '```'),
      ),
    ).toEqual([]);
  });

  test('takes a capitalised name a block calls and does not declare for a component the file imports', () => {
    const branch = (other: string): string[] =>
      checkBlocks(page('```ts', `html\`<div>\${when(open(), html\`<p>None</p>\`, ${other})}</div>\`;`, '```'));
    expect(branch('Card({ card })')).toEqual([]);
    // One of JavaScript's own, and a function the block declares, are calls like any other: no template
    expect(branch('String(count())')[0]).toStartWith('docs/page.md:2: THANE014: ');
    expect(
      checkBlocks(
        page(
          '```ts',
          'const Label = () => "x";',
          'html`<div>${when(open(), html`<p>None</p>`, Label())}</div>`;',
          '```',
        ),
      )[0],
    ).toStartWith('docs/page.md:2: THANE014: ');
  });

  test('compiles a template outside a component with the fragments the block declares', () => {
    const fragment = 'const Spinner = html`<span class="spinner"></span>`;';
    expect(
      checkBlocks(page('```ts', fragment, 'html`<div>${when(loading(), Spinner, html`<p>Ready</p>`)}</div>`;', '```')),
    ).toEqual([]);
    expect(
      checkBlocks(page('```ts', 'html`<div>${when(loading(), Spinner, html`<p>Ready</p>`)}</div>`;', '```'))[0],
    ).toStartWith('docs/page.md:2: THANE014: ');
  });

  test('ignores blocks in other languages', () => {
    expect(checkBlocks(page('```bash', 'export default nothing', '```', '', '```js', DEFAULT_EXPORT, '```'))).toEqual(
      [],
    );
  });

  test('fails on a real page that has been given a form the compiler refuses', () => {
    const real = readPages().find((p) => p.path === 'docs/components.md')!;
    const changed = { ...real, text: `${real.text}\n\n\`\`\`ts\n${DEFAULT_EXPORT}\n\`\`\`\n` };
    const added = checkBlocks([changed]).filter((problem) => !checkBlocks([real]).includes(problem));
    expect(added).toHaveLength(1);
    expect(added[0]).toContain('THANE400');
  });

  test('reports an import of a name the package does not export', () => {
    expect(checkImports(page('```ts', "import { signal, useState } from 'thane';", '```'))).toEqual([
      "docs/page.md:2: imports useState from 'thane', which does not export it",
    ]);
  });
});
