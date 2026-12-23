/**
 * HTML Parser — Public API
 *
 * Re-exports all types and functions from the split parser modules.
 * Import from this file (or the parent utils/index) for the public API.
 */

// Types
export type { HtmlElement, BindingInfo, ParsedTemplate } from './types.js';

// Parser core
export { parseHtmlTemplate } from './parser-core.js';

// Binding detection
export type { BindingDetectionOptions, TemplateScope } from './binding-detection.js';
export {
  TRACKED,
  PROPS,
  findTemplateExpressions,
  extractSignalsFromExpression,
  attributesInOrder,
  valueLiteral,
  setTemplateScope,
  stripTemplateExpressions,
} from './binding-detection.js';

// Utilities
export type { ForeignRoot } from './html-utils.js';
export {
  SELECT_VALUE,
  walkElements,
  foreignContent,
  holdsHtml,
  foreignByName,
  foreignElement,
  attributeDomProperty,
  escapeTemplateLiteral,
  initialValueMarkup,
} from './html-utils.js';
