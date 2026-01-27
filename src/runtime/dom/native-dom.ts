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

export abstract class NativeComponent {
  static styles: string;
  static template?: HTMLTemplateElement;
  
  root: HTMLElement & { getElementById(id: string): HTMLElement | null };
  
  get shadowRoot(): HTMLElement & { getElementById(id: string): HTMLElement | null } {
    return this.root;
  }
  
  abstract render: () => string;
  initializeBindings?: () => void;
  
  constructor() {
    const el = document.createElement('div') as any;
    el.getElementById = (id: string): HTMLElement | null => {
      if (el.id === id) return el;
      return el.querySelector(`#${id}`);
    };
    this.root = el;
  }
}

export { NativeComponent as Component };

export const globalStyleManager = {
  register(..._styles: string[]): void {
  }
};

let componentIdCounter = 0;

let globalStyleEl: HTMLStyleElement | null = null;

const ensureGlobalStyleElement = (): HTMLStyleElement => {
  if (!globalStyleEl) {
    globalStyleEl = document.createElement('style');
    globalStyleEl.id = 'wcf-styles';
    document.head.appendChild(globalStyleEl);
  }
  return globalStyleEl;
};

const registeredStyles = new Set<string>();

export function registerGlobalStyles(...styles: string[]): void {
  const styleEl = ensureGlobalStyleElement();
  for (const css of styles) {
    if (!registeredStyles.has(css)) {
      registeredStyles.add(css);
      styleEl.textContent += css + '\n';
    }
  }
}

const componentFactories = new Map<string, () => NativeComponent>();

export function registerComponent<T extends ComponentProps>(
  config: CreateComponentConfig & { type: 'component' }, 
  component: InputComponent
): ComponentHTMLSelector<T>;

export function registerComponent(
  config: CreateComponentConfig & { type: 'page' }, 
  component: InputComponent
): PageHTMLSelector;

export function registerComponent<T extends ComponentProps>(
  config: CreateComponentConfig, 
  component: InputComponent
): ComponentHTMLSelector<T> | PageHTMLSelector {
  const { selector } = config;
  
  if (component.styles && !registeredStyles.has(selector)) {
    registeredStyles.add(selector);
    const styleEl = ensureGlobalStyleElement();
    const scopedStyles = component.styles
      .replace(/:host\b/g, `.${selector}`)
      .replace(/:host\(/g, `.${selector}(`);
    styleEl.textContent += `/* ${selector} */\n${scopedStyles}\n`;
  }
  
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
  
  componentFactories.set(selector, factory);
  
  if (config.type === 'page') {
    return `<${selector}></${selector}>` as PageHTMLSelector;
  } else {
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

export function mountComponent(
  pageSelector: PageHTMLSelector | string,
  target: HTMLElement = document.body
): NativeComponent | null {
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

export { mountComponent as mount };