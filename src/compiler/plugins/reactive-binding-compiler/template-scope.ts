/**
 * The names a component's templates see, for the signal detector: which are functions of the component,
 * which signals each one reads, and what a call reads that the file does not declare.
 *
 * A zero-argument call in a template, `${count()}`, is a signal read, unless the name is a function the
 * component declares: `${total()}`, where `const total = () => price() * 2`, reads `price`, so the binding
 * follows `price`. A helper called with arguments, `${format(amount())}`, is followed on its arguments'
 * signals and on the ones its own body reads.
 *
 * What the file does not declare as a signal or a function is what the build's type check says it is
 * (utils/callee-kinds.ts). A signal is subscribed to by name where it stays the same one: `price` from a
 * store, `store.price`, `form.name`. A function of the language reads no signal: `label.trim()`. Any other
 * function may read any signal: `${priceLabel()}`, or `${fmt(price())}` where the imported `fmt` reads
 * `currency()` itself. Such a call makes its binding one that is followed as it runs (TRACKED), and so does a
 * signal reached through something that changes (`todo.done()` in a row), and a call of a helper of the
 * component that makes one.
 *
 * What the type check cannot place (a name typed `any`, a type that is a signal or a function) may be a
 * function: its binding is followed as it runs. One call is not: a name called without arguments in a template
 * is a signal read, as it is written, which a development build checks as the component mounts (`unsure`).
 *
 * Without a type check of the file (a project without a tsconfig.json, a file its tsconfig.json leaves out) the
 * syntax decides. A name called without arguments is a signal read in a template, checked the same way, and
 * followed as it runs in a helper. A call with arguments is followed as it runs when it is of an import or a
 * member of one, of a value the file makes, or of a function prop, and so is a member of an import called
 * without arguments. And `user.loading()` and `user.error()` are the signals of an async computed the file
 * declares, `const user = computed(async …)`, as `save.pending()` and `save.error()` are of an action it
 * declares, `const save = action(…)`.
 */

import ts from 'typescript';
import { isAsyncComputedCall, isNameOnly, propsNames } from '../../utils/ast-utils.js';
import { isSignalKind, type CalleeKind } from '../../utils/callee-kinds.js';
import { FN } from '../../utils/constants.js';
import { PROPS, TRACKED, type TemplateScope } from '../../utils/html-parser/index.js';

/** What the build's type check says of the expression from `start` to `end` of the file, or of that member of it */
export interface TypesOfFile {
  kindAt(start: number, end: number, members?: readonly string[]): CalleeKind;
  /** See CalleeKinds.runsGetter */
  runsGetter(start: number, end: number, members: readonly string[]): boolean;
}

/**
 * A component's template scope, the names it took for signals without the type check's word, and whether a
 * binding reads a prop
 */
export type ComponentScope = TemplateScope & { readonly unsure: ReadonlySet<string>; followsProps(): boolean };

const SIGNAL_FACTORIES = new Set<string>(['signal', 'computed', FN.LINKED]);

/** Through `!` and parentheses, which change nothing of what is called */
const bare = (node: ts.Expression): ts.Expression => {
  while (ts.isNonNullExpression(node) || ts.isParenthesizedExpression(node)) node = node.expression;
  return node;
};

/** The name a chain of property reads starts from (`store` in `store.cart.total`), and whether it reads one */
const rootOf = (callee: ts.Expression): { root: string | undefined; member: boolean } => {
  let node = bare(callee);
  let member = false;
  while (ts.isPropertyAccessExpression(node)) {
    member = true;
    node = bare(node.expression);
  }
  return { root: ts.isIdentifier(node) ? node.text : undefined, member };
};

/** A signal that stays the same one, as written: names and dots alone (`store.cart.total`) */
const STABLE = /^[\w$]+(?:\.[\w$]+)*$/;

type Declared =
  /** `async`: declared as `computed(async …)`, whose `loading` and `error` are signals too */
  | { kind: 'signal'; async?: boolean }
  | { kind: 'ref' }
  | { kind: 'function'; node: ts.FunctionLikeDeclaration }
  /** A function that is its own signal: `isActive` from thane/router, which a binding subscribes to */
  | { kind: 'subscribable' };

const isFunctionNode = (node: ts.Node): node is ts.ArrowFunction | ts.FunctionExpression =>
  ts.isArrowFunction(node) || ts.isFunctionExpression(node);

/**
 * The declarations of a list of statements that are signals or functions; a later one hides an earlier. `actions`
 * gets the names declared as `action(…)`, each of which is a value like any other with two signals on it.
 */
const declareFrom = (
  statements: readonly ts.Statement[],
  into: Map<string, Declared | null>,
  actions: Set<string>,
): void => {
  for (const statement of statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      actions.delete(statement.name.text);
      into.set(statement.name.text, { kind: 'function', node: statement });
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name)) continue;
        let init = declaration.initializer;
        while (init && (ts.isParenthesizedExpression(init) || ts.isAsExpression(init))) init = init.expression;
        const name = declaration.name.text;
        if (init && ts.isCallExpression(init) && ts.isIdentifier(init.expression) && init.expression.text === FN.ACTION)
          actions.add(name);
        else actions.delete(name);
        if (init && isFunctionNode(init)) into.set(name, { kind: 'function', node: init });
        else if (
          init &&
          ts.isCallExpression(init) &&
          ts.isIdentifier(init.expression) &&
          SIGNAL_FACTORIES.has(init.expression.text)
        ) {
          into.set(name, { kind: 'signal', async: isAsyncComputedCall(init) });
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

/**
 * Where each name of the file is declared or imported: the setup's over the file's. A name is what the type of
 * its declaration says, wherever a template calls it, and under whatever name: the parameter of a `when()`
 * branch stands for the value the condition names.
 */
const declarationSites = (
  sourceFile: ts.SourceFile,
  setup?: ts.FunctionLikeDeclaration,
): Map<string, ts.Identifier> => {
  const sites = new Map<string, ts.Identifier>();
  const bind = (name: ts.BindingName): void => {
    if (ts.isIdentifier(name)) sites.set(name.text, name);
    else for (const element of name.elements) if (!ts.isOmittedExpression(element)) bind(element.name);
  };
  const from = (statements: readonly ts.Statement[]): void => {
    for (const statement of statements) {
      if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) bind(declaration.name);
      } else if (ts.isFunctionDeclaration(statement) && statement.name) {
        sites.set(statement.name.text, statement.name);
      } else if (ts.isImportDeclaration(statement) && statement.importClause) {
        const { name, namedBindings: named } = statement.importClause;
        if (name) sites.set(name.text, name);
        if (named && ts.isNamespaceImport(named)) sites.set(named.name.text, named.name);
        else if (named) for (const element of named.elements) sites.set(element.name.text, element.name);
      }
    }
  };
  from(sourceFile.statements);
  // What the setup is given, `props` in `({ props }) => …`: a prop that a template calls is asked for there, since
  // the branch of a `when()` reads it under the name of its parameter and the file never writes the call
  for (const parameter of setup?.parameters ?? []) bind(parameter.name);
  if (setup?.body && ts.isBlock(setup.body)) from(setup.body.statements);
  return sites;
};

/**
 * The names a file imports as values: `own` from thane's modules, whose functions are known, and `others`
 * from every other module
 */
const importedNames = (sourceFile: ts.SourceFile): { own: Set<string>; others: Set<string> } => {
  const own = new Set<string>();
  const others = new Set<string>();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const from = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    if (!clause || clause.phaseModifier === ts.SyntaxKind.TypeKeyword) continue;
    const names = from === 'thane' || from.startsWith('thane/') ? own : others;
    if (clause.name) names.add(clause.name.text);
    const named = clause.namedBindings;
    if (named && ts.isNamespaceImport(named)) names.add(named.name.text);
    else if (named) for (const element of named.elements) if (!element.isTypeOnly) names.add(element.name.text);
  }
  return { own, others };
};

/** The names declared inside a function, which hide the component's: all of them, and the parameters among them */
interface Locals {
  all: Set<string>;
  parameters: Set<string>;
}

const localNames = (fn: ts.FunctionLikeDeclaration): Locals => {
  const all = new Set<string>();
  const parameters = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isParameter(node)) addBinding(node.name, parameters);
    if (ts.isParameter(node) || ts.isVariableDeclaration(node)) addBinding(node.name, all);
    else if (ts.isFunctionDeclaration(node) && node.name) all.add(node.name.text);
    ts.forEachChild(node, visit);
  };
  for (const parameter of fn.parameters) visit(parameter);
  if (fn.body) visit(fn.body);
  return { all, parameters };
};

/**
 * The template scope of a component: the file's top-level declarations, then the setup function's. An
 * exported fragment's is the file's alone. `types` is the build's type check, where there is one.
 */
export const templateScopeOf = (
  sourceFile: ts.SourceFile,
  setup?: ts.FunctionLikeDeclaration,
  types?: TypesOfFile,
): ComponentScope => {
  const kindAt = types?.kindAt;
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
  const actions = new Set<string>();
  declareFrom(sourceFile.statements, declared, actions);
  if (setup?.body && ts.isBlock(setup.body)) declareFrom(setup.body.statements, declared, actions);
  const { own, others: imported } = importedNames(sourceFile);
  const destructured = new Set<string>();
  destructuredFrom(sourceFile.statements, destructured);
  if (setup?.body && ts.isBlock(setup.body)) destructuredFrom(setup.body.statements, destructured);
  // What the setup takes out of its context: `label` in `({ props: { label } }) => …`
  const given = new Set<string>();
  for (const parameter of setup?.parameters ?? []) {
    if (!ts.isIdentifier(parameter.name)) addBinding(parameter.name, given);
  }

  /** Whether the name is the file's: one it declares, takes out of a value, or imports from another module */
  const ours = (name: string): boolean => declared.has(name) || destructured.has(name) || imported.has(name);

  // What the type check says a callee is. A name of the file is asked for where it is declared, and so is a
  // member of one that a template calls (`store.cart.total`): a template's expression is parsed on its own, and
  // may name what the file writes under another name (the parameter of a `when()` branch). Anything else is
  // asked for where it is written: in the file for a helper's body, and for a template's expression by the
  // text it shares with the file.
  const sites = kindAt ? declarationSites(sourceFile, setup) : undefined;
  const kindOfName = (name: string): CalleeKind => {
    const site = sites?.get(name);
    return site && kindAt ? kindAt(site.getStart(sourceFile), site.end) : 'unknown';
  };
  let written: Map<string, [number, number][]> | undefined;
  const kinds = new Map<string, CalleeKind>();
  const kindOf = (callee: ts.Expression, inside?: Locals): CalleeKind => {
    if (!kindAt) return 'unknown';
    const called = bare(callee);
    const { root, member } = rootOf(called);
    const site = root !== undefined && !inside?.all.has(root) ? sites!.get(root) : undefined;
    if (site && !member) return kindAt(site.getStart(sourceFile), site.end);
    if (callee.getSourceFile() === sourceFile) return kindAt(callee.getStart(sourceFile), callee.end);
    const text = called.getText();
    if (site && STABLE.test(text)) return kindAt(site.getStart(sourceFile), site.end, text.split('.').slice(1));
    return kindOfText(callee.getText());
  };
  const kindOfText = (text: string): CalleeKind => {
    if (!kindAt) return 'unknown';
    const known = kinds.get(text);
    if (known) return known;
    if (!written) {
      const spans = new Map<string, [number, number][]>();
      const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node)) {
          const key = node.expression.getText(sourceFile);
          spans.set(key, [...(spans.get(key) ?? []), [node.expression.getStart(sourceFile), node.expression.end]]);
        }
        ts.forEachChild(node, visit);
      };
      visit(sourceFile);
      written = spans;
    }
    // A text that is two things in the file (a row parameter of two lists) has no answer
    const found = new Set((written.get(text) ?? []).map(([start, end]) => kindAt(start, end)));
    const kind = found.size === 1 ? [...found][0]! : 'unknown';
    kinds.set(text, kind);
    return kind;
  };

  const unsure = new Set<string>();
  // Whether a binding follows the props (see PROPS in binding-detection.ts)
  let followsProps = false;
  const named = propsNames(setup);
  /** Whether `node` is the component's props: `props`, or `ctx.props` */
  const isProps = (node: ts.Node, inside?: Locals): boolean =>
    ts.isIdentifier(node)
      ? node.text === named.props && !inside?.all.has(node.text) && !isNameOnly(node)
      : ts.isPropertyAccessExpression(node) &&
        node.name.text === 'props' &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === named.context &&
        !inside?.all.has(node.expression.text);
  /**
   * Whether `node` is the component's props where a value is read from them: a prop that is not called
   * (`props.label`, not `props.count()` or `props.format(n)`), or the props whole (`describe(props)`,
   * `{ ...props }`, `props[key]`), which reads any of them
   */
  const readsProp = (node: ts.Node, inside?: Locals): boolean => {
    if (!isProps(node, inside)) return false;
    const read = node.parent;
    if (!ts.isPropertyAccessExpression(read) || read.expression !== node) return true;
    return !(ts.isCallExpression(read.parent) && read.parent.expression === read);
  };

  /**
   * Whether `node` is a property that is a getter by its type, `cart.total`: what it reads is known when it runs.
   * One that is called is a call's to judge. As for a callee, a name of the file is asked for where it is declared,
   * and anything else where the file writes it.
   */
  let properties: Map<string, ts.PropertyAccessExpression[]> | undefined;
  const readsGetter = (node: ts.Node, inside?: Locals): boolean => {
    if (!types || !ts.isPropertyAccessExpression(node)) return false;
    if (ts.isCallExpression(node.parent) && node.parent.expression === node) return false;
    const runs = (read: ts.PropertyAccessExpression): boolean =>
      types.runsGetter(read.expression.getStart(sourceFile), read.expression.end, [read.name.text]);
    if (node.getSourceFile() === sourceFile) return runs(node);
    const { root } = rootOf(node);
    const site = root !== undefined && !inside?.all.has(root) ? sites!.get(root) : undefined;
    const text = node.getText();
    if (site && STABLE.test(text))
      return types.runsGetter(site.getStart(sourceFile), site.end, text.split('.').slice(1));
    if (!properties) {
      const written = new Map<string, ts.PropertyAccessExpression[]>();
      const visit = (inner: ts.Node): void => {
        if (ts.isPropertyAccessExpression(inner)) {
          const key = inner.getText(sourceFile);
          written.set(key, [...(written.get(key) ?? []), inner]);
        }
        ts.forEachChild(inner, visit);
      };
      visit(sourceFile);
      properties = written;
    }
    return (properties.get(text) ?? []).some(runs);
  };

  /** What a call without arguments of a name reads (see readOf); `local` is the kind of a name of the helper's own */
  const readOfName = (name: string, local: () => CalleeKind, inside?: Locals): string | null | undefined => {
    if (own.has(name)) return undefined;
    if (inside?.all.has(name)) {
      // A signal the helper was given, or a function it was given to call
      const given = local();
      return isSignalKind(given) || (given === 'function' && inside.parameters.has(name)) ? TRACKED : undefined;
    }
    if (declared.get(name) || !ours(name)) return undefined;
    const known = kindOfName(name);
    if (isSignalKind(known)) return name;
    if (known === 'function') return TRACKED;
    if (known === 'builtin') return null;
    if (inside) return TRACKED;
    unsure.add(name);
    return name;
  };

  /**
   * What a call without arguments reads, by what its callee is: the name of a signal to subscribe to, TRACKED,
   * or null for no signal. Undefined where the detector's own rules decide: a signal or a function the file
   * declares, a prop that is not typed as a function (`props.count()`), a name that is not the file's (a row's
   * item, a global), and a member the type check does not know. `inside` is the helper whose body holds the call.
   */
  const readOf = (callee: ts.Expression, inside?: Locals): string | null | undefined => {
    const called = bare(callee);
    const { root, member } = rootOf(called);
    if (root !== undefined && !member) return readOfName(root, () => kindOf(callee, inside), inside);
    if (root !== undefined && own.has(root)) return undefined;
    const local = root !== undefined && !!inside?.all.has(root);
    // A prop that is called is a signal the parent hands over, unless its type says it is a function
    if (root === 'props' && !local && ts.isPropertyAccessExpression(called) && ts.isIdentifier(bare(called.expression)))
      return kindOf(callee) === 'function' ? TRACKED : undefined;
    const kind = kindOf(callee);
    if (isSignalKind(kind)) {
      const text = called.getText();
      return root !== undefined && !local && ours(root) && STABLE.test(text) ? text : TRACKED;
    }
    if (kind === 'function') return TRACKED;
    if (kind === 'builtin') return null;
    // What the type check cannot place may be a function. Without one, a member of an import may be, and the
    // state of an async computed or of an action the file declares is a signal of it
    if (kindAt || (root !== undefined && !local && imported.has(root))) return TRACKED;
    const entry = root !== undefined && !local ? declared.get(root) : undefined;
    const state = ts.isPropertyAccessExpression(called) && ts.isIdentifier(bare(called.expression)) && called.name.text;
    const states =
      entry?.kind === 'signal' && entry.async
        ? ['loading', 'error']
        : root !== undefined && !local && actions.has(root)
          ? ['pending', 'error']
          : [];
    return state && states.includes(state) ? `${root}.${state}` : undefined;
  };

  /**
   * Whether a call with arguments runs a function the compiler cannot read (one without arguments is `readOf`'s).
   * By its type, where there is a type check: any function that is not the language's own, and not one the
   * file declares (`readsOf` reads those), and what the check cannot place. Without one, by what is called:
   * - a name imported from another module, or a member of one: `fmt(price())`, `i18n.t('title')`
   * - a value the file makes that is not a function it declares, called itself: `t('title')` after
   *   `const t = useI18n()` or `const { t } = i18n`
   * - a function prop: `props.format(price())`
   * and not a global (`String(count())`), a method of a value (`price().toFixed(2)`, `labels.join(', ')`) or
   * of a row's item.
   */
  const callsUnseen = (call: ts.CallExpression, inside?: Locals): boolean => {
    if (call.arguments.length === 0) return false;
    const { root, member } = rootOf(call.expression);
    if (root !== undefined && own.has(root)) return false;
    const local = root !== undefined && !!inside?.all.has(root);
    if (root !== undefined && !member && !local && declared.get(root)) return false;
    const kind = kindOf(call.expression, inside);
    // A function the helper declares itself is read with the helper's body
    if (kind === 'function') return !local || member || inside!.parameters.has(root!);
    if (kind !== 'unknown') return false;
    if (kindAt) return call.expression.kind !== ts.SyntaxKind.ImportKeyword;
    if (root === undefined || local) return false;
    if (declared.has(root)) return !member && declared.get(root) === null;
    if (destructured.has(root)) return !member;
    return imported.has(root) || (member && root === 'props');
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
    const inside = localNames(fn);
    const found = new Set<string>();
    const visit = (node: ts.Node): void => {
      if (readsProp(node, inside)) found.add(PROPS);
      if (readsGetter(node, inside)) found.add(TRACKED);
      if (ts.isCallExpression(node)) {
        if (callsUnseen(node, inside)) found.add(TRACKED);
        const callee = node.expression;
        const read = node.arguments.length === 0 ? readOf(callee, inside) : undefined;
        if (read) found.add(read);
        else if (read === null) {
          // no signal
        } else if (ts.isIdentifier(callee) && !inside.all.has(callee.text)) {
          // Only what the file declares counts here: a name it does not have may be a global
          const inner = declared.get(callee.text);
          if (inner?.kind === 'signal' && node.arguments.length === 0) found.add(callee.text);
          else if (inner?.kind === 'subscribable') found.add(callee.text);
          else if (inner?.kind === 'function') for (const signal of readsOf(callee.text, visiting)) found.add(signal);
        } else if (
          node.arguments.length === 0 &&
          ts.isPropertyAccessExpression(callee) &&
          ts.isIdentifier(callee.expression) &&
          callee.expression.text === 'props' &&
          !inside.all.has('props')
        ) {
          found.add(`props.${callee.name.text}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    // A parameter's default is read when the call leaves it out
    for (const { initializer } of fn.parameters) if (initializer) visit(initializer);
    if (fn.body) visit(fn.body);
    visiting.delete(name);
    const list = [...found];
    reads.set(name, list);
    return list;
  };

  return {
    callsUnseen: (call) => callsUnseen(call),
    readOf: (callee) => readOf(callee),
    isSignalName: (name) => {
      if (declared.get(name)?.kind === 'function' || declared.get(name)?.kind === 'subscribable') return false;
      const read = readOfName(name, () => 'unknown');
      return read === undefined || read === name;
    },
    isFunction: (name) => declared.get(name)?.kind === 'function' || declared.get(name)?.kind === 'subscribable',
    isRef: (name) => declared.get(name)?.kind === 'ref',
    isValue: (name) => {
      if (declared.has(name)) return declared.get(name) === null;
      if (!destructured.has(name) && !given.has(name)) return false;
      // Taken out of a value (`const { label } = props`): a value, unless its type says it is a function
      const kind = kindOfName(name);
      return kind !== 'function' && kind !== 'builtin';
    },
    readsOf: (name) => readsOf(name, new Set()),
    readsProp: (node) => readsProp(node),
    readsGetter: (node) => readsGetter(node),
    propsFollowed: () => void (followsProps = true),
    unsure,
    followsProps: () => followsProps,
  };
};
