import { describe, expect, test } from 'bun:test';
import { hostTag } from './child-hosts.js';
import { transformDefineComponentSource } from './index.js';

let fileId = 0;
const compile = (children: string, template: string): string => {
  const source = `import { defineComponent, html, mount } from 'thane';
${children}
export const App = defineComponent(() => html\`${template}\`);
`;
  const out = transformDefineComponentSource(source, `/virtual/host-tag-${fileId++}.ts`);
  if (out === null) throw new Error('not compiled');
  return out;
};
const child = (name: string): string => `const ${name} = defineComponent(() => html\`<span>in</span>\`);`;

describe('The element a child component is mounted in', () => {
  test('is named by the selector, and by the selector with a hyphen when that is an element of HTML', () => {
    expect(hostTag('todo-item')).toBe('todo-item');
    expect(hostTag('card')).toBe('card');
    for (const name of ['dialog', 'link', 'input', 'select', 'button', 'header', 'image', 'template', 'title', 'a']) {
      expect(hostTag(name)).toBe(`${name}-`);
    }
  });

  test('a component declared under the name of an element of HTML is not mounted in that element', () => {
    const out = compile(
      child('Dialog') + child('Link') + child('Card'),
      '<div>${Dialog({})}${Link({})}${Card({})}</div>',
    );
    expect(out).toContain('<dialog-></dialog->');
    expect(out).toContain('</dialog->');
    expect(out).toContain('<link-></link->');
    expect(out).toContain('<card></card>');
    expect(out).not.toMatch(/<dialog[ >]|<link[ >]/);
    // Its class, which scopes its styles, is a name of Thane's own
    expect(out).toMatch(/__registerComponent(?:Lean)?\('_dialog'/);
  });

  test('a host that compiled code creates, where the parser keeps none in the template, has the same name', () => {
    const out = compile(child('Option'), '<select>${Option({})}</select>');
    expect(out).toContain("document.createElement('option-')");
  });
});
