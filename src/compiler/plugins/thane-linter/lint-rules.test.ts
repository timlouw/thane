/**
 * Lint rule unit tests
 *
 * Tests the Thane lint rules THANE400–THANE411 (THANE401, THANE402, THANE406, THANE407 and THANE410 are retired) by parsing
 * source strings into TS ASTs and running each rule's check function.
 */

import { afterEach, describe, test, expect } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as ts from 'typescript/ast';
import { parse } from '../../typescript.js';
import { ErrorCode } from '../../errors.js';
import type { Diagnostic } from '../../types.js';
import { createBuildConfig, resolveCLIOptions } from '../../cli/cli-common.js';
import { buildAndReadJs } from '../../testing/build-project.js';
import { logger } from '../../utils/index.js';
import { noDefaultExportComponent } from './rules/no-default-export-component.js';
import { requireConstTaggedTemplates } from './rules/require-const-tagged-templates.js';
import { noNestedHtmlTags } from './rules/no-nested-html-tags.js';
import { noConditionalTemplateInit } from './rules/no-conditional-template-init.js';
import { componentConstDeclaration } from './rules/component-const-declaration.js';
import { noAliasedComponentExport } from './rules/no-aliased-component-export.js';
import { duplicateMountTarget } from './rules/duplicate-mount-target.js';

const parsed = (source: string): ts.SourceFile => parse('test.ts', source);

const codes = (diagnostics: Diagnostic[]) => diagnostics.map((d) => d.code);

// ============================================================================
// THANE400 — no-default-export-component
// ============================================================================

describe('THANE400 — no-default-export-component', () => {
  test('passes on named export', () => {
    const src = `export const MyApp = defineComponent(() => ({ template: html\`<div/>\` }));`;
    expect(noDefaultExportComponent.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('fails on default export', () => {
    const src = `export default defineComponent(() => ({ template: html\`<div/>\` }));`;
    const d = noDefaultExportComponent.check(parsed(src), 'test.ts');
    expect(d).toHaveLength(1);
    expect(codes(d)).toEqual([ErrorCode.NO_DEFAULT_EXPORT_COMPONENT]);
  });

  test('ignores non-component default exports', () => {
    const src = `export default { foo: 'bar' };`;
    expect(noDefaultExportComponent.check(parsed(src), 'test.ts')).toEqual([]);
  });
});

// ============================================================================
// THANE403 — require-const-tagged-templates
// ============================================================================

describe('THANE403 — require-const-tagged-templates', () => {
  test('passes with const html template', () => {
    const src = `const header = html\`<header>Title</header>\`;
    export const A = defineComponent(() => ({ template: html\`\${header}\` }));`;
    expect(requireConstTaggedTemplates.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('fails with let html template', () => {
    const src = `let header = html\`<header>Title</header>\`;
    export const A = defineComponent(() => ({ template: html\`\${header}\` }));`;
    const d = requireConstTaggedTemplates.check(parsed(src), 'test.ts');
    expect(d).toHaveLength(1);
    expect(codes(d)).toEqual([ErrorCode.REQUIRE_CONST_TAGGED_TEMPLATES]);
  });

  test('fails with var css template', () => {
    const src = `var myStyles = css\`:host { color: red }\`;
    export const A = defineComponent(() => ({ template: html\`<div/>\`, styles: myStyles }));`;
    const d = requireConstTaggedTemplates.check(parsed(src), 'test.ts');
    expect(d).toHaveLength(1);
    expect(codes(d)).toEqual([ErrorCode.REQUIRE_CONST_TAGGED_TEMPLATES]);
  });
});

// ============================================================================
// THANE404 — no-nested-html-tags
// ============================================================================

describe('THANE404 — no-nested-html-tags', () => {
  test('passes with flat html template', () => {
    const src = `export const A = defineComponent(() => ({
      template: html\`<div>\${count()}</div>\`,
    }));`;
    expect(noNestedHtmlTags.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('passes with html inside repeat (directive exemption)', () => {
    const src = `export const A = defineComponent(() => ({
      template: html\`<ul>\${repeat(items(), (i) => html\`<li>\${i}</li>\`)}</ul>\`,
    }));`;
    expect(noNestedHtmlTags.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('passes with html inside whenElse (directive exemption)', () => {
    const src = `export const A = defineComponent(() => ({
      template: html\`<div>\${when(show(), html\`<p>Yes</p>\`, html\`<p>No</p>\`)}</div>\`,
    }));`;
    expect(noNestedHtmlTags.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('passes with an html template that is the whole ${}', () => {
    const src = `export const A = defineComponent(() => ({
      template: html\`<div>\${html\`<span>nested</span>\`}</div>\`,
    }));`;
    expect(noNestedHtmlTags.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('leaves an html template in a ternary in content to the compiler, which reports it with the when() to write', () => {
    const src = `export const A = defineComponent(() => ({
      template: html\`<div>\${show() ? html\`<span>nested</span>\` : ''}</div>\`,
    }));`;
    expect(noNestedHtmlTags.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('fails with an html template passed to a function', () => {
    const src = `export const A = defineComponent(() => ({
      template: html\`<div>\${wrap(html\`<span>nested</span>\`)}</div>\`,
    }));`;
    const d = noNestedHtmlTags.check(parsed(src), 'test.ts');
    expect(codes(d)).toEqual([ErrorCode.NO_NESTED_HTML_TAGS]);
  });
});

// ============================================================================
// THANE405 — no-conditional-template-init
// ============================================================================

describe('THANE405 — no-conditional-template-init', () => {
  test('passes with direct template assignment', () => {
    const src = `const header = html\`<header>Title</header>\`;
    export const A = defineComponent(() => ({ template: html\`\${header}\` }));`;
    expect(noConditionalTemplateInit.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('fails with ternary html template', () => {
    const src = `const tpl = isAdmin ? html\`<div>Admin</div>\` : html\`<div>User</div>\`;
    export const A = defineComponent(() => ({ template: tpl }));`;
    const d = noConditionalTemplateInit.check(parsed(src), 'test.ts');
    expect(d).toHaveLength(1);
    expect(codes(d)).toEqual([ErrorCode.NO_CONDITIONAL_TEMPLATE_INIT]);
  });

  test('fails with logical AND html template', () => {
    const src = `const tpl = show && html\`<div>Content</div>\`;
    export const A = defineComponent(() => ({ template: tpl }));`;
    const d = noConditionalTemplateInit.check(parsed(src), 'test.ts');
    expect(d).toHaveLength(1);
    expect(codes(d)).toEqual([ErrorCode.NO_CONDITIONAL_TEMPLATE_INIT]);
  });
});

// ============================================================================
// THANE408 — component-const-declaration
// ============================================================================

describe('THANE408 — component-const-declaration', () => {
  test('passes with const declaration', () => {
    const src = `export const MyApp = defineComponent(() => ({ template: html\`<div/>\` }));`;
    expect(componentConstDeclaration.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('fails with let declaration', () => {
    const src = `export let MyApp = defineComponent(() => ({ template: html\`<div/>\` }));`;
    const d = componentConstDeclaration.check(parsed(src), 'test.ts');
    expect(d).toHaveLength(1);
    expect(codes(d)).toEqual([ErrorCode.COMPONENT_CONST_DECLARATION]);
    expect(d[0]!.message).toContain('declared with `let`');
  });

  test('fails with var declaration', () => {
    const src = `var MyApp = defineComponent(() => ({ template: html\`<div/>\` }));`;
    const d = componentConstDeclaration.check(parsed(src), 'test.ts');
    expect(d).toHaveLength(1);
    expect(codes(d)).toEqual([ErrorCode.COMPONENT_CONST_DECLARATION]);
    expect(d[0]!.message).toContain('declared with `var`');
  });
});

// ============================================================================
// THANE409 — no-aliased-component-export
// ============================================================================

describe('THANE409 — no-aliased-component-export', () => {
  test('passes with direct named export', () => {
    const src = `export const MyApp = defineComponent(() => ({ template: html\`<div/>\` }));`;
    expect(noAliasedComponentExport.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('fails with aliased export', () => {
    const src = `
      const _Internal = defineComponent(() => ({ template: html\`<div/>\` }));
      export { _Internal as MyApp };
    `;
    const d = noAliasedComponentExport.check(parsed(src), 'test.ts');
    expect(d).toHaveLength(1);
    expect(codes(d)).toEqual([ErrorCode.NO_ALIASED_COMPONENT_EXPORT]);
  });

  test('fails with a selector written in the call', () => {
    const src = `export const MyApp = defineComponent('my-app', () => ({ template: html\`<div/>\` }));`;
    const d = noAliasedComponentExport.check(parsed(src), 'test.ts');
    expect(d).toHaveLength(1);
    expect(codes(d)).toEqual([ErrorCode.NO_ALIASED_COMPONENT_EXPORT]);
  });

  test('fails with a second, default export of a page that is exported by name', () => {
    const src = `
      export const HomePage = definePage('/', () => html\`<div/>\`);
      export default HomePage;
    `;
    const d = noAliasedComponentExport.check(parsed(src), 'test.ts');
    expect(d).toHaveLength(1);
    expect(codes(d)).toEqual([ErrorCode.NO_ALIASED_COMPONENT_EXPORT]);
  });

  test('passes with a default export of what is no component: a route table', () => {
    const src = `
      const Routes = defineRoutes({ notFound: { component: NotFound } });
      export default Routes;
    `;
    expect(noAliasedComponentExport.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('passes with a re-export from another module (a barrel)', () => {
    const src = `export { MyCounter } from './counter.js';`;
    expect(noAliasedComponentExport.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('passes with non-PascalCase re-export', () => {
    const src = `export { helper } from './utils.js';`;
    expect(noAliasedComponentExport.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('passes with type-only re-export declaration', () => {
    const src = `export type { Signal, ReadonlySignal } from './types.js';`;
    expect(noAliasedComponentExport.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('passes with inline type-only specifiers in re-export', () => {
    const src = `export { defineComponent, type ComponentContext, type MountHandle } from './component.js';`;
    // defineComponent is not PascalCase so it's skipped; the type specifiers should also be skipped
    expect(noAliasedComponentExport.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('passes with type-only re-export of PascalCase names', () => {
    const src = `export type { ComponentRoot } from './types.js';`;
    expect(noAliasedComponentExport.check(parsed(src), 'test.ts')).toEqual([]);
  });
});

// ============================================================================
// THANE411 — duplicate-mount-target
// ============================================================================

describe('THANE411 — duplicate-mount-target', () => {
  test('passes with single mount call', () => {
    const src = `
      import { mount } from 'thane';
      import { App } from './app.js';
      mount(App);
    `;
    expect(duplicateMountTarget.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('fails with duplicate default mounts', () => {
    const src = `
      import { mount } from 'thane';
      import { App } from './app.js';
      import { Other } from './other.js';
      mount(App);
      mount(Other);
    `;
    const d = duplicateMountTarget.check(parsed(src), 'test.ts');
    expect(d).toHaveLength(1);
    expect(codes(d)).toEqual([ErrorCode.DUPLICATE_MOUNT_TARGET]);
  });

  test('passes with different explicit targets', () => {
    const src = `
      import { mount } from 'thane';
      import { App } from './app.js';
      import { Nav } from './nav.js';
      mount(App, { target: document.getElementById('app') });
      mount(Nav, { target: document.getElementById('nav') });
    `;
    expect(duplicateMountTarget.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('fails with same variable target used twice', () => {
    const src = `
      import { mount } from 'thane';
      const el = document.getElementById('root')!;
      mount(App, { target: el });
      mount(Other, { target: el });
    `;
    const d = duplicateMountTarget.check(parsed(src), 'test.ts');
    expect(d).toHaveLength(1);
    expect(codes(d)).toEqual([ErrorCode.DUPLICATE_MOUNT_TARGET]);
  });

  test('passes with no mount calls', () => {
    const src = `const x = 42;`;
    expect(duplicateMountTarget.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('passes with same variable name in different closure scopes', () => {
    const src = `
      import { mount } from 'thane';
      const win = window;
      win.__mountA = () => {
        const t = document.createElement('div');
        return mount(AppA, { target: t });
      };
      win.__mountB = () => {
        const t = document.createElement('div');
        return mount(AppB, { target: t });
      };
      win.__mountC = () => {
        const t = document.createElement('div');
        return mount(AppC, { target: t });
      };
    `;
    expect(duplicateMountTarget.check(parsed(src), 'test.ts')).toEqual([]);
  });

  test('still flags duplicate mount in the same closure scope', () => {
    const src = `
      import { mount } from 'thane';
      const setup = () => {
        const el = document.getElementById('root')!;
        mount(AppA, { target: el });
        mount(AppB, { target: el });
      };
    `;
    const d = duplicateMountTarget.check(parsed(src), 'test.ts');
    expect(d).toHaveLength(1);
    expect(codes(d)).toEqual([ErrorCode.DUPLICATE_MOUNT_TARGET]);
  });
});

// ============================================================================
// CLI defaults + config precedence
// ============================================================================

const originalCwd = process.cwd();
const tempDirs: string[] = [];

afterEach(() => {
  process.chdir(originalCwd);
  for (const dir of tempDirs.splice(0, tempDirs.length)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const createTempProject = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'thane-cli-'));
  tempDirs.push(dir);
  return dir;
};

describe('CLI defaults and config precedence', () => {
  test('uses generic defaults for new users', () => {
    const options = resolveCLIOptions([]);
    const build = createBuildConfig(options);

    expect(build.entryPoints).toEqual(['./src/main.ts']);
    expect(build.outDir).toBe('./dist');
    expect(build.assetsInputDir).toBe('./src/assets');
    expect(build.inputHTMLFilePath).toBe('./index.html');
  });

  test('loads thane.config.json defaults when present', () => {
    const dir = createTempProject();
    process.chdir(dir);

    writeFileSync(
      join(dir, 'thane.config.json'),
      JSON.stringify({
        entry: './app/main.ts',
        outDir: './build',
        assetsDir: './public',
        html: './site.html',
        prod: true,
      }),
    );

    const options = resolveCLIOptions([]);
    const build = createBuildConfig(options);

    expect(options.prod).toBe(true);
    expect(build.entryPoints[0]?.replace(/\\/g, '/')).toContain('/app/main.ts');
    expect(build.outDir.replace(/\\/g, '/')).toContain('/build');
    expect(build.assetsInputDir?.replace(/\\/g, '/')).toContain('/public');
    expect(build.inputHTMLFilePath.replace(/\\/g, '/')).toContain('/site.html');
  });

  test('CLI flags override config values', () => {
    const dir = createTempProject();
    process.chdir(dir);

    writeFileSync(
      join(dir, 'thane.config.json'),
      JSON.stringify({
        entry: './cfg/main.ts',
        outDir: './cfg-dist',
        prod: false,
        commands: {
          build: {
            prod: true,
          },
        },
      }),
    );

    const options = resolveCLIOptions(['build', '--entry', './cli/main.ts', '--out', './cli-dist', '--prod']);
    const build = createBuildConfig(options);

    expect(options.prod).toBe(true);
    expect(build.entryPoints).toEqual(['./cli/main.ts']);
    expect(build.outDir).toBe('./cli-dist');
  });

  test('dev command always enables serve and disables prod', () => {
    const dir = createTempProject();
    process.chdir(dir);

    writeFileSync(
      join(dir, 'thane.config.json'),
      JSON.stringify({
        prod: true,
      }),
    );

    const options = resolveCLIOptions(['dev']);

    expect(options.command).toBe('dev');
    expect(options.serve).toBe(true);
    expect(options.prod).toBe(false);
  });
});

// ============================================================================
// lint in thane.config.json: the severity of each rule
// ============================================================================

describe('a build follows the severities lint sets', () => {
  const app = `import { computed, defineComponent, html, mount } from 'thane';
const load = async (): Promise<string> => 'a';
export const App = defineComponent(() => {
  const name = computed(load);
  return html\`<div>\${name()} \${name.error()?.message}</div>\`;
});
mount(App);
`;
  const reported = async (lint: Record<string, 'off' | 'warning' | 'error'>): Promise<string[]> => {
    const codes: string[] = [];
    const original = logger.diagnostics.bind(logger);
    logger.diagnostics = (diagnostics) => {
      codes.push(...diagnostics.map((d) => `${d.code} ${d.severity}`));
      original(diagnostics);
    };
    try {
      await buildAndReadJs(app, { config: { lint, strictTypeCheck: false } });
    } finally {
      logger.diagnostics = original;
    }
    return codes;
  };

  test('THANE429 is a warning by default, nothing when off', async () => {
    expect(await reported({})).toEqual(['THANE429 warning']);
    expect(await reported({ THANE429: 'off' })).toEqual([]);
  });

  test('a warning set to error fails the build', async () => {
    await expect(reported({ THANE429: 'error' })).rejects.toThrow('`load` is given to `computed` by name');
  });
});
