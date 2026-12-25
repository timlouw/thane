import { defineComponent, html } from 'thane';

export const PaNotFound = defineComponent(
  () => html`
    <div>
      <p class="pa-missing">No such page</p>
      <div style="height: 3000px"></div>
      <p class="pa-why" id="why">Why</p>
    </div>
  `,
);
