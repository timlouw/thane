export { consoleColors, ansi } from './colors.js';
export { logger } from './logger.js';

export { safeReadFile, collectFilesRecursively, directoryExists, toCamelCase, getContentType } from './file-utils.js';

export { applyEdits, removeCode, insertAt } from './source-editor.js';
export type { SourceEdit, CodeRemoval } from './source-editor.js';

export {
  createSourceFile,
  isFunctionCall,
  isRegisterComponentCall,
  isSignalCall,
  getSignalGetterName,
  extractRegisterComponentConfig,
  extractComponentDefinitions,
  extractPageSelector,
  findClassExtending,
  findComponentClass,
  findEnclosingClass,
  extractStaticValue,
  findSignalInitializers,
  isHtmlTemplate,
  isCssTemplate,
  extractTemplateContent,
} from './ast-utils.js';

export { sourceCache } from './cache.js';

export { processFileWithAST, shouldSkipPath, hasSignalPatterns, hasHtmlTemplates, extendsComponent, createLoaderResult } from './plugin-helper.js';
export type { ProcessResult, ProcessOptions } from './plugin-helper.js';

export { FN, CLASS, COMPONENT_TYPE, PROP, PLUGIN_NAME, BIND_FN, generateSelectorHTML } from './constants.js';
