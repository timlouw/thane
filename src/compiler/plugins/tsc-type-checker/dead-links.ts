/**
 * THANE437 — no-dead-link
 *
 * A link to a path that no route has goes nowhere, and nothing said so: `navigate()`, `href()` and `isActive()` take
 * the app's own paths by their types, and the `href` of an `<a>` in a template takes any text.
 *
 *   <a href="/abuot">About</a>                 // ❌ no route has it
 *   <a href=${`/usres/${user.id}`}>…</a>       // ❌
 *   <a href=${link.to}>…</a>                   // ❌ where the list it comes from writes '/abuot'
 *   <a href="/users/:id">User</a>              // ❌ a pattern, and no address
 *   <a href=${href('/users/:id', { id })}>     // ✅
 *   <a href="/api/export" rel="external">      // ✅ something else than the app answers it
 *
 * The type check finds them, by the route types that a build generates. For the check alone, each path is given to
 * `__thaneLink()`, whose parameter refuses one that no route has, in a call after the last line of the file that writes
 * the path. The value of a link is followed to where its texts are written (written-texts.ts): in a variable, a list of
 * links, a signal, the props a component is given, in the file or in another. Where that does not tell all it may be,
 * the value is given to the function where it stands too, and is judged by what TypeScript knows of it. Text that
 * neither knows, a request's, passes.
 *
 * A path given to `navigate()` is judged in the same way: TypeScript's own type for the paths of `/users/:id` is
 * `/users/${string}`, in which a parameter may hold a slash.
 *
 * Left alone: another site, `#a-section`, a relative path, a file (a dot in the path, `/report.pdf`), a path with a
 * `%` or a `&` (an address may write a character of a route in more than one way), a link with `download` or
 * `rel="external"`, and a file that the app's entry does not reach, or an app without a route table: another app of the
 * same tsconfig.json may have one.
 */

import * as ts from 'typescript/ast';
import { flattenDiagnosticMessage, type Diagnostic as TypeDiagnostic } from 'typescript/sync';
import type { Diagnostic } from '../../types.js';
import { ErrorCode, createDiagnostic, displayPath, snippet } from '../../errors.js';
import { canonicalName, slashes } from '../../typescript.js';
import { isFunctionCall, isHtmlTemplate } from '../../utils/ast-utils.js';
import { FN } from '../../utils/constants.js';
import { createModuleResolver, collectModuleGraph, importsOf, type ModuleResolver } from '../../utils/module-graph.js';
import { mentions } from '../../utils/plugin-helper.js';
import { HOLE, startTagsOf } from '../../utils/template-tags.js';
import { WrittenTexts } from '../../utils/written-texts.js';
import { readRouteTableHeads } from '../router-typegen/route-head.js';
import { locate } from '../thane-linter/rules/lint-utils.js';

/** The function the type check's rewrite gives each link to */
export const LINK_CHECK = '__thaneLink';

/** Its declaration, for the checked program alone (template-types.ts) */
export const LINK_TYPES_DECLARATION = `
/** Empty here, for a program that never imports the router: its own declaration and the generated ones add to it */
declare namespace ThaneTypeRegistry {
  interface RouteTables {}
}
/** Every pattern of the app's route tables, never without one, and where one has a route that the build cannot read */
type ThaneTablePaths<T> = T extends { routePaths: infer P extends string } ? P : never;
type ThaneRoutes = ThaneTablePaths<ThaneTypeRegistry.RouteTables[keyof ThaneTypeRegistry.RouteTables]> extends infer P
  ? string extends P ? never : P
  : never;
/** Whether one part of a path may be a pattern's: a \`:param\` takes any text, and text that is not known may be anything */
type ThaneLinkPart<P, T> = string extends T
  ? true
  : T extends ''
    ? P extends '' ? true : false
    : T extends \`:\${string}\`
      ? false
      : P extends \`:\${string}\` ? true : T extends P ? true : P extends T ? true : false;
type ThaneLinkParts<P extends string, T extends string> = string extends T
  ? true
  : P extends \`\${infer A}/\${infer B}\`
    ? T extends \`\${infer C}/\${infer D}\` ? (ThaneLinkPart<A, C> extends true ? ThaneLinkParts<B, D> : false) : false
    : T extends \`\${string}/\${string}\` ? false : ThaneLinkPart<P, T>;
/** A link's path, without its query, its hash and a slash at its end */
type ThaneLinkPath<T extends string> = T extends \`\${infer P}#\${string}\`
  ? ThaneLinkPath<P>
  : T extends \`\${infer P}?\${string}\` ? ThaneLinkPath<P> : T extends '/' ? T : T extends \`\${infer P}/\` ? P : T;
type ThaneLinkMatch<P, T extends string> = P extends string ? ThaneLinkParts<P, T> : never;
/** Of the paths a link may have, the ones that no route has */
type ThaneDeadLink<T> = T extends \`//\${string}\`
  ? never
  : T extends \`/\${string}\`
    ? ThaneLinkPath<T> extends infer P extends string
      ? P extends \`\${string}\${'.' | '%' | '&'}\${string}\` ? never : true extends ThaneLinkMatch<ThaneRoutes, P> ? never : T
      : never
    : never;
declare function ${LINK_CHECK}<const T>(
  path: T & ([ThaneRoutes] extends [never] ? unknown : [ThaneDeadLink<T>] extends [never] ? unknown : { noRoute: ThaneDeadLink<T> }),
): T;
`;

/** Where a path is given to the browser or to the router: an `href`, or the argument of `navigate()` */
interface Use {
  file: ts.SourceFile;
  start: number;
  end: number;
  navigates: boolean;
}

/** A path that is written out, whole or around a `${…}`: its type, its place in the source, and what goes to it */
export interface WrittenLink {
  type: string;
  start: number;
  end: number;
  uses: Use[];
}

/** The links of one file */
export interface Links {
  /** The paths it writes, by where each starts */
  written: Map<number, WrittenLink>;
  /** The whole `href`s in it whose texts are not all known: TypeScript judges them where they stand */
  values: Set<ts.Expression>;
}

/** The links of each source that has any */
export type LinksOf = ReadonlyMap<ts.SourceFile, Links>;

/** Text as a template literal type, each `${…}` in it any text. `raw` is the source's own, with its escapes */
const asType = (text: string, raw: boolean): string =>
  `\`${text
    .replace(/\\[\s\S]?|`|\$\{/g, (found) => (raw && found[0] === '\\' ? found : found.replace(/[\\`$]/g, '\\$&')))
    .replaceAll(HOLE, '${string}')}\``;

/** A path that is written as a route's is, and not another site */
const mayBeRoute = (text: string): boolean => /^\/(?!\/)[^?#%&]*(?:[?#]|$)/.test(text);

/** Links that the browser follows, whatever the routes are. An attribute whose value is worked out may say so */
const isBrowsers = (attributes: ReadonlyMap<string, string>): boolean =>
  attributes.has('download') || /\bexternal\b|\0/.test(attributes.get('rel') ?? '');

/** The name that a file imports `navigate` by */
const navigateIn = (file: ts.SourceFile): string | undefined =>
  [...importsOf(file)].find(([, { name, specifier }]) => name === 'navigate' && specifier === 'thane/router')?.[0];

/** The links of the project's templates, and the paths it gives `navigate()`, each in the file that writes the path */
export const linksOf = (files: readonly ts.SourceFile[], resolve: ModuleResolver): LinksOf => {
  const links = new Map<ts.SourceFile, Links>();
  const linksIn = (file: ts.SourceFile): Links => {
    const known = links.get(file) ?? { written: new Map(), values: new Set() };
    links.set(file, known);
    return known;
  };
  const add = (file: ts.SourceFile, { start, end }: { start: number; end: number }, type: string, use: Use): void => {
    const { written } = linksIn(file);
    const known = written.get(start);
    if (known) known.uses.push(use);
    else written.set(start, { type, start, end, uses: [use] });
  };
  const texts = new WrittenTexts(files, resolve);
  /** Adds each text that a value may be, and says whether these are all */
  const follow = (value: ts.Expression, file: ts.SourceFile, navigates: boolean): boolean => {
    const use = { file, start: value.getStart(file), end: value.end, navigates };
    const found = texts.of(value);
    for (const { node, text } of found.texts) {
      if (!mayBeRoute(text)) continue;
      add(node.getSourceFile(), { start: node.getStart(), end: node.end }, asType(text, false), use);
    }
    return found.all;
  };

  for (const file of files) {
    if (!mentions(file.text, FN.HTML, 'navigate')) continue;
    const navigate = navigateIn(file);
    const visit = (node: ts.Node): void => {
      if (isHtmlTemplate(node)) {
        for (const { tag, attributes } of startTagsOf(node.template, file)) {
          const link = tag === 'a' && attributes.find(({ name }) => name === 'href');
          if (!link || isBrowsers(new Map(attributes.map(({ name, value }) => [name, value])))) continue;
          const { value, start, end, expressions } = link;
          if (value !== HOLE) {
            if (mayBeRoute(value)) add(file, link, asType(value, true), { file, start, end, navigates: false });
          } else if (!follow(expressions[0]!, file, false)) linksIn(file).values.add(expressions[0]!);
        }
      }
      const path = navigate && isFunctionCall(node, navigate) && node.arguments.length === 1 && node.arguments[0];
      if (path) follow(path, file, true);
      node.forEachChild(visit);
    };
    visit(file);
  }
  return links;
};

/** What the type of `__thaneLink()`'s parameter says of a dead link: the path, or the paths it may have */
const NO_ROUTE = /\{ noRoute: (.+?); \}/;

const pathsOf = (diagnostic: TypeDiagnostic): string | undefined =>
  NO_ROUTE.exec(flattenDiagnosticMessage(diagnostic, ' '))?.[1];

/** What goes to a path that is written somewhere else: `, which the link in src/shell.ts:12 goes to` */
const usedFrom = (file: ts.SourceFile, written: WrittenLink | undefined): string => {
  const use = written?.uses[0];
  if (!use || (use.file === file && use.start <= written.start && written.end <= use.end)) return '';
  const { line } = locate(use.file, use.start);
  const place = use.file === file ? `on line ${line}` : `in ${displayPath(use.file.fileName)}:${line}`;
  return `, which ${use.navigates ? '`navigate()`' : 'the link'} ${place} goes to`;
};

const deadLink = (file: ts.SourceFile, paths: string, start: number, written?: WrittenLink): Diagnostic => {
  const path = /^["`]([^"`]*)["`]$/.exec(paths)?.[1]?.replaceAll('${string}', '…');
  const pattern = path !== undefined && path.includes('/:');
  const from = usedFrom(file, written);
  return createDiagnostic(
    'error',
    ErrorCode.NO_DEAD_LINK,
    pattern
      ? `\`${snippet(path)}\`${from && `${from},`} is the pattern of a route, and no address.`
      : `No route of the app has the path ${path === undefined ? snippet(paths, 90) : `\`${snippet(path, 90)}\``}${from}.`,
    pattern
      ? `Give a value for each parameter: \`href('${snippet(path, 40)}', { … })\`, from \`thane/router\`.`
      : 'Correct the path, or add its route: a link that something else than the app answers has `rel="external"`.',
    { file: file.fileName, ...locate(file, start) },
  );
};

/**
 * The type check's diagnostics without the links that are not this app's: written or used in a file its entry does not
 * reach, or in an app without routes. It is asked of a check that found a dead link, and of no other.
 */
export const withLinksOfApp = async (
  diagnostics: readonly TypeDiagnostic[],
  linkAt: (diagnostic: TypeDiagnostic) => WrittenLink | undefined,
  entryPoints: string[],
  projectRoot: string,
): Promise<readonly TypeDiagnostic[]> => {
  if (!diagnostics.some(pathsOf)) return diagnostics;
  const resolve = createModuleResolver(projectRoot);
  const files = [...(await collectModuleGraph(entryPoints, resolve))];
  const tables = await Promise.all(files.map((file) => readRouteTableHeads(file, resolve)));
  const app = new Set(tables.flat().length > 0 ? files.map((file) => canonicalName(slashes(file))) : []);
  const isOfApp = (file: string): boolean => app.has(canonicalName(slashes(file)));
  return diagnostics.filter((one) => {
    if (!pathsOf(one)) return true;
    const uses = linkAt(one)?.uses;
    return isOfApp(one.fileName!) && (!uses || uses.some(({ file }) => isOfApp(file.fileName)));
  });
};

export interface DeadLinkErrors {
  /** The build's diagnostic for the type check's about a link that no route has; undefined for any other */
  at(diagnostic: TypeDiagnostic): Diagnostic | undefined;
  /** Whether a diagnostic of the type check says once more what `at` reports: that of a type that takes no other path */
  follows(diagnostic: TypeDiagnostic): boolean;
}

/** "Type … is not assignable to type …", the same with a guess at what was meant, and an argument that is not */
const REFUSED = new Set([2322, 2820, 2345]);

/** The dead links that one type check `found`, whose sources as written `asWritten` gives */
export const deadLinkErrors = (
  found: readonly TypeDiagnostic[],
  linkAt: (diagnostic: TypeDiagnostic) => WrittenLink | undefined,
  asWritten: (fileName: string) => ts.SourceFile | undefined,
): DeadLinkErrors => {
  const key = (file: string, start: number): string => `${canonicalName(slashes(file))}:${start}`;
  const reported = new Set<string>();
  /** Where TypeScript reports the same path: what holds the text, and the value that goes to it */
  const said = new Set<string>();
  for (const diagnostic of found) {
    const written = pathsOf(diagnostic) && linkAt(diagnostic);
    if (!written) continue;
    said.add(key(diagnostic.fileName!, written.start));
    for (const { file, start } of written.uses) said.add(key(file.fileName, start));
    const holder = holderOf(asWritten(diagnostic.fileName!)!, written);
    if (holder !== undefined) said.add(key(diagnostic.fileName!, holder));
  }
  return {
    at(diagnostic) {
      const paths = pathsOf(diagnostic);
      const file = paths && diagnostic.fileName ? asWritten(diagnostic.fileName) : undefined;
      if (!file) return undefined;
      const place = key(file.fileName, diagnostic.pos);
      const written = linkAt(diagnostic);
      if (reported.has(place) || (!written && said.has(place))) return undefined;
      reported.add(place);
      return deadLink(file, paths!, diagnostic.pos, written);
    },
    follows: (diagnostic) =>
      !!diagnostic.fileName &&
      (REFUSED.has(diagnostic.code) || pathsOf(diagnostic) !== undefined) &&
      said.has(key(diagnostic.fileName, diagnostic.pos)),
  };
};

/** The property or the variable whose value a written path is */
const holderOf = (file: ts.SourceFile, { start, end }: WrittenLink): number | undefined => {
  let holder: number | undefined;
  const visit = (node: ts.Node): void => {
    if (node.pos > start || node.end < end) return;
    if (ts.isPropertyAssignment(node) || ts.isVariableDeclaration(node)) {
      const value = node.initializer;
      if (value && node.name && value.getStart(file) <= start && end <= value.end) holder = node.name.getStart(file);
    }
    node.forEachChild(visit);
  };
  visit(file);
  return holder;
};

/**
 * The type check's error for `navigate(link)` whose `link` is any text by its type, with what to write: TypeScript names
 * the type of the paths, and not how a path that is one of them gets it.
 */
export const withPathHint = (
  diagnostic: TypeDiagnostic,
  asWritten: (fileName: string) => ts.SourceFile | undefined,
): TypeDiagnostic => {
  if (diagnostic.code !== 2345 || !diagnostic.fileName) return diagnostic;
  if (!flattenDiagnosticMessage(diagnostic, ' ').startsWith("Argument of type 'string' ")) return diagnostic;
  const file = asWritten(diagnostic.fileName);
  const navigate = file && navigateIn(file);
  if (!navigate) return diagnostic;
  const isItsPath = (node: ts.Node): boolean | undefined => {
    if (node.pos > diagnostic.pos || node.end < diagnostic.end) return undefined;
    return (
      (isFunctionCall(node, navigate) && node.arguments[0]?.getStart(file) === diagnostic.pos) ||
      node.forEachChild(isItsPath)
    );
  };
  if (!isItsPath(file)) return diagnostic;
  return {
    ...diagnostic,
    text:
      "Argument of type 'string' is not assignable to a path of the app's routes: a `string` may be any text. Write " +
      '`as const` after the object or the list that holds the path, or declare what holds it as `RoutePaths`, from ' +
      "'thane'.",
    messageChain: undefined,
  };
};
