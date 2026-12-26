/**
 * THANE437 — no-dead-link
 *
 * A link to a path that no route has goes nowhere, and nothing said so: `navigate()`, `href()` and `isActive()` take
 * the app's own paths by their types, and the `href` of an `<a>` in a template takes any text.
 *
 *   <a href="/abuot">About</a>                 // ❌ no route has it
 *   <a href=${`/usres/${user.id}`}>…</a>       // ❌
 *   <a href="/users/:id">User</a>              // ❌ a pattern, and no address
 *   <a href=${href('/users/:id', { id })}>     // ✅
 *   <a href="/api/export" rel="external">      // ✅ something else than the app answers it
 *
 * The type check finds them, by the route types that a build generates. For the check alone, each link is given to
 * `__thaneLink()`, whose parameter refuses a path that no route has: a value where it stands in the template, and a
 * path that is written out in a call after the file's last line. So a link in a variable, in a choice and with a
 * `${…}` in it is judged by what TypeScript knows of it, and text it knows nothing of (`string`) passes.
 *
 * `navigate('/users/7/nope')` is one too: TypeScript's own type for the paths of `/users/:id` is `/users/${string}`,
 * in which a parameter may hold a slash.
 *
 * Left alone: another site, `#a-section`, a relative path, a file (a dot in the path, `/report.pdf`), a path with a
 * `%` or a `&` (an address may write a character of a route in more than one way), a link with `download` or
 * `rel="external"`, and a file that the app's entry does not reach, or an app without a route table: another app of the
 * same tsconfig.json may have one.
 */

import * as ts from 'typescript/ast';
import { flattenDiagnosticMessage, type Diagnostic as TypeDiagnostic } from 'typescript/sync';
import type { Diagnostic } from '../../types.js';
import { ErrorCode, createDiagnostic, snippet } from '../../errors.js';
import { canonicalName, slashes } from '../../typescript.js';
import { bare, isFunctionCall, isHtmlTemplate } from '../../utils/ast-utils.js';
import { HOLE, startTagsOf } from '../../utils/template-tags.js';
import { createModuleResolver, collectModuleGraph, importsOf } from '../../utils/module-graph.js';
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

/** A path that is written out, whole or around a \`\${…}\`: its type, and its place in the source */
export interface WrittenLink {
  type: string;
  start: number;
  end: number;
}

export interface Links {
  written: WrittenLink[];
  /** The expressions that are a link's whole \`href\` */
  values: ReadonlySet<ts.Expression>;
}

/** Text as a template literal type, each `${…}` in it any text */
const asType = (text: string): string =>
  `\`${text.replace(/\\[\s\S]?|`|\$\{/g, (found) => (found[0] === '\\' ? found : `\\${found}`)).replaceAll(HOLE, '${string}')}\``;

/** A path that is written as a route's is, and not another site */
const mayBeRoute = (text: string): boolean => /^\/(?!\/)[^?#%&]*(?:[?#]|$)/.test(text);

/** Links that the browser follows, whatever the routes are. An attribute whose value is worked out may say so */
const isBrowsers = (attributes: ReadonlyMap<string, string>): boolean =>
  attributes.has('download') || /\bexternal\b|\0/.test(attributes.get('rel') ?? '');

/** The links of a file's templates, and the paths it gives `navigate()` written out */
export const linksOf = (sourceFile: ts.SourceFile): Links => {
  const written: WrittenLink[] = [];
  const values = new Set<ts.Expression>();
  const navigate = [...importsOf(sourceFile)].find(
    ([, { name, specifier }]) => name === 'navigate' && specifier === 'thane/router',
  )?.[0];
  const visit = (node: ts.Node): void => {
    if (isHtmlTemplate(node)) {
      for (const { tag, attributes } of startTagsOf(node.template, sourceFile)) {
        const link = tag === 'a' && attributes.find(({ name }) => name === 'href');
        if (!link || isBrowsers(new Map(attributes.map(({ name, value }) => [name, value])))) continue;
        if (link.value === HOLE) values.add(link.expressions[0]!);
        else if (mayBeRoute(link.value)) {
          written.push({ type: asType(link.value), start: link.start, end: link.end });
        }
      }
    }
    if (navigate && isFunctionCall(node, navigate) && node.arguments.length === 1) {
      const path = bare(node.arguments[0]!);
      if (ts.isStringLiteralLikeNode(path) && mayBeRoute(path.text)) {
        written.push({ type: JSON.stringify(path.text), start: path.getStart(sourceFile), end: path.end });
      }
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return { written, values };
};

/** What the type of `__thaneLink()`'s parameter says of a dead link: the path, or the paths it may have */
const NO_ROUTE = /\{ noRoute: (.+?); \}/;

const deadLink = (sourceFile: ts.SourceFile, paths: string, start: number): Diagnostic => {
  const path = /^["`]([^"`]*)["`]$/.exec(paths)?.[1]?.replaceAll('${string}', '…');
  const pattern = path !== undefined && path.includes('/:');
  return createDiagnostic(
    'error',
    ErrorCode.NO_DEAD_LINK,
    pattern
      ? `\`${snippet(path)}\` is the pattern of a route, and no address.`
      : `No route of the app has the path ${path === undefined ? snippet(paths, 90) : `\`${snippet(path, 90)}\``}.`,
    pattern
      ? `Give a value for each parameter: \`href('${snippet(path, 40)}', { … })\`, from \`thane/router\`.`
      : 'Correct the path, or add its route: a link that something else than the app answers has `rel="external"`.',
    { file: sourceFile.fileName, ...locate(sourceFile, start) },
  );
};

const pathsOf = (diagnostic: TypeDiagnostic): string | undefined =>
  NO_ROUTE.exec(flattenDiagnosticMessage(diagnostic, ' '))?.[1];

/**
 * The type check's diagnostics without the links that are not this app's: in a file its entry does not reach, or in an
 * app without routes. It is asked of a check that found a dead link, and of no other.
 */
export const withLinksOfApp = async (
  diagnostics: readonly TypeDiagnostic[],
  entryPoints: string[],
  projectRoot: string,
): Promise<readonly TypeDiagnostic[]> => {
  if (!diagnostics.some(pathsOf)) return diagnostics;
  const resolve = createModuleResolver(projectRoot);
  const files = [...(await collectModuleGraph(entryPoints, resolve))];
  const tables = await Promise.all(files.map((file) => readRouteTableHeads(file, resolve)));
  const app = new Set(tables.flat().length > 0 ? files.map((file) => canonicalName(slashes(file))) : []);
  return diagnostics.filter((one) => !pathsOf(one) || app.has(canonicalName(slashes(one.fileName!))));
};

export interface DeadLinkErrors {
  /** The build's diagnostic for the type check's about a link that no route has; undefined for any other */
  at(diagnostic: TypeDiagnostic): Diagnostic | undefined;
  /** Whether a diagnostic of the type check is about a path that `at` has reported: `navigate()`'s own */
  follows(diagnostic: TypeDiagnostic): boolean;
}

/** The dead links of one type check, whose sources as written `asWritten` gives */
export const deadLinkErrors = (asWritten: (fileName: string) => ts.SourceFile | undefined): DeadLinkErrors => {
  const reported = new Set<string>();
  const key = ({ fileName, pos }: TypeDiagnostic): string => `${fileName}:${pos}`;
  return {
    at(diagnostic) {
      const paths = pathsOf(diagnostic);
      const file = paths && diagnostic.fileName ? asWritten(diagnostic.fileName) : undefined;
      if (!file) return undefined;
      reported.add(key(diagnostic));
      return deadLink(file, paths!, diagnostic.pos);
    },
    follows: (diagnostic) => reported.has(key(diagnostic)),
  };
};
