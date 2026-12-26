/**
 * THANE438 — component-selector
 *
 * A component's element is addressed by its name, `app-icon { … }`, in the stylesheet of a parent, and by `:host` in
 * the component's own. A selector that means the element and says something else matches nothing, and the page says
 * nothing either:
 *
 *   ._app-icon { … }    // ❌ the class the build gives the element: a production build gives it another
 *   .app-icon { … }     // ❌ in a parent's stylesheet, where no template has a class of that name
 *   header { … }        // ❌ in a parent's stylesheet: the element of `Header` is `<header->`, not the browser's
 *   app-icon { … }      // ❌ in the component's own: an AppIcon that stands inside this one
 *
 * The first is an error, in a template too (`class="_app-icon"`), so that an app's class and the build's own are
 * never one. The others are warnings: a class may come from markup that no template of the two components writes.
 *
 * Unlike a lint rule it knows the project's components, and reads the stylesheets a file imports.
 */

import fs from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript/ast';
import type { ComponentDefinition, Diagnostic, DiagnosticSeverity } from '../../types.js';
import { ErrorCode, createDiagnostic, snippet } from '../../errors.js';
import { findComponentDeclarations, isHtmlTemplate } from '../../utils/ast-utils.js';
import { HTML_ELEMENTS } from '../../utils/html-parser/types.js';
import { startTagsOf, type StartTag, type TagAttribute } from '../../utils/template-tags.js';
import { declaresOwnCssTag, isCssTaggedTemplate, selectorsOf } from '../minification/css-transform.js';
import { hostTag } from '../reactive-binding-compiler/child-hosts.js';

interface Stylesheet {
  file: string;
  /** Its text, of a `css` template with each `${…}` blank */
  css: string;
  /** Where the text starts in `source` */
  start: number;
  /** The file's text */
  source: string;
}

/** What a file writes that this check reads */
interface Written {
  stylesheets: Stylesheet[];
  /** The start tags of its templates */
  tags: StartTag[];
  /** The classes of its templates, and every word of its strings, one of which may be a class */
  classes: ReadonlySet<string>;
  /** The names it calls: those of the components it places among them */
  calls: ReadonlySet<string>;
}

/** The classes that an attribute writes: `class="a b"`, `class:a=${…}` */
const classesOf = ({ name, value }: TagAttribute): string[] =>
  name === 'class' ? value.split(/\s+/) : name.startsWith('class:') ? [name.slice(6)] : [];

const cssText = ({ template }: ts.TaggedTemplateExpression, sourceFile: ts.SourceFile): Stylesheet => {
  const source = sourceFile.text;
  const start = template.getStart(sourceFile) + 1;
  let css = source.slice(start, template.end - 1);
  for (const { expression } of ts.isTemplateExpression(template) ? template.templateSpans : []) {
    const from = source.lastIndexOf('${', expression.getStart(sourceFile)) - start;
    const to = source.indexOf('}', expression.end) + 1 - start;
    css = css.slice(0, from) + ' '.repeat(to - from) + css.slice(to);
  }
  return { file: sourceFile.fileName, css, start, source };
};

/** The stylesheet of an import by its path. A file that is not there is the bundler's to report */
const importedStylesheet = (specifier: string, importer: string): Stylesheet[] => {
  const file = path.resolve(path.dirname(importer), specifier);
  if (!/^\.{1,2}\/.*\.css$/.test(specifier) || !fs.existsSync(file)) return [];
  const source = fs.readFileSync(file, 'utf8');
  return [{ file, css: source, start: 0, source }];
};

const read = (sourceFile: ts.SourceFile): Written => {
  const stylesheets: Stylesheet[] = [];
  const tags: StartTag[] = [];
  const classes = new Set<string>();
  const calls = new Set<string>();
  const ownCssTag = declaresOwnCssTag(sourceFile);
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      if (ts.isStringLiteral(node.moduleSpecifier))
        stylesheets.push(...importedStylesheet(node.moduleSpecifier.text, sourceFile.fileName));
      return;
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) calls.add(node.expression.text);
    if (ts.isStringLiteral(node) || ts.isTemplateLiteralLikeNode(node))
      for (const word of node.text.split(/[^\w-]+/)) classes.add(word);
    const isCss = !ownCssTag && isCssTaggedTemplate(node);
    if (isCss) stylesheets.push(cssText(node, sourceFile));
    if (!isCss && !isHtmlTemplate(node)) return node.forEachChild(visit);
    // Of a template of thane's, only what its `${…}` hold are strings
    const { template } = node as ts.TaggedTemplateExpression;
    if (!isCss) tags.push(...startTagsOf(template, sourceFile));
    if (ts.isTemplateExpression(template)) for (const { expression } of template.templateSpans) visit(expression);
  };
  visit(sourceFile);
  for (const one of tags.flatMap(({ attributes }) => attributes.flatMap(classesOf))) classes.add(one);
  return { stylesheets, tags, classes, calls };
};

/** `name` where a selector or a text has it as a whole: after `before`, and not as a part of a longer name */
const whole = (before: string, name: string): RegExp => new RegExp(`${before}${name}(?![\\w-])`, 'g');
const CLASS = '\\.';
/** A type selector is after nothing that makes it a class, an id, an attribute or a pseudo-class */
const TYPE = '(?<![\\w.#:\\[=-])';

type Report = (at: number, message: string, fix: string) => void;

/** The project's components, as one scan of it found them */
export interface ComponentNames {
  /** Two components of one selector fail the build (THANE013) */
  bySelector: ReadonlyMap<string, ComponentDefinition>;
  byName: ReadonlyMap<string, ComponentDefinition>;
}

export const componentNames = (components: readonly ComponentDefinition[]): ComponentNames => ({
  bySelector: new Map(components.map((one) => [one.selector, one])),
  byName: new Map(components.map((one) => [one.name, one])),
});

/** What the file and its stylesheets write in the place of a component's element. `sourceOf` reads a component's file */
export const componentSelectors = async (
  sourceFile: ts.SourceFile,
  { bySelector, byName }: ComponentNames,
  sourceOf: (component: ComponentDefinition) => Promise<ts.SourceFile | undefined>,
): Promise<Diagnostic[]> => {
  const written = read(sourceFile);
  const found: Diagnostic[] = [];
  const reportIn =
    (file: string, source: string, severity: DiagnosticSeverity): Report =>
    (at, message, fix) => {
      const before = source.slice(0, at).split('\n');
      const location = { file, line: before.length, column: before.at(-1)!.length + 1 };
      found.push(createDiagnostic(severity, ErrorCode.COMPONENT_SELECTOR, message, fix, location));
    };
  /** Every place where a selector of the file's stylesheets matches `pattern` */
  const inStylesheets = (
    severity: DiagnosticSeverity,
    pattern: RegExp,
    each: (report: Report, at: number, match: RegExpExecArray) => void,
  ): void => {
    for (const { file, source, css, start } of written.stylesheets) {
      const report = reportIn(file, source, severity);
      for (const { text, at } of selectorsOf(css))
        for (const match of text.matchAll(pattern)) each(report, start + at + match.index, match);
    }
  };

  // The class of the build's own, in a stylesheet and in a template
  inStylesheets('error', /\._([a-z][\w-]*)/g, (report, at, [text, selector]) => {
    const component = bySelector.get(selector!);
    if (!component) return;
    report(
      at,
      `\`${snippet(text, 36)}\` is the class the build gives the element of \`${snippet(component.name, 30)}\`, and production has another.`,
      `Write the element's name, \`${snippet(hostTag(selector!), 36)} { … }\`, or \`:host\` in the component's own stylesheet.`,
    );
  });
  for (const attribute of written.tags.flatMap(({ attributes }) => attributes)) {
    for (const one of classesOf(attribute)) {
      const component = one.startsWith('_') && bySelector.get(one.slice(1));
      if (!component) continue;
      const { name, start } = attribute;
      const report = reportIn(sourceFile.fileName, sourceFile.text, 'error');
      report(
        name === 'class' ? sourceFile.text.indexOf(one, start) : sourceFile.text.lastIndexOf(one, start),
        `The class \`${snippet(one, 36)}\` is the one the build gives the element of \`${snippet(component.name, 30)}\`: its styles would apply here.`,
        'Give the class another name.',
      );
    }
  }

  // A component's element by a class, or by an element of HTML, that nothing it reaches has
  const missed: Array<{ component: ComponentDefinition; has: (one: Written) => boolean; tell: () => void }> = [];
  for (const name of written.calls) {
    const component = byName.get(name);
    if (!component) continue;
    const { selector } = component;
    const tag = hostTag(selector);
    const look = (pattern: RegExp, has: (one: Written) => boolean): void => {
      if (has(written)) return;
      inStylesheets('warning', pattern, (report, at, [text]) => {
        const tell = (): void =>
          report(
            at,
            `\`${snippet(text, 28)}\` matches nothing: no template here has it, and \`${snippet(name, 28)}\` is the element \`<${snippet(tag, 28)}>\`.`,
            `Write the element's name: \`${snippet(tag)} { … }\`.`,
          );
        missed.push({ component, has, tell });
      });
    };
    look(whole(CLASS, selector), ({ classes }) => classes.has(selector));
    if (HTML_ELEMENTS.has(selector))
      look(whole(TYPE, selector), ({ tags }) => tags.some((one) => one.tag === selector));
  }
  // A rule of a parent reaches the component's own template too
  for (const { component, has, tell } of missed) {
    const itself = await sourceOf(component);
    if (!itself || itself === sourceFile || !has(read(itself))) tell();
  }

  // The component's own element by its name, in its own stylesheet
  const [own, another] = findComponentDeclarations(sourceFile);
  if (own && !another && !written.calls.has(own.name)) {
    const tag = hostTag(own.selector);
    inStylesheets('warning', whole(TYPE, tag), (report, at) =>
      report(
        at,
        `\`${snippet(tag, 36)}\` in the stylesheet of \`${snippet(own.name, 30)}\` itself is one inside this element, and never the element.`,
        "Write `:host { … }` for the component's own element.",
      ),
    );
  }
  return found;
};
