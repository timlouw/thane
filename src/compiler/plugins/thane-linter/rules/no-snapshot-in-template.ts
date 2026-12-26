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
 * of a setup or of the module whose initialiser reads a signal (`count()`, a store's `user()`, `props.count()`), or
 * calls a function of the file that gives what it read of one (`const total = () => rows().length`, then `total()`),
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
import { ErrorCode, snippet } from '../../../errors.js';
import { FN } from '../../../utils/constants.js';
import {
  isHtmlTemplate,
  bare,
  isAsync,
  isDefineComponentCall,
  isNameOnly,
  isWrittenFunction,
  propsNames,
  valuesReturned,
  type WrittenFunction,
} from '../../../utils/ast-utils.js';
import { isSignalKind } from '../../../utils/callee-kinds.js';
import { constValue, declarationOf, keywordOf, type Declared } from '../../../utils/scope.js';
import { assignedBy, declaredFunction, eventOfSlot, lintRule, slotsOf } from './lint-utils.js';
import { functionGivenTo, isThanes } from './async-utils.js';

/** A variable that holds what was read once */
interface Snapshot {
  /** What it was read from, as the source writes it: `user()`, `props.label` */
  from: string;
  /** The expression that reads the same value as it is now, where the declaration gives one: `user().name` */
  live: string | undefined;
  /** What read it: a setup's statement, the module's, or the setup's parameter (`({ props: { label } })`) */
  by: 'setup' | 'module' | 'parameter';
}

/** A variable that can hold a snapshot */
interface Held {
  name: ts.Identifier;
  /** Undefined for a name the setup's parameter takes out of the props */
  declaration: ts.VariableDeclaration | undefined;
  setup: WrittenFunction | undefined;
}

/** Whether an html template is written anywhere in `node`: a branch of a ternary, or an argument of `when()` */
const holdsTemplate = (node: ts.Node): boolean =>
  isHtmlTemplate(node) || !!node.forEachChild((child) => holdsTemplate(child) || undefined);

/** Whether `node` is written in as many html templates, one in another */
const inTemplateOf = (node: ts.Node, depth: number): boolean => {
  for (let outer = node.parent; outer; outer = outer.parent) {
    if (isHtmlTemplate(outer) && --depth === 0) return true;
  }
  return false;
};

/** The function when it is a component's setup: an argument of `defineComponent(…)` */
const asSetup = (node: ts.Node): WrittenFunction | undefined =>
  isWrittenFunction(node) &&
  ts.isCallExpression(node.parent) &&
  isDefineComponentCall(node.parent) &&
  node.parent.arguments.includes(node)
    ? node
    : undefined;

/** The setup a declaration is one of: a parameter, or a variable of a statement of its body */
const setupOf = ({ scope }: Declared): WrittenFunction | undefined => asSetup(ts.isBlock(scope) ? scope.parent : scope);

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

/** The variable that a read of a name refers to, when it is a `const` or a `let` of a setup or of the module */
const variableOf = (id: ts.Identifier): (Held & { keyword: 'const' | 'let'; scope: ts.Node }) | undefined => {
  const found = declarationOf(id);
  const keyword = found && keywordOf(found);
  if (keyword !== 'const' && keyword !== 'let') return undefined;
  const { name, by, scope } = found!;
  const setup = setupOf(found!);
  return setup || ts.isSourceFile(scope)
    ? { name, declaration: by as ts.VariableDeclaration, setup, keyword, scope }
    : undefined;
};

/** The name that a read refers to, when the setup's parameter takes it out of the props */
const propOf = (id: ts.Identifier): Held | undefined => {
  const found = declarationOf(id);
  const setup = found && setupOf(found);
  if (!setup || found.by !== setup.parameters[0]) return undefined;
  return takenFromProps(setup.parameters[0], found.name)
    ? { name: found.name, declaration: undefined, setup }
    : undefined;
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

export const noSnapshotInTemplate = lintRule(
  ErrorCode.NO_SNAPSHOT_IN_TEMPLATE,
  'error',
  ({ sourceFile, filePath, types, kindOf, text, report }) => {
    const typed = types.has(filePath);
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
      if (kind !== 'unknown') return isSignalKind(kind);
      const called = bare(callee);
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
      const declared = variableOf(id) ?? propOf(id);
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
    const readsOf = (
      expression: ts.Node,
      names: Names,
      seen: ReadonlySet<ts.Node> = new Set(),
    ): { from: string | undefined; through: boolean } => {
      let from: string | undefined;
      let through = false;
      const visit = (node: ts.Node): void => {
        if (ts.isFunctionLike(node) || ts.isClassLikeDeclaration(node) || ts.isTaggedTemplateExpression(node)) return;
        if (ts.isTypeNode(node)) return;
        if (ts.isCallExpression(node) && node.arguments.length === 0 && readsSignal(node.expression, names)) {
          from ??= text(node);
          return;
        }
        const called =
          ts.isCallExpression(node) && ts.isIdentifier(node.expression) && declaredFunction(node.expression);
        if (called && !seen.has(called) && !isAsync(called)) {
          const within = new Set(seen).add(called);
          if (valuesReturned(called).some((value) => readsOf(value, names, within).from !== undefined))
            from ??= text(node);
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

    const snapshotOf = ({ name, declaration, setup }: Held): Snapshot | null => {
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
      if (thaneCall(init, FN.SIGNAL) || thaneCall(init, FN.COMPUTED) || thaneCall(init, FN.LINKED)) return null;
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

    /** The first snapshot a function reads when it runs, through the functions of the file it calls */
    const staleIn = (
      fn: ts.FunctionLikeDeclaration,
      seen: Set<ts.Node>,
    ): { variable: ts.Identifier; snapshot: Snapshot } | undefined => {
      const visit = (node: ts.Node): { variable: ts.Identifier; snapshot: Snapshot } | undefined => {
        if (ts.isTypeNode(node) || isHtmlTemplate(node)) return undefined;
        if (ts.isIdentifier(node)) {
          const snapshot = isNameOnly(node) ? undefined : snapshotAt(node);
          return snapshot && !callsThrough(node) ? { variable: node, snapshot } : undefined;
        }
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
          const called = declaredFunction(node.expression);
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
      const inside = name === FN.EFFECT ? 'this effect' : `this \`${name}\``;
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
      const found = variableOf(id);
      if (found?.keyword !== 'let' || kindOf(found.name) !== 'unknown') return false;
      const { name, scope } = found;
      const declaration = found.declaration!;
      let written = writtenLater.get(declaration);
      if (written === undefined) {
        const writes = (node: ts.Node, inner: boolean): boolean => {
          const target = inner && assignedBy(node);
          if (target && ts.isIdentifier(target) && target.text === name.text) {
            if (declarationOf(target)?.by === declaration) return true;
          }
          const deeper = inner || ts.isFunctionLike(node);
          return !!node.forEachChild((child) => writes(child, deeper) || undefined);
        };
        written = writes(scope, false);
        writtenLater.set(declaration, written);
      }
      return written;
    };

    const where = (snapshot: Snapshot): string => (snapshot.by === 'module' ? 'as the module loaded' : 'in setup');

    /** A read in a template: what the template evaluates each time it is rendered or updated */
    const visitRead = (node: ts.Node): void => {
      // A template inside is visited on its own
      if (ts.isTypeNode(node) || isHtmlTemplate(node)) return;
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
        const called = declaredFunction(node.expression);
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

    /** The first signal an expression reads as it is evaluated: not in a function or a template inside it */
    const signalReadIn = (expression: ts.Node): string | undefined => {
      let read: string | undefined;
      const visit = (node: ts.Node): void => {
        if (read !== undefined || ts.isTypeNode(node)) return;
        if (ts.isFunctionLike(node) || ts.isClassLikeDeclaration(node) || ts.isTaggedTemplateExpression(node)) return;
        if (ts.isCallExpression(node) && node.arguments.length === 0 && isSignalKind(kindOf(node.expression))) {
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
    const copies = (call: ts.CallExpression, setup: WrittenFunction): void => {
      const given = call.arguments[0] && bare(call.arguments[0]);
      if (!given || !isWrittenFunction(given)) return;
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
      const found = variableOf(target);
      if (found?.setup !== setup || found.keyword !== 'const') return;
      const init = constValue(target);
      if (!init || !thaneCall(init, FN.SIGNAL)) return;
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
    const visitSetup = (setup: WrittenFunction): void => {
      const walk = (node: ts.Node): void => {
        if (ts.isFunctionLike(node) || ts.isClassLikeDeclaration(node)) return;
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
          const callee = node.expression.text;
          if (callee === FN.SIGNAL && isThanes(sourceFile, FN.SIGNAL)) startsFrom(node);
          else if (callee === FN.EFFECT && isThanes(sourceFile, FN.EFFECT)) copies(node, setup);
        }
        node.forEachChild(walk);
      };
      walk(setup.body);
    };

    const visit = (node: ts.Node): void => {
      const setup = asSetup(node);
      if (setup) visitSetup(setup);
      for (const name of [FN.COMPUTED, FN.LINKED, FN.EFFECT]) {
        const given = functionGivenTo(node, name);
        if (given && isThanes(sourceFile, name)) visitReactive(given, name);
      }
      if (isHtmlTemplate(node)) {
        for (const slot of slotsOf(node)) {
          // A handler reads what it reads when the event comes
          if (!eventOfSlot(slot)) visitRead(slot.expression);
        }
      }
      node.forEachChild(visit);
    };

    visit(sourceFile);
  },
);
