/**
 * The page `thane build --prerender` writes: the build's own page for a route, with the content the app showed
 * when the build opened it, and the styles that content needs, so that the browser can paint the page from its
 * one file.
 */

import { posix } from 'node:path';

/** What the build's browser read from one opened page */
export interface Snapshot {
  /** The path the page was at when it was read: another one than it was opened at when the app left it */
  path: string;
  /** What `<body>` holds */
  body: string;
  /** The attributes of `<body>` */
  attributes: Array<[name: string, value: string]>;
  /** The rules of the stylesheets the app adopted: its components' styles and its global styles */
  css: string;
  /**
   * The route whose page the app had mounted, as the router marks it on `<html data-thane-route>`: its pattern
   * (`/users/:id`), `notFound` or `error`, and `""` while no page is mounted yet. Null in an app without a
   * router.
   */
  route: string | null;
  /** Whether the content the app mounted (what follows the marker its content starts at) takes room on the page */
  shown: boolean;
}

/**
 * Run in the opened page: writes what the user would see of each field into the markup (a binding sets a field's
 * property, which markup does not hold), and gives the page's content.
 */
export const READ_PAGE = `(() => {
  for (const field of document.querySelectorAll('input,textarea,select')) {
    if (field.tagName === 'TEXTAREA') field.textContent = field.value;
    else if (field.tagName === 'SELECT') {
      for (const option of field.options) option.toggleAttribute('selected', option.selected);
    } else if (/^(checkbox|radio)$/.test(field.type)) field.toggleAttribute('checked', field.checked);
    else if (!/^(file|password)$/.test(field.type) && field.value !== (field.getAttribute('value') ?? '')) {
      field.setAttribute('value', field.value);
    }
  }
  let shown = false;
  const comments = document.createTreeWalker(document.body, NodeFilter.SHOW_COMMENT);
  for (let marker; !shown && (marker = comments.nextNode()); ) {
    const last = marker.parentNode.lastChild;
    if (marker.data !== 'thane-prerender' || last === marker) continue;
    const content = document.createRange();
    content.setStartAfter(marker);
    content.setEndAfter(last);
    shown = [...content.getClientRects()].some((box) => box.width > 0 && box.height > 0);
  }
  return JSON.stringify({
    path: location.pathname,
    route: document.documentElement.getAttribute('data-thane-route'),
    shown,
    body: document.body.innerHTML,
    attributes: [...document.body.attributes].map((attribute) => [attribute.name, attribute.value]),
    css: [...document.adoptedStyleSheets]
      .map((sheet) => sheet.thaneCss ?? [...sheet.cssRules].map((rule) => rule.cssText).join('\\n'))
      .join('\\n'),
  });
})()`;

/** A stylesheet up to this size goes into the page; a larger one stays a file of its own, which a browser caches */
export const INLINE_STYLESHEET_LIMIT = 64 * 1024;

/**
 * A path as a page compares it with its own: decoded, as a route is written (`location.pathname` of `/über` is
 * `/%C3%BCber`), and without the slash a host may add to a folder's. A path that does not decode is compared as
 * it is.
 */
export const comparablePath = (path: string): string => {
  let decoded = path;
  try {
    decoded = decodeURI(path);
  } catch {
    /* a `%` that starts no escape: the browser keeps it as it is too */
  }
  return decoded.replace(/\/+$/, '') || '/';
};

/**
 * Whether a page is written with what the app showed on it, and what the build's log says about it. A page stays
 * as the build wrote it when the app left it for another path, or showed its notFound or error page there (a
 * guard that said no shows the notFound page at the route's own path). A page on which the router had mounted
 * no page yet (a guard or a lazy page still waiting) is written with what the app showed around it, if it
 * showed anything.
 */
export const verdict = (snapshot: Snapshot, path: string): { write: boolean; note?: string } => {
  if (comparablePath(snapshot.path) !== comparablePath(path)) {
    return {
      write: false,
      note: `${path}: left as it was, as the app went to ${snapshot.path} when the build opened it`,
    };
  }
  if (snapshot.route === 'notFound' || snapshot.route === 'error') {
    return { write: false, note: `${path}: left as it was, as the app showed its ${snapshot.route} page there` };
  }
  if (snapshot.route === '') {
    const waiting = 'no page was mounted on the route when the build read it (a guard or a lazy page still waiting)';
    return snapshot.shown
      ? { write: true, note: `${path}: written with what the app showed around the route, as ${waiting}` }
      : { write: false, note: `${path}: left as it was, as ${waiting}, and the app showed nothing` };
  }
  return { write: true };
};

/**
 * The attributes of a start tag, by their names in lower case, the first of a name as a browser reads it: one
 * without a value has `""`. A value is read whole, so that a name inside another attribute's value is none.
 */
const attributesOf = (tag: string): Map<string, string> => {
  const found = new Map<string, string>();
  const start = /^<[^\s/>]+/.exec(tag)?.[0].length ?? 0;
  for (const [, name, double, single, bare] of tag
    .slice(start)
    .matchAll(/\s*([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    const key = name!.toLowerCase();
    if (!found.has(key)) found.set(key, double ?? single ?? bare ?? '');
  }
  return found;
};

const attribute = (tag: string, name: string): string | undefined => attributesOf(tag).get(name);

/**
 * What a `<link>` to a stylesheet may carry and still become a `<style>` with its text: nothing that a script
 * finds it by (`id`, `class`) or switches it with (`title`, `disabled`), no handler, and no `media` that the
 * first paint does not wait for (`print`) or that the page's size changes. Such a link stays as it is.
 */
const INLINED_LINK_ATTRIBUTES = new Set([
  'rel',
  'href',
  'type',
  'media',
  'crossorigin',
  'integrity',
  'referrerpolicy',
  'fetchpriority',
  'blocking',
]);

const inlinable = (attributes: Map<string, string>): boolean => {
  const rel = (attributes.get('rel') ?? '').toLowerCase().split(/\s+/);
  const media = attributes.get('media')?.trim().toLowerCase();
  const type = attributes.get('type')?.trim().toLowerCase();
  return (
    rel.includes('stylesheet') &&
    // An alternate stylesheet is not applied until the user picks it
    !rel.includes('alternate') &&
    (media === undefined || media === '' || media === 'all' || media === 'screen') &&
    (type === undefined || type === '' || type === 'text/css') &&
    [...attributes.keys()].every((name) => INLINED_LINK_ATTRIBUTES.has(name))
  );
};

const escapeAttribute = (value: string): string => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** CSS as the text of a `<style>`: a `</style` in it (in a string, a comment) would end the element */
const styleText = (css: string): string => css.replace(/<\/(style)/gi, '<\\/$1');

/** Whether an address is one of this site's own paths: not another site's, not data, not a fragment */
const isLocal = (address: string): boolean => !/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(address);

/**
 * CSS with the addresses an `image-set()` (or `-webkit-image-set()`) gives as strings made absolute:
 * `image-set("a.png" 1x, "b.png" 2x)`. A string inside a function of the set (`type("image/avif")`) is no
 * address, and a `url()` in it is rebased with the others.
 */
const rebaseImageSets = (css: string, absolute: (address: string) => string): string => {
  let result = '';
  let done = 0;
  const sets = /(?:-webkit-)?image-set\(/gi;
  for (let set = sets.exec(css); set; set = sets.exec(css)) {
    let depth = 0;
    let at = set.index + set[0].length;
    result += css.slice(done, at);
    for (; at < css.length && !(css[at] === ')' && depth === 0); at++) {
      const char = css[at]!;
      if (char === '"' || char === "'") {
        let end = at + 1;
        while (end < css.length && css[end] !== char) end += css[end] === '\\' ? 2 : 1;
        const text = css.slice(at + 1, end);
        result += depth === 0 ? char + absolute(text) + char : css.slice(at, end + 1);
        at = end;
        continue;
      }
      if (char === '(') depth++;
      if (char === ')') depth--;
      result += char;
    }
    done = at;
    sets.lastIndex = at;
  }
  return result + css.slice(done);
};

/**
 * A stylesheet's text with each relative address made absolute, as the text moves from the stylesheet's own
 * address into pages at others.
 */
export const rebaseCss = (css: string, sheetPath: string): string => {
  const folder = posix.dirname(sheetPath);
  const absolute = (address: string): string =>
    isLocal(address) && !address.startsWith('/') ? posix.join(folder, address) : address;
  return rebaseImageSets(css, absolute)
    .replace(
      /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]+))\s*\)/gi,
      (_all, double?: string, single?: string, bare?: string) => {
        const address = double ?? single ?? bare ?? '';
        return `url("${absolute(address)}")`;
      },
    )
    .replace(/@import\s+(?:"([^"]*)"|'([^']*)')/gi, (_all, double?: string, single?: string) => {
      return `@import "${absolute(double ?? single ?? '')}"`;
    });
};

/**
 * The page with each of the site's own stylesheets in it: a `<link rel="stylesheet">` to a file of the build
 * becomes a `<style>` with the file's text. `read` gives a path's file, or undefined for what is no file of the
 * build; such a link, one to another site, one that carries more than its address (see inlinable), and one to a
 * stylesheet over the limit, stay as they are.
 */
export const inlineStylesheets = (
  html: string,
  pagePath: string,
  read: (path: string) => string | undefined,
): { html: string; kept: string[] } => {
  const kept: string[] = [];
  const result = html.replace(/<link\b[^>]*>/gi, (tag) => {
    const attributes = attributesOf(tag);
    const href = attributes.get('href');
    if (!href || !isLocal(href) || !inlinable(attributes)) return tag;
    // A relative address is read as the browser read it when the build opened the page, at the route's path
    const path = (href.startsWith('/') ? href : posix.join(posix.dirname(pagePath), href)).replace(/[?#].*$/, '');
    const css = read(path);
    if (css === undefined) return tag;
    if (Buffer.byteLength(css) > INLINE_STYLESHEET_LIMIT) {
      kept.push(path);
      return tag;
    }
    const media = attributes.get('media');
    return `<style${media ? ` media="${escapeAttribute(media)}"` : ''}>${styleText(rebaseCss(css, path))}</style>`;
  });
  return { html: result, kept };
};

/**
 * The script of a prerendered page, which runs before the page's content is parsed. A page that a host serves
 * for another path than its own (a fallback for the paths it has no file for) holds another page's content: it
 * stays hidden until the app has put the right page there, as a page without content would be empty until then.
 * And a form does not post itself to the server while the app, whose handler would have taken the submit, is
 * still on its way: the style element marks that time, and the app removes it.
 *
 * The path stands in an attribute, so the script is the same on every page and in every build, and a
 * Content-Security-Policy allows it by one hash (docs/cli.md).
 */
export const PAGE_SCRIPT =
  `(function(d){var l=location.pathname;try{l=decodeURI(l)}catch(e){}` +
  `if((l.replace(/\\/+$/,"")||"/")!==decodeURI(d.currentScript.getAttribute("data-path")))` +
  `d.documentElement.style.visibility="hidden";` +
  `addEventListener("submit",function(e){d.querySelector("style[data-thane-prerender]")&&e.preventDefault()},!0)})` +
  `(document)`;

/** The page's script, with the path the page was written for, encoded: a page read in another encoding has it right */
export const pageScript = (path: string): string =>
  `<script data-path="${escapeAttribute(encodeURI(comparablePath(path)))}">${PAGE_SCRIPT}</script>`;

/** The scripts of a page's own `<body>` that the app's content no longer holds, which the page still needs */
const lostScripts = (ownBody: string, content: string): string => {
  let lost = '';
  for (const [script] of ownBody.matchAll(/<script\b[^>]*>[\s\S]*?<\/script>/gi)) {
    const src = attribute(script.slice(0, script.indexOf('>') + 1), 'src');
    const text = script.slice(script.indexOf('>') + 1, script.lastIndexOf('</'));
    const held = src ? content.includes(`src="${escapeAttribute(src)}"`) : content.includes(text);
    if (!held) lost += script;
  }
  return lost;
};

/**
 * The prerendered page: `html` (the build's page for the route) with the snapshot as its body, the site's
 * stylesheets and the app's adopted styles in its head, and the page's script. Undefined for a page without a
 * `<body>` and a `</head>` to write them into.
 */
export const prerenderedPage = (
  html: string,
  snapshot: Snapshot,
  pagePath: string,
  read: (path: string) => string | undefined,
): { html: string; kept: string[] } | undefined => {
  const open = /<body\b[^>]*>/i.exec(html);
  const close = html.toLowerCase().lastIndexOf('</body>');
  const head = html.toLowerCase().indexOf('</head>');
  if (!open || close < open.index || head < 0 || head > open.index) return undefined;

  const ownBody = html.slice(open.index + open[0].length, close);
  const attributes = snapshot.attributes.map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`).join('');
  const body = `<body${attributes}>${snapshot.body}${lostScripts(ownBody, snapshot.body)}`;

  const inlined = inlineStylesheets(html.slice(0, head), pagePath, read);
  const styles = `<style data-thane-prerender>${styleText(snapshot.css)}</style>`;
  return {
    html: inlined.html + styles + pageScript(pagePath) + html.slice(head, open.index) + body + html.slice(close),
    kept: inlined.kept,
  };
};
