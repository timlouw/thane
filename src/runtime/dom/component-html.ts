interface ComponentHTMLConfig {
  selector: string;
  props: Record<string, any>;
}

export const generateComponentHTML = (config: ComponentHTMLConfig): string => {
  const { selector, props } = config;

  const propsString = Object.entries(props)
    .map(([key, value]) => {
      const val = typeof value === 'string' ? value : JSON.stringify(value) || '';
      return `${key}="${val.replace(/"/g, '&quot;')}"`;
    })
    .join(' ');

  return `
      <${selector}
        ${propsString}>
      </${selector}>`;
};

export const createComponentHTMLSelector = <T extends Record<string, any>>(selector: string): ((props: T) => string) => {
  return (props: T) => generateComponentHTML({ selector, props });
};
