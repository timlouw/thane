/**
 * What a called name is, by its type: a signal, a read-only signal (a computed), or a plain function.
 *
 * The compiler tells them apart by syntax where it has nothing else. The type check has the real answer, and
 * this is how the other plugins of a build ask for it. The check builds one program a build
 * (tsc-type-checker.ts) and hands it over with `use()`, for as long as that build loads files; an answer reads
 * that program's checker, which has checked every file by then, so nothing is checked a second time. The
 * program checks sources whose template values are rewritten (template-types.ts): a position in a source as
 * written is mapped to the checked text first.
 *
 * A kind is decided by where the type's members are declared, not by a name: a signal has the brand that the
 * `Signal` type `thane` exports declares, and a read-only signal (a `ReadonlySignal`, or the
 * `ReadonlySignal & { dispose }` that `computed()` returns) has that file's `subscribe` without the brand. An
 * async computed is a read-only signal with that file's `load`. So an import, a re-export under another name and
 * an alias are what they refer to.
 */
import path from 'node:path';
import * as ts from 'typescript/ast';
import {
  SymbolFlags,
  TypeFlags,
  type Checker,
  type NodeHandle,
  type Program,
  type Signature,
  type Symbol as TypeSymbol,
  type Type,
} from 'typescript/sync';
import { canonicalName, createModuleResolver, slashes } from '../typescript.js';

/**
 * - `signal`: a `Signal`, which is read with `name()` and written with `name(value)`
 * - `readonly-signal`: a `ReadonlySignal` (a computed), which is read
 * - `async-computed`: an `AsyncComputed`, what `computed(async …)` returns: read as a read-only signal is, with
 *   `loading`, `error`, `reload` and `load` of its own
 * - `builtin`: a function the language or the browser declares (`label.trim`, `items.join`, `Date.now`,
 *   `String`): it reads no signal
 * - `function`: anything else that can be called, which may read any signal
 * - `unknown`: no program, a file or a span the program does not have, a value that cannot be called, `any`,
 *   or a union of different kinds. A caller keeps what it decides from syntax.
 */
export type CalleeKind = 'signal' | 'readonly-signal' | 'async-computed' | 'builtin' | 'function' | 'unknown';

/** Whether a name of the kind is read as a signal is: `name()` is its value, and a binding subscribes to it */
export const isSignalKind = (kind: CalleeKind): boolean =>
  kind === 'signal' || kind === 'readonly-signal' || kind === 'async-computed';

/** Whether a name of the kind is a signal that is only read: a computed, an async one, or a `ReadonlySignal` */
export const isReadonlyKind = (kind: CalleeKind): boolean => kind === 'readonly-signal' || kind === 'async-computed';

/** The kinds of what the files of one build call */
export interface CalleeKinds {
  /**
   * The kind of the expression that spans `start` to `end` in the file as written: the callee of a call
   * (`count` in `count()`, `cart.total` in `cart.total()`), a name where it is declared or imported, or any
   * other expression (`name` in `bind:value=${name}`). With `members`, the kind of that member of it:
   * `['cart', 'total']` of the span of a `store` is what `store.cart.total` is.
   */
  kindAt(fileName: string, start: number, end: number, members?: readonly string[]): CalleeKind;
  /**
   * Whether the expression that spans `start` to `end` in the file as written may be `null` or `undefined`, by
   * its type. `kindAt` says what a value is when it is there, and `when(found, …)` asks whether it is.
   */
  mayBeMissing(fileName: string, start: number, end: number): boolean;
  /**
   * Whether the expression that spans `start` to `end` in the file as written is a template by its type: a
   * `Fragment`, or a union with one. False without a program that read the file.
   */
  isTemplate(fileName: string, start: number, end: number): boolean;
  /** Whether the type check read the file. Where it did not, every answer about the file is 'unknown'. */
  has(fileName: string): boolean;
  /**
   * Whether the type check has itself reported the expression that starts at `start` in the file as written:
   * a signal a template is given without its call (THANE414), which the lint rule then leaves to it.
   */
  reportedUncalled(fileName: string, start: number): boolean;
  /**
   * Every place the program's own sources name what the name that spans `start` to `end` declares, through an
   * import, a re-export and a name given on the way: each as the identifier there, a node of the program's parse
   * of its file (the checked text, whose template values are rewritten). The declaration itself, and the imports
   * and exports that only hand the name on, are left out. Undefined without a program that read the file: a
   * caller then knows of the one file it has.
   */
  referencesOf(fileName: string, start: number, end: number): readonly ts.Identifier[] | undefined;
  /** The same for a name that such an identifier declares: a node of the program's parse, and not of the caller's own */
  referencesTo(name: ts.Identifier): readonly ts.Identifier[] | undefined;
  /**
   * Whether the expression that spans `start` to `end` in the file as written holds plain data by its type: an array,
   * a `Map`, a `Set`, or an object with no method, of a type that no library of the platform declares. Not an element
   * of the page, a `Date` or an instance of a class, which are changed through what they do. False without a program
   * that read the file.
   */
  isData(fileName: string, start: number, end: number): boolean;
  /**
   * Whether the expression that spans `start` to `end` in the file as written may be something that is called,
   * by its type: a function, a signal, or a union with one. With `returned`, whether what a call of it returns
   * may be. False without a program that read the file, and for a type the program cannot say (`any`).
   */
  mayBeFunction(fileName: string, start: number, end: number, returned?: boolean): boolean;
  /**
   * Whether reading `members`, one from another, from the expression that spans `start` to `end` in the file as
   * written runs a getter of the app's or a package's own (`get total() { … }`), whose code may read signals.
   * False without a program that read the file, and where the type does not say (an interface's member).
   */
  runsGetter(fileName: string, start: number, end: number, members: readonly string[]): boolean;
  /**
   * The function that a call of the expression that spans `start` to `end` in the file as written runs, where the
   * project's own sources declare it: in any file, by its name or as a member (`cart.clear`). A node of the
   * program's parse. Undefined for a package's, for one of thane, and without a program that read the file.
   */
  functionOf(fileName: string, start: number, end: number): DeclaredFunction | undefined;
  /** Whether an expression in such a function is a signal that a call with an argument writes */
  isSignalIn(callee: ts.Expression): boolean;
}

/** A function that is called by the name or the member that holds it */
export type DeclaredFunction = ts.FunctionDeclaration | ts.MethodDeclaration | ts.ArrowFunction | ts.FunctionExpression;

/** The program of a type check, the way from a position in a source as written to the text it checked, and its end */
export interface CheckedProgram {
  program: Program;
  toChecked: (fileName: string, position: number) => number;
  end: () => void;
}

/** The kinds for one build, which the build's type check gives its program */
export interface TypeSource extends CalleeKinds {
  /**
   * The program of the type check that has just run, or null when there is none. The check's plugin gives null
   * as a build starts, so that a program of the sources as they were is never asked (a project without a
   * tsconfig.json then has none), and as it ends, so that the compiler holds no program between two builds of
   * `thane dev`. The program it had before is ended.
   */
  use(checked: CheckedProgram | null): void;
  /**
   * For the expression that spans `start` to `end` in the file as written, when it names a computed that the
   * program declares with `computed(fn)`: the signals `fn` reads, as the declaring file writes them. Undefined
   * when it is declared in another way (a `ReadonlySignal` a module exposes, a prop), or there is no program.
   */
  computedReads(fileName: string, start: number, end: number): readonly string[] | undefined;
  /** The type check's note that it has reported the expression that starts at `start` (see `reportedUncalled`) */
  reportUncalled(fileName: string, start: number): void;
}

/** The kinds without a program: every answer is 'unknown' */
export const UNTYPED: CalleeKinds = {
  kindAt: () => 'unknown',
  mayBeMissing: () => false,
  isTemplate: () => false,
  has: () => false,
  reportedUncalled: () => false,
  referencesOf: () => undefined,
  referencesTo: () => undefined,
  isData: () => false,
  mayBeFunction: () => false,
  runsGetter: () => false,
  functionOf: () => undefined,
  isSignalIn: () => false,
};

/** What is no object: a text, a number, a boolean and the like, their literals and an enum's members among them */
const PRIMITIVE =
  TypeFlags.StringLike |
  TypeFlags.NumberLike |
  TypeFlags.BooleanLike |
  TypeFlags.BigIntLike |
  TypeFlags.ESSymbolLike |
  TypeFlags.EnumLike;

/** The innermost node that spans exactly `start` to `end` */
const nodeAt = (sourceFile: ts.SourceFile, start: number, end: number): ts.Node | undefined => {
  let found: ts.Node | undefined;
  const visit = (node: ts.Node): void => {
    if (node.pos > start || node.end < end) return;
    if (node.end === end && node.getStart(sourceFile) === start) found = node;
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return found;
};

/**
 * The file that declares the `Signal` type `thane` exports, as the program's own files resolve the package;
 * undefined when it does not resolve, or the program holds no file that imports it.
 */
const signalDeclarations = (program: Program, checker: Checker): ts.PathKey | undefined => {
  const from = program.getRootFileNames().find((name) => !name.endsWith('.d.ts')) ?? program.getRootFileNames()[0];
  if (!from) return undefined;
  using resolver = createModuleResolver(program.getCompilerOptions());
  const { resolvedModule } = resolver.resolveModuleName('thane', path.posix.dirname(from));
  const module = resolvedModule && checker.getSymbolOfSourceFile(resolvedModule.resolvedFileName);
  const exported = module && checker.getExportsOfModule(module).find((symbol) => symbol.name === 'Signal');
  const declared = exported && exported.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
  return declared?.declarations[0]?.path;
};

/** A member of a value, and its type */
interface Member {
  symbol: TypeSymbol;
  type: Type;
}

export const createTypeSource = (): TypeSource => {
  let checked: CheckedProgram | null = null;
  let checker: Checker | undefined;
  // undefined until it is looked for, null when `thane` has no Signal for this program
  let signals: ts.PathKey | null | undefined;
  // What the program has answered: the rules and the compiler ask the same of a value more than once
  const types = new Map<ts.Node, Type>();
  const membersOf = new Map<Type, Map<string, Member | undefined>>();
  // The uncalled signals the type check has reported, each as `file:start`
  const uncalled = new Set<string>();
  // The names the program's own sources write, by their text, and the names each is handed on under
  // (`import { user as profile }`): made when a reference is first asked for
  let written: { names: Map<string, ts.Identifier[]>; handedOn: Map<string, Set<string>> } | undefined;

  /** Whether a name only hands on what it names: in an import or an export */
  const handsOn = (id: ts.Identifier): boolean =>
    ts.isImportSpecifier(id.parent) ||
    ts.isExportSpecifier(id.parent) ||
    ts.isImportClause(id.parent) ||
    ts.isNamespaceImport(id.parent);

  const namesWritten = (program: Program): NonNullable<typeof written> => {
    const names = new Map<string, ts.Identifier[]>();
    const handedOn = new Map<string, Set<string>>();
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node)) {
        const same = names.get(node.text);
        if (same) same.push(node);
        else names.set(node.text, [node]);
      } else if ((ts.isImportSpecifier(node) || ts.isExportSpecifier(node)) && node.propertyName) {
        const from = node.propertyName.text;
        if (!handedOn.has(from)) handedOn.set(from, new Set());
        handedOn.get(from)!.add(node.name.text);
      }
      node.forEachChild(visit);
    };
    for (const name of program.getSourceFileNames()) {
      if (name.endsWith('.d.ts') || program.getSourceFileMetadata(name)?.isFromExternalLibrary) continue;
      const sourceFile = program.getSourceFile(name);
      if (sourceFile) visit(sourceFile);
    }
    return { names, handedOn };
  };

  /** What a name refers to: through an import and a re-export, and through `{ user }` in an object */
  const referent = (id: ts.Identifier): TypeSymbol | undefined => {
    let symbol = ts.isShorthandPropertyAssignment(id.parent)
      ? checker!.getShorthandAssignmentValueSymbol(id.parent)
      : checker!.getSymbolAtLocation(id);
    if (symbol && symbol.flags & SymbolFlags.Alias) symbol = checker!.getAliasedSymbol(symbol);
    return symbol;
  };

  /** Whether the language or the browser declares it (lib.es*.d.ts, lib.dom.d.ts): no code of the app runs in it */
  const isBuiltin = (declaration: NodeHandle): boolean =>
    !!checked!.program.getSourceFileMetadataByPath(declaration.path)?.isDefaultLibrary;

  /** What a type is, one of: the types of a union, or itself */
  const partsOf = (type: Type): readonly Type[] => (type.isUnionType() ? type.getTypes() : [type]);

  /** Whether the type has a member, declared in thane's signal types, whose name passes `named` */
  const declares = (type: Type, named: (name: string) => boolean): boolean =>
    type
      .getProperties()
      .some(
        (member) =>
          named(String(member.escapedName)) && member.declarations.some((declaration) => declaration.path === signals),
      );

  const kindOf = (type: Type): CalleeKind => {
    if (type.flags & (TypeFlags.Any | TypeFlags.Unknown)) return 'unknown';
    const apparent = checker!.getApparentType(type);
    const signatures = apparent.getCallSignatures();
    if (signatures.length === 0) return 'unknown';
    // The brand is a unique symbol: its member's name starts with the symbol's own
    if (declares(apparent, (name) => name.startsWith('__@writable'))) return 'signal';
    if (declares(apparent, (name) => name === 'load')) return 'async-computed';
    if (declares(apparent, (name) => name === 'subscribe')) return 'readonly-signal';
    return signatures.every(({ declaration }) => !!declaration && isBuiltin(declaration)) ? 'builtin' : 'function';
  };

  /** The node that spans `start` to `end` in the file as written, in the program; undefined without one to ask */
  const located = (fileName: string, start: number, end: number): ts.Node | undefined => {
    if (!checked) return undefined;
    const name = slashes(fileName);
    const sourceFile = checked.program.getSourceFile(name);
    const node = sourceFile && nodeAt(sourceFile, checked.toChecked(name, start), checked.toChecked(name, end));
    if (!node) return undefined;
    checker ??= checked.program.getProject().checker;
    if (signals === undefined) signals = signalDeclarations(checked.program, checker) ?? null;
    return signals ? node : undefined;
  };

  const typeAt = (node: ts.Node): Type => {
    let type = types.get(node);
    if (!type) types.set(node, (type = checker!.getTypeAtLocation(node)));
    return type;
  };

  /** The member of a value of the type, as it is when it is there */
  const memberOf = (type: Type, name: string, node: ts.Node): Member | undefined => {
    let known = membersOf.get(type);
    if (!known) membersOf.set(type, (known = new Map()));
    if (!known.has(name)) {
      const symbol = checker!.getPropertyOfType(checker!.getApparentType(type), name);
      known.set(
        name,
        symbol && { symbol, type: checker!.getNonNullableType(checker!.getTypeOfSymbolAtLocation(symbol, node)) },
      );
    }
    return known.get(name);
  };

  /** `members`, one from another, from the expression `node`, up to the first that its type does not have */
  const membersFrom = (node: ts.Node, members: readonly string[]): Member[] => {
    const found: Member[] = [];
    // A value that may be missing (`props.label?.()`) is what it is when it is there
    let type = checker!.getNonNullableType(typeAt(node));
    for (const name of members) {
      const member = memberOf(type, name, node);
      if (!member) break;
      found.push(member);
      type = member.type;
    }
    return found;
  };

  /** The declaration behind a name or a member: through an import, and through `{ total }` in an object */
  const declarationOf = (node: ts.Node): ts.Node | undefined => {
    let symbol = checker!.getSymbolAtLocation(ts.isPropertyAccessExpression(node) ? node.name : node);
    if (symbol && symbol.flags & SymbolFlags.Alias) symbol = checker!.getAliasedSymbol(symbol);
    const project = checked!.program.getProject();
    const declaration = symbol?.valueDeclaration?.resolve(project);
    return declaration && ts.isShorthandPropertyAssignment(declaration)
      ? checker!.getShorthandAssignmentValueSymbol(declaration)?.valueDeclaration?.resolve(project)
      : declaration;
  };

  /** The value that a variable or a member is declared with */
  const heldBy = (declaration: ts.Node | undefined): ts.Expression | undefined => {
    let held =
      declaration && (ts.isVariableDeclaration(declaration) || ts.isPropertyAssignment(declaration))
        ? declaration.initializer
        : undefined;
    while (held && (ts.isParenthesizedExpression(held) || ts.isAsExpression(held) || ts.isSatisfiesExpression(held))) {
      held = held.expression;
    }
    return held;
  };

  /** Whether a source is the project's own: no declaration, no package's, and none of thane's */
  const isOwn = (file: ts.SourceFile): boolean =>
    !file.isDeclarationFile &&
    !file.fileName.includes('/node_modules/') &&
    path.posix.dirname(canonicalName(file.fileName)) !== path.posix.dirname(signals!);

  return {
    use(next) {
      checked?.end();
      checked = next;
      checker = undefined;
      signals = undefined;
      written = undefined;
      types.clear();
      membersOf.clear();
      uncalled.clear();
    },
    has: (fileName) => !!checked?.program.getSourceFile(slashes(fileName)),
    reportedUncalled: (fileName, start) => uncalled.has(`${slashes(fileName)}:${start}`),
    reportUncalled: (fileName, start) => void uncalled.add(`${slashes(fileName)}:${start}`),
    kindAt(fileName, start, end, members = []) {
      const node = located(fileName, start, end);
      if (!node || !checker) return 'unknown';
      const found = membersFrom(node, members);
      if (found.length < members.length) return 'unknown';
      const type = found.at(-1)?.type ?? checker.getNonNullableType(typeAt(node));
      const kinds = new Set(partsOf(type).map(kindOf));
      return kinds.size === 1 ? [...kinds][0]! : 'unknown';
    },
    runsGetter(fileName, start, end, members) {
      const node = located(fileName, start, end);
      if (!node || !checker) return false;
      return membersFrom(node, members).some(
        ({ symbol: { flags, declarations } }) =>
          (flags & SymbolFlags.GetAccessor) !== 0 && !declarations.every(isBuiltin),
      );
    },
    mayBeMissing(fileName, start, end) {
      const node = located(fileName, start, end);
      if (!node || !checker) return false;
      const type = typeAt(node);
      return partsOf(type).some((part) => (part.flags & (TypeFlags.Undefined | TypeFlags.Null)) !== 0);
    },
    isTemplate(fileName, start, end) {
      const node = located(fileName, start, end);
      if (!node || !checker) return false;
      const type = typeAt(node);
      // The brand of `Fragment` is a unique symbol: its member's name starts with the symbol's own
      return partsOf(type).some((part) =>
        part.getProperties().some((member) => String(member.escapedName).startsWith('__@fragmentBrand')),
      );
    },
    mayBeFunction(fileName, start, end, returned) {
      const node = located(fileName, start, end);
      if (!node || !checker) return false;
      const signatures = (type: Type): readonly Signature[] =>
        type.flags & (TypeFlags.Any | TypeFlags.Unknown) ? [] : checker!.getApparentType(type).getCallSignatures();
      const called = (type: Type): boolean => partsOf(type).some((part) => signatures(part).length > 0);
      const type = typeAt(node);
      return returned
        ? partsOf(type).some((part) =>
            signatures(part).some((signature) => called(checker!.getReturnTypeOfSignature(signature))),
          )
        : called(type);
    },
    isData(fileName, start, end) {
      const node = located(fileName, start, end);
      if (!node || !checker) return false;
      const isPart = (type: Type): boolean => {
        if (checker!.isArrayType(type) || checker!.isTupleType(type)) return true;
        const { flags = 0, name = '', declarations = [] } = type.getSymbol() ?? {};
        if (declarations.some(isBuiltin)) {
          return /^(?:Readonly)?(?:Map|Set)$/.test(name);
        }
        return (
          (type.flags & TypeFlags.Object) !== 0 &&
          (flags & SymbolFlags.Class) === 0 &&
          type.getCallSignatures().length === 0 &&
          !type.getProperties().some((member) => {
            const held = checker!.getNonNullableType(checker!.getTypeOfSymbolAtLocation(member, node));
            return held.getCallSignatures().length > 0;
          })
        );
      };
      // A value that may be missing, or a text or a number too (`Item | string`), is asked as what it is otherwise
      const type = checker.getNonNullableType(typeAt(node));
      const parts = partsOf(type).filter((part) => !(part.flags & PRIMITIVE));
      return parts.length > 0 && parts.every(isPart);
    },
    referencesOf(fileName, start, end) {
      const node = located(fileName, start, end);
      return node && ts.isIdentifier(node) ? this.referencesTo(node) : undefined;
    },
    referencesTo(node) {
      if (!checked) return undefined;
      checker ??= checked.program.getProject().checker;
      const declared = referent(node);
      if (!declared) return undefined;
      written ??= namesWritten(checked.program);
      // The name, and every name it is imported or exported under
      const under = new Set([node.text]);
      for (const name of under) for (const other of written.handedOn.get(name) ?? []) under.add(other);
      const found: ts.Identifier[] = [];
      for (const name of under) {
        for (const id of written.names.get(name) ?? []) {
          if (id !== node && !handsOn(id) && referent(id) === declared) found.push(id);
        }
      }
      return found;
    },
    functionOf(fileName, start, end) {
      const node = located(fileName, start, end);
      if (!node || !checker || !(ts.isIdentifier(node) || ts.isPropertyAccessExpression(node))) return undefined;
      const declaration = declarationOf(node);
      const held = heldBy(declaration);
      const fn =
        declaration && (ts.isFunctionDeclaration(declaration) || ts.isMethodDeclaration(declaration))
          ? declaration
          : held && (ts.isArrowFunction(held) || ts.isFunctionExpression(held))
            ? held
            : undefined;
      return fn?.body && isOwn(fn.getSourceFile()) ? fn : undefined;
    },
    isSignalIn: (callee) => !!checker && kindOf(checker.getNonNullableType(typeAt(callee))) === 'signal',
    computedReads(fileName, start, end) {
      const node = located(fileName, start, end);
      if (!node || !checker) return undefined;
      const made = heldBy(declarationOf(node));
      if (!made || !ts.isCallExpression(made) || !ts.isIdentifier(made.expression)) return undefined;
      if (made.expression.text !== 'computed') return undefined;

      const reads: string[] = [];
      const visit = (inner: ts.Node): void => {
        if (ts.isCallExpression(inner) && inner.arguments.length === 0) {
          const type = checker!.getNonNullableType(typeAt(inner.expression));
          const written = inner.expression.getText();
          if (kindOf(type) === 'signal' && !reads.includes(written)) reads.push(written);
        }
        inner.forEachChild(visit);
      };
      if (made.arguments[0]) visit(made.arguments[0]);
      return reads;
    },
  };
};
