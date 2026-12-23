/**
 * A `${…}` in the content of an element whose content is text (`<textarea>`, `<title>`, `<style>`, `<script>`) is
 * THANE009: the markers of a binding are characters there, so there is no node to bind. It was reported as
 * THANE202, the code of a bug in the compiler.
 */
import { describe, expect, test } from 'bun:test';
import { ErrorCode, TemplateError } from '../../errors.js';
import { transformDefineComponentSource } from './index.js';

let fileId = 0;
const NAMES = { components: new Map(), fragments: new Map() };
const compile = (template: string): string | null =>
  transformDefineComponentSource(
    `import { defineComponent, html, signal, when, repeat } from 'thane';
export const App = defineComponent(() => {
  const note = signal('a');
  const on = signal(true);
  const items = signal(['a']);
  return { template: html\`${template}\` };
});
`,
    `/virtual/text-element-${fileId++}.ts`,
    NAMES,
  );
const refused = (template: string): TemplateError => {
  try {
    compile(template);
  } catch (error) {
    if (error instanceof TemplateError) return error;
    throw error;
  }
  throw new Error(`compiled: ${template}`);
};

describe('THANE009: a value in the content of an element whose content is text', () => {
  const problem = (tag: string): string =>
    `A \`\${…}\` is written in the content of a \`<${tag}>\`, which the browser reads as text: nothing there can be bound.`;

  test('a text binding in a textarea, with the value to bind as its fix', () => {
    for (const template of [
      '<textarea>${note()}</textarea>',
      '<div><textarea>before ${note()} after</textarea></div>',
    ]) {
      const error = refused(template);
      expect(error.code).toBe(ErrorCode.TEMPLATE_STRUCTURE);
      expect(error.problem).toBe(problem('textarea'));
      expect(error.fix).toBe(
        'Bind its value in the tag: `<textarea value=${note()}></textarea>`, or `bind:value=${note}` for a signal it writes.',
      );
      expect(error.near).toBe('<textarea');
    }
  });

  test('a when() and a repeat() there are the same error', () => {
    expect(refused('<textarea>${when(on(), html`<b>x</b>`)}</textarea>').code).toBe(ErrorCode.TEMPLATE_STRUCTURE);
    expect(refused('<textarea>${repeat(items(), (i) => html`<b>${i}</b>`)}</textarea>').code).toBe(
      ErrorCode.TEMPLATE_STRUCTURE,
    );
  });

  test('a title, a style and a script, each with what to write instead', () => {
    const title = refused('<title>${note()}</title>');
    expect(title.problem).toBe(problem('title'));
    expect(title.fix).toContain('`setMeta({ title })`');
    const style = refused('<style>p { color: ${note()}; }</style>');
    expect(style.problem).toBe(problem('style'));
    expect(style.fix).toContain("the component's `styles`");
    const script = refused('<script>${note()}</script>');
    expect(script.problem).toBe(problem('script'));
    expect(script.fix).toBe(
      'Take the `${…}` out of the `<script>`: a template binds the content and the attributes of elements.',
    );
  });

  test('a noscript, at any depth in it', () => {
    for (const template of [
      '<noscript>${note()}</noscript>',
      '<div><noscript><p title=${note()}>x</p></noscript></div>',
      '<noscript><p>${when(on(), html`<b>x</b>`)}</p></noscript>',
      '<noscript><ul>${repeat(items(), (i) => html`<li>${i}</li>`)}</ul></noscript>',
    ]) {
      const error = refused(template);
      expect(error.code).toBe(ErrorCode.TEMPLATE_STRUCTURE);
      expect(error.problem).toBe(problem('noscript'));
      expect(error.fix).toContain('index.html');
    }
    expect(compile('<noscript><p>Needs scripts</p></noscript><p>${note()}</p>')).toContain('<noscript>');
  });

  test('what is bound in the tag, text that is written out, and a binding beside the element all compile', () => {
    for (const template of [
      '<textarea value=${note()}></textarea>',
      '<textarea bind:value=${note}></textarea>',
      '<textarea class=${note()}>written out</textarea>',
      '<p>${note()}</p><textarea>written out</textarea>',
      '<pre>${note()}</pre>',
    ]) {
      expect(compile(template)).toContain('__registerComponent');
    }
  });
});
