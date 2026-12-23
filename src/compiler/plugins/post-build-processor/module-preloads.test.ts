/**
 * The scripts a page names for the browser to fetch at once: what the entry imports, and what the route's
 * component is loaded from with what that file imports, read from the bundler's metafile. The build that writes them
 * into the pages is in route-pages.test.ts.
 */
import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import type { Metafile } from '../../bundler.js';
import { outputOf, preloadsOf, staticImports, withModulePreloads } from './module-preloads.js';

type Imported = Metafile['outputs'][string]['imports'][number];

const imports = (...paths: string[]): Imported[] => paths.map((path) => ({ path, kind: 'import-statement' }));
const loads = (path: string): Imported => ({ path, kind: 'dynamic-import' });
const output = (imported: Imported[], entryPoint?: string): Metafile['outputs'][string] => ({
  bytes: 1,
  inputs: {},
  exports: [],
  imports: imported,
  ...(entryPoint !== undefined && { entryPoint }),
});

// main imports two chunks and loads the two pages; home imports a chunk main has and one of its own, which
// imports main's first chunk back
const OUTPUTS: Metafile['outputs'] = {
  'dist/main.js': output(
    [...imports('dist/chunk-router.js', 'dist/chunk-signal.js'), loads('dist/home.js'), loads('dist/about.js')],
    'src/main.ts',
  ),
  'dist/chunk-router.js': output(imports('dist/chunk-signal.js')),
  'dist/chunk-signal.js': output([]),
  'dist/home.js': output(imports('dist/chunk-signal.js', 'dist/chunk-list.js'), 'src/pages/home.ts'),
  'dist/chunk-list.js': output([...imports('dist/chunk-router.js', 'dist/home.js'), loads('dist/chunk-late.js')]),
  'dist/chunk-late.js': output([]),
  'dist/about.js': output(
    [...imports('dist/styles.css'), { path: 'https://cdn.example/x.js', kind: 'import-statement', external: true }],
    'src/pages/about.ts',
  ),
  'dist/styles.css': output([]),
};

describe('the files a page preloads', () => {
  test('what a file imports with a statement is followed through, each file once, and what it loads is not', () => {
    expect(staticImports(OUTPUTS, ['dist/main.js'])).toEqual(['dist/chunk-router.js', 'dist/chunk-signal.js']);
    // A circle of imports ends, the start is not listed, and a file that is loaded on demand stays out
    expect(staticImports(OUTPUTS, ['dist/home.js'])).toEqual([
      'dist/chunk-signal.js',
      'dist/chunk-list.js',
      'dist/chunk-router.js',
    ]);
    // A stylesheet and a file of another site are not scripts of the build
    expect(staticImports(OUTPUTS, ['dist/about.js'])).toEqual([]);
    expect(staticImports(OUTPUTS, ['dist/missing.js'])).toEqual([]);
  });

  test('the output of a source file is the one the bundler made its entry', () => {
    expect(outputOf(OUTPUTS, resolve('src/pages/home.ts'))).toBe('dist/home.js');
    expect(outputOf(OUTPUTS, 'src/pages/about.ts')).toBe('dist/about.js');
    expect(outputOf(OUTPUTS, 'src/pages/team.ts')).toBeUndefined();
  });

  test("a page lists the entry's imports, then its route's file with what that imports and the entry does not", () => {
    expect(preloadsOf(OUTPUTS, ['dist/main.js'], 'src/pages/home.ts')).toEqual([
      'dist/chunk-router.js',
      'dist/chunk-signal.js',
      'dist/home.js',
      'dist/chunk-list.js',
    ]);
    expect(preloadsOf(OUTPUTS, ['dist/main.js'], 'src/pages/about.ts')).toEqual([
      'dist/chunk-router.js',
      'dist/chunk-signal.js',
      'dist/about.js',
    ]);
    // A route whose component is in the entry, or whose file the build did not split off
    expect(preloadsOf(OUTPUTS, ['dist/main.js'], null)).toEqual(['dist/chunk-router.js', 'dist/chunk-signal.js']);
    expect(preloadsOf(OUTPUTS, ['dist/main.js'], 'src/pages/team.ts')).toEqual([
      'dist/chunk-router.js',
      'dist/chunk-signal.js',
    ]);
    expect(preloadsOf(OUTPUTS, ['dist/main.js'], 'src/main.ts')).toEqual([
      'dist/chunk-router.js',
      'dist/chunk-signal.js',
    ]);
    // A build of one file has nothing to list
    expect(preloadsOf({ 'dist/main.js': output([], 'src/main.ts') }, ['dist/main.js'], null)).toEqual([]);
  });
});

describe('the links in a page', () => {
  const PAGE = '<html><head><title>t</title><script type="module" src="/main.js"></script></head><body></body></html>';

  test('one link for each file, before the module script of the head', () => {
    expect(withModulePreloads(PAGE, ['/chunk-a.js', '/home.js'])).toBe(
      '<html><head><title>t</title><link rel="modulepreload" href="/chunk-a.js"><link rel="modulepreload" href="/home.js">' +
        '<script type="module" src="/main.js"></script></head><body></body></html>',
    );
  });

  test('an address is written as the text of an attribute', () => {
    expect(withModulePreloads('<head></head>', ['/a&b/c"d.js'])).toBe(
      '<head><link rel="modulepreload" href="/a&amp;b/c&quot;d.js"></head>',
    );
  });

  test('at the end of a head without a module script, and a page with no file to name is as it was', () => {
    expect(
      withModulePreloads('<head><title>t</title></head><body><script type="module"></script></body>', ['/a.js']),
    ).toBe(
      '<head><title>t</title><link rel="modulepreload" href="/a.js"></head><body><script type="module"></script></body>',
    );
    expect(withModulePreloads(PAGE, [])).toBe(PAGE);
    expect(withModulePreloads('<p>no head</p>', ['/a.js'])).toBe('<p>no head</p>');
  });
});
