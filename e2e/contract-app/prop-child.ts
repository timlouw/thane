import { defineComponent, html, type Signal } from 'thane';
import { PropGrandchild } from './prop-grandchild.js';

type PropChildProps = {
  valueA: Signal<number>;
  valueB: Signal<number>;
};

export const PropChild = defineComponent<PropChildProps>('prop-child', ({ props }) => {
  const valueA = props.valueA;
  const valueB = props.valueB;

  return html`
    <div data-testid="prop-child-root">
      <span data-testid="prop-child-b">${valueB()}</span>
      <span data-testid="prop-child-static">child-static</span>
      ${PropGrandchild({ valueA: valueA })}
    </div>
  `;
});
