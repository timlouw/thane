import { describe, test, expect, spyOn } from 'bun:test';
import { createBuildConfig, resolveCLIOptions, printHelp, printVersion, PRERENDER_NEEDS_PROD } from './cli-common.js';
import type { CLIOptions } from './types.js';

// ─────────────────────────────────────────────────────────────
//  resolveCLIOptions
// ─────────────────────────────────────────────────────────────

describe('resolveCLIOptions', () => {
  test('returns defaults when no args are given', () => {
    const opts = resolveCLIOptions([]);
    expect(opts.command).toBe('build');
    expect(opts.prod).toBe(false);
    expect(opts.gzip).toBe(false);
    expect(opts).not.toHaveProperty('app');
    expect(opts.serve).toBe(false);
    expect(opts.logLevel).toBe('normal');
  });

  test('parses build command', () => {
    const opts = resolveCLIOptions(['build']);
    expect(opts.command).toBe('build');
    expect(opts.serve).toBe(false);
  });

  test('parses dev command and enables serve', () => {
    const opts = resolveCLIOptions(['dev']);
    expect(opts.command).toBe('dev');
    expect(opts.serve).toBe(true);
    expect(opts.prod).toBe(false);
  });

  test('parses serve command and enables serve', () => {
    const opts = resolveCLIOptions(['serve']);
    expect(opts.command).toBe('serve');
    expect(opts.serve).toBe(true);
  });

  test('parses --prod / -p flag', () => {
    expect(resolveCLIOptions(['--prod']).prod).toBe(true);
    expect(resolveCLIOptions(['-p']).prod).toBe(true);
  });

  test('parses --gzip flag', () => {
    expect(resolveCLIOptions(['--gzip']).gzip).toBe(true);
  });

  test('parses --prerender flag', () => {
    expect(resolveCLIOptions(['--prerender']).prerender).toBe(true);
    expect(resolveCLIOptions([]).prerender).toBeUndefined();
  });

  test('--app is an unknown flag and its value a stray positional, and is warned about', () => {
    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
    const opts = resolveCLIOptions(['--app', 'my-app']);
    expect(warnSpy.mock.calls).toEqual([
      ["Warning: Unknown flag '--app'. Run 'thane --help' to see available options."],
      ["Warning: Unknown command 'my-app'. Run 'thane --help' to see available commands."],
    ]);
    warnSpy.mockRestore();
    expect(opts).toEqual(resolveCLIOptions([]));
  });

  test('parses --entry flag with value', () => {
    expect(resolveCLIOptions(['--entry', './src/index.ts']).entry).toBe('./src/index.ts');
  });

  test('parses --out flag with value', () => {
    expect(resolveCLIOptions(['--out', './build']).outDir).toBe('./build');
  });

  test('parses --assets flag with value', () => {
    expect(resolveCLIOptions(['--assets', './public']).assetsDir).toBe('./public');
  });

  test('parses --public flag with value', () => {
    expect(resolveCLIOptions(['--public', './static']).publicDir).toBe('./static');
  });

  test('parses --html flag with value', () => {
    expect(resolveCLIOptions(['--html', './src/index.html']).html).toBe('./src/index.html');
  });

  test('parses --verbose / -V flag', () => {
    expect(resolveCLIOptions(['--verbose']).logLevel).toBe('verbose');
    expect(resolveCLIOptions(['-V']).logLevel).toBe('verbose');
  });

  test('parses --quiet / -q flag', () => {
    expect(resolveCLIOptions(['--quiet']).logLevel).toBe('silent');
    expect(resolveCLIOptions(['-q']).logLevel).toBe('silent');
  });

  test('combines command with flags', () => {
    const opts = resolveCLIOptions(['build', '--prod', '--gzip', '--entry', './app.ts']);
    expect(opts.command).toBe('build');
    expect(opts.prod).toBe(true);
    expect(opts.gzip).toBe(true);
    expect(opts.entry).toBe('./app.ts');
  });

  test('dev --prod names the command that serves a production build', () => {
    for (const args of [
      ['dev', '--prod'],
      ['--prod', 'dev'],
      ['dev', '-p'],
    ]) {
      expect(() => resolveCLIOptions(args)).toThrow('write: thane serve --prod');
    }
    expect(resolveCLIOptions(['dev', '--prod', '--help']).exitRequested).toBe('help');
  });

  test('warns on unknown flags', () => {
    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
    resolveCLIOptions(['--unknown-flag']);
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  test('ignores positional args that are not commands', () => {
    const opts = resolveCLIOptions(['some-random-arg']);
    // Should still default to build
    expect(opts.command).toBe('build');
  });

  test('parses --port flag with value', () => {
    expect(resolveCLIOptions(['--port', '3000']).port).toBe(3000);
  });

  test('parses --open flag', () => {
    expect(resolveCLIOptions(['--open']).open).toBe(true);
  });

  test('parses --no-open flag', () => {
    expect(resolveCLIOptions(['--no-open']).open).toBe(false);
  });

  test('parses --host flag with value', () => {
    expect(resolveCLIOptions(['--host', '0.0.0.0']).host).toBe('0.0.0.0');
  });

  test('parses --base flag with value', () => {
    expect(resolveCLIOptions(['--base', '/app/']).base).toBe('/app/');
  });

  test('--target is refused: a build that went on without it would be one for other browsers', () => {
    expect(() => resolveCLIOptions(['--target', 'es2020,chrome100'])).toThrow(
      '--target: There is no target option any more: the build keeps the JavaScript an app is written in',
    );
  });

  test('parses --hash-file-names and --no-hash-file-names flags', () => {
    expect(resolveCLIOptions(['--hash-file-names']).hashFileNames).toBe(true);
    expect(resolveCLIOptions(['--no-hash-file-names']).hashFileNames).toBe(false);
  });

  test('parses --env-prefix flag with value', () => {
    expect(resolveCLIOptions(['--env-prefix', 'MY_APP_']).envPrefix).toBe('MY_APP_');
  });

  test('parses --empty-out-dir and --no-empty-out-dir flags', () => {
    expect(resolveCLIOptions(['--empty-out-dir']).emptyOutDir).toBe(true);
    expect(resolveCLIOptions(['--no-empty-out-dir']).emptyOutDir).toBe(false);
  });

  test('parses --splitting and --no-splitting flags', () => {
    expect(resolveCLIOptions(['--splitting']).splitting).toBe(true);
    expect(resolveCLIOptions(['--no-splitting']).splitting).toBe(false);
  });

  test('parses --legal-comments flag with value', () => {
    expect(resolveCLIOptions(['--legal-comments', 'eof']).legalComments).toBe('eof');
  });

  test('parses --analyze and --no-analyze flags', () => {
    expect(resolveCLIOptions(['--analyze']).analyze).toBe(true);
    expect(resolveCLIOptions(['--no-analyze']).analyze).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────
//  createBuildConfig
// ─────────────────────────────────────────────────────────────

describe('createBuildConfig', () => {
  const baseOptions: CLIOptions = {
    command: 'build',
    prod: false,
    gzip: false,
    serve: false,
    logLevel: 'normal',
  };

  test('returns correct defaults when no overrides given', () => {
    const config = createBuildConfig(baseOptions);
    expect(config.entryPoints).toEqual(['./src/main.ts']);
    expect(config.outDir).toBe('./dist');
    expect(config.isProd).toBe(false);
    expect(config.serve).toBe(false);
    expect(config.useGzip).toBe(false);
    expect(config.inputHTMLFilePath).toBe('./index.html');
    expect(config.outputHTMLFilePath).toBe('./dist/index.html');
    expect(config.dropConsole).toBe(false);
    expect(config.dropDebugger).toBe(false);
    expect(config.sourcemap).toBe(true);
    expect(config.strictTypeCheck).toBe(true);
    expect(config.port).toBe(4200);
    expect(config.open).toBe(false);
    expect(config.host).toBe('localhost');
    expect(config.base).toBe('/');
    expect(config.hashFileNames).toBe(true);
    expect(config.define).toEqual({ 'import.meta.env': '{}' });
    expect(config.emptyOutDir).toBe(true);
    expect(config.splitting).toBe(true);
    expect(config.legalComments).toBe('none');
    expect(config.analyze).toBe(false);
  });

  test('uses custom entry point', () => {
    const config = createBuildConfig({ ...baseOptions, entry: './src/app.ts' });
    expect(config.entryPoints).toEqual(['./src/app.ts']);
  });

  test('uses custom output directory', () => {
    const config = createBuildConfig({ ...baseOptions, outDir: './build' });
    expect(config.outDir).toBe('./build');
    expect(config.outputHTMLFilePath).toBe('./build/index.html');
  });

  test('uses custom assets directory', () => {
    const config = createBuildConfig({ ...baseOptions, assetsDir: './public' });
    expect(config.assetsInputDir).toBe('./public');
  });

  test('the public folder is ./public, unless that is the assets folder; a given one is used as it is', () => {
    expect(createBuildConfig(baseOptions).publicInputDir).toBe('./public');
    expect(createBuildConfig({ ...baseOptions, assetsDir: './public' }).publicInputDir).toBeUndefined();
    expect(createBuildConfig({ ...baseOptions, publicDir: './static' }).publicInputDir).toBe('./static');
  });

  test('uses custom root HTML file', () => {
    const config = createBuildConfig({ ...baseOptions, html: './src/template.html' });
    expect(config.inputHTMLFilePath).toBe('./src/template.html');
  });

  test('sets production mode correctly', () => {
    const config = createBuildConfig({ ...baseOptions, prod: true });
    expect(config.isProd).toBe(true);
  });

  test('sets gzip flag correctly', () => {
    const config = createBuildConfig({ ...baseOptions, gzip: true });
    expect(config.useGzip).toBe(true);
  });

  test('prerender is off unless asked for, and is for a production build', () => {
    expect(createBuildConfig(baseOptions).prerender).toBe(false);
    expect(createBuildConfig({ ...baseOptions, prod: true, prerender: true }).prerender).toBe(true);
    // `thane build --prerender` without --prod would write no page with content: it says so
    expect(() => createBuildConfig({ ...baseOptions, prerender: true })).toThrow(PRERENDER_NEEDS_PROD);
    // So does `thane serve --prerender`, and `thane serve --prod --prerender` serves the prerendered build
    expect(() => createBuildConfig({ ...baseOptions, command: 'serve', serve: true, prerender: true })).toThrow(
      PRERENDER_NEEDS_PROD,
    );
    const served = createBuildConfig({ ...baseOptions, command: 'serve', serve: true, prod: true, prerender: true });
    expect(served.prerender).toBe(true);
    expect(served.isProd).toBe(true);
    // A config file's `prerender` reaches `thane dev` too, which builds as it always does
    expect(createBuildConfig({ ...baseOptions, command: 'dev', serve: true, prerender: true }).isProd).toBe(false);
  });

  test('sets serve flag correctly', () => {
    const config = createBuildConfig({ ...baseOptions, serve: true });
    expect(config.serve).toBe(true);
  });

  test('prod mode defaults dropConsole, dropDebugger to true and sourcemap to false', () => {
    const config = createBuildConfig({ ...baseOptions, prod: true });
    expect(config.dropConsole).toBe(true);
    expect(config.dropDebugger).toBe(true);
    expect(config.sourcemap).toBe(false);
  });

  test('dropConsole can be overridden independently of prod', () => {
    const config = createBuildConfig({ ...baseOptions, prod: true, dropConsole: false });
    expect(config.dropConsole).toBe(false);
    expect(config.dropDebugger).toBe(true);
  });

  test('dropDebugger can be overridden independently of prod', () => {
    const config = createBuildConfig({ ...baseOptions, prod: true, dropDebugger: false });
    expect(config.dropDebugger).toBe(false);
    expect(config.dropConsole).toBe(true);
  });

  test('sourcemap can be enabled in prod', () => {
    const config = createBuildConfig({ ...baseOptions, prod: true, sourcemap: true });
    expect(config.sourcemap).toBe(true);
  });

  test('sourcemap can be disabled in dev', () => {
    const config = createBuildConfig({ ...baseOptions, prod: false, sourcemap: false });
    expect(config.sourcemap).toBe(false);
  });

  test('strictTypeCheck defaults to true: a type error fails the build', () => {
    const config = createBuildConfig(baseOptions);
    expect(config.strictTypeCheck).toBe(true);
  });

  test('strictTypeCheck can be turned off, by the flag and by the config file', () => {
    expect(createBuildConfig({ ...baseOptions, strictTypeCheck: false }).strictTypeCheck).toBe(false);
    expect(resolveCLIOptions(['--no-strict-type-check']).strictTypeCheck).toBe(false);
    expect(resolveCLIOptions(['--strict-type-check']).strictTypeCheck).toBe(true);
    expect(resolveCLIOptions([]).strictTypeCheck).toBeUndefined();
  });

  test('port defaults to 4200 and can be overridden', () => {
    expect(createBuildConfig(baseOptions).port).toBe(4200);
    expect(createBuildConfig({ ...baseOptions, port: 3000 }).port).toBe(3000);
  });

  test('open defaults to false and can be enabled', () => {
    expect(createBuildConfig(baseOptions).open).toBe(false);
    expect(createBuildConfig({ ...baseOptions, open: true }).open).toBe(true);
  });

  test('host defaults to localhost and resolves boolean true to 0.0.0.0', () => {
    expect(createBuildConfig(baseOptions).host).toBe('localhost');
    expect(createBuildConfig({ ...baseOptions, host: '0.0.0.0' }).host).toBe('0.0.0.0');
    expect(createBuildConfig({ ...baseOptions, host: true }).host).toBe('0.0.0.0');
    expect(createBuildConfig({ ...baseOptions, host: false }).host).toBe('localhost');
    for (const host of ['my-laptop.local', '192.168.0.4', '::1', '[::1]']) {
      expect(createBuildConfig({ ...baseOptions, host }).host).toBe(host);
    }
    for (const host of ['a&calc', 'a b', 'http://x', 'a"', 'x/y', '%PATH%']) {
      expect(() => createBuildConfig({ ...baseOptions, host })).toThrow(`Invalid host '${host}'`);
    }
  });

  test('base defaults to / and can be set', () => {
    expect(createBuildConfig(baseOptions).base).toBe('/');
    expect(createBuildConfig({ ...baseOptions, base: '/app/' }).base).toBe('/app/');
  });

  test('hashFileNames defaults to true and can be disabled', () => {
    expect(createBuildConfig(baseOptions).hashFileNames).toBe(true);
    expect(createBuildConfig({ ...baseOptions, hashFileNames: false }).hashFileNames).toBe(false);
  });

  test('define defaults to an empty import.meta.env and merges env defines', () => {
    expect(createBuildConfig(baseOptions).define).toEqual({ 'import.meta.env': '{}' });
    const config = createBuildConfig({ ...baseOptions, define: { __VERSION__: '"1.0.0"' } });
    expect(config.define['__VERSION__']).toBe('"1.0.0"');
  });

  test('the variables whose name starts with envPrefix, THANE_ by default, are defines', () => {
    process.env['THANE_ONE'] = '1';
    process.env['MY_APP_TWO'] = '2';
    try {
      expect(createBuildConfig(baseOptions).define).toEqual({
        'import.meta.env': '{}',
        'import.meta.env.THANE_ONE': '"1"',
      });
      expect(createBuildConfig({ ...baseOptions, envPrefix: 'MY_APP_' }).define).toEqual({
        'import.meta.env': '{}',
        'import.meta.env.MY_APP_TWO': '"2"',
      });
    } finally {
      delete process.env['THANE_ONE'];
      delete process.env['MY_APP_TWO'];
    }
  });

  test('the browser a prerender uses is no variable of the app', () => {
    const saved = process.env['THANE_BROWSER'];
    process.env['THANE_BROWSER'] = '/usr/bin/chromium';
    try {
      expect(createBuildConfig(baseOptions).define).toEqual({ 'import.meta.env': '{}' });
    } finally {
      if (saved === undefined) delete process.env['THANE_BROWSER'];
      else process.env['THANE_BROWSER'] = saved;
    }
  });

  test('an empty envPrefix is refused: every variable of the machine starts with it', () => {
    process.env['FAKE_SECRET_TOKEN'] = 'not-for-the-bundle';
    try {
      expect(() => createBuildConfig({ ...baseOptions, envPrefix: '' })).toThrow(/envPrefix is empty/);
      expect(() => createBuildConfig({ ...baseOptions, envPrefix: 5 as unknown as string })).toThrow(/envPrefix/);
      expect(JSON.stringify(createBuildConfig(baseOptions).define)).not.toContain('not-for-the-bundle');
    } finally {
      delete process.env['FAKE_SECRET_TOKEN'];
    }
  });

  test('a base that is no path and no address is refused', () => {
    expect(createBuildConfig({ ...baseOptions, base: 'https://cdn.example.com/app/' }).base).toBe(
      'https://cdn.example.com/app/',
    );
    for (const base of ['app/', './', '/a"><script>', "/a'b", '/a b/', 'javascript:alert(1)']) {
      expect(() => createBuildConfig({ ...baseOptions, base })).toThrow(/Invalid base/);
    }
  });

  test('emptyOutDir defaults to true and can be disabled', () => {
    expect(createBuildConfig(baseOptions).emptyOutDir).toBe(true);
    expect(createBuildConfig({ ...baseOptions, emptyOutDir: false }).emptyOutDir).toBe(false);
  });

  test('only the flag on the command line empties an output folder outside the project', () => {
    expect(createBuildConfig(baseOptions).emptyOutside).toBe(false);
    expect(createBuildConfig({ ...baseOptions, emptyOutDir: true }).emptyOutside).toBe(false);
    expect(createBuildConfig(resolveCLIOptions(['--empty-out-dir'])).emptyOutside).toBe(true);
    expect(createBuildConfig(resolveCLIOptions(['--no-empty-out-dir'])).emptyOutside).toBe(false);
  });

  test('splitting defaults to true and can be disabled', () => {
    expect(createBuildConfig(baseOptions).splitting).toBe(true);
    expect(createBuildConfig({ ...baseOptions, splitting: false }).splitting).toBe(false);
  });

  test('legalComments defaults to none and can be set', () => {
    expect(createBuildConfig(baseOptions).legalComments).toBe('none');
    expect(createBuildConfig({ ...baseOptions, legalComments: 'eof' }).legalComments).toBe('eof');
  });

  test('analyze defaults to false and can be enabled', () => {
    expect(createBuildConfig(baseOptions).analyze).toBe(false);
    expect(createBuildConfig({ ...baseOptions, analyze: true }).analyze).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────
//  resolveCLIOptions (integration: resolveCLIOptions + config merge)
// ─────────────────────────────────────────────────────────────

describe('resolveCLIOptions', () => {
  test('resolves basic args without config file', () => {
    const opts = resolveCLIOptions(['build', '--prod']);
    expect(opts.command).toBe('build');
    expect(opts.prod).toBe(true);
  });

  test('resolves dev mode defaults', () => {
    const opts = resolveCLIOptions(['dev']);
    expect(opts.command).toBe('dev');
    expect(opts.serve).toBe(true);
    expect(opts.prod).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────
//  printHelp / printVersion
// ─────────────────────────────────────────────────────────────

describe('printHelp', () => {
  test('outputs help text without throwing', () => {
    const logSpy = spyOn(console, 'log').mockImplementation(() => {});
    expect(() => printHelp()).not.toThrow();
    expect(logSpy).toHaveBeenCalled();
    const output = logSpy.mock.calls.flat().join('');
    expect(output).toContain('thane');
    expect(output).toContain('build');
    expect(output).toContain('dev');
    expect(output).toContain('serve');
    expect(output).toContain('--prod');
    expect(output).toContain('--verbose');
    expect(output).toContain('--quiet');
    logSpy.mockRestore();
  });
});

describe('printVersion', () => {
  test('outputs version without throwing', () => {
    const logSpy = spyOn(console, 'log').mockImplementation(() => {});
    expect(() => printVersion()).not.toThrow();
    expect(logSpy).toHaveBeenCalled();
    const output = logSpy.mock.calls.flat().join('');
    expect(output).toMatch(/thane v\d/);
    logSpy.mockRestore();
  });
});
