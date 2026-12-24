/**
 * THANE417 — no-snapshot-in-template
 *
 * A setup runs once. A variable it fills from a signal holds the value the signal had then, so a template that
 * shows the variable never changes:
 *
 *   const name = user().name;                   // read once
 *   html`<p>${name}</p>`                        // ❌ stays what it was
 *   html`<p>${user().name}</p>`                 // ✅ the binding follows `user`
 *   const name = computed(() => user().name);   // ✅ and so does `${name()}`
 *
 * Reported where a template reads such a variable as a value: in text, an attribute, the condition of `when()`,
 * the list of `repeat()`, a child's prop; where it calls a function of the file whose body reads one
 * (`const shout = () => name.toUpperCase()`, then `${shout()}`); and in the function of a `computed()`, a
 * `linked()` or an `effect()`, which runs again for what it reads and never for this:
 *
 *   const { id } = props;
 *   const user = computed(async (signal) => api.user(id, signal));         // ❌ no request for the next id
 *   const user = computed(async (signal) => api.user(props.id, signal));   // ✅
 *
 * Such a variable is a `const` or `let`
 * of a setup or of the module whose initialiser reads a signal (`count()`, a store's `user()`, `props.count()`),
 * a prop (`props.label`, `const { label } = props`, `({ props: { label } })`), or another such variable.
 *
 * A `let` of the setup or the module that a function inside it writes is no state of the page either, and is reported
 * where a component's template reads it (`let count = 0`, then `${count}`): nothing tells the template of a write.
 *
 * Not reported: a snapshot in a function that reads the same thing as it is now (`count() - start`, against what it
 * was at first); a variable that is itself a signal, a computed, a function or a template; a read the
 * initialiser makes inside a function (`untrack(() => count())` is how a value is read once on purpose); a
 * signal or a function the variable holds, called in the template (`form.name()`); and what an event handler,
 * or a function handed to a child, reads when it runs.
 *
 * A signal of another module is known by its type, and so is a prop that is a value: without the build's type
 * check the rule sees the signals the file declares and `props.name()`.
 *
 * In a setup it also reports what holds a value read once where a `linked` signal follows it:
 *
 *   const email = signal(form().email);            // ❌ starts from `form`, and never follows it
 *   effect(() => name(user()?.name ?? ''));        // ❌ a copy of `user`, a second way to write the same
 *   const email = linked(() => form().email);      // ✅ follows `form`, and can still be written
 *
 * A signal's first value is reported where it reads a signal the file declares or the type check knows for one, as
 * the setup runs (not inside `untrack(() => …)`). A prop is left alone (`signal(props.initial)`), and so is a
 * signal the module makes. An effect is reported when its one statement writes a `const` signal of the setup with a
 * value that reads a signal and not the signal written.
 */

import * as ts from 'typescript/ast';
import type { Diagnostic } from '../../../types.js';
import type { LintRuleDefinition } from './types.js';
import { ErrorCode, snippet } from '../../../errors.js';
import { FN } from '../../../utils/constants.js';
import { isDefineComponentCall, isNameOnly, propsNames } from '../../../utils/ast-utils.js';
import { UNTYPED, isSignalKind, type CalleeKind, type CalleeKinds } from '../../../utils/callee-kinds.js';
import {
  createReporter,
  declarationKeyword,
  eventOfSlot,
  isTaggedWith,
  readsDeclaredSignal,
  slotsOf,
} from './lint-utils.js';
import { functionGivenTo, isThanes } from './async-utils.js';

type Setup = ts.ArrowFunction | ts.FunctionExpression;

const COMPUTED = 'computed';

/** A variable that holds what was read once */
interface Snapshot {
  /** What it was read from, as the source writes it: `user()`, `props.label` */
  from: string;
  /** The expression that reads the same value as it is now, where the declaration gives one: `user().name` */
  live: string | undefined;
  /** What read it: a setup's statement, the module's, or the setup's parameter (`({ props: { label } })`) */
  by: 'setup' | 'module' | 'parameter';
}

/** Where a read of a name gets its value, when that is a variable which can hold a snapshot */
interface Declared {
  name: ts.Identifier;
  /** Undefined for a name the setup's parameter takes out of the props */
  declaration: ts.VariableDeclaration | undefined;
  setup: Setup | undefined;
}

/** Through what changes nothing of a value: parentheses, `!`, `as` and `satisfies` */
const bare = (node: ts.Expression): ts.Expression => {
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    node = node.expression;
  }
  return node;
};

/** Whether an html template is written anywhere in `node`: a branch of a ternary, or an argument of `when()` */
const holdsTemplate = (node: ts.Node): boolean =>
  isTaggedWith(node, [FN.HTML]) || !!node.forEachChild((child) => holdsTemplate(child) || undefined);

/** Whether `node` is written in as many html templates, one in another */
const inTemplateOf = (node: ts.Node, depth: number): boolean => {
  for (let outer = node.parent; outer; outer = outer.parent) {
    if (isTaggedWith(outer, [FN.HTML]) && --depth === 0) return true;
  }
  return false;
};

/** The function when it is a component's setup: an argument of `defineComponent(…)` */
const asSetup = (node: ts.Node): Setup | undefined =>
  (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
  ts.isCallExpression(node.parent) &&
  isDefineComponentCall(node.parent) &&
  node.parent.arguments.includes(node)
    ? node
    : undefined;

/** The identifier that binds `name` in a declaration's name or pattern */
const bindingOf = (binding: ts.BindingName, name: string): ts.Identifier | undefined => {
  if (ts.isIdentifier(binding)) return binding.text === name ? binding : undefined;
  for (const element of binding.elements) {
    const found = element.name && bindingOf(element.name, name);
    if (found) return found;
  }
  return undefined;
};

/** Whether a setup's parameter takes `bound` out of the props: `({ props: { label } })` */
const takenFromProps = (parameter: ts.ParameterDeclaration, bound: ts.Identifier): boolean =>
  ts.isObjectBindingPattern(parameter.name) &&
  parameter.name.elements.some((element) => {
    const { name, propertyName: key = name } = element;
    return (
      !!key &&
      ts.isIdentifier(key) &&
      key.text === 'props' &&
      !!name &&
      !ts.isIdentifier(name) &&
      bound.pos >= name.pos &&
      bound.end <= name.end
    );
  });

/** What a read of a name refers to, through the scopes around it: a variable, a function, or neither */
const resolve = (
  id: ts.Identifier,
):
  | { variable: Declared; keyword: string; scope: ts.Node }
  | { parameter: ts.ParameterDeclaration; name: ts.Identifier; of: ts.SignatureDeclaration }
  | { fn: ts.FunctionDeclaration }
  | undefined => {
  const name = id.text;
  for (let node: ts.Node = id.parent; ; node = node.parent) {
    if (ts.isSignatureDeclaration(node)) {
      for (const parameter of node.parameters) {
        const bound = bindingOf(parameter.name, name);
        if (bound) return { parameter, name: bound, of: node };
      }
    }
    if (
      (ts.isForOfStatement(node) || ts.isForInStatement(node) || ts.isForStatement(node)) &&
      node.initializer &&
      ts.isVariableDeclarationList(node.initializer) &&
      node.initializer.declarations.some((declaration) => bindingOf(declaration.name, name))
    ) {
      return undefined;
    }
    if (ts.isCatchClause(node) && node.variableDeclaration && bindingOf(node.variableDeclaration.name, name)) {
      return undefined;
    }
    if (ts.isBlock(node) || ts.isSourceFile(node) || ts.isModuleBlock(node)) {
      for (const statement of node.statements) {
        if (ts.isVariableStatement(statement)) {
          for (const declaration of statement.declarationList.declarations) {
            const bound = bindingOf(declaration.name, name);
            if (!bound) continue;
            const setup = ts.isBlock(node) ? asSetup(node.parent) : undefined;
            return {
              variable: { name: bound, declaration, setup },
              keyword: declarationKeyword(statement.declarationList),
              scope: node,
            };
          }
        } else if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) {
          return { fn: statement };
        } else if (
          (ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) &&
          statement.name?.text === name
        ) {
          return undefined;
        }
      }
    }
    if (ts.isSourceFile(node)) return undefined;
  }
};

/** What a parameter's pattern takes `name` from, as a read of the parameter would write it: `props.user.name` */
const memberTaken = (name: ts.Identifier): string => {
  let path = '';
  for (let node: ts.Node = name.parent; ts.isBindingElement(node); node = node.parent.parent) {
    const key = node.propertyName ?? node.name;
    path = ts.isArrayBindingPattern(node.parent)
      ? `[${node.parent.elements.indexOf(node)}]${path}`
      : `.${key && ts.isIdentifier(key) ? key.text : '…'}${path}`;
  }
  return path.slice(1);
};

/** An expression as the operand of `.name` or `[0]` */
const operand = (text: string, node: ts.Expression): string =>
  ts.isIdentifier(node) ||
  ts.isCallExpression(node) ||
  ts.isPropertyAccessExpression(node) ||
  ts.isElementAccessExpression(node)
    ? text
    : `(${text})`;

const check = (sourceFile: ts.SourceFile, filePath: string, types: CalleeKinds = UNTYPED): Diagnostic[] => {
  const { diagnostics, report } = createReporter(sourceFile, filePath, ErrorCode.NO_SNAPSHOT_IN_TEMPLATE, 'error');
  const typed = types.has(filePath);
  const kindOf = (node: ts.Node): CalleeKind => types.kindAt(filePath, node.getStart(sourceFile), node.end);
  const text = (node: ts.Node): string => node.getText(sourceFile);
  type Names = ReturnType<typeof propsNames>;

  /** The call when it calls thane's `name`, which a file imports under that name (THANE413) */
  const thaneCall = (node: ts.Expression, name: string): ts.CallExpression | undefined =>
    ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name ? node : undefined;

  /** Whether `node` is the props of the setup that names them so: `props`, or `ctx.props` */
  const isProps = (node: ts.Node, names: Names): boolean =>
    ts.isIdentifier(node)
      ? node.text === names.props && !isNameOnly(node)
      : ts.isPropertyAccessExpression(node) &&
        node.name.text === 'props' &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === names.context;

  /** Whether a call without arguments of `callee` reads a signal */
  const readsSignal = (callee: ts.Expression, names: Names): boolean => {
    const kind = kindOf(callee);
    if (isSignalKind(kind)) return true;
    if (kind !== 'unknown') return false;
    const called = bare(callee);
    if (ts.isIdentifier(called)) return readsDeclaredSignal(called);
    // A prop that is called is a signal the parent handed over
    return ts.isPropertyAccessExpression(called) && isProps(bare(called.expression), names);
  };

  /**
   * Whether `node` reads a prop as a value: `props.label`, `props[key]`, the props spread. Not a prop that is
   * called, and not a signal or a function handed on (`props.count`, `props.onPick`). The type check says which
   * a prop is, so without it no prop counts.
   */
  const readsProp = (node: ts.Node, names: Names): boolean => {
    if (!typed) return false;
    if (ts.isSpreadAssignment(node) || ts.isSpreadElement(node)) return isProps(bare(node.expression), names);
    if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) return false;
    if (!isProps(bare(node.expression), names)) return false;
    if (ts.isCallExpression(node.parent) && node.parent.expression === node) return false;
    return kindOf(node) === 'unknown';
  };

  const snapshots = new Map<ts.Identifier, Snapshot | null>();

  /** The snapshot a read of a name reads, when the name is such a variable */
  const snapshotAt = (id: ts.Identifier): Snapshot | undefined => {
    const found = resolve(id);
    let declared: Declared | undefined;
    if (found && 'variable' in found) {
      // A `const` or `let` of a setup or of the module
      const here = found.variable.setup !== undefined || ts.isSourceFile(found.scope);
      if (here && (found.keyword === 'const' || found.keyword === 'let')) declared = found.variable;
    } else if (found && 'parameter' in found) {
      const setup = asSetup(found.of);
      if (setup && found.parameter === setup.parameters[0] && takenFromProps(found.parameter, found.name)) {
        declared = { name: found.name, declaration: undefined, setup };
      }
    }
    if (!declared) return undefined;
    if (!snapshots.has(declared.name)) {
      // While it is worked out, a variable is no snapshot of itself
      snapshots.set(declared.name, null);
      snapshots.set(declared.name, snapshotOf(declared));
    }
    return snapshots.get(declared.name) ?? undefined;
  };

  /**
   * What an expression reads as it is evaluated: the first signal, prop or snapshot (`from`), and whether it
   * reads a snapshot at all (`through`). What a function or a template inside it reads is read later.
   */
  const readsOf = (expression: ts.Node, names: Names): { from: string | undefined; through: boolean } => {
    let from: string | undefined;
    let through = false;
    const visit = (node: ts.Node): void => {
      if (ts.isFunctionLike(node) || ts.isClassLikeDeclaration(node) || ts.isTaggedTemplateExpression(node)) return;
      if (ts.isTypeNode(node)) return;
      if (ts.isCallExpression(node) && node.arguments.length === 0 && readsSignal(node.expression, names)) {
        from ??= text(node);
        return;
      }
      if (readsProp(node, names)) {
        from ??= text(ts.isSpreadAssignment(node) || ts.isSpreadElement(node) ? node.expression : node);
        return;
      }
      if (ts.isIdentifier(node)) {
        const snapshot = isNameOnly(node) ? undefined : snapshotAt(node);
        if (snapshot) {
          from ??= snapshot.from;
          through = true;
        }
        return;
      }
      node.forEachChild(visit);
    };
    visit(expression);
    return { from, through };
  };

  /**
   * How a template reads, as it is now, what a declaration read once: the initialiser, or the member of it that
   * one level of a pattern takes (`const { name } = user()` is `user().name`, `const [first] = items()` is
   * `items()[0]`). Undefined where that is not one expression.
   */
  const liveRead = (
    name: ts.Identifier,
    declaration: ts.VariableDeclaration,
    init: ts.Expression,
  ): string | undefined => {
    // A literal that holds a read among other things is not what a template would write
    if (ts.isIdentifier(declaration.name)) {
      return ts.isObjectLiteralExpression(init) || ts.isArrayLiteralExpression(init) ? undefined : text(init);
    }
    const element = name.parent;
    if (
      !ts.isBindingElement(element) ||
      element.parent !== declaration.name ||
      element.dotDotDotToken ||
      element.initializer
    ) {
      return undefined;
    }
    const from = operand(text(init), init);
    if (ts.isArrayBindingPattern(declaration.name)) return `${from}[${declaration.name.elements.indexOf(element)}]`;
    const key = element.propertyName ?? element.name;
    return key && ts.isIdentifier(key) ? `${from}.${key.text}` : undefined;
  };

  const snapshotOf = ({ name, declaration, setup }: Declared): Snapshot | null => {
    // A signal, a computed or a function is not a value that was read
    if (kindOf(name) !== 'unknown') return null;
    if (!declaration) {
      // Taken out of the props by the setup's parameter. Which prop is a value, the type check says.
      const prop = memberTaken(name);
      return typed ? { from: prop, live: prop, by: 'parameter' } : null;
    }
    const init = declaration.initializer && bare(declaration.initializer);
    if (!init || ts.isFunctionLike(init) || ts.isClassLikeDeclaration(init) || ts.isTaggedTemplateExpression(init))
      return null;
    // A signal that starts from what another one holds is a signal: `signal(count())`
    if (thaneCall(init, FN.SIGNAL) || thaneCall(init, COMPUTED) || thaneCall(init, FN.LINKED)) return null;
    // A template that is chosen or made as the setup runs is THANE405's and THANE403's
    if (holdsTemplate(init)) return null;
    const names = propsNames(setup);
    const by = setup ? 'setup' : 'module';
    // `const { label } = props` reads the prop as it is then
    if (typed && !ts.isIdentifier(declaration.name) && isProps(init, names)) {
      return { from: text(init), live: liveRead(name, declaration, init), by };
    }
    const { from, through } = readsOf(init, names);
    if (from === undefined) return null;
    // Through another snapshot, the initialiser is no live read wherever it is written
    return { from, live: through ? undefined : liveRead(name, declaration, init), by };
  };

  /**
   * Whether a read of a variable only calls a signal or a function that the variable holds (`form.name()`,
   * `t('title')`), which is no read of what the variable was given. A method the language declares reads the
   * value itself (`name.trim()`, `rows.map(…)`).
   */
  const callsThrough = (id: ts.Identifier): boolean => {
    let node: ts.Expression = id;
    for (;;) {
      const parent = node.parent;
      const inner =
        ts.isPropertyAccessExpression(parent) ||
        ts.isElementAccessExpression(parent) ||
        ts.isNonNullExpression(parent) ||
        ts.isParenthesizedExpression(parent);
      if (!inner || parent.expression !== node) break;
      node = parent;
    }
    const call = node.parent;
    return ts.isCallExpression(call) && call.expression === node && kindOf(node) !== 'builtin';
  };

  /** The function a call of a name runs, when the file declares it. What a `computed()` is given is read on its own. */
  const functionOf = (callee: ts.Identifier): ts.FunctionLikeDeclaration | undefined => {
    const found = resolve(callee);
    if (!found || 'parameter' in found) return undefined;
    if ('fn' in found) return found.fn;
    const declaration = found.variable.declaration;
    const init = declaration?.initializer && bare(declaration.initializer);
    if (!init || !declaration || !ts.isIdentifier(declaration.name)) return undefined;
    return ts.isArrowFunction(init) || ts.isFunctionExpression(init) ? init : undefined;
  };

  /** The first snapshot a function reads when it runs, through the functions of the file it calls */
  const staleIn = (
    fn: ts.FunctionLikeDeclaration,
    seen: Set<ts.Node>,
  ): { variable: ts.Identifier; snapshot: Snapshot } | undefined => {
    const visit = (node: ts.Node): { variable: ts.Identifier; snapshot: Snapshot } | undefined => {
      if (ts.isTypeNode(node) || isTaggedWith(node, [FN.HTML])) return undefined;
      if (ts.isIdentifier(node)) {
        const snapshot = isNameOnly(node) ? undefined : snapshotAt(node);
        return snapshot && !callsThrough(node) ? { variable: node, snapshot } : undefined;
      }
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const called = functionOf(node.expression);
        if (called && !seen.has(called)) {
          seen.add(called);
          const found = staleIn(called, seen);
          if (found) return found;
        }
      }
      return node.forEachChild(visit);
    };
    return fn.body ? visit(fn.body) : undefined;
  };

  /** Whether `node` reads `from` where it stands or in a function inside it: `count()`, `props.id` */
  const readsNow = (node: ts.Node, from: string): boolean =>
    ((ts.isCallExpression(node) || ts.isPropertyAccessExpression(node)) && text(node) === from) ||
    !!node.forEachChild((child) => readsNow(child, from) || undefined);

  const reportedIn = new Set<ts.Identifier>();
  /** A snapshot in the function of a `computed()`, a `linked()` or an `effect()`, which runs again for what it reads */
  const visitReactive = (fn: ts.FunctionLikeDeclaration, name: string): void => {
    const stale = staleIn(fn, new Set([fn]));
    if (!stale || reportedIn.has(stale.variable) || readsNow(fn, stale.snapshot.from)) return;
    reportedIn.add(stale.variable);
    const { variable, snapshot } = stale;
    const read = snippet(snapshot.live ?? snapshot.from, 40);
    const inside = name === 'effect' ? 'this effect' : `this \`${name}\``;
    report(
      variable,
      `\`${snippet(variable.text, 24)}\` was read once from \`${snippet(snapshot.from, 32)}\` ${where(snapshot)}, so ${inside} will not run again when that changes.`,
      snapshot.by === 'parameter'
        ? `Take \`props\` in the setup's parameter, and read \`${read}\` here.`
        : `Read \`${read}\` here, in the place of \`${snippet(variable.text, 32)}\`, or \`untrack()\` it in setup if once is meant.`,
    );
  };

  const writtenLater = new Map<ts.VariableDeclaration, boolean>();
  /** Whether a name reads a `let` of a setup or the module that a function inside that writes */
  const isPlainState = (id: ts.Identifier): boolean => {
    const found = resolve(id);
    if (!found || !('variable' in found) || found.keyword !== 'let') return false;
    const { setup, declaration, name } = found.variable;
    if (!declaration || (!setup && !ts.isSourceFile(found.scope)) || kindOf(name) !== 'unknown') return false;
    let written = writtenLater.get(declaration);
    if (written === undefined) {
      const writes = (node: ts.Node, inner: boolean): boolean => {
        const target = ts.isBinaryExpression(node)
          ? node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
            node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
            ? node.left
            : undefined
          : ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)
            ? node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken
              ? node.operand
              : undefined
            : undefined;
        if (inner && target && ts.isIdentifier(target) && target.text === name.text) {
          const of = resolve(target);
          if (of && 'variable' in of && of.variable.declaration === declaration) return true;
        }
        const deeper = inner || ts.isFunctionLike(node);
        return !!node.forEachChild((child) => writes(child, deeper) || undefined);
      };
      written = writes(found.scope, false);
      writtenLater.set(declaration, written);
    }
    return written;
  };

  const where = (snapshot: Snapshot): string => (snapshot.by === 'module' ? 'as the module loaded' : 'in setup');

  /** A read in a template: what the template evaluates each time it is rendered or updated */
  const visitRead = (node: ts.Node): void => {
    // A template inside is visited on its own
    if (ts.isTypeNode(node) || isTaggedWith(node, [FN.HTML])) return;
    // A function that is not called here (a handler handed to a child) reads when it runs
    if (
      ts.isFunctionLike(node) &&
      !(ts.isCallExpression(node.parent) && node.parent.arguments.includes(node as never))
    ) {
      return;
    }
    if (ts.isIdentifier(node)) {
      const snapshot = isNameOnly(node) ? undefined : snapshotAt(node);
      const name = snippet(node.text, 32);
      // A branch or a row is made anew when it is shown, and reads the variable then
      if (!snapshot && !inTemplateOf(node, 2) && !isNameOnly(node) && !callsThrough(node) && isPlainState(node)) {
        const short = snippet(node.text, 24);
        report(
          node,
          `\`${name}\` is a plain variable that changes after the template has read it, and only a signal tells a template.`,
          `Make it a signal, \`const ${short} = signal(…)\`: \`${short}()\` reads it, and \`${short}(value)\` writes it.`,
        );
        return;
      }
      if (!snapshot || callsThrough(node)) return;
      report(
        node,
        `\`${name}\` was read once from \`${snippet(snapshot.from, 40)}\` ${where(snapshot)} and will not update.`,
        snapshot.by === 'parameter'
          ? `Take \`props\` in the setup's parameter, and read \`${snippet(snapshot.from, 40)}\` in the template.`
          : snapshot.live !== undefined
            ? `Read \`${snippet(snapshot.live)}\` in the template, or make \`${name}\` a \`computed\`.`
            : `Read \`${snippet(snapshot.from)}\` in the template, or in a \`computed\` that the template calls.`,
      );
      return;
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const called = functionOf(node.expression);
      const stale = called && staleIn(called, new Set([called]));
      if (stale) {
        const fn = snippet(node.expression.text, 32);
        const read = snippet(stale.snapshot.live ?? stale.snapshot.from, 40);
        report(
          node,
          `\`${fn}()\` reads \`${snippet(stale.variable.text, 32)}\`, which was read once ${where(stale.snapshot)} and will not update.`,
          stale.snapshot.by === 'parameter'
            ? `Take \`props\` in the setup's parameter, and read \`${read}\` inside \`${fn}\`.`
            : `Read \`${read}\` inside \`${fn}\`, which runs each time the template needs it.`,
        );
      }
    }
    node.forEachChild(visitRead);
  };

  /**
   * Whether a call without arguments of `callee` reads a signal, by its type or by its declaration in the file. A
   * prop that is called counts only by its type: without it, it may be a function handed over.
   */
  const readsKnownSignal = (callee: ts.Expression): boolean => {
    const kind = kindOf(callee);
    if (isSignalKind(kind)) return true;
    if (kind !== 'unknown') return false;
    const called = bare(callee);
    return ts.isIdentifier(called) && readsDeclaredSignal(called);
  };

  /** The first signal an expression reads as it is evaluated: not in a function or a template inside it */
  const signalReadIn = (expression: ts.Node): string | undefined => {
    let read: string | undefined;
    const visit = (node: ts.Node): void => {
      if (read !== undefined || ts.isTypeNode(node)) return;
      if (ts.isFunctionLike(node) || ts.isClassLikeDeclaration(node) || ts.isTaggedTemplateExpression(node)) return;
      if (ts.isCallExpression(node) && node.arguments.length === 0 && readsKnownSignal(node.expression)) {
        read = text(node);
        return;
      }
      node.forEachChild(visit);
    };
    visit(expression);
    return read;
  };

  /** What `linked(() => …)` is written with for a value: an object literal in parentheses */
  const arrowBody = (value: ts.Expression): string =>
    ts.isObjectLiteralExpression(bare(value)) && !ts.isParenthesizedExpression(value)
      ? `(${text(value)})`
      : text(value);

  /** `signal(form().email)`: a signal whose first value is read from another, once, as the setup runs */
  const startsFrom = (call: ts.CallExpression): void => {
    const given = call.arguments[0];
    const read = given && signalReadIn(given);
    if (!read) return;
    report(
      call,
      `\`${snippet(text(call), 40)}\` reads \`${snippet(read, 32)}\` once, in setup, and will not follow it.`,
      `Write \`linked(() => ${snippet(arrowBody(given), 40)})\`, which follows it and can still be written, ` +
        `or \`untrack()\` the read if once is meant.`,
    );
  };

  /** `effect(() => name(user().name))`: an effect whose one statement copies a value into a signal of the setup */
  const copies = (call: ts.CallExpression, setup: Setup): void => {
    const given = call.arguments[0] && bare(call.arguments[0]);
    if (!given || (!ts.isArrowFunction(given) && !ts.isFunctionExpression(given))) return;
    if (given.parameters.length > 0 || call.arguments.length > 1) return;
    let body: ts.Node = given.body;
    if (ts.isBlock(body)) {
      const [only, ...more] = body.statements;
      if (!only || more.length > 0 || !ts.isExpressionStatement(only)) return;
      body = only.expression;
    }
    const write = bare(body as ts.Expression);
    if (!ts.isCallExpression(write) || !ts.isIdentifier(write.expression) || write.arguments.length !== 1) return;
    const target = write.expression;
    const value = write.arguments[0]!;
    // A signal the setup makes with `signal(…)`, and not one it is given or one of the module
    const found = resolve(target);
    if (!found || !('variable' in found) || found.variable.setup !== setup) return;
    const declaration = found.variable.declaration;
    const init = declaration?.initializer;
    if (found.keyword !== 'const' || !declaration || !ts.isIdentifier(declaration.name)) return;
    if (!init || !thaneCall(bare(init), FN.SIGNAL)) {
      return;
    }
    // What reads the signal it writes is more than a copy: `n(n() + 1)`
    let readsTarget = false;
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node) && node.text === target.text && !isNameOnly(node)) readsTarget = true;
      if (!readsTarget) node.forEachChild(visit);
    };
    visit(value);
    if (readsTarget || !signalReadIn(value)) return;
    const name = snippet(target.text, 24);
    const copied = snippet(text(value), 40);
    report(
      call,
      `An effect that only copies \`${copied}\` into \`${name}\` is a second way to write a signal that follows another.`,
      `Declare \`${name} = linked(() => ${snippet(arrowBody(value), 40)})\` in place of the signal and the effect.`,
    );
  };

  /** The statements a setup runs once: what is not inside a function of it */
  const visitSetup = (setup: Setup): void => {
    const walk = (node: ts.Node): void => {
      if (ts.isFunctionLike(node) || ts.isClassLikeDeclaration(node)) return;
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const callee = node.expression.text;
        if (callee === FN.SIGNAL && isThanes(sourceFile, FN.SIGNAL)) startsFrom(node);
        else if (callee === 'effect' && isThanes(sourceFile, 'effect')) copies(node, setup);
      }
      node.forEachChild(walk);
    };
    walk(setup.body);
  };

  const visit = (node: ts.Node): void => {
    const setup = asSetup(node);
    if (setup) visitSetup(setup);
    for (const name of [COMPUTED, FN.LINKED, 'effect']) {
      const given = functionGivenTo(node, name);
      if (given && isThanes(sourceFile, name)) visitReactive(given, name);
    }
    if (isTaggedWith(node, [FN.HTML])) {
      for (const slot of slotsOf(node)) {
        // A handler reads what it reads when the event comes
        if (!eventOfSlot(slot)) visitRead(slot.expression);
      }
    }
    node.forEachChild(visit);
  };

  visit(sourceFile);
  return diagnostics;
};

export const noSnapshotInTemplate: LintRuleDefinition = {
  meta: {
    code: ErrorCode.NO_SNAPSHOT_IN_TEMPLATE,
    name: 'no-snapshot-in-template',
    severity: 'error',
    description: 'A template reads a signal where it shows it: not a variable the setup read it into once.',
  },
  check,
};
