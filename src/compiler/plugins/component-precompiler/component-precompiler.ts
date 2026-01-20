/**
 * Component Precompiler Plugin - TRUE CTFE Implementation
 *
 * Evaluates component function calls at compile time and replaces them with
 * pre-generated HTML. Uses Node.js vm module to actually execute expressions.
 *
 * @example
 * // Before: html`<div>${Button({ text: 'Click' })}</div>`
 * // After:  `<div><ui-button text="Click"></ui-button></div>`
 */
import fs from 'fs';
import path from 'path';
import type { Plugin } from 'esbuild';
import ts from 'typescript';
import vm from 'vm';
import { generateComponentHTML } from '../../../runtime/dom/component-html.js';
import type { ComponentDefinition } from '../../types.js';
import {
  extractComponentDefinitions,
  findEnclosingClass,
  isSignalCall,
  collectFilesRecursively,
  sourceCache,
  logger,
  PLUGIN_NAME,
  FN,
  createLoaderResult,
  extendsComponent,
} from '../../utils/index.js';
import { transformComponentSource } from '../reactive-binding-compiler/reactive-binding-compiler.js';

/**
 * Information about a component import that needs to be converted to a side-effect import.
 * After CTFE replaces component function calls with HTML, the named imports become unused
 * and would be tree-shaken. Converting to side-effect imports preserves the registerComponent
 * call which defines the custom element.
 */
interface ComponentImportInfo {
  importPath: string;
  componentNames: Set<string>;
  allNamedImports: string[]; // All named imports in this declaration
  importStart: number;
  importEnd: number;
  quoteChar: string; // Single or double quote used in import
}

const NAME = PLUGIN_NAME.COMPONENT;

/**
 * Finds all imports of known components and tracks which named imports are components.
 * This is used to convert component imports to side-effect imports after CTFE.
 *
 * @example
 * // Given: import { MyButton, MyInput } from './components.js'
 * // Where MyButton is a known component but MyInput is not
 * // Returns info to help transform to: import './components.js'; import { MyInput } from './components.js';
 */
const findComponentImports = (sourceFile: ts.SourceFile, knownComponents: Map<string, ComponentDefinition>): ComponentImportInfo[] => {
  const imports: ComponentImportInfo[] = [];

  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)) {
      const moduleSpecifier = node.moduleSpecifier;
      if (!ts.isStringLiteral(moduleSpecifier)) return;

      const importPath = moduleSpecifier.text;
      const componentNames = new Set<string>();
      const allNamedImports: string[] = [];

      for (const element of node.importClause.namedBindings.elements) {
        const importedName = element.name.text;
        // Capture alias syntax: "Name as Alias" becomes "Name as Alias"
        const fullImportText = element.getText(sourceFile);
        allNamedImports.push(fullImportText);

        if (knownComponents.has(importedName)) {
          componentNames.add(importedName);
        }
      }

      if (componentNames.size > 0) {
        // Determine quote character from module specifier
        const specifierText = moduleSpecifier.getFullText(sourceFile);
        const quoteChar = specifierText.includes("'") ? "'" : '"';

        imports.push({
          importPath,
          componentNames,
          allNamedImports,
          importStart: node.getStart(sourceFile),
          importEnd: node.getEnd(),
          quoteChar,
        });
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return imports;
};

/**
 * Transforms component imports to side-effect imports after CTFE.
 * This prevents tree-shaking from removing the registerComponent calls.
 *
 * @example
 * // Before CTFE: import { MyButton } from './button.js'; ... MyButton({ text: 'Hi' })
 * // After CTFE:  import { MyButton } from './button.js'; ... <my-button text="Hi"></my-button>
 * // After this:  import './button.js'; ... <my-button text="Hi"></my-button>
 *
 * If there are mixed imports (components + non-components), only the component names are removed:
 * // Before: import { MyButton, helperFn } from './mixed.js';
 * // After:  import './mixed.js'; import { helperFn } from './mixed.js';
 */
const transformComponentImportsToSideEffects = (source: string, sourceFile: ts.SourceFile, componentImports: ComponentImportInfo[], ctfedComponents: Set<string>): string => {
  // Sort imports by position descending to process from bottom to top
  const sortedImports = [...componentImports].sort((a, b) => b.importStart - a.importStart);

  let modifiedSource = source;

  for (const importInfo of sortedImports) {
    // Check if any of the components in this import were actually CTFE'd
    const ctfedInThisImport = new Set([...importInfo.componentNames].filter((name) => ctfedComponents.has(name)));

    if (ctfedInThisImport.size === 0) continue;

    const { importPath, quoteChar, allNamedImports } = importInfo;

    // Filter out the CTFE'd components using AST-extracted import names
    const remainingImports = allNamedImports.filter((imp) => {
      // Handle "Name as Alias" syntax - extract the original name
      const asIndex = imp.indexOf(' as ');
      const name = asIndex >= 0 ? imp.substring(0, asIndex).trim() : imp.trim();
      return !ctfedInThisImport.has(name);
    });

    // Build the new import statement(s)
    let newImport = '';

    // Always add a side-effect import for the module (to keep registerComponent running)
    newImport = `import ${quoteChar}${importPath}${quoteChar};`;

    // If there are remaining non-component imports, add a named import for them
    if (remainingImports.length > 0) {
      newImport += `\nimport { ${remainingImports.join(', ')} } from ${quoteChar}${importPath}${quoteChar};`;
    }

    modifiedSource = modifiedSource.substring(0, importInfo.importStart) + newImport + modifiedSource.substring(importInfo.importEnd);
  }

  return modifiedSource;
};

/**
 * Creates a compile-time evaluation context for static expressions.
 * Uses Node.js vm module to actually execute code at compile time.
 *
 * This is TRUE CTFE - we're running JavaScript code during compilation!
 *
 * @example
 * // Given class properties: { title: 'Hello', count: 5 }
 * // Can evaluate: `this.title + ' World'` => 'Hello World'
 * // Can evaluate: `this.count * 2` => 10
 */
const createCTFEContext = (classProperties: Map<string, any>) => {
  const sandbox: Record<string, any> = {
    // Provide safe built-ins for expression evaluation
    JSON,
    Math,
    String,
    Number,
    Boolean,
    Array,
    Object,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
  };

  // Add class properties to context
  for (const [key, value] of classProperties) {
    sandbox[key] = value;
  }

  return vm.createContext(sandbox);
};

/**
 * Evaluates an expression at compile time using TypeScript AST.
 * For complex expressions, uses Node.js vm module for actual execution.
 *
 * This is TRUE CTFE: we actually execute JavaScript at compile time!
 */
const evaluateExpressionCTFE = (node: ts.Node, sourceFile: ts.SourceFile, classProperties: Map<string, any>): any => {
  // For simple literals, direct extraction is faster than vm
  if (ts.isStringLiteral(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (node.kind === ts.SyntaxKind.UndefinedKeyword) return undefined;

  // For this.property references - resolve from class properties
  if (ts.isPropertyAccessExpression(node) && node.expression.kind === ts.SyntaxKind.ThisKeyword) {
    const propName = node.name.text;
    if (classProperties.has(propName)) {
      return classProperties.get(propName);
    }
    return undefined;
  }

  // For object literals - build directly from AST for accuracy
  if (ts.isObjectLiteralExpression(node)) {
    const obj: Record<string, any> = {};
    for (const prop of node.properties) {
      if (ts.isPropertyAssignment(prop) && prop.name) {
        let key: string;
        if (ts.isIdentifier(prop.name)) {
          key = prop.name.text;
        } else if (ts.isStringLiteral(prop.name)) {
          key = prop.name.text;
        } else if (ts.isNumericLiteral(prop.name)) {
          key = prop.name.text;
        } else {
          continue;
        }
        const value = evaluateExpressionCTFE(prop.initializer, sourceFile, classProperties);
        if (value === undefined && prop.initializer.kind !== ts.SyntaxKind.UndefinedKeyword) {
          // Couldn't evaluate - skip CTFE for this call
          return undefined;
        }
        obj[key] = value;
      } else if (ts.isShorthandPropertyAssignment(prop)) {
        const key = prop.name.text;
        if (classProperties.has(key)) {
          obj[key] = classProperties.get(key);
        } else {
          return undefined;
        }
      }
    }
    return obj;
  }

  // For arrays
  if (ts.isArrayLiteralExpression(node)) {
    const arr = [];
    for (const el of node.elements) {
      if (ts.isSpreadElement(el)) {
        return undefined; // Can't CTFE spread
      }
      const value = evaluateExpressionCTFE(el, sourceFile, classProperties);
      if (value === undefined && el.kind !== ts.SyntaxKind.UndefinedKeyword) {
        return undefined;
      }
      arr.push(value);
    }
    return arr;
  }

  // For more complex expressions, use vm to ACTUALLY EXECUTE at compile time
  // This is the essence of TRUE CTFE!
  try {
    const context = createCTFEContext(classProperties);
    // Transform 'this.prop' to just 'prop' for vm execution
    let code = node.getText(sourceFile);
    code = code.replace(/this\./g, '');

    // Execute the expression at compile time
    const result = vm.runInContext(`(${code})`, context, {
      timeout: 1000, // Safety: prevent infinite loops
    });
    return result;
  } catch {
    // If we can't evaluate at compile time, skip CTFE for this call
    return undefined;
  }
};

/**
 * Extracts static class properties that can be evaluated at compile time.
 * Skips reactive signal properties since they can change at runtime.
 *
 * @example
 * // Given class:
 * // class MyComponent {
 * //   title = 'Hello';           // ✓ Can CTFE
 * //   count = signal(0);         // ✗ Skip (reactive)
 * //   message = this.title + '!'; // ✓ Can CTFE after resolving dependencies
 * // }
 */
const extractClassPropertiesCTFE = (classNode: ts.ClassExpression | ts.ClassDeclaration, sourceFile: ts.SourceFile): Map<string, any> => {
  const resolvedProperties = new Map<string, any>();
  const unresolvedProperties = new Map<string, ts.Expression>();

  // First pass: collect all property declarations (skip signals - they're reactive)
  for (const member of classNode.members) {
    if (ts.isPropertyDeclaration(member) && member.name && ts.isIdentifier(member.name) && member.initializer) {
      // Skip signal properties - they're reactive and can't be CTFE'd
      if (ts.isCallExpression(member.initializer) && isSignalCall(member.initializer)) {
        continue;
      }

      const propName = member.name.text;
      unresolvedProperties.set(propName, member.initializer);
    }
  }

  // Iteratively resolve properties (handles dependencies like: b = this.a + 1)
  let resolved = true;
  const maxIterations = unresolvedProperties.size + 1;
  let iterations = 0;

  while (resolved && unresolvedProperties.size > 0 && iterations < maxIterations) {
    resolved = false;
    iterations++;

    for (const [propName, initializer] of unresolvedProperties) {
      const value = evaluateExpressionCTFE(initializer, sourceFile, resolvedProperties);
      if (value !== undefined) {
        resolvedProperties.set(propName, value);
        unresolvedProperties.delete(propName);
        resolved = true;
      }
    }
  }

  return resolvedProperties;
};

/**
 * Finds component function calls within html template literals.
 * Uses AST-based analysis for accuracy instead of fragile regex.
 */
const findComponentCallsCTFE = (
  source: string,
  sourceFile: ts.SourceFile,
  knownComponents: Map<string, ComponentDefinition>,
): Array<{
  componentName: string;
  props: Record<string, any>;
  startIndex: number;
  endIndex: number;
}> => {
  const calls: Array<{
    componentName: string;
    props: Record<string, any>;
    startIndex: number;
    endIndex: number;
  }> = [];

  const visit = (node: ts.Node) => {
    // Find html tagged template expressions
    if (ts.isTaggedTemplateExpression(node)) {
      const tag = node.tag;
      if (ts.isIdentifier(tag) && tag.text === 'html') {
        const template = node.template;

        // Get class context for property resolution
        const enclosingClass = findEnclosingClass(node);
        const classProperties = enclosingClass ? extractClassPropertiesCTFE(enclosingClass, sourceFile) : new Map<string, any>();

        if (ts.isTemplateExpression(template)) {
          template.templateSpans.forEach((span) => {
            const expr = span.expression;

            if (ts.isCallExpression(expr) && ts.isIdentifier(expr.expression)) {
              const componentName = expr.expression.text;
              const componentDef = knownComponents.get(componentName);

              if (componentDef && expr.arguments.length > 0) {
                const propsArg = expr.arguments[0];
                if (!propsArg) return;

                // CTFE: Evaluate the props at compile time
                const props = evaluateExpressionCTFE(propsArg, sourceFile, classProperties);

                if (props !== undefined && typeof props === 'object' && props !== null) {
                  // Find the ${ ... } boundaries in the source
                  const exprStart = expr.getStart(sourceFile);
                  const exprEnd = expr.getEnd();

                  let searchStart = exprStart - 1;
                  while (searchStart >= 0 && source.substring(searchStart, searchStart + 2) !== '${') {
                    searchStart--;
                  }

                  let searchEnd = exprEnd;
                  while (searchEnd < source.length && source[searchEnd] !== '}') {
                    searchEnd++;
                  }
                  searchEnd++;

                  if (searchStart >= 0 && searchEnd <= source.length) {
                    calls.push({
                      componentName,
                      props,
                      startIndex: searchStart,
                      endIndex: searchEnd,
                    });
                  }
                }
              }
            }
          });
        }
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return calls;
};

/**
 * Component Precompiler Plugin - TRUE CTFE Implementation
 *
 * ## What it does:
 * Evaluates component calls at compile time and replaces them with generated HTML.
 *
 * ## Transformation Example:
 * ```typescript
 * // INPUT:
 * html`<div>${Button({ text: 'Click me' })}</div>`
 *
 * // OUTPUT:
 * `<div><ui-button text="Click me"></ui-button></div>`
 * ```
 *
 * ## How it works:
 * 1. Uses TypeScript AST for accurate parsing (no fragile regex)
 * 2. Uses Node.js vm module to ACTUALLY EXECUTE expressions at compile time
 * 3. Calls the same generateComponentHTML function that runs at runtime
 *
 * ## What makes this TRUE CTFE:
 * - The vm module actually executes JavaScript during compilation
 * - Props are evaluated by running the actual expression code
 * - The HTML generation uses the same logic as runtime
 * - No manual re-implementation of expression evaluation
 */
export const ComponentPrecompilerPlugin: Plugin = {
  name: NAME,
  setup(build) {
    const componentDefinitions = new Map<string, ComponentDefinition>();

    // Load the CTFE function - this is THE SAME function used at runtime
    const generateHTML = generateComponentHTML;

    // First pass: collect all component definitions using AST
    build.onStart(async () => {
      componentDefinitions.clear();
      sourceCache.clear(); // Clear cache between builds

      const workspaceRoot = process.cwd();
      const searchDirs = [path.join(workspaceRoot, 'libs', 'components'), path.join(workspaceRoot, 'apps')];

      // Use shared file collection utility (B2)
      const tsFilter = (name: string) => name.endsWith('.ts') && !name.endsWith('.d.ts');

      for (const dir of searchDirs) {
        const files = await collectFilesRecursively(dir, tsFilter);

        for (const filePath of files) {
          const cached = await sourceCache.get(filePath);
          if (cached) {
            const definitions = extractComponentDefinitions(cached.sourceFile, filePath);
            for (const def of definitions) {
              componentDefinitions.set(def.name, def);
            }
          }
        }
      }

      if (componentDefinitions.size > 0) {
        logger.info(NAME, `Found ${componentDefinitions.size} component(s) for CTFE`);
      }
    });

    // Second pass: transform files using TRUE CTFE
    build.onLoad({ filter: /\.ts$/ }, async (args) => {
      try {
        if (args.path.includes('scripts') || args.path.includes('node_modules')) {
          return undefined;
        }

        const source = await fs.promises.readFile(args.path, 'utf8');

        // Early return if no html templates (D2)
        if (!source.includes(FN.HTML + '`')) {
          return undefined;
        }

        // Quick check for component usage (D2)
        let hasComponentCalls = false;
        for (const [componentName] of componentDefinitions) {
          if (source.includes(componentName + '(')) {
            hasComponentCalls = true;
            break;
          }
        }

        // Even if no component calls, we still need to run reactive binding and strip html`/css` tags
        if (!hasComponentCalls) {
          let modifiedSource = source;
          
          // Run reactive binding transformation BEFORE stripping tags (needs html` to find templates)
          if (extendsComponent(source)) {
            const transformed = transformComponentSource(modifiedSource, args.path);
            if (transformed) {
              modifiedSource = transformed;
            }
          }
          
          // Strip template tags after reactive binding
          modifiedSource = modifiedSource.replace(/css`/g, '`');
          modifiedSource = modifiedSource.replace(/html`/g, '`');
          return createLoaderResult(modifiedSource);
        }

        const sourceFile = sourceCache.parse(args.path, source);
        const componentCalls = findComponentCallsCTFE(source, sourceFile, componentDefinitions);

        if (componentCalls.length === 0) {
          // No CTFE needed, but still run reactive binding and strip template tags
          let modifiedSource = source;
          
          // Run reactive binding transformation BEFORE stripping tags (needs html` to find templates)
          if (extendsComponent(source)) {
            const transformed = transformComponentSource(modifiedSource, args.path);
            if (transformed) {
              modifiedSource = transformed;
            }
          }
          
          // Strip template tags after reactive binding
          modifiedSource = modifiedSource.replace(/css`/g, '`');
          modifiedSource = modifiedSource.replace(/html`/g, '`');
          return createLoaderResult(modifiedSource);
        }

        // Track which components were CTFE'd so we can fix their imports
        const ctfedComponents = new Set<string>();

        // Apply CTFE: actually execute generateHTML at compile time!
        let modifiedSource = source;
        const sortedCalls = [...componentCalls].sort((a, b) => b.startIndex - a.startIndex);

        for (const call of sortedCalls) {
          const componentDef = componentDefinitions.get(call.componentName);
          if (componentDef) {
            // TRUE CTFE: Execute the actual function at compile time!
            const compiledHTML = generateHTML({
              selector: componentDef.selector,
              props: call.props,
            });

            modifiedSource = modifiedSource.substring(0, call.startIndex) + compiledHTML + modifiedSource.substring(call.endIndex);
            ctfedComponents.add(call.componentName);
          }
        }

        // CRITICAL: Transform component imports to side-effect imports
        // After CTFE, component function calls are replaced with HTML strings,
        // making the named imports "unused" which causes tree-shaking to remove them.
        // This breaks the app because registerComponent() never runs.
        // Converting to side-effect imports preserves the custom element registration.
        const componentImports = findComponentImports(sourceFile, componentDefinitions);
        if (componentImports.length > 0) {
          modifiedSource = transformComponentImportsToSideEffects(modifiedSource, sourceFile, componentImports, ctfedComponents);
        }

        // Run reactive binding transformation BEFORE stripping tags (needs html` to find templates)
        if (extendsComponent(source)) {
          const transformed = transformComponentSource(modifiedSource, args.path);
          if (transformed) {
            modifiedSource = transformed;
          }
        }

        // Strip template tags - after CTFE and reactive binding
        modifiedSource = modifiedSource.replace(/css`/g, '`');
        modifiedSource = modifiedSource.replace(/html`/g, '`');

        return createLoaderResult(modifiedSource);
      } catch (error) {
        logger.error(NAME, `Error processing ${args.path}`, error);
        return undefined;
      }
    });
  },
};
