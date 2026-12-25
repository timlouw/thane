/**
 * A component's `styles` as compiled: `styles: __styles('ui-card', …)`, which adds the stylesheet to the page with the
 * component's first instance. A build that runs once scopes a stylesheet it knows whole here, by the function the page
 * would call, so the app gets the finished text and no code that scopes one.
 */

import fs from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript/ast';
import { __scopeStyles } from '../../../runtime/css-scope.js';
import { BIND_FN } from '../../utils/index.js';
import { isPropertyName, propertyName } from '../../utils/ast-utils.js';
import { isCssTaggedTemplate, transformCss } from '../minification/css-transform.js';
import type { FileCompilation } from './types.js';

/** A stylesheet the build knows whole, and the statement that declares it, unless `styles` holds it itself */
interface Whole {
  css: string;
  /** The `.css` file it is from */
  file?: string;
  statement?: ts.Statement;
}

const wholeTemplate = (node: ts.Node | undefined): string | undefined =>
  node && isCssTaggedTemplate(node) && ts.isNoSubstitutionTemplateLiteral(node.template)
    ? node.template.text
    : undefined;

/**
 * The stylesheet that `name` holds, when `styles` is all that reads it: a `const` with a `css` template, or the
 * default import of a `.css` file named by its path. Another component, `registerGlobalStyles()` or an export needs
 * the text as it is written.
 */
const declaredStylesheet = (name: string, sourceFile: ts.SourceFile): Whole | undefined => {
  let found: Whole | undefined;
  let named = 0;
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === name && !isPropertyName(node)) named++;
    if (ts.isVariableStatement(node) && !node.modifiers?.length && node.declarationList.declarations.length === 1) {
      const [declared] = node.declarationList.declarations;
      const css = wholeTemplate(declared!.initializer);
      if (css !== undefined && ts.isIdentifier(declared!.name) && declared!.name.text === name)
        found = { css, statement: node };
    } else if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const { importClause, moduleSpecifier } = node;
      const file = path.resolve(path.dirname(sourceFile.fileName), moduleSpecifier.text);
      // A file that is not there is the bundler's to report
      if (
        importClause?.name?.text === name &&
        !importClause.namedBindings &&
        /^\.{1,2}\/.*\.css$/.test(moduleSpecifier.text) &&
        fs.existsSync(file)
      )
        found = { css: fs.readFileSync(file, 'utf8'), file, statement: node };
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
  // Where it is declared, and `styles`
  return named === 2 ? found : undefined;
};

/** Compiles the `styles` of the object that a component's setup returns, and gives the helpers the code calls */
export const compileStyles = (
  { sourceFile, options, edits, ownCssTag }: FileCompilation,
  object: ts.ObjectLiteralExpression,
  selector: string,
): string[] => {
  const property = object.properties.find((one) => propertyName(one) === 'styles');
  if (!property || !(ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property))) return [];
  const value = ts.isPropertyAssignment(property) ? property.initializer : property.name;

  const start = property.getStart(sourceFile);
  const call = `styles: ${BIND_FN.STYLES}('${selector}', `;
  if (options.once && !ownCssTag) {
    const css = wholeTemplate(value);
    const whole = css !== undefined ? { css } : ts.isIdentifier(value) && declaredStylesheet(value.text, sourceFile);
    if (whole) {
      const { file = sourceFile.fileName, statement }: Whole = whole;
      const { selectorMap } = options;
      // A stylesheet from outside the project keeps its class names
      const renamed = !statement || !ts.isImportDeclaration(statement) || selectorMap?.hasStylesheet(file);
      const text = transformCss(whole.css, { ...options, file, selectorMap: renamed ? selectorMap : undefined });
      const written = JSON.stringify(__scopeStyles(text, selector));
      edits.push({ start, end: property.end, replacement: `${call}${written})` });
      if (statement) edits.push({ start: statement.getStart(sourceFile), end: statement.end, replacement: '' });
      return [BIND_FN.STYLES];
    }
  }
  // Up to the value, which may hold a `css` template that has an edit of its own
  const from = ts.isPropertyAssignment(property) ? value.getStart(sourceFile) : property.end;
  edits.push(
    { start, end: from, replacement: from === property.end ? `${call}${value.getText(sourceFile)}` : call },
    { start: property.end, end: property.end, replacement: `, ${BIND_FN.SCOPE_STYLES})` },
  );
  return [BIND_FN.STYLES, BIND_FN.SCOPE_STYLES];
};
