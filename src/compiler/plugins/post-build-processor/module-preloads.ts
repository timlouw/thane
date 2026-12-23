/**
 * The scripts a page names for the browser to fetch at once, as `<link rel="modulepreload">`.
 *
 * A page names its entry script alone, and the browser learns of every other file by running or parsing the one
 * before it: the entry imports its chunks, the router then imports the route's component, and that file imports
 * chunks of its own. Each step is a round trip. The build knows all of them: the bundler's metafile has what every
 * output file imports, and which file each `import()` of a source became. A page that lists them has them
 * fetched together, beside the entry.
 */
import path from 'node:path';
import type { Metafile } from '../../bundler.js';

type Outputs = Metafile['outputs'];

/**
 * The output files that `starts` import with an `import` statement, followed through: each once, in the order
 * met, and none of the starts themselves. What a file loads with `import()` is not followed: it is fetched when
 * the app asks for it.
 */
export const staticImports = (outputs: Outputs, starts: string[]): string[] => {
  const seen = new Set(starts);
  const found: string[] = [];
  const queue = [...starts];
  for (let at = 0; at < queue.length; at++) {
    for (const imported of outputs[queue[at]!]?.imports ?? []) {
      if (imported.kind !== 'import-statement' || imported.external || seen.has(imported.path)) continue;
      if (!outputs[imported.path] || !imported.path.endsWith('.js')) continue;
      seen.add(imported.path);
      found.push(imported.path);
      queue.push(imported.path);
    }
  }
  return found;
};

/** The output file that a source file became as the target of an `import()`, or as an entry */
export const outputOf = (outputs: Outputs, sourceFile: string): string | undefined => {
  const wanted = path.resolve(sourceFile);
  return Object.keys(outputs).find((output) => {
    const entryPoint = outputs[output]!.entryPoint;
    return entryPoint !== undefined && output.endsWith('.js') && path.resolve(entryPoint) === wanted;
  });
};

/**
 * What a page preloads: the files its entries import, then the file its route's component is loaded from with
 * the files that one imports. The entries themselves are the page's scripts and are not listed.
 */
export const preloadsOf = (outputs: Outputs, entries: string[], component: string | null): string[] => {
  const files = staticImports(outputs, entries);
  const lazy = component === null ? undefined : outputOf(outputs, component);
  if (lazy === undefined || entries.includes(lazy)) return files;
  const listed = new Set([...entries, ...files]);
  for (const file of [lazy, ...staticImports(outputs, [lazy])]) {
    if (!listed.has(file)) {
      listed.add(file);
      files.push(file);
    }
  }
  return files;
};

/** `value` as the text of an attribute in double quotes: an address is written into a page through it */
export const attributeValue = (value: string): string => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** `html` with a `<link rel="modulepreload">` for each address, before the first module script of its head */
export const withModulePreloads = (html: string, hrefs: string[]): string => {
  if (hrefs.length === 0) return html;
  const links = hrefs.map((href) => `<link rel="modulepreload" href="${attributeValue(href)}">`).join('');
  const close = html.search(/<\/head>/i);
  if (close === -1) return html;
  const script = html.slice(0, close).search(/<script\b[^>]*\btype\s*=\s*["']?module\b/i);
  const at = script === -1 ? close : script;
  return html.slice(0, at) + links + html.slice(at);
};
