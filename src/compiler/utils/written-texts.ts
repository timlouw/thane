/**
 * Where the text of an expression is written.
 *
 *   const LINKS = [{ to: '/about' }, { to: '/shop' }];
 *   repeat(LINKS, (link) => html`<a href=${link.to}>…</a>`)
 *
 * The type of `link.to` is `string`, which says nothing of the texts. This follows the names to them: through a
 * variable and what it is given later, a member of an object or a list, a signal and what it is written, a computed, the
 * function a call runs, a row's item, a component's props at each place that makes the component, and an import into the
 * file that exports it.
 *
 * It says what a value may be, and never that it is nothing else: what comes from a package or a request, or is worked
 * out, is not known. Nor is a text that a test of the source may keep away: in
 * `link.external ? … : html`<a href=${link.to}>``, some of the texts of `link.to` are never the link's. A test that only
 * asks whether the text is there keeps none away.
 */
import * as ts from 'typescript/ast';
import {
  bare,
  isLogical,
  isNameOnly,
  isWrittenFunction,
  propertyName,
  shorthandName,
  valuesReturned,
  wrapped,
} from './ast-utils.js';
import { sourceCache } from './cache.js';
import { FN } from './constants.js';
import type { ModuleResolver } from './module-graph.js';
import { declarationOf, declaredIn, importedFrom, keywordOf, type Declared } from './scope.js';
import { HOLE } from './template-tags.js';

export interface WrittenText {
  /** The literal, the template literal or the sum that is the text */
  node: ts.Expression;
  /** Its text, each part that is not known one HOLE */
  text: string;
}

export interface TextsFound {
  texts: WrittenText[];
  /** Whether they are all that the value may be */
  all: boolean;
}

/** Any element of a list, or any member of an object */
const EACH = Symbol('each');

/** A call, with what it gives the function it runs: nothing that is known for one that the framework runs */
interface Call {
  args: readonly ts.Expression[];
  from: Around;
}

/** What is read of a value: a member by its name, any of them, or what a call of it returns */
type Step = string | typeof EACH | Call;

/** What holds where an expression stands */
interface Around {
  /** The tests that decided whether the value got here */
  tests: readonly ts.Expression[];
  /** The call that each function around it was run by */
  calls: ReadonlyMap<ts.Node, Call>;
}

const NOWHERE: Around = { tests: [], calls: new Map() };

/** How many names, members and calls are followed for one expression */
const MOST = 400;

/** The export of `thane` or `thane/router` that a name is, whatever the file calls it */
const thaneName = (node: ts.Expression): string | undefined => {
  const found = ts.isIdentifier(node) ? declarationOf(node) : undefined;
  if (!found || !ts.isImportSpecifier(found.by) || !/^thane(?:\/|$)/.test(importedFrom(found) ?? '')) return undefined;
  return (found.by.propertyName ?? found.by.name).text;
};

/** The way from a value to a name that a pattern takes out of it: `props`, `to` for the `to` of `({ props: { to } })` */
const stepsTo = (name: ts.Identifier): Step[] | undefined => {
  const steps: Step[] = [];
  for (let at: ts.Node = name.parent; ts.isBindingElement(at); at = at.parent.parent) {
    if (at.dotDotDotToken) return undefined;
    const key = at.propertyName ?? at.name;
    if (ts.isArrayBindingPattern(at.parent)) steps.unshift(String(at.parent.elements.indexOf(at)));
    else if (key && (ts.isIdentifier(key) || ts.isStringLiteral(key))) steps.unshift(key.text);
    else return undefined;
  }
  return steps;
};

/** The whole of what is read from a name: `link.to` for the `link` in it, `cart.total()` for `cart` */
const readFrom = (name: ts.Identifier): ts.Expression => {
  let at: ts.Expression = wrapped(name);
  for (;;) {
    const { parent } = at;
    const goesOn =
      (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent) || ts.isCallExpression(parent)) &&
      parent.expression === at;
    if (!goesOn) return at;
    at = wrapped(parent);
  }
};

const asRead = (node: ts.Expression): string => node.getText().replace(/[\s?!()]/g, '');

/** Whether `asked` is all that `test` asks for: `link.to`, `!link.to`, `on() && link.to`, and not `link.to === here()` */
const isAskedAlone = (asked: ts.Expression, test: ts.Expression): boolean => {
  for (let at = asked; at !== test; at = wrapped(at.parent as ts.Expression)) {
    const { parent } = at;
    const isNot = ts.isPrefixUnaryExpression(parent) && parent.operator === ts.SyntaxKind.ExclamationToken;
    if (!isNot && !isLogical(parent)) return false;
  }
  return true;
};

/** The tests around a node that decide whether it is reached */
const testsAround = (node: ts.Node): ts.Expression[] => {
  const tests: ts.Expression[] = [];
  for (let child = node, parent = node.parent; parent; child = parent, parent = parent.parent) {
    if (ts.isConditionalExpression(parent) && child !== parent.condition) tests.push(parent.condition);
    else if (isLogical(parent) && child === parent.right) tests.push(parent.left);
    else if (ts.isIfStatement(parent) && child !== parent.expression) tests.push(parent.expression);
    else if (ts.isSwitchStatement(parent) && child !== parent.expression) tests.push(parent.expression);
    else if (ts.isCallExpression(parent) && child !== parent.arguments[0] && thaneName(parent.expression) === FN.WHEN) {
      tests.push(parent.arguments[0]!);
    } else if (ts.isBlock(parent) || ts.isCaseOrDefaultClause(parent)) {
      // `if (link.external) return …;` before it
      for (const statement of parent.statements) {
        if (statement === child) break;
        if (ts.isIfStatement(statement)) tests.push(statement.expression);
      }
    }
  }
  return tests;
};

/** The setup's one parameter gives its props, its route and its data, which say nothing of one another */
const isSetupParameter = (by: ts.Node): boolean => {
  const call = ts.isParameterDeclaration(by) && isWrittenFunction(by.parent) ? wrapped(by.parent).parent : undefined;
  if (!call || !ts.isCallExpression(call)) return false;
  const made = thaneName(call.expression);
  return made === FN.DEFINE_COMPONENT || made === FN.DEFINE_PAGE;
};

/** Whether two names come from one value: `to` and `external` of `const { to, external } = link` */
const isOneSource = (a: Declared, b: Declared): boolean =>
  a.name === b.name || (a.by === b.by && !isSetupParameter(a.by));

/**
 * Whether a test asks something else of what `read` refers to than whether it is there, by its name or by a `const` that
 * is worked out from it
 */
const decidesOn = (
  test: ts.Expression,
  read: ts.Identifier,
  declared: Declared,
  alone = true,
  /** The names that led here, each with whether the test only asks if it is there */
  seen = new Map<ts.Node, boolean>(),
): boolean => {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isIdentifier(node) && !isNameOnly(node)) {
      const named = declarationOf(node);
      const asked = readFrom(node);
      const onlyThere = alone && isAskedAlone(asked, test);
      if (named && isOneSource(named, declared)) {
        const text = asRead(asked);
        // How long a list is says nothing of what is in it
        found = !/\.length$/.test(text) && !(onlyThere && `${asRead(readFrom(read))}.`.startsWith(`${text}.`));
      } else if (named && keywordOf(named) === 'const' && ![false, onlyThere].includes(seen.get(named.by)!)) {
        seen.set(named.by, onlyThere);
        const value = (named.by as ts.VariableDeclaration).initializer;
        found = !!value && decidesOn(value, read, declared, onlyThere, seen);
      }
    }
    node.forEachChild(visit);
  };
  visit(test);
  return found;
};

/** The project's sources as far as texts are followed in them */
export class WrittenTexts {
  private readonly names = new WeakMap<ts.SourceFile, Map<string, ts.Identifier[]>>();
  private readonly resolved = new Map<string, ts.SourceFile | null>();

  /** `files` are the ones that the uses of a component, or of anything else that is exported, are looked for in */
  constructor(
    private readonly files: readonly ts.SourceFile[],
    private readonly resolve: ModuleResolver,
  ) {}

  /** The texts that an expression may be */
  of(expression: ts.Expression): TextsFound {
    const { texts, all } = this.found(expression, NOWHERE);
    return { texts, all };
  }

  /** `changes` says whether the value may be another one later, or for another caller */
  private found(expression: ts.Expression, around: Around, most = MOST): TextsFound & { changes: boolean } {
    const texts = new Map<ts.Expression, string>();
    let all = true;
    let changes = false;
    let left = most;

    const unknown = (): void => void (all = false);

    const follow = (value: ts.Expression | undefined, steps: readonly Step[], at: Around): void => {
      if (!value) return;
      if (left-- <= 0) return unknown();
      const node = bare(value);
      if (ts.isConditionalExpression(node)) {
        follow(node.whenTrue, steps, at);
        return follow(node.whenFalse, steps, at);
      }
      if (isLogical(node)) {
        if (node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) follow(node.left, steps, at);
        return follow(node.right, steps, at);
      }
      if (ts.isIdentifier(node)) return followName(node, steps, at);
      if (ts.isPropertyAccessExpression(node)) return follow(node.expression, [node.name.text, ...steps], at);
      if (ts.isElementAccessExpression(node)) {
        const key = bare(node.argumentExpression);
        const isKnown = ts.isStringLiteralLikeNode(key) || ts.isNumericLiteral(key);
        return follow(node.expression, [isKnown ? key.text : EACH, ...steps], at);
      }
      if (ts.isCallExpression(node)) return followCall(node, steps, at);
      const [step, ...rest] = steps;
      if (step === undefined) {
        const text = textOf(node, at);
        if (text !== undefined) texts.set(node, text);
        else if (!isNoText(node)) unknown();
        return;
      }
      if (ts.isObjectLiteralExpression(node) && !isCall(step)) return followMember(node, step, rest, at);
      if (ts.isArrayLiteralExpression(node) && !isCall(step)) return followElement(node, step, rest, at);
      if (isWrittenFunction(node) && isCall(step)) return followReturns(node, step, rest, at);
      unknown();
    };

    /** The text of a literal, a template literal or a sum of them, and undefined for anything else */
    const textOf = (node: ts.Expression, at: Around): string | undefined => {
      if (ts.isStringLiteralLikeNode(node)) return node.text;
      if (ts.isTemplateExpression(node)) {
        return node.templateSpans.reduce(
          (text, { expression, literal }) => text + partOf(expression, at) + literal.text,
          node.head.text,
        );
      }
      if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.PlusToken) return undefined;
      const [first, second] = [node.left, node.right].map((side) => textOf(bare(side), at));
      if (first === undefined && second === undefined) return undefined;
      return (first ?? partOf(node.left, at)) + (second ?? partOf(node.right, at));
    };

    /** A part of a text: what it always is, or a HOLE */
    const partOf = (part: ts.Expression, at: Around): string => {
      const inner = this.found(part, at, Math.min(left, 20));
      if (inner.all && !inner.changes && inner.texts.length === 1) return inner.texts[0]!.text;
      unknown();
      return HOLE;
    };

    const followName = (read: ts.Identifier, steps: readonly Step[], at: Around): void => {
      const declared = declarationOf(read);
      if (!declared) return read.text === 'undefined' ? undefined : unknown();
      const tests = [...at.tests, ...testsAround(read)];
      if (tests.some((test) => decidesOn(test, read, declared))) return unknown();
      followDeclared(declared, steps, { ...at, tests });
    };

    const followDeclared = (declared: Declared, steps: readonly Step[], at: Around): void => {
      const { by, name } = declared;
      if (ts.isNamespaceImport(by)) {
        const [member, ...rest] = steps;
        const file = this.fileOf(importedFrom(declared), by.getSourceFile());
        const exported = file && typeof member === 'string' ? this.exportOf(file, member) : undefined;
        return exported ? followExport(exported, rest, at) : unknown();
      }
      if (ts.isImportSpecifier(by) || ts.isImportClause(by)) {
        const exported = this.importedBy(declared);
        return exported ? followExport(exported, steps, at) : unknown();
      }
      if (ts.isFunctionDeclaration(by)) {
        const [step, ...rest] = steps;
        return step !== undefined && isCall(step) ? followReturns(by, step, rest, at) : unknown();
      }
      const taken = stepsTo(name);
      if (!taken) return unknown();
      if (ts.isBindingElement(name.parent)) follow(name.parent.initializer, steps, at);
      if (ts.isParameterDeclaration(by)) return followParameter(by, [...taken, ...steps], at);
      if (!ts.isVariableDeclaration(by) || !ts.isVariableDeclarationList(by.parent)) return unknown();
      if (ts.isForOfStatement(by.parent.parent)) {
        return follow(by.parent.parent.expression, [EACH, ...taken, ...steps], at);
      }
      follow(by.initializer, [...taken, ...steps], at);
      const made = by.initializer && bare(by.initializer);
      const factory = made && ts.isCallExpression(made) ? thaneName(made.expression) : undefined;
      const [step, ...rest] = steps;
      if ((factory === FN.SIGNAL || factory === FN.LINKED) && step !== undefined && isCall(step)) {
        for (const read of this.readsOf(declared)) {
          const call = wrapped(read).parent;
          if (ts.isCallExpression(call) && call.expression === wrapped(read)) follow(call.arguments[0], rest, at);
        }
      }
      if (keywordOf(declared) === 'const') return;
      changes = true;
      for (const read of this.readsOf(declared)) {
        const { parent } = read;
        if (!ts.isBinaryExpression(parent) || parent.left !== read) continue;
        if (parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) follow(parent.right, steps, at);
        else if (parent.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken) unknown();
      }
    };

    const followExport = (exported: Declared | ts.Expression, steps: readonly Step[], at: Around): void =>
      'by' in exported ? followDeclared(exported, steps, at) : follow(exported, steps, at);

    const followCall = (node: ts.CallExpression, steps: readonly Step[], at: Around): void => {
      const [step, ...rest] = steps;
      const [first] = node.arguments;
      switch (thaneName(node.expression)) {
        case undefined:
          return follow(node.expression, [{ args: node.arguments, from: at }, ...steps], at);
        // Its path is the app's, by its type
        case 'href':
          return;
        case FN.SIGNAL:
          changes = true;
          return step !== undefined && isCall(step) ? follow(first, rest, at) : unknown();
        case FN.COMPUTED:
        case FN.LINKED:
          changes = true;
          return step !== undefined && isCall(step) ? follow(first, [{ args: [], from: at }, ...rest], at) : unknown();
        default:
          return unknown();
      }
    };

    const followReturns = (
      fn: ts.FunctionDeclaration | ts.MethodDeclaration | ts.ArrowFunction | ts.FunctionExpression,
      call: Call,
      steps: readonly Step[],
      at: Around,
    ): void => {
      const isPlain = !fn.asteriskToken && !fn.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.AsyncKeyword);
      if (!isPlain) return unknown();
      const inside = { ...at, calls: new Map(at.calls).set(fn, call) };
      for (const value of valuesReturned(fn)) follow(value, steps, inside);
    };

    const followMember = (
      node: ts.ObjectLiteralExpression,
      step: string | typeof EACH,
      rest: readonly Step[],
      at: Around,
    ): void => {
      // The last one of a name is the one that counts
      for (const property of [...node.properties].reverse()) {
        if (ts.isSpreadAssignment(property)) {
          follow(property.expression, [step, ...rest], at);
          continue;
        }
        const name = propertyName(property);
        if (name === undefined) unknown();
        if (step !== EACH && name !== step) continue;
        const [call, ...after] = rest;
        if (ts.isPropertyAssignment(property)) follow(property.initializer, rest, at);
        else if (ts.isShorthandPropertyAssignment(property)) followName(shorthandName(property), rest, at);
        else if (ts.isMethodDeclaration(property) && call !== undefined && isCall(call)) {
          followReturns(property, call, after, at);
        } else unknown();
        if (step !== EACH) return;
      }
    };

    const followElement = (
      { elements }: ts.ArrayLiteralExpression,
      step: string | typeof EACH,
      rest: readonly Step[],
      at: Around,
    ): void => {
      if (step !== EACH && !/^\d+$/.test(step)) return unknown();
      const holdsSpread = elements.some(ts.isSpreadElement);
      const read = step === EACH || holdsSpread ? elements : elements.slice(Number(step), Number(step) + 1);
      for (const element of read) {
        if (ts.isSpreadElement(element)) follow(element.expression, [EACH, ...rest], at);
        else follow(element, rest, at);
      }
    };

    const followParameter = (by: ts.ParameterDeclaration, steps: readonly Step[], at: Around): void => {
      const fn = by.parent;
      if (!ts.isFunctionLike(fn)) return unknown();
      const index = (fn.parameters as readonly ts.Node[]).indexOf(by);
      changes = true;
      follow(by.initializer, steps, at);
      const call = at.calls.get(fn);
      if (call) {
        const isKnown = index < call.args.length && !call.args.slice(0, index + 1).some(ts.isSpreadElement);
        return isKnown ? follow(call.args[index], steps, { ...call.from, tests: at.tests }) : unknown();
      }
      // Who else calls it is not known
      unknown();
      const value = isWrittenFunction(fn) ? wrapped(fn) : undefined;
      if (index !== 0 || !value || !ts.isCallExpression(value.parent)) return;
      const { expression: callee, arguments: args } = value.parent;
      const made = thaneName(callee);
      if (made === FN.REPEAT && value === args[1]) follow(args[0], [EACH, ...steps], at);
      if (made === FN.WHEN && value === args[1]) follow(args[0], steps, at);
      if (made === FN.DEFINE_COMPONENT && steps[0] === 'props') followProps(value.parent, steps.slice(1), at);
    };

    /** What a component's props are at each place that makes it: `Card({ … })` */
    const followProps = (component: ts.CallExpression, steps: readonly Step[], at: Around): void => {
      const { parent } = wrapped(component);
      const isNamed = ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name);
      const declared = isNamed ? declarationOf(parent.name as ts.Identifier) : undefined;
      for (const read of declared ? this.readsOf(declared) : []) {
        const call = wrapped(read).parent;
        if (ts.isCallExpression(call) && call.expression === wrapped(read)) follow(call.arguments[0], steps, at);
      }
    };

    follow(expression, [], around);
    return { texts: [...texts].map(([node, text]) => ({ node, text })), all, changes };
  }

  /** The project's source that a specifier names, as `from` writes it */
  private fileOf(specifier: string | undefined, from: ts.SourceFile): ts.SourceFile | undefined {
    if (specifier === undefined) return undefined;
    const key = `${from.fileName}\n${specifier}`;
    let file = this.resolved.get(key);
    if (file === undefined) {
      const target = this.resolve(specifier, from.fileName);
      file = (target && sourceCache.getSync(target)?.sourceFile) || null;
      this.resolved.set(key, file);
    }
    return file ?? undefined;
  }

  /** What an import's name stands for in the file that exports it */
  private importedBy(declared: Declared, seen?: Set<string>): Declared | ts.Expression | undefined {
    const { by } = declared;
    const file = this.fileOf(importedFrom(declared), by.getSourceFile());
    if (!file) return undefined;
    return this.exportOf(file, ts.isImportSpecifier(by) ? (by.propertyName ?? by.name).text : 'default', seen);
  }

  /** What a file exports by a name: its own, or that of a file it hands on */
  private exportOf(file: ts.SourceFile, name: string, seen = new Set<string>()): Declared | ts.Expression | undefined {
    const key = `${file.fileName}\n${name}`;
    if (seen.has(key)) return undefined;
    seen.add(key);
    const own = (local: string): Declared | ts.Expression | undefined => {
      const declared = declaredIn(file).get(local);
      const isImported = declared && importedFrom(declared) !== undefined && !ts.isNamespaceImport(declared.by);
      return isImported ? this.importedBy(declared, seen) : declared;
    };
    const everything: ts.SourceFile[] = [];
    for (const statement of file.statements) {
      if (ts.isExportAssignment(statement) && name === 'default') return statement.expression;
      if (!ts.isExportDeclaration(statement)) continue;
      const { exportClause: clause, moduleSpecifier: from } = statement;
      const other = from && ts.isStringLiteral(from) ? this.fileOf(from.text, file) : undefined;
      if (!clause && other) everything.push(other);
      if (!clause || !ts.isNamedExports(clause)) continue;
      const one = clause.elements.find((element) => element.name.text === name);
      if (!one) continue;
      const local = (one.propertyName ?? one.name).text;
      if (from) return other && this.exportOf(other, local, seen);
      return own(local);
    }
    return own(name) ?? everything.map((other) => this.exportOf(other, name, seen)).find(Boolean);
  }

  /** The identifiers of a file by their text */
  private named(file: ts.SourceFile, name: string): readonly ts.Identifier[] {
    let names = this.names.get(file);
    if (!names) {
      const found = new Map<string, ts.Identifier[]>();
      const visit = (node: ts.Node): void => {
        if (ts.isIdentifier(node) && !isNameOnly(node)) {
          const others = found.get(node.text);
          if (others) others.push(node);
          else found.set(node.text, [node]);
        }
        node.forEachChild(visit);
      };
      visit(file);
      this.names.set(file, (names = found));
    }
    return names.get(name) ?? [];
  }

  /** Where the project reads what `declared` declares: in its own file, and in those that import it by its name */
  private readsOf(declared: Declared): ts.Identifier[] {
    const file = declared.by.getSourceFile();
    const { text } = declared.name;
    const reads = (from: ts.SourceFile, local: Declared): ts.Identifier[] =>
      this.named(from, local.name.text).filter((read) => declarationOf(read)?.name === local.name);
    const own = reads(file, declared);
    if (declared.scope !== file) return own;
    const importers = this.files.flatMap((other) =>
      other === file
        ? []
        : [...declaredIn(other).values()].filter(({ by, name }) =>
            ts.isImportSpecifier(by) ? (by.propertyName ?? by.name).text === text : ts.isImportClause(by) && !!name,
          ),
    );
    return importers.reduce((all, one) => {
      const exported = this.importedBy(one);
      const isIt = exported && ('by' in exported ? exported.name === declared.name : isNameOf(exported, declared));
      return isIt ? [...all, ...reads(one.by.getSourceFile(), one)] : all;
    }, own);
  }
}

const isCall = (step: Step): step is Call => typeof step === 'object';

/** Whether an exported expression, `export default Card`, is the name itself */
const isNameOf = (exported: ts.Expression, declared: Declared): boolean =>
  ts.isIdentifier(exported) && declarationOf(exported)?.name === declared.name;

/** A value that is no text and needs none: `null`, `false`, a number */
const isNoText = (node: ts.Expression): boolean =>
  node.kind === ts.SyntaxKind.NullKeyword ||
  node.kind === ts.SyntaxKind.FalseKeyword ||
  node.kind === ts.SyntaxKind.TrueKeyword ||
  ts.isNumericLiteral(node);
