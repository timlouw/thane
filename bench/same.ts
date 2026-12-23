/**
 * Whether two minified bundles are the same code under other identifier names. The performance gate uses it: a
 * benchmark bundle that differs from the one before only in the minifier's short names needs no measurement.
 *
 *   bun bench/same.ts <a> <b>      each a label of bench/.build, or the path of a bundle
 *
 * Each file's tokens are read in order. An identifier that names a binding of the file (a variable, a function,
 * a parameter, a class) is replaced by the number of that binding, counted in the order the bindings are first
 * met, so a name that the minifier uses again in another scope is not confused with the first. Everything else
 * (keywords, punctuation, literals, property names, globals) must be equal as written. It prints IDENTICAL,
 * "SAME CODE, other names" or "DIFFERENT CODE" with the first place that differs. It exits 1 for the last, and 2
 * when an argument names no bundle.
 */
import ts from 'typescript';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const buildRoot = join(dirname(fileURLToPath(import.meta.url)), '.build');

/** The bundle an argument names: a file as it is, or the one `main-*.js` of a label's build */
const bundleOf = (arg: string): string => {
  if (existsSync(arg) && statSync(arg).isFile()) return arg;
  const dir = join(buildRoot, arg);
  const bundles = existsSync(dir) ? readdirSync(dir).filter((name) => /^main-.*\.js$/.test(name)) : [];
  if (bundles.length !== 1) {
    throw new Error(
      `"${arg}" is neither a file nor a label with one bundle (bench/.build/${arg}/main-*.js: ${bundles.length} found)`,
    );
  }
  return join(dir, bundles[0]!);
};

const normalised = (file: string): string[] => {
  const text = readFileSync(file, 'utf8');
  const name = 'bundle.js';
  const options: ts.CompilerOptions = { allowJs: true, noLib: true, noResolve: true, target: ts.ScriptTarget.ES2022 };
  const host: ts.CompilerHost = {
    ...ts.createCompilerHost(options),
    getSourceFile: (f) =>
      f === name ? ts.createSourceFile(name, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS) : undefined,
    fileExists: (f) => f === name,
    readFile: (f) => (f === name ? text : undefined),
    writeFile: () => {},
  };
  const program = ts.createProgram([name], options, host);
  const checker = program.getTypeChecker();
  const sf = program.getSourceFile(name)!;
  const ids = new Map<ts.Symbol, number>();
  const out: string[] = [];
  const isPropertyName = (node: ts.Identifier): boolean => {
    const p = node.parent;
    return (
      (ts.isPropertyAccessExpression(p) && p.name === node) ||
      ((ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) || ts.isPropertyDeclaration(p)) && p.name === node) ||
      ((ts.isGetAccessorDeclaration(p) || ts.isSetAccessorDeclaration(p)) && p.name === node) ||
      (ts.isBindingElement(p) && p.propertyName === node)
    );
  };
  const visit = (node: ts.Node): void => {
    if (node.getChildCount(sf) > 0) return void node.getChildren(sf).forEach(visit);
    if (node.kind === ts.SyntaxKind.EndOfFileToken) return;
    if (ts.isIdentifier(node) && !isPropertyName(node)) {
      const symbol = ts.isShorthandPropertyAssignment(node.parent)
        ? checker.getShorthandAssignmentValueSymbol(node.parent)
        : checker.getSymbolAtLocation(node);
      const local = symbol?.declarations?.some((d) => d.getSourceFile() === sf);
      if (symbol && local) {
        if (!ids.has(symbol)) ids.set(symbol, ids.size);
        // A shorthand property is a property name and a binding at once: its name is part of the code
        out.push(
          ts.isShorthandPropertyAssignment(node.parent) ? `#${ids.get(symbol)}:${node.text}` : `#${ids.get(symbol)}`,
        );
        return;
      }
    }
    out.push(node.getText(sf));
  };
  visit(sf);
  return out;
};

const named = process.argv.slice(2);
if (named.length !== 2) {
  console.error('usage: bun bench/same.ts <a> <b>   (each a label of bench/.build, or the path of a bundle)');
  process.exit(2);
}
let files: string[];
try {
  files = named.map(bundleOf);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(2);
}
const [fileA, fileB] = files as [string, string];
const raw = [readFileSync(fileA, 'utf8'), readFileSync(fileB, 'utf8')] as const;
if (raw[0] === raw[1]) {
  console.log(`IDENTICAL: ${raw[0].length} characters`);
  process.exit(0);
}
const [a, b] = [normalised(fileA), normalised(fileB)];
if (a.length !== b.length) {
  console.log(`DIFFERENT CODE: ${a.length} tokens against ${b.length}`);
  process.exit(1);
}
for (let i = 0; i < a.length; i++) {
  if (a[i] !== b[i]) {
    const around = (tokens: string[]): string => tokens.slice(Math.max(0, i - 6), i + 4).join(' ');
    console.log(`DIFFERENT CODE at token ${i}: ${around(a)}  |  ${around(b)}`);
    process.exit(1);
  }
}
const bindings = a.filter((token) => token.startsWith('#')).length;
console.log(
  `SAME CODE, other names: ${a.length} tokens, ${bindings} uses of bindings; ${raw[0].length} and ${raw[1].length} characters`,
);
