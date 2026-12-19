import { definePage, html } from 'thane';

export const UserPage = definePage('/users/:id', ({ route }) => html`<p class="pr-user">User ${route.params.id}</p>`);
