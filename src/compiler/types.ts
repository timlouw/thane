/**
 * Thane Compiler Type Definitions
 * These types are used internally by the compiler.
 */

import type * as ts from 'typescript/ast';

/**
 * Log level for compiler output
 */
export type LogLevel = 'silent' | 'normal' | 'verbose';

/**
 * Diagnostic severity
 */
export type DiagnosticSeverity = 'error' | 'warning' | 'info';

/**
 * Source location for error reporting
 */
export interface SourceLocation {
  file: string;
  line: number;
  column: number;
  length?: number;
}

/**
 * Compiler diagnostic message
 */
export interface Diagnostic {
  severity: DiagnosticSeverity;
  /** The THANE code */
  code: string;
  /** What is wrong, in one sentence that names what it is about */
  message: string;
  /** What to write instead, in one sentence */
  fix: string;
  /** The address of the code's entry in docs/lint-rules.md */
  docs: string;
  location?: SourceLocation | undefined;
}

/**
 * Component definition
 */
export interface ComponentDefinition {
  /** The name the component is declared under */
  name: string;
  selector: string;
  filePath: string;
  /** Exported, so other files can import it; one that is not is called in its own file only */
  exported: boolean;
}

/** A fragment a module exports (`export const Name = html\`…\``), which other files' templates use */
export interface FragmentDefinition {
  name: string;
  filePath: string;
  exported: true;
  /** Its markup, as written, when it has no `${}`: a template that uses it inlines it */
  staticText: string | null;
}

/**
 * Template info from AST analysis
 */
export interface TemplateInfo {
  node: ts.TaggedTemplateExpression;
  templateStart: number;
  templateEnd: number;
}

/** A start/end character range for source positions and overlap checking. */
export interface Range {
  start: number;
  end: number;
}

/**
 * Import info for dependency tracking
 */
export interface ImportInfo {
  namedImports: string[];
  moduleSpecifier: string;
  start: number;
  end: number;
  quoteChar: string;
}

/**
 * Shared build context passed across plugins to avoid duplicate work.
 * The filesystem scan results are populated once and read by ComponentPrecompiler.
 */
export interface BuildContext {
  /** All .ts files discovered by the shared scan */
  tsFiles: string[];
  /** The project folder: its tsconfig.json decides how imports resolve */
  projectRoot: string;
  /** Every component definition the scan found; several may share a name in different files */
  components: ComponentDefinition[];
  /** Component definitions found during the scan, keyed by selector */
  componentsBySelector: Map<string, ComponentDefinition>;
  /** Production build: templates and stylesheets are minified where the compiler emits them */
  minify?: boolean;
  /** Selector renames, planned by MinificationPlugin before each build and applied by the compiler */
  selectorMap?: import('./plugins/minification/selector-minifier.js').SelectorMap;
  /**
   * Production build: what the app's lists ask of the keyed reconciler, read before the build, which the runtime's
   * build constants follow (see plugins/reactive-binding-compiler/list-features.ts)
   */
  lists?: import('./plugins/reactive-binding-compiler/list-features.js').ListFeatures;
  /** The severity thane.config.json's `lint` gives each code; the compiler's warnings follow it too */
  lint?: import('./errors.js').LintSeverities | undefined;
  /** What a called name is by its type, from the build's type check (utils/callee-kinds.ts) */
  types?: import('./utils/callee-kinds.js').CalleeKinds;
  /**
   * `thane check`: a file with an error is reported and then left as it is written, so the build goes on to the
   * files it imports and one run finds every file's errors
   */
  keepGoing?: boolean;
  /** A build with `--prerender`: the app's `mount()` stays as written, as it takes a prerendered page over */
  prerender?: boolean;
  /** `thane dev`: what hot updates need (see plugins/component-precompiler/hot-modules.ts) */
  hot?: import('./plugins/component-precompiler/hot-modules.js').HotState;
}
