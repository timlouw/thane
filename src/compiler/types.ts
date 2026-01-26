export type Application = 'client' | 'admin';

export type Environment = 'dev' | 'prod';

export interface ComponentDefinition {
  name: string;
  selector: string;
  filePath: string;
}

export interface PageSelectorInfo {
  importPath: string;
  selector: string;
}

export interface RouteObject {
  importPath: string;
  lastPropEnd: number;
  needsComma: boolean;
}

export interface TemplateInfo {
  node: import('typescript').TaggedTemplateExpression;
  expressions: SignalExpression[];
  templateStart: number;
  templateEnd: number;
}

export interface ReactiveBinding {
  signalName: string;
  elementSelector: string;
  propertyType: 'style' | 'attribute' | 'innerText';
  property?: string;
}

export interface SignalExpression {
  signalName: string;
  fullExpression: string;
  start: number;
  end: number;
}

export interface TemplateEdit {
  type: 'remove' | 'replace' | 'insertId';
  start: number;
  end: number;
  content?: string;
  elementId?: string;
}

export interface ImportInfo {
  namedImports: string[];
  moduleSpecifier: string;
  start: number;
  end: number;
  quoteChar: string;
}

export interface CodeRemoval {
  start: number;
  end: number;
  description: string;
}

/**
 * Source edit operation
 */
export interface SourceEdit {
  start: number;
  end: number;
  replacement: string;
}
