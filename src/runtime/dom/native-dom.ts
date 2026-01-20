/**
 * Native DOM Runtime (No Web Components)
 * 
 * This provides the same API as shadow-dom.ts but compiles to native DOM elements
 * instead of Web Components with Shadow DOM.
 * 
 * ## Benefits:
 * - No custom element registration overhead
 * - No Shadow DOM boundary crossing for events
 * - Direct DOM manipulation like vanillajs
 * - Better benchmark performance
 * 
 * ## Differences from Shadow DOM version:
 * - Components render into a plain `<div>` wrapper (or specified element)
 * - Styles are scoped using auto-generated class prefixes
 * - No style encapsulation (global CSS affects components)
 * - No slot support
 */

type LowercaseString = `${Lowercase<string>}`;
type ValidComponentSelector = `${LowercaseString}-${LowercaseString}`;

interface CreateComponentConfig {
  selector: ValidComponentSelector;
  type: 'page' | 'component';
}

interface InputComponent {
  new (...params: any[]): NativeComponent;
  styles: string;
  template?: HTMLTemplateElement;
}

type ComponentProps = Record<string, any>;
type ComponentHTMLSelector<T> = (props: T) => string;
type PageHTMLSelector = `<${ValidComponentSelector}></${ValidComponentSelector}>`;

/**
 * Base class for native components (no HTMLElement inheritance)
 */
export abstract class NativeComponent {
  static styles: string;
  static template?: HTMLTemplateElement;
  
  // The root element this component renders into
  root: HTMLElement & { getElementById(id: string): HTMLElement | null };
  
  // Alias for compatibility - points to root element
  get shadowRoot(): HTMLElement & { getElementById(id: string): HTMLElement | null } {
    return this.root;
  }
  
  abstract render: () => string;
  initializeBindings?: () => void;
  
  constructor() {
    const el = document.createElement('div') as any;
    // Add getElementById method to the root element for compatibility with dom-binding
    el.getElementById = (id: string): HTMLElement | null => {
      if (el.id === id) return el;
      return el.querySelector(`#${id}`);
    };
    this.root = el;
  }
}

// Alias for drop-in compatibility
export { NativeComponent as Component };

// Simple globalStyleManager for API compatibility
export const globalStyleManager = {
  register(..._styles: string[]): void {
    // In native mode, styles are registered via registerGlobalStyles
  }
};

// Counter for generating unique component IDs
let componentIdCounter = 0;

// Global style element for all component styles
let globalStyleEl: HTMLStyleElement | null = null;

/**
 * Ensures the global style element exists
 */
const ensureGlobalStyleElement = (): HTMLStyleElement => {
  if (!globalStyleEl) {
    globalStyleEl = document.createElement('style');
    globalStyleEl.id = 'wcf-styles';
    document.head.appendChild(globalStyleEl);
  }
  return globalStyleEl;
};

// Track registered component styles to avoid duplicates
const registeredStyles = new Set<string>();

/**
 * Registers global CSS styles.
 * In native mode, these are added directly to the document head.
 */
export function registerGlobalStyles(...styles: string[]): void {
  const styleEl = ensureGlobalStyleElement();
  for (const css of styles) {
    if (!registeredStyles.has(css)) {
      registeredStyles.add(css);
      styleEl.textContent += css + '\n';
    }
  }
}

// Store component factories for mounting
const componentFactories = new Map<string, () => NativeComponent>();

// OVERLOAD For 'component' type, return a callable function that accepts props
export function registerComponent<T extends ComponentProps>(
  config: CreateComponentConfig & { type: 'component' }, 
  component: InputComponent
): ComponentHTMLSelector<T>;

// OVERLOAD For 'page' type, return a simple HTML template string  
export function registerComponent(
  config: CreateComponentConfig & { type: 'page' }, 
  component: InputComponent
): PageHTMLSelector;

/**
 * Registers a component and returns a factory/selector.
 * In native mode, this does NOT register a custom element.
 * Instead, it stores the component class for later instantiation.
 */
export function registerComponent<T extends ComponentProps>(
  config: CreateComponentConfig, 
  component: InputComponent
): ComponentHTMLSelector<T> | PageHTMLSelector {
  const { selector } = config;
  
  // Add component styles to global stylesheet (scoped with selector)
  if (component.styles && !registeredStyles.has(selector)) {
    registeredStyles.add(selector);
    const styleEl = ensureGlobalStyleElement();
    // Scope styles by replacing :host with the selector class
    const scopedStyles = component.styles
      .replace(/:host\b/g, `.${selector}`)
      .replace(/:host\(/g, `.${selector}(`);
    styleEl.textContent += `/* ${selector} */\n${scopedStyles}\n`;
  }
  
  // Create factory function
  const factory = (): NativeComponent => {
    const instance = new component() as NativeComponent;
    instance.root.className = selector;
    instance.root.setAttribute('data-wcf', selector);
    
    const ctor = component as typeof NativeComponent;
    if (ctor.template) {
      instance.root.appendChild(ctor.template.content.cloneNode(true));
      instance.render();
    } else {
      instance.root.innerHTML = instance.render();
    }
    
    if (instance.initializeBindings) {
      instance.initializeBindings();
    }
    
    return instance;
  };
  
  // Store factory for mount()
  componentFactories.set(selector, factory);
  
  if (config.type === 'page') {
    return `<${selector}></${selector}>` as PageHTMLSelector;
  } else {
    // Return a function that generates placeholder HTML
    // The placeholder will be hydrated when the parent component mounts
    return (props: T) => {
      const propsString = Object.entries(props)
        .map(([key, value]) => {
          const val = typeof value === 'string' ? value : JSON.stringify(value) || '';
          return `${key}="${val.replace(/"/g, '&quot;')}"`;
        })
        .join(' ');
      return `<div data-wcf-component="${selector}" ${propsString}></div>`;
    };
  }
}

/**
 * Mounts a page component to the DOM.
 * This is called at app startup.
 */
export function mountComponent(
  pageSelector: PageHTMLSelector | string,
  target: HTMLElement = document.body
): NativeComponent | null {
  // Extract selector from the PageHTMLSelector string
  const match = pageSelector.match(/<([^>]+)>/);
  if (!match) return null;
  
  const selector = match[1]!;
  const factory = componentFactories.get(selector);
  
  if (!factory) {
    console.error(`Component not found: ${selector}`);
    return null;
  }
  
  const instance = factory();
  target.appendChild(instance.root);
  
  return instance;
}

// Export for bootstrap compatibility
export { mountComponent as mount };
