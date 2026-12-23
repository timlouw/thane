/**
 * The page `thane build --prerender` writes from the build's page and what the browser read (page.ts). The
 * browser's side of it, and the app's, are in e2e/tests/prerender.spec.ts.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  comparablePath,
  inlineStylesheets,
  INLINE_STYLESHEET_LIMIT,
  PAGE_SCRIPT,
  pageScript,
  prerenderedPage,
  rebaseCss,
  verdict,
  type Snapshot,
} from './page.js';

const PAGE =
  '<!doctype html><html lang="en"><head><meta charset="UTF-8" /><title>About</title>' +
  '<link rel="stylesheet" href="/assets/site.css" /><script type="module" src="/main-ABC.js"></script></head>' +
  '<body class="own"><p>Before</p></body></html>';

const snapshot = (over: Partial<Snapshot> = {}): Snapshot => ({
  path: '/about',
  body: '<p>Before</p><!--thane-prerender--><h1>About</h1>',
  attributes: [['class', 'own shell']],
  css: '.shell h1{color:red}',
  route: '/about',
  shown: true,
  ...over,
});

const files: Record<string, string> = { '/assets/site.css': 'body{margin:0}' };
const read = (path: string): string | undefined => files[path];

describe('a stylesheet whose text moves into a page', () => {
  test('a relative address is one from the stylesheet’s folder', () => {
    const css = 'a{background:url(dot.svg)}b{background:url("../img/b.png")}c{background:url(\'fonts/c.woff2\')}';
    expect(rebaseCss(css, '/assets/css/site.css')).toBe(
      'a{background:url("/assets/css/dot.svg")}b{background:url("/assets/img/b.png")}c{background:url("/assets/css/fonts/c.woff2")}',
    );
  });

  test('an address that is absolute, another site’s, data or a fragment stays', () => {
    for (const address of [
      '/x.png',
      'https://cdn.test/x.png',
      '//cdn.test/x.png',
      'data:image/png;base64,AAAA',
      '#mask',
    ]) {
      expect(rebaseCss(`a{background:url(${address})}`, '/assets/site.css')).toBe(`a{background:url("${address}")}`);
    }
  });

  test('an @import by a string is rebased as a url() is', () => {
    expect(rebaseCss('@import "theme.css";@import url(print.css);', '/assets/site.css')).toBe(
      '@import "/assets/theme.css";@import url("/assets/print.css");',
    );
  });
});

describe('the addresses of an image-set() in a stylesheet whose text moves into a page', () => {
  test('its strings are rebased as url() is, and a string of a function in it is no address', () => {
    const css =
      'a{background:image-set("a.png" 1x,\'../b.png\' 2x,url(c.png) 3x,"d.avif" type("image/avif"))}' +
      'b{background:-webkit-image-set("/e.png" 1x,"https://cdn.test/f.png" 2x,"data:image/png;base64,AA" 3x)}';
    expect(rebaseCss(css, '/assets/css/site.css')).toBe(
      'a{background:image-set("/assets/css/a.png" 1x,\'/assets/b.png\' 2x,url("/assets/css/c.png") 3x,' +
        '"/assets/css/d.avif" type("image/avif"))}' +
        'b{background:-webkit-image-set("/e.png" 1x,"https://cdn.test/f.png" 2x,"data:image/png;base64,AA" 3x)}',
    );
  });

  test('a string with an escaped quote is read whole', () => {
    expect(rebaseCss('a{background:image-set("a\\"b.png" 1x)}', '/x/site.css')).toBe(
      'a{background:image-set("/x/a\\"b.png" 1x)}',
    );
  });
});

describe('the site’s own stylesheets go into the page', () => {
  test('a link to a file of the build becomes a style element with the file’s text', () => {
    const { html, kept } = inlineStylesheets(PAGE, '/about', read);
    expect(html).toContain('<title>About</title><style>body{margin:0}</style><script');
    expect(html).not.toContain('rel="stylesheet"');
    expect(kept).toEqual([]);
  });

  test('its media goes with it, and a relative address is read from the route’s path', () => {
    const page = '<head><link media="screen" href="site.css" rel="stylesheet"></head>';
    const { html } = inlineStylesheets(page, '/docs/intro', (path) =>
      path === '/docs/site.css' ? 'p{margin:0}' : undefined,
    );
    expect(html).toBe('<head><style media="screen">p{margin:0}</style></head>');
  });

  test('a link that carries more than its address stays a link: a script or the browser may need it', () => {
    for (const link of [
      // What a script finds it by: a theme switcher sets the href of #theme
      '<link rel="stylesheet" id="theme" href="/assets/site.css">',
      '<link rel="stylesheet" class="theme" href="/assets/site.css">',
      // An alternate stylesheet, and one that is switched off
      '<link rel="stylesheet" title="Light" href="/assets/site.css">',
      '<link rel="alternate stylesheet" href="/assets/site.css">',
      '<link rel="stylesheet" disabled href="/assets/site.css">',
      // A media the first paint does not wait for, or that the window's size changes
      '<link rel="stylesheet" media="print" href="/assets/site.css">',
      '<link rel="stylesheet" media="(min-width: 600px)" href="/assets/site.css">',
      '<link rel="stylesheet" media="print" onload="this.media=\'all\'" href="/assets/site.css">',
      // A type the browser does not apply
      '<link rel="stylesheet" type="text/less" href="/assets/site.css">',
    ]) {
      expect(inlineStylesheets(link, '/', read).html).toBe(link);
    }
  });

  test('what a link may carry and still go in: all or screen media, and what only fetching it uses', () => {
    for (const link of [
      '<link rel="stylesheet" media="all" href="/assets/site.css">',
      '<link rel="stylesheet" type="text/css" href="/assets/site.css" />',
      '<link rel="stylesheet" crossorigin integrity="sha384-x" fetchpriority="high" href="/assets/site.css">',
      // A name in another attribute's value is no attribute
      '<link rel="stylesheet" integrity="a id=x title=y" href="/assets/site.css">',
    ]) {
      expect(inlineStylesheets(link, '/', read).html).toMatch(/^<style( media="all")?>body\{margin:0\}<\/style>$/);
    }
  });

  test('a stylesheet of another site, one that is no file, and a link that is no stylesheet stay links', () => {
    for (const link of [
      '<link rel="stylesheet" href="https://fonts.test/css?family=Inter">',
      '<link rel="stylesheet" href="//cdn.test/a.css">',
      '<link rel="stylesheet" href="/assets/missing.css">',
      '<link rel="icon" href="/assets/site.css">',
      '<link rel="preload" as="style" href="/assets/site.css">',
    ]) {
      expect(inlineStylesheets(link, '/', read).html).toBe(link);
    }
  });

  test('a query on the address is not part of the file’s name', () => {
    expect(inlineStylesheets('<link rel="stylesheet" href="/assets/site.css?v=3">', '/', read).html).toBe(
      '<style>body{margin:0}</style>',
    );
  });

  test('a stylesheet over the limit stays a file, and is named', () => {
    const large = { '/assets/large.css': `a{color:red}${' '.repeat(INLINE_STYLESHEET_LIMIT)}` };
    const link = '<link rel="stylesheet" href="/assets/large.css">';
    expect(inlineStylesheets(link, '/', (path) => large[path as keyof typeof large])).toEqual({
      html: link,
      kept: ['/assets/large.css'],
    });
  });

  test('a </style in the text does not end the element', () => {
    const css = 'a::after{content:"</style><script>x</script>"}';
    const { html } = inlineStylesheets('<link rel="stylesheet" href="/a.css">', '/', () => css);
    expect(html).toBe('<style>a::after{content:"<\\/style><script>x</script>"}</style>');
  });
});

describe('the prerendered page', () => {
  test('is the build’s page with the content as its body, and the styles and the script in its head', () => {
    const page = prerenderedPage(PAGE, snapshot(), '/about', read)!;
    expect(page.html).toBe(
      '<!doctype html><html lang="en"><head><meta charset="UTF-8" /><title>About</title>' +
        '<style>body{margin:0}</style><script type="module" src="/main-ABC.js"></script>' +
        '<style data-thane-prerender>.shell h1{color:red}</style>' +
        pageScript('/about') +
        '</head><body class="own shell"><p>Before</p><!--thane-prerender--><h1>About</h1></body></html>',
    );
  });

  test('a body attribute is written as markup', () => {
    const page = prerenderedPage(PAGE, snapshot({ attributes: [['data-note', 'a "b" & c']] }), '/about', read)!;
    expect(page.html).toContain('<body data-note="a &quot;b&quot; &amp; c">');
  });

  test('an app without styles still carries the element that marks the page as not taken over yet', () => {
    expect(prerenderedPage(PAGE, snapshot({ css: '' }), '/about', read)!.html).toContain(
      '<style data-thane-prerender></style>',
    );
  });

  test('a script of the page’s own body that the content no longer holds is kept', () => {
    // Routes mounted into the body replace all it held, and the scripts with it
    const own = PAGE.replace(
      '<p>Before</p>',
      '<script type="module" src="/main-ABC.js"></script><script>window.a = 1;</script><script src="/kept.js"></script>',
    );
    const body = '<h1>About</h1><script src="/kept.js"></script>';
    expect(prerenderedPage(own, snapshot({ body }), '/about', read)!.html).toContain(
      `<body class="own shell">${body}<script type="module" src="/main-ABC.js"></script><script>window.a = 1;</script></body>`,
    );
  });

  test('a page without a head and a body to write into is left', () => {
    expect(prerenderedPage('<p>No document</p>', snapshot(), '/about', read)).toBeUndefined();
    expect(prerenderedPage('<html><body><p>No head</p></body></html>', snapshot(), '/about', read)).toBeUndefined();
  });
});

describe('whether a page is written with what the app showed', () => {
  test('the route’s own page, or an app without a router: written, and nothing to say', () => {
    expect(verdict(snapshot(), '/about')).toEqual({ write: true });
    expect(verdict(snapshot({ route: null }), '/about')).toEqual({ write: true });
    expect(verdict(snapshot({ path: '/about/', route: '/about' }), '/about')).toEqual({ write: true });
  });

  test('a page the app left for another path stays', () => {
    expect(verdict(snapshot({ path: '/login', route: '/login' }), '/about')).toEqual({
      write: false,
      note: '/about: left as it was, as the app went to /login when the build opened it',
    });
  });

  test('the notFound or the error page at the route’s own path stays (a guard that said no)', () => {
    expect(verdict(snapshot({ route: 'notFound' }), '/about')).toEqual({
      write: false,
      note: '/about: left as it was, as the app showed its notFound page there',
    });
    expect(verdict(snapshot({ route: 'error' }), '/about')).toEqual({
      write: false,
      note: '/about: left as it was, as the app showed its error page there',
    });
  });

  test('no page mounted yet: written with the shell the app showed, and left when it showed nothing', () => {
    expect(verdict(snapshot({ route: '' }), '/about')).toEqual({
      write: true,
      note:
        '/about: written with what the app showed around the route, as no page was mounted on the route when ' +
        'the build read it (a guard or a lazy page still waiting)',
    });
    expect(verdict(snapshot({ route: '', shown: false }), '/about')).toEqual({
      write: false,
      note:
        '/about: left as it was, as no page was mounted on the route when the build read it (a guard or a lazy ' +
        'page still waiting), and the app showed nothing',
    });
  });
});

describe('the script of a prerendered page', () => {
  /** Runs the script as a page at `pathname` would, and gives what it did */
  const run = (script: string, pathname: string) => {
    const style: { visibility?: string } = {};
    const listeners: Array<{ type: string; listener: (event: { preventDefault(): void }) => void; capture: unknown }> =
      [];
    let marked = true;
    const path = /data-path="([^"]*)"/.exec(script)![1]!.replaceAll('&amp;', '&');
    const document = {
      documentElement: { style },
      querySelector: () => (marked ? {} : null),
      currentScript: { getAttribute: (name: string) => (name === 'data-path' ? path : null) },
    };
    const addEventListener = (type: string, listener: (typeof listeners)[number]['listener'], capture: unknown) =>
      listeners.push({ type, listener, capture });
    const code = script.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, '');
    new Function('document', 'location', 'addEventListener', code)(document, { pathname }, addEventListener);
    const submit = (): boolean => {
      let prevented = false;
      for (const { listener } of listeners) listener({ preventDefault: () => (prevented = true) });
      return prevented;
    };
    return { style, listeners, submit, takeOver: () => (marked = false) };
  };

  test('shows the page at its own path, with or without a slash at its end', () => {
    for (const pathname of ['/about', '/about/', '/about//']) {
      expect(run(pageScript('/about'), pathname).style.visibility).toBeUndefined();
    }
    expect(run(pageScript('/'), '/').style.visibility).toBeUndefined();
    expect(run(pageScript('/docs/'), '/docs').style.visibility).toBeUndefined();
  });

  test('hides the page at another path, where a host served it as its fallback', () => {
    expect(run(pageScript('/'), '/users/7').style.visibility).toBe('hidden');
    expect(run(pageScript('/about'), '/about/team').style.visibility).toBe('hidden');
    expect(run(pageScript('/about'), '/').style.visibility).toBe('hidden');
  });

  test('is the same script on every page: a Content-Security-Policy allows it by one hash', () => {
    const code = (path: string) => pageScript(path).replace(/^<script data-path="[^"]*">/, '<script>');
    expect(code('/about')).toBe(`<script>${PAGE_SCRIPT}</script>`);
    expect(code('/"><b>/&/über')).toBe(`<script>${PAGE_SCRIPT}</script>`);
    // The hash in docs/cli.md is this script's
    const hash = new Bun.CryptoHasher('sha256').update(PAGE_SCRIPT).digest('base64');
    expect(readFileSync('docs/cli.md', 'utf8')).toContain(`'sha256-${hash}'`);
  });

  test('stops a form from posting itself until the app has taken the page over', () => {
    const page = run(pageScript('/'), '/');
    expect(page.listeners.map(({ type, capture }) => [type, capture])).toEqual([['submit', true]]);
    expect(page.submit()).toBe(true);
    page.takeOver();
    expect(page.submit()).toBe(false);
  });

  test('compares the path decoded, as the route is written', () => {
    expect(run(pageScript('/über'), '/%C3%BCber').style.visibility).toBeUndefined();
    expect(run(pageScript('/a b'), '/a%20b/').style.visibility).toBeUndefined();
    expect(run(pageScript('/über'), '/uber').style.visibility).toBe('hidden');
    // A path that does not decode is compared as it is
    expect(run(pageScript('/100%'), '/100%').style.visibility).toBeUndefined();
    expect(pageScript('/über')).toContain('data-path="/%C3%BCber"');
  });

  test('a path cannot end the script element', () => {
    expect(pageScript('/a</script><b')).not.toContain('</script><b');
  });

  test('comparablePath is a path as the script compares it', () => {
    expect(['/', '', '/about', '/about/', '/docs//'].map(comparablePath)).toEqual([
      '/',
      '/',
      '/about',
      '/about',
      '/docs',
    ]);
    expect(['/%C3%BCber', '/%C3%BCber/', '/über', '/a%2Fb', '/100%', '/%E0%A4%A'].map(comparablePath)).toEqual([
      '/über',
      '/über',
      '/über',
      '/a%2Fb',
      '/100%',
      '/%E0%A4%A',
    ]);
  });
});
