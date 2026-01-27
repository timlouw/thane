import { registerGlobalStyles, mountComponent } from '../runtime/dom/index.js';

type PageComponent = `<${string}></${string}>`;

interface MountOptions {
  target?: Element | null;
  styles?: string[];
}

export function mount(component: PageComponent, options: MountOptions = {}): void {
  const { target = document.body, styles = [] } = options;

  if (styles.length > 0) {
    registerGlobalStyles(...styles);
  }

  const match = component.match(/^<([a-z][a-z0-9-]*)>/i);
  if (!match?.[1] || !target) return;

  mountComponent(component, target as HTMLElement);
}
