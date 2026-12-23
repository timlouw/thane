/**
 * What an app's lists ask of the keyed reconciler (`createKeyedReconciler`), read from the `repeat()` calls of
 * the modules its entry points reach, before the build starts: the bundler's constants are fixed then. A production
 * build defines `__THANE_ROW_INDEX__`, `__THANE_KEY_FUNCTIONS__` and `__THANE_ROW_MOUNTS__` from them, and the
 * runtime's code for what no list asks is left out of the bundle.
 *
 * The read errs on the side of the code: a call it cannot read asks for both. The compiler checks each list it
 * compiles against the build's answer, and stops the build on one the read missed (codegen.ts, reconcilerArgs).
 */
import ts from 'typescript';
import { collectModuleGraph, createModuleResolver } from '../../utils/module-graph.js';
import { sourceCache } from '../../utils/cache.js';
import { repeatKeyFunction } from '../../utils/html-parser/binding-detection.js';

export interface ListFeatures {
  /** A row reads its index: the reconciler keeps each row's position, and updates the rows that move */
  rowIndex: boolean;
  /** A list keys its rows by a function, or by position when it has no key: the reconciler calls it */
  keyFunctions: boolean;
  /** The app has a list */
  lists: boolean;
  /** An object has an `onMount`: in an app with a list, a row's component may wait for the document with it */
  mounts: boolean;
}

/** What a build without a read of its lists assumes of them, and what a read starts from. */
export const noListFeatures = (): ListFeatures => ({
  rowIndex: false,
  keyFunctions: false,
  lists: false,
  mounts: false,
});

const SIMPLE_KEY = /^\s*\(?\s*(\w+)\s*\)?\s*=>\s*\1\.(\w+)\s*$/;

/**
 * The property a key function reads when it does nothing else (`(row) => row.id`, and `key: 'id'`, which is read
 * as that function): the list passes the reconciler the name, which reads it from each item.
 */
export const keyProperty = (trackByFn: string): string | null => SIMPLE_KEY.exec(trackByFn)?.[2] ?? null;

const unwrap = (node: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(node) ? unwrap(node.expression) : node;

/** The `key` option of a `repeat()` call's options as written, undefined when it has none, or null when unsure. */
const keyOption = (options: ts.Expression): ts.Expression | undefined | null => {
  const object = unwrap(options);
  if (!ts.isObjectLiteralExpression(object)) return null;
  let key: ts.Expression | undefined;
  for (const property of object.properties) {
    if (ts.isSpreadAssignment(property)) return null;
    const name =
      property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
        ? property.name.text
        : undefined;
    if (name !== 'key') continue;
    if (ts.isPropertyAssignment(property)) key = property.initializer;
    else if (ts.isShorthandPropertyAssignment(property)) key = property.name;
    else return null;
  }
  return key;
};

/** Adds what one file's `repeat()` calls ask of the reconciler to `features`. */
export const readLists = (file: ts.SourceFile, features: ListFeatures): void => {
  const read = (call: ts.CallExpression): void => {
    features.lists = true;
    const [, row, options] = call.arguments;
    if (call.arguments.some(ts.isSpreadElement)) {
      features.rowIndex = features.keyFunctions = true;
      return;
    }
    // A row with an index parameter may read it; the compiler passes the flag only when a binding does
    const fn = row && unwrap(row);
    if (!fn || !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) || fn.parameters.length > 1) {
      features.rowIndex = true;
    }
    // Without a key, rows are keyed by their position, a function
    const key = options ? keyOption(options) : undefined;
    const trackBy = key ? repeatKeyFunction(key, file) : undefined;
    if (!trackBy || keyProperty(trackBy) === null) features.keyFunctions = true;
  };
  const visit = (node: ts.Node): void => {
    if (features.rowIndex && features.keyFunctions && features.mounts) return;
    // Every call of a function named `repeat`: the compiler reads each one in a template, whatever its import
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'repeat') {
      read(node);
    }
    // Every property named `onMount`, in any form: a component's is one of them
    if (
      (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node) || ts.isMethodDeclaration(node)) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
      node.name.text === 'onMount'
    ) {
      features.mounts = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
};

/** What the lists of the modules the entry points reach ask of the reconciler. */
export const listFeaturesOf = async (entryPoints: string[], projectRoot: string): Promise<ListFeatures> => {
  const features = noListFeatures();
  for (const file of await collectModuleGraph(entryPoints, createModuleResolver(projectRoot))) {
    const cached = await sourceCache.get(file);
    if (cached) readLists(cached.sourceFile, features);
  }
  return features;
};
