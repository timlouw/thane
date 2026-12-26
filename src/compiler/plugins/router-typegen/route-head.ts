/**
 * What the compiler knows of the routes' heads from the source alone:
 * - whether the app uses head support at all: a production build leaves the head renderer out when it
 *   does not (`__THANE_HEAD__`);
 * - the static values of each route's head, which a production build writes into the route's own
 *   `index.html`, for crawlers and link-preview bots that do not run JavaScript;
 * - the value types of the custom fields, which the generated route types give `setMeta()`;
 * - the file each route's component is loaded from, whose scripts a production build names in the route's page
 *   (post-build-processor/module-preloads.ts).
 *
 * Values are read, not run: literals, objects, arrays, template strings, `+`, and what a `const` holds, in the
 * file or imported from the project's own files. Anything else is left to the browser.
 */
import path from 'node:path';
import * as ts from 'typescript/ast';
import { FN, mentions, safeReadFile, sourceCache } from '../../utils/index.js';
import {
  collectModuleGraph,
  createModuleResolver,
  importsOf,
  lazyImportOf,
  type ModuleResolver,
} from '../../utils/module-graph.js';
import {
  headTagHtml,
  headTagKey,
  linkTag,
  metaName,
  metaProperty,
  resolveHead,
  type CustomMetaFields,
  type HeadTag,
} from '../../../runtime/router-head.js';
import { attributesOf } from '../../utils/html-attributes.js';
import {
  bare,
  isFunctionCall,
  isHtmlTemplate,
  isWrittenFunction,
  pageLoad,
  propertyName,
  shorthandName,
} from '../../utils/ast-utils.js';
import { HOLE, startTagsOf } from '../../utils/template-tags.js';

/** `value` as a string literal of a type, without its quotes */
export const escapeTypeLiteral = (value: string): string => {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
};

/**
 * One route's search values: each parameter and the type of its parsed value. Undefined where the schema is not
 * written where the build can read it
 */
export type SearchTypes = Array<[pattern: string, fields: Array<[key: string, type: string]> | undefined]>;

/** A value the source does not give statically */
const UNKNOWN: unique symbol = Symbol('unknown');
type Value = unknown;

/** A custom field as the source declares it */
export type CustomFieldSource =
  | { kind: 'name' | 'property'; id: string }
  | { kind: 'link'; rel: string; attributes: Record<string, string> }
  | { kind: 'function'; valueType: string };

export interface RouteTableHead {
  /** The file with the defineRoutes() call */
  file: string;
  /** The site's meta, as far as it is static */
  site: Record<string, unknown>;
  custom: Record<string, CustomFieldSource>;
  /**
   * Every route: not `notFound`, `error` and `loading`, which have no path. `meta` is null when the route
   * computes it (a function). `component` is the source file the route loads its component from,
   * `() => import('./home.page.js')`, and null for a component given itself, a redirect, and a loader the source
   * does not show
   */
  routes: Array<{ path: string; meta: Record<string, unknown> | null; component: string | null }>;
  /** Each route's search values, from its `search` schema */
  search: SearchTypes;
  /** False for a table with routes that are not written where the build can read them: `routes` lacks those */
  complete: boolean;
  /** True when anything beyond a route title is used, or cannot be told */
  usesHead: boolean;
  /** True when a route has `canEnter` or `redirectTo`, or when that cannot be told */
  usesGuards: boolean;
  /** True when a route has a `search` schema, or when that cannot be told */
  usesSearch: boolean;
  /** What the table's `loading` says: the router's bar, a page of the app's, or nothing. Undefined when it has none */
  loading: 'bar' | 'page' | 'none' | undefined;
  /** What could not be read, for a verbose note */
  notes: string[];
}

const HELPERS = new Set(['metaName', 'metaProperty', 'linkTag']);
/** How many steps a value is followed: a constant may name itself */
const MAX_DEPTH = 16;

/** The initializer of a top-level `const name = …` in the file, or of the export `name` */
const constInitializer = (sourceFile: ts.SourceFile, name: string, exported: boolean): ts.Expression | null => {
  for (const statement of sourceFile.statements) {
    if (ts.isVariableStatement(statement) && statement.declarationList.flags & ts.NodeFlags.Const) {
      const isExported = statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false;
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && declaration.name.text === name && declaration.initializer) {
          if (!exported || isExported) return declaration.initializer;
        }
      }
    }
    if (exported && name === 'default' && ts.isExportAssignment(statement) && !statement.isExportEquals) {
      return statement.expression;
    }
    // export { local as name }
    if (exported && ts.isExportDeclaration(statement) && !statement.moduleSpecifier && statement.exportClause) {
      if (ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) {
          if (element.name.text === name)
            return constInitializer(sourceFile, (element.propertyName ?? element.name).text, false);
        }
      }
    }
  }
  return null;
};

/** An expression, and the file it is written in */
interface Written<T extends ts.Expression = ts.Expression> {
  node: T;
  file: ts.SourceFile;
}

/** An object's properties by name, wherever each is written; one without a value (a method) is undefined */
interface Entries {
  entries: Map<string, Written | undefined>;
  /** What of the object is not written where the build can read it: `...` for a spread, `[computed]` for a name */
  unread: string[];
}

class StaticReader {
  constructor(private readonly resolve: ModuleResolver) {}

  /**
   * Where the value of `node` is written: a name leads to its `const`, in the file or in the one it is imported
   * from, and `PATHS.about` to that member. Undefined where that cannot be told: a `let`, a parameter, a package's.
   */
  async written({ node, file }: Written, depth = 0): Promise<Written | undefined> {
    if (depth > MAX_DEPTH) return undefined;
    node = bare(node);
    if (ts.isIdentifier(node)) {
      const declared = await this.declared(node.text, file);
      return declared && this.written(declared, depth + 1);
    }
    if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) return { node, file };
    const object = await this.objectAt({ node: node.expression, file }, depth + 1);
    const name = ts.isPropertyAccessExpression(node)
      ? node.name.text
      : await this.value(node.argumentExpression, file, depth + 1);
    const member = object && (await this.entries(object, depth + 1)).entries.get(String(name));
    return member && this.written(member, depth + 1);
  }

  /** The object literal that an expression gives, by its name or where it stands */
  async objectAt(at: Written, depth = 0): Promise<Written<ts.ObjectLiteralExpression> | undefined> {
    const written = await this.written(at, depth);
    return written && ts.isObjectLiteralExpression(written.node)
      ? (written as Written<ts.ObjectLiteralExpression>)
      : undefined;
  }

  /** The `const` a name stands for */
  private async declared(name: string, file: ts.SourceFile): Promise<Written | undefined> {
    const local = constInitializer(file, name, false);
    if (local) return { node: local, file };
    const imported = importsOf(file).get(name);
    const target = imported && this.resolve(imported.specifier, file.fileName);
    const cached = target ? await sourceCache.get(target) : null;
    const exported = cached && constInitializer(cached.sourceFile, imported!.name, true);
    return exported ? { node: exported, file: cached.sourceFile } : undefined;
  }

  /** An object's properties: a later one takes the place of an earlier one of its name, those of a spread among them */
  async entries({ node, file }: Written<ts.ObjectLiteralExpression>, depth = 0): Promise<Entries> {
    const entries: Entries['entries'] = new Map();
    const unread: string[] = [];
    for (const property of node.properties) {
      if (ts.isSpreadAssignment(property)) {
        const spread = await this.objectAt({ node: property.expression, file }, depth + 1);
        if (!spread) {
          unread.push('...');
          continue;
        }
        const inner = await this.entries(spread, depth + 1);
        for (const [name, value] of inner.entries) entries.set(name, value);
        unread.push(...inner.unread);
        continue;
      }
      const { name } = property;
      const key =
        name && ts.isComputedPropertyName(name)
          ? await this.value(name.expression, file, depth + 1)
          : propertyName(property);
      if (typeof key !== 'string' && typeof key !== 'number') {
        unread.push('[computed]');
        continue;
      }
      const value = ts.isPropertyAssignment(property)
        ? property.initializer
        : ts.isShorthandPropertyAssignment(property)
          ? shorthandName(property)
          : undefined;
      entries.set(String(key), value && { node: value, file });
    }
    return { entries, unread };
  }

  /** The value of `node` in `file`, or UNKNOWN */
  async value(node: ts.Expression, file: ts.SourceFile, depth = 0): Promise<Value | typeof UNKNOWN> {
    if (depth > MAX_DEPTH) return UNKNOWN;
    node = bare(node);
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (node.kind === ts.SyntaxKind.NullKeyword) return null;
    if (
      ts.isPrefixUnaryExpression(node) &&
      node.operator === ts.SyntaxKind.MinusToken &&
      ts.isNumericLiteral(node.operand)
    ) {
      return -Number(node.operand.text);
    }
    if (ts.isTemplateExpression(node)) {
      let text = node.head.text;
      for (const span of node.templateSpans) {
        const part = await this.value(span.expression, file, depth + 1);
        if (part === UNKNOWN || (typeof part !== 'string' && typeof part !== 'number')) return UNKNOWN;
        text += String(part) + span.literal.text;
      }
      return text;
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const left = await this.value(node.left, file, depth + 1);
      const right = await this.value(node.right, file, depth + 1);
      if (
        (typeof left === 'string' || typeof left === 'number') &&
        (typeof right === 'string' || typeof right === 'number')
      ) {
        return (left as string) + (right as string);
      }
      return UNKNOWN;
    }
    if (ts.isArrayLiteralExpression(node)) {
      const items: unknown[] = [];
      for (const element of node.elements) {
        if (ts.isSpreadElement(element)) {
          const spread = await this.value(element.expression, file, depth + 1);
          if (!Array.isArray(spread)) return UNKNOWN;
          items.push(...spread);
        } else {
          const item = await this.value(element, file, depth + 1);
          if (item === UNKNOWN) return UNKNOWN;
          items.push(item);
        }
      }
      return items;
    }
    if (ts.isObjectLiteralExpression(node)) return this.object({ node, file }, undefined, depth);
    if (ts.isIdentifier(node) && node.text === 'undefined') return undefined;
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const written = await this.written({ node, file }, depth);
      return written ? this.value(written.node, written.file, depth + 1) : UNKNOWN;
    }
    return UNKNOWN;
  }

  /** An object literal's static properties; the names of those that are not go to `unknownKeys` */
  async object(
    at: Written<ts.ObjectLiteralExpression>,
    unknownKeys?: string[],
    depth = 0,
  ): Promise<Record<string, unknown>> {
    const { entries, unread } = await this.entries(at, depth);
    unknownKeys?.push(...unread);
    const out: Record<string, unknown> = {};
    for (const [name, entry] of entries) {
      const value = entry ? await this.value(entry.node, entry.file, depth + 1) : UNKNOWN;
      if (value === UNKNOWN) unknownKeys?.push(name);
      else out[name] = value;
    }
    return out;
  }
}

/** The text of a type as the generated file can name it, or null when it names a type that file cannot see */
const typeText = (type: ts.TypeNode, file: ts.SourceFile, generatedFile: string): string | null => {
  const imports = importsOf(file);
  const declared = new Map<string, boolean>(); // local type name → exported
  for (const statement of file.statements) {
    if (
      (ts.isInterfaceDeclaration(statement) ||
        ts.isTypeAliasDeclaration(statement) ||
        ts.isEnumDeclaration(statement) ||
        ts.isClassDeclaration(statement)) &&
      statement.name
    ) {
      declared.set(
        statement.name.text,
        statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false,
      );
    }
  }
  const fromGenerated = (target: string): string => {
    const relative = path.relative(path.dirname(generatedFile), target).replace(/\\/g, '/');
    return relative.startsWith('.') ? relative : `./${relative}`;
  };
  const edits: Array<[start: number, end: number, text: string]> = [];
  let visible = true;
  const visit = (node: ts.Node): void => {
    if (ts.isTypeReferenceNode(node)) {
      const first = ts.isIdentifier(node.typeName) ? node.typeName : leftmost(node.typeName);
      const name = first.text;
      const imported = imports.get(name);
      if (imported) {
        const specifier = imported.specifier.startsWith('.')
          ? fromGenerated(path.resolve(path.dirname(file.fileName), imported.specifier))
          : imported.specifier;
        const member = imported.name === 'default' ? 'default' : imported.name;
        edits.push([first.getStart(file), first.end, `import('${specifier}').${member}`]);
      } else if (declared.has(name)) {
        if (declared.get(name)) {
          const own = fromGenerated(file.fileName).replace(/\.ts$/, '.js');
          edits.push([first.getStart(file), first.end, `import('${own}').${name}`]);
        } else {
          visible = false;
        }
      }
    }
    if (ts.isTypeQueryNode(node)) visible = false; // `typeof x` names a value the generated file cannot see
    node.forEachChild(visit);
  };
  visit(type);
  if (!visible) return null;
  let text = file.text.slice(type.getStart(file), type.end);
  const offset = type.getStart(file);
  for (const [start, end, replacement] of edits.reverse()) {
    text = text.slice(0, start - offset) + replacement + text.slice(end - offset);
  }
  return text;
};

const leftmost = (name: ts.EntityName): ts.Identifier => (ts.isIdentifier(name) ? name : leftmost(name.left));

/** The module that an expression loads with `import('…')`, as it is written: the first one */
const importedModule = (node: ts.Node): string | undefined => lazyImportOf(node) ?? node.forEachChild(importedModule);

/**
 * The type of the value a search parser gives, from the source: the helpers' by their arguments, a
 * function's from its return type annotation, `unknown` otherwise.
 */
const searchValueType = async (
  { node, file }: Written,
  reader: StaticReader,
  generatedFile: string,
): Promise<string> => {
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
    const [first, second] = node.arguments;
    const optional = (type: string, fallback: ts.Expression | undefined) => (fallback ? type : `${type} | undefined`);
    switch (node.expression.text) {
      case 'searchString':
        return optional('string', first);
      case 'searchNumber':
        return optional('number', first);
      case 'searchFlag':
        return 'boolean';
      case 'searchOneOf': {
        const list = first && (await reader.value(first, file));
        const values =
          Array.isArray(list) && list.every((value) => typeof value === 'string')
            ? list.map((value) => `'${escapeTypeLiteral(value)}'`).join(' | ')
            : 'string';
        return optional(values || 'never', second);
      }
    }
  }
  return (isWrittenFunction(node) && node.type && typeText(node.type, file, generatedFile)) || 'unknown';
};

/** The custom fields of `customMeta: { … }` */
const readCustomFields = async (
  at: Written,
  reader: StaticReader,
  generatedFile: string,
  notes: string[],
): Promise<Record<string, CustomFieldSource>> => {
  const out: Record<string, CustomFieldSource> = {};
  const object = await reader.objectAt(at);
  if (!object) {
    notes.push('customMeta is not an object literal: its fields are typed as unknown in setMeta()');
    return out;
  }
  for (const [key, entry] of (await reader.entries(object)).entries) {
    const field = entry && (await reader.written(entry));
    if (!field) {
      out[key] = { kind: 'function', valueType: 'unknown' };
      continue;
    }
    const { node, file } = field;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && HELPERS.has(node.expression.text)) {
      const args: unknown[] = [];
      for (const arg of node.arguments) args.push(await reader.value(arg, file));
      const [first, second] = args;
      if (typeof first !== 'string') {
        notes.push(
          `customMeta.${key}: the ${node.expression.text}() argument is not static; it is applied in the browser only`,
        );
        out[key] = { kind: 'function', valueType: 'string' };
      } else if (node.expression.text === 'linkTag') {
        const attributes = second && typeof second === 'object' ? (second as Record<string, string>) : {};
        out[key] = { kind: 'link', rel: first, attributes };
      } else {
        out[key] = { kind: node.expression.text === 'metaName' ? 'name' : 'property', id: first };
      }
    } else if (isWrittenFunction(node)) {
      const parameter = node.parameters[0];
      const type = parameter?.type ? typeText(parameter.type, file, generatedFile) : 'unknown';
      if (type === null)
        notes.push(
          `customMeta.${key}: its value type names a type that is not exported; setMeta() takes it as unknown`,
        );
      out[key] = { kind: 'function', valueType: type ?? 'unknown' };
    } else {
      out[key] = { kind: 'function', valueType: 'unknown' };
    }
  }
  return out;
};

/** The names of a table that are no path */
const PATHLESS: ReadonlySet<string> = new Set(['notFound', 'error', 'loading']);

/**
 * Every defineRoutes() table in `file` and what its heads say. The table is read where its parts are written: a
 * route in a `const`, a path that is one (`[PATHS.about]: …`), and the routes of another file (`...adminRoutes`).
 */
export const readRouteTableHeads = async (
  file: string,
  resolve: ModuleResolver,
  /** Where the generated route types go: the types that custom fields name are written relative to it */
  generatedFile: string = file,
): Promise<RouteTableHead[]> => {
  const cached = await sourceCache.get(file);
  if (!cached || !cached.source.includes('defineRoutes')) return [];
  const sourceFile = cached.sourceFile;
  const reader = new StaticReader(resolve);
  const calls: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (isFunctionCall(node, 'defineRoutes')) calls.push(node);
    node.forEachChild(visit);
  };
  visit(sourceFile);

  const tables: RouteTableHead[] = [];
  for (const call of calls) {
    const notes: string[] = [];
    const given = (index: number): Written | undefined =>
      call.arguments[index] && { node: call.arguments[index], file: sourceFile };
    let site: Record<string, unknown> = {};
    let custom: Record<string, CustomFieldSource> = {};
    const optionsAt = given(1);
    const options = optionsAt && (await reader.objectAt(optionsAt));
    if (options) {
      const { entries } = await reader.entries(options);
      const siteMeta = entries.get('meta');
      if (siteMeta) {
        const object = await reader.objectAt(siteMeta);
        const unknownKeys: string[] = [];
        if (object) site = await reader.object(object, unknownKeys);
        else notes.push('the site meta is not static: it is applied in the browser only');
        if (unknownKeys.length > 0)
          notes.push(`site meta ${unknownKeys.join(', ')}: not static, applied in the browser only`);
      }
      const customMeta = entries.get('customMeta');
      if (customMeta) custom = await readCustomFields(customMeta, reader, generatedFile, notes);
    } else if (optionsAt) {
      notes.push('the defineRoutes() options are not an object literal: route heads are applied in the browser only');
    }

    const routes: RouteTableHead['routes'] = [];
    const search: SearchTypes = [];
    const tableAt = given(0);
    const table = tableAt && (await reader.objectAt(tableAt));
    const { entries, unread } = table ? await reader.entries(table) : { entries: new Map(), unread: ['...'] };
    // Routes that cannot be read may use every part of the router
    const complete = unread.length === 0;
    let usesHead = optionsAt !== undefined || !complete;
    let usesGuards = !complete;
    let usesSearch = !complete;
    if (!complete) notes.push(`routes ${unread.join(', ')}: not written where the build can read them`);
    for (const [routePath, at] of entries) {
      if (routePath === 'loading') continue;
      const route = at && (await reader.objectAt(at));
      if (!route) {
        usesHead = usesGuards = usesSearch = true;
        if (!PATHLESS.has(routePath)) routes.push({ path: routePath, meta: null, component: null });
        continue;
      }
      const { entries: properties, unread: unreadProperties } = await reader.entries(route);
      const isRead = unreadProperties.length === 0;
      if (!isRead || properties.has('canEnter') || properties.has('redirectTo')) usesGuards = true;
      if (!isRead) usesHead = usesSearch = true;

      const loader = properties.get('component') && (await reader.written(properties.get('component')!));
      const specifier = loader && isWrittenFunction(loader.node) ? importedModule(loader.node) : undefined;
      const component = specifier === undefined ? null : resolve(specifier, loader!.file.fileName);

      if (properties.has('search')) {
        usesSearch = true;
        const schemaAt = properties.get('search');
        const schema = schemaAt && (await reader.objectAt(schemaAt));
        const parsers = schema && (await reader.entries(schema));
        const fields: Array<[string, string]> = [];
        for (const [key, parserAt] of parsers?.entries ?? []) {
          const parser = parserAt && (await reader.written(parserAt));
          fields.push([key, parser ? await searchValueType(parser, reader, generatedFile) : 'unknown']);
        }
        search.push([routePath, parsers?.unread.length === 0 ? fields : undefined]);
      }

      let meta: Record<string, unknown> | null = {};
      if (properties.has('meta')) {
        const metaAt = properties.get('meta');
        const object = metaAt && (await reader.objectAt(metaAt));
        const unknownKeys: string[] = [];
        meta = object ? await reader.object(object, unknownKeys) : null;
        if (meta === null) notes.push(`${routePath}: its meta is computed, applied in the browser only`);
        if (unknownKeys.length > 0) {
          notes.push(`${routePath}: meta ${unknownKeys.join(', ')} not static, applied in the browser only`);
        }
        if (!meta || unknownKeys.length > 0 || Object.keys(meta).some((key) => key !== 'title')) usesHead = true;
      }
      if (!PATHLESS.has(routePath)) routes.push({ path: routePath, meta, component });
    }
    const loading = await loadingOf(entries, complete, reader);
    tables.push({ file, site, custom, routes, search, complete, usesHead, usesGuards, usesSearch, loading, notes });
  }
  return tables;
};

/** What a table's `loading` says. A value the source does not show may be the bar's */
const loadingOf = async (
  entries: Entries['entries'],
  complete: boolean,
  reader: StaticReader,
): Promise<RouteTableHead['loading']> => {
  if (!entries.has('loading')) return complete ? undefined : 'bar';
  const at = entries.get('loading');
  const written = at && (await reader.written(at));
  if (written?.node.kind === ts.SyntaxKind.FalseKeyword) return 'none';
  const object = written && (await reader.objectAt(written));
  return object && (await reader.entries(object)).entries.has('component') ? 'page' : 'bar';
};

/** Whether a module holds a page that loads its data before it shows: `definePage(pattern, load, setup)` */
const holdsPageLoad = (sourceFile: ts.SourceFile): boolean => {
  const visit = (node: ts.Node): boolean =>
    (ts.isCallExpression(node) && pageLoad(node) !== undefined) ||
    !!node.forEachChild((child) => visit(child) || undefined);
  return mentions(sourceFile.text, FN.DEFINE_PAGE) && visit(sourceFile);
};

/** Whether `file` imports `name` from thane/router */
const importsFromRouter = async (file: string, name: string): Promise<boolean> => {
  const cached = await sourceCache.get(file);
  if (!cached || !cached.source.includes(name)) return false;
  for (const [, binding] of importsOf(cached.sourceFile)) {
    if (binding.name === name && binding.specifier === 'thane/router') return true;
  }
  return false;
};

/** The custom fields the build can render: those declared with a helper */
const staticCustomFields = (custom: Record<string, CustomFieldSource>): CustomMetaFields => {
  const fields: CustomMetaFields = {};
  for (const [key, field] of Object.entries(custom)) {
    if (field.kind === 'name') fields[key] = metaName(field.id);
    else if (field.kind === 'property') fields[key] = metaProperty(field.id);
    else if (field.kind === 'link') fields[key] = linkTag(field.rel, field.attributes);
  }
  return fields;
};

const decodeAttribute = (value: string): string =>
  value.replace(/&(amp|quot|#39|apos|lt|gt);/g, (_, e: string) =>
    e === 'amp' ? '&' : e === 'quot' ? '"' : e === 'lt' ? '<' : e === 'gt' ? '>' : "'",
  );

/** A head tag written in HTML (`<meta name="description" content="…">`) as a HeadTag */
const parseTag = (kind: 'meta' | 'link' | 'script', source: string, text = ''): HeadTag => {
  const attributes = Object.fromEntries(
    [...attributesOf(source)].map(([name, value]) => [name, decodeAttribute(value)]),
  );
  return (kind === 'script' ? { script: { ...attributes, text } } : { [kind]: attributes }) as HeadTag;
};

/**
 * `html` with the head of one page: its `<title>`, and its tags in place of any the head already has
 * with the same key (the same rule the router follows in the browser).
 */
export const withHead = (html: string, head: { title: string | undefined; tags: HeadTag[] }): string => {
  const close = html.search(/<\/head>/i);
  if (close === -1) return html;
  const keys = new Set(head.tags.map(headTagKey));
  let start = html.search(/<head[\s>]/i);
  if (start === -1) start = 0;
  let before = html.slice(0, close);
  const region = before.slice(start);
  const kept = region
    .replace(
      /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi,
      (tag, text: string) =>
        keys.has(headTagKey(parseTag('script', tag.slice(0, tag.indexOf('>') + 1), text))) ? '' : tag,
    )
    .replace(/<(meta|link)\b[^>]*>/gi, (tag, kind: string) =>
      keys.has(headTagKey(parseTag(kind.toLowerCase() as 'meta' | 'link', tag))) ? '' : tag,
    )
    .replace(/<title\b[^>]*>[\s\S]*?<\/title>/i, (tag) => (head.title === undefined ? tag : ''));
  before = before.slice(0, start) + kept;
  const title = head.title === undefined ? '' : `<title>${escapeText(head.title)}</title>`;
  return before + title + head.tags.map(headTagHtml).join('') + html.slice(close);
};

/** What a file name cannot hold on every system a build runs on */
const NO_FILE_NAME = /[\\*?"<>|\x00-\x1f]/;

const escapeText = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * The pages a production build writes for a route table: every route without parameters, with its
 * static head. `/` is the root `index.html`; `/about` is `about/index.html`. Each has the file its route's
 * component is loaded from (see RouteTableHead). A route that no folder can be named after gets no page: one
 * with a segment `.` or `..`, which no address reaches and which would be written outside the output folder,
 * or with a character a file name cannot hold.
 */
export const routePages = (
  html: string,
  table: RouteTableHead,
): Array<{ file: string; html: string; component: string | null }> => {
  const custom = staticCustomFields(table.custom);
  const pages: Array<{ file: string; html: string; component: string | null }> = [];
  for (const route of table.routes) {
    if (route.path.includes(':') || !route.path.startsWith('/')) continue;
    if (route.path.split('/').some((segment) => segment === '.' || segment === '..' || NO_FILE_NAME.test(segment)))
      continue;
    const head = resolveHead(table.site as never, (route.meta ?? {}) as never, route.path, custom);
    const file = route.path === '/' ? 'index.html' : `${route.path.replace(/^\/+|\/+$/g, '')}/index.html`;
    pages.push({ file, html: withHead(html, head), component: route.component });
  }
  return pages;
};

/** A link's address that may be a route's: a path (`/about`, `./x`), and not another site, `mailto:` or `#top` */
const MAY_BE_ROUTE = /^\s*(?:\/(?!\/)|\.{1,2}\/)/;

/** Whether markup in a file of HTML, or in a text, holds a plain link to what may be a route */
const hasPlainLinkText = (markup: string): boolean => {
  for (const [tag] of markup.matchAll(/<a\s(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const [, double, single, unquoted] = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(tag) ?? [];
    if (MAY_BE_ROUTE.test(double ?? single ?? unquoted ?? '')) return true;
  }
  return false;
};

/**
 * Whether a module holds a plain link to what may be a route: an `<a>` in a template, without a click handler of its
 * own, whose `href` is a path or starts with an expression, which the router's link handling follows in the app. A
 * text with such a link in it counts too: it may be markup that the page is given.
 */
export const hasPlainLink = (sourceFile: ts.SourceFile): boolean => {
  if (!/<a\s/i.test(sourceFile.text)) return false;
  const visit = (node: ts.Node): boolean => {
    if (isHtmlTemplate(node)) {
      const links = startTagsOf(node.template, sourceFile).filter(({ tag }) => tag === 'a');
      for (const { attributes } of links) {
        if (attributes.some(({ name }) => /^@click(?:\.|$)/.test(name))) continue;
        const href = attributes.find(({ name }) => name === 'href')?.value;
        if (href !== undefined && (href.startsWith(HOLE) || MAY_BE_ROUTE.test(href))) return true;
      }
      const { template } = node;
      return ts.isTemplateExpression(template) && template.templateSpans.some((span) => visit(span.expression));
    }
    if (ts.isStringLiteral(node) || ts.isTemplateLiteral(node)) {
      if (hasPlainLinkText(node.getText(sourceFile))) return true;
    }
    return !!node.forEachChild((child) => visit(child) || undefined);
  };
  return visit(sourceFile);
};

/**
 * The route tables the entry points reach, and whether the app needs head support: another app's
 * routes elsewhere in the project change nothing in this one.
 */
export const routeTablesOf = async (
  entryPoints: string[],
  projectRoot: string,
  htmlFile?: string,
): Promise<{
  tables: RouteTableHead[];
  usesHead: boolean;
  usesGuards: boolean;
  usesLinks: boolean;
  usesSearch: boolean;
  /** True when a module imports `viewTransition`: the router then waits for a transition before a swap */
  usesTransitions: boolean;
  /**
   * False when nothing shows while a page is on its way: a table says `loading: false`, or says nothing of it in an
   * app where no page loads its data
   */
  usesLoading: boolean;
  /** Whether the router's own bar is what shows, for a table without a loading page of the app's */
  usesLoadingBar: boolean;
}> => {
  const resolve = createModuleResolver(projectRoot);
  const tables: RouteTableHead[] = [];
  let usesSetMeta = false;
  let usesTransitions = false;
  let loadsData = false;
  let usesLinks = htmlFile !== undefined && hasPlainLinkText((await safeReadFile(htmlFile)) ?? '');
  for (const file of await collectModuleGraph(entryPoints, resolve)) {
    tables.push(...(await readRouteTableHeads(file, resolve)));
    if (await importsFromRouter(file, 'setMeta')) usesSetMeta = true;
    if (!usesTransitions) usesTransitions = await importsFromRouter(file, 'viewTransition');
    const sourceFile = (await sourceCache.get(file))?.sourceFile;
    if (sourceFile) {
      usesLinks ||= hasPlainLink(sourceFile);
      loadsData ||= holdsPageLoad(sourceFile);
    }
  }
  // No table that could be read: the routes come from somewhere else (a package), and may use every part of the
  // router. An app without routes has no router whose parts these would keep
  const unread = tables.length === 0;
  // The bar is there without being asked for where a page may be waited for because of its data
  const shows = tables.map(({ loading }) => loading ?? (loadsData ? 'bar' : 'none'));
  return {
    tables,
    usesHead: unread || usesSetMeta || tables.some((table) => table.usesHead),
    usesGuards: unread || tables.some((table) => table.usesGuards),
    usesLinks,
    usesSearch: unread || tables.some((table) => table.usesSearch),
    usesTransitions,
    usesLoading: unread || shows.some((what) => what !== 'none'),
    usesLoadingBar: unread || shows.includes('bar'),
  };
};
