/**
 * The names a component's templates see, for the signal detector: which are functions of the component,
 * and which signals each one reads.
 *
 * A zero-argument call in a template, `${count()}`, is a signal read, unless the name is a function the
 * component declares: `${total()}`, where `const total = () => price() * 2`, reads `price`, so the binding
 * follows `price`. A helper called with arguments, `${format(amount())}`, is followed on its arguments'
 * signals and on the ones its own body reads. Only a name the file declares as a function changes
 * anything: an imported or unknown name keeps being read as a signal, as a store's exported signal is.
 *
 * A function the compiler cannot read, called with arguments, may read any signal: `${fmt(price())}`, where
 * `fmt` is imported and reads `currency()` itself. Such a call makes its binding one that is followed as it
 * runs (TRACKED), and so does a call of a helper of the component that makes one.
 */

import ts from 'typescript';
import { TRACKED, type TemplateScope } from '../../utils/html-parser/index.js';

const SIGNAL_FACTORIES = new Set(['signal', 'computed']);

type Declared =
  | { kind: 'signal' }
  | { kind: 'ref' }
  | { kind: 'function'; node: ts.FunctionLikeDeclaration }
  /** A function that is its own signal: `isActive` from thane/router, which a binding subscribes to */
  | { kind: 'subscribable' };

const isFunctionNode = (node: ts.Node): node is ts.ArrowFunction | ts.FunctionExpression =>
  ts.isArrowFunction(node) || ts.isFunctionExpression(node);

/** The declarations of a list of statements that are signals or functions; a later one hides an earlier */
const declareFrom = (statements: readonly ts.Statement[], into: Map<string, Declared | null>): void => {
  for (const statement of statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      into.set(statement.name.text, { kind: 'function', node: statement });
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name)) continue;
        let init = declaration.initializer;
        while (init && (ts.isParenthesizedExpression(init) || ts.isAsExpression(init))) init = init.expression;
        const name = declaration.name.text;
        if (init && isFunctionNode(init)) into.set(name, { kind: 'function', node: init });
        else if (
          init &&
          ts.isCallExpression(init) &&
          ts.isIdentifier(init.expression) &&
          SIGNAL_FACTORIES.has(init.expression.text)
        ) {
          into.set(name, { kind: 'signal' });
        } else if (
          init &&
          ts.isCallExpression(init) &&
          ts.isIdentifier(init.expression) &&
          init.expression.text === 'ref'
        ) {
          into.set(name, { kind: 'ref' });
        } else into.set(name, null); // something else: not a function of the component
      }
    }
  }
};

/** The names a declaration binds: one, or each one of a destructuring pattern */
const addBinding = (name: ts.BindingName, names: Set<string>): void => {
  if (ts.isIdentifier(name)) names.add(name.text);
  else for (const element of name.elements) if (!ts.isOmittedExpression(element)) addBinding(element.name, names);
};

/** The names a list of statements takes out of a value by destructuring: `t` in `const { t } = useI18n()` */
const destructuredFrom = (statements: readonly ts.Statement[], into: Set<string>): void => {
  for (const statement of statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name)) addBinding(declaration.name, into);
    }
  }
};

/** The names a file imports as values from modules other than thane's own, whose functions are known */
const importedNames = (sourceFile: ts.SourceFile): Set<string> => {
  const names = new Set<string>();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const from = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    if (!clause || clause.phaseModifier === ts.SyntaxKind.TypeKeyword) continue;
    if (from === 'thane' || from.startsWith('thane/')) continue;
    if (clause.name) names.add(clause.name.text);
    const named = clause.namedBindings;
    if (named && ts.isNamespaceImport(named)) names.add(named.name.text);
    else if (named) for (const element of named.elements) if (!element.isTypeOnly) names.add(element.name.text);
  }
  return names;
};

/** Every name declared inside a function, its parameters included: they hide the component's */
const localNames = (fn: ts.FunctionLikeDeclaration): Set<string> => {
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isParameter(node) || ts.isVariableDeclaration(node)) addBinding(node.name, names);
    else if (ts.isFunctionDeclaration(node) && node.name) names.add(node.name.text);
    ts.forEachChild(node, visit);
  };
  for (const parameter of fn.parameters) addBinding(parameter.name, names);
  if (fn.body) visit(fn.body);
  return names;
};

/**
 * The template scope of a component: the file's top-level declarations, then the setup function's. An
 * exported fragment's is the file's alone.
 */
export const templateScopeOf = (sourceFile: ts.SourceFile, setup?: ts.FunctionLikeDeclaration): TemplateScope => {
  const declared = new Map<string, Declared | null>();
  // thane/router's isActive(pattern) reads the current path: a binding that calls it follows the path through it
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (statement.moduleSpecifier.text !== 'thane/router') continue;
    const named = statement.importClause?.namedBindings;
    for (const element of named && ts.isNamedImports(named) ? named.elements : []) {
      if ((element.propertyName ?? element.name).text === 'isActive')
        declared.set(element.name.text, { kind: 'subscribable' });
    }
  }
  declareFrom(sourceFile.statements, declared);
  if (setup?.body && ts.isBlock(setup.body)) declareFrom(setup.body.statements, declared);
  const imported = importedNames(sourceFile);
  const destructured = new Set<string>();
  destructuredFrom(sourceFile.statements, destructured);
  if (setup?.body && ts.isBlock(setup.body)) destructuredFrom(setup.body.statements, destructured);

  /**
   * Whether a call runs a function the compiler cannot read. It has arguments (one without is a signal read),
   * and what is called is:
   * - a name imported from another module, or a member of one: `fmt(price())`, `i18n.t('title')`
   * - a value the file makes that is not a function it declares, called itself: `t('title')` after
   *   `const t = useI18n()` or `const { t } = i18n`
   * - a function prop: `props.format(price())`
   * A global (`String(count())`), a method of a value (`price().toFixed(2)`, `item.name.trim()`,
   * `labels.join(', ')`) and a row's item are not: what they call reads no signal of the app.
   */
  const callsUnseen = (call: ts.CallExpression, locals?: Set<string>): boolean => {
    if (call.arguments.length === 0) return false;
    let root: ts.Expression = call.expression;
    let member = false;
    while (ts.isPropertyAccessExpression(root) || ts.isNonNullExpression(root) || ts.isParenthesizedExpression(root)) {
      member ||= ts.isPropertyAccessExpression(root);
      root = root.expression;
    }
    if (!ts.isIdentifier(root) || locals?.has(root.text)) return false;
    const name = root.text;
    if (declared.has(name)) return !member && declared.get(name) === null;
    if (destructured.has(name)) return !member;
    return imported.has(name) || (member && name === 'props');
  };

  const reads = new Map<string, string[]>();
  const readsOf = (name: string, visiting: Set<string>): string[] => {
    const cached = reads.get(name);
    if (cached) return cached;
    const entry = declared.get(name);
    if (entry?.kind === 'subscribable') return [name];
    if (!entry || entry.kind !== 'function' || visiting.has(name)) return [];
    visiting.add(name);
    const fn = entry.node;
    const locals = localNames(fn);
    const found = new Set<string>();
    // Inside a helper, only what is known to be a signal counts: an unknown name there may be a plain function
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        if (callsUnseen(node, locals)) found.add(TRACKED);
        const callee = node.expression;
        if (ts.isIdentifier(callee) && !locals.has(callee.text)) {
          const inner = declared.get(callee.text);
          if (inner?.kind === 'signal' && node.arguments.length === 0) found.add(callee.text);
          else if (inner?.kind === 'function') for (const signal of readsOf(callee.text, visiting)) found.add(signal);
        } else if (
          node.arguments.length === 0 &&
          ts.isPropertyAccessExpression(callee) &&
          ts.isIdentifier(callee.expression) &&
          callee.expression.text === 'props' &&
          !locals.has('props')
        ) {
          found.add(`props.${callee.name.text}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    if (fn.body) visit(fn.body);
    visiting.delete(name);
    const list = [...found];
    reads.set(name, list);
    return list;
  };

  return {
    callsUnseen: (call) => callsUnseen(call),
    isFunction: (name) => declared.get(name)?.kind === 'function' || declared.get(name)?.kind === 'subscribable',
    isRef: (name) => declared.get(name)?.kind === 'ref',
    isValue: (name) => declared.get(name) === null,
    readsOf: (name) => readsOf(name, new Set()),
  };
};
