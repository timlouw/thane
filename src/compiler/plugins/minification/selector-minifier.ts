/**
 * Selector minification, planned before anything is compiled.
 *
 * A component's selector is the name of the element that a parent's template gets for it, `<product-card>`, and the
 * compiler writes that name itself: in the template, and in a tag of index.html. A production build gives it a short
 * name in those places, from a plan made up front, and the class that scopes its styles is that short name
 * (reactive-binding-compiler/child-hosts.ts, hostClass). Emitted JavaScript is never searched or edited.
 *
 * The plan is conservative: a selector is renamed only when its name appears nowhere else in the project's own
 * sources. Anything else (a route, an asset path, a stylesheet that addresses the element) keeps the selector's name
 * everywhere, because that appearance could not be renamed along with the rest. A class of the same name,
 * `.product-card`, is an app's own and names no component.
 */

import path from 'node:path';
import * as ts from 'typescript/ast';
import { parse } from '../../typescript.js';

const CHARS = 'abcdefghijklmnopqrstuvwxyz';

/** `a-a`, `a-b`, … `a-z`, `b-a`, … */
const shortName = (index: number): string => {
  const prefixIndex = Math.floor(index / CHARS.length);
  const suffixIndex = index % CHARS.length;
  let prefix = '';
  let remaining = prefixIndex;
  do {
    prefix = CHARS[remaining % CHARS.length] + prefix;
    remaining = Math.floor(remaining / CHARS.length) - 1;
  } while (remaining >= 0);

  const suffix = CHARS[suffixIndex];

  return `${prefix}-${suffix}`;
};

/** The short name of each selector that a build renames */
export type SelectorMap = ReadonlyMap<string, string>;

const escapeRegExp = (value: string): string => value.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');

/** Selectors shaped like a custom element name; single words are too easily ordinary strings. */
const isMinifiableSelector = (selector: string): boolean => /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/.test(selector);

/** `name` as a whole word, in any context and any case: `<My-Card>` is the same element */
const wordPattern = (name: string): RegExp => new RegExp(`(?<![\\w-])${escapeRegExp(name)}(?![\\w-])`, 'gi');

/** How often `name` appears as anything but a class, `.my-card` */
const countWords = (text: string, name: string): number =>
  [...text.matchAll(wordPattern(name))].filter(({ index }) => text[index - 1] !== '.').length;

const tagPattern = (names: string): RegExp => new RegExp(`(</?)(${names})(?=[\\s>/])`, 'g');

/** How often the selector is used as an element tag (`<my-card`, `</my-card>`). */
const countHtmlTags = (html: string, name: string): number => [...html.matchAll(tagPattern(escapeRegExp(name)))].length;

/** Rename component tags in index.html. Only tags: nothing else in the file is touched. */
export const renameSelectorsInHtml = (html: string, selectorMap: SelectorMap): string => {
  if (selectorMap.size === 0) return html;
  const names = Array.from(selectorMap.entries())
    .map(([original]) => original)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|');
  return html.replace(tagPattern(names), (_match, open: string, name: string) => `${open}${selectorMap.get(name)}`);
};

export interface SelectorPlanInput {
  /** Every selector the compiler found in the project */
  selectors: string[];
  /** Selectors of components outside the project: never renamed, never used as a new name */
  reserved?: string[];
  /** Every script file in the project, with its parse when the build has one */
  tsFiles: Array<{ path: string; text: string; sourceFile?: ts.SourceFile | undefined }>;
  /** Every stylesheet in the project, imported by a module or not */
  cssFiles: Array<{ path: string; text: string }>;
  /** The source index.html */
  html: string;
  /**
   * Read a stylesheet that a project module imports from outside the project (a package, a
   * sibling folder). Its text is searched like everything else.
   */
  readExternalStylesheet?: (specifier: string, importer: string) => string | undefined;
}

interface AnalysedSources {
  texts: string[];
  cssImports: Array<{ specifier: string; importer: string; resolved: string }>;
}

/** Compare paths the way the file system does: Windows paths differ in case between tools. */
export const normalisePath = (filePath: string): string => {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
};

/**
 * Everything in the project's TypeScript that is text rather than code: string literals and
 * the literal parts of template literals. Identifiers cannot hold a hyphenated selector and
 * comments are never emitted, so neither is looked at.
 */
const analyseSources = (tsFiles: SelectorPlanInput['tsFiles']): AnalysedSources => {
  const texts: string[] = [];
  const cssImports: AnalysedSources['cssImports'] = [];

  for (const file of tsFiles) {
    const sourceFile = file.sourceFile ?? parse(file.path, file.text);
    const literalText = (node: ts.Node): string => file.text.slice(node.getStart(sourceFile), node.getEnd());

    const visit = (node: ts.Node): void => {
      // Module specifiers are consumed by the bundler and never reach the output as written
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const specifier = node.moduleSpecifier.text;
        if (specifier.endsWith('.css')) {
          const resolved = normalisePath(path.resolve(path.dirname(file.path), specifier));
          cssImports.push({ specifier, importer: file.path, resolved });
        }
        return;
      }
      if (ts.isExportDeclaration(node)) return;
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const [specifier, ...rest] = node.arguments;
        if (specifier && !ts.isStringLiteral(specifier)) visit(specifier);
        for (const argument of rest) visit(argument);
        return;
      }

      if (ts.isTemplateExpression(node)) {
        texts.push(literalText(node.head));
        for (const span of node.templateSpans) {
          visit(span.expression);
          texts.push(literalText(span.literal));
        }
        return;
      }

      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        texts.push(literalText(node));
        return;
      }

      node.forEachChild(visit);
    };
    visit(sourceFile);
  }

  return { texts, cssImports };
};

/** Decide which selectors are renamed, and to what. Pure: everything it reads is passed in. */
export const planSelectorRenames = (input: SelectorPlanInput): SelectorMap => {
  const renames = new Map<string, string>();
  const candidates = Array.from(new Set(input.selectors)).filter(isMinifiableSelector).sort();
  if (candidates.length === 0) return renames;

  const { texts, cssImports } = analyseSources(input.tsFiles);
  texts.push(input.html, ...input.cssFiles.map((file) => file.text));
  // Stylesheets imported from outside the project are searched too
  const projectCss = new Set(input.cssFiles.map((file) => normalisePath(file.path)));
  for (const cssImport of cssImports) {
    if (projectCss.has(cssImport.resolved)) continue;
    const text = input.readExternalStylesheet?.(cssImport.specifier, cssImport.importer);
    if (text !== undefined) texts.push(text);
  }

  const known = new Set([...input.selectors, ...(input.reserved ?? [])]);
  // A short name is a class of the host too, so it is one that no text of the project holds in any way
  const isTaken = (name: string): boolean => known.has(name) || texts.some((text) => wordPattern(name).test(text));

  let index = 0;
  for (const selector of candidates) {
    const written = texts.reduce((count, text) => count + countWords(text, selector), 0);
    if (written !== countHtmlTags(input.html, selector)) continue;
    let short = shortName(index++);
    while (isTaken(short)) short = shortName(index++);
    renames.set(selector, short);
  }
  return renames;
};
