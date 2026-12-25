import { definePage, html } from 'thane';

export const UserPage = definePage(
  '/users/:id',
  ({ route }) => html`
    <div>
      <p class="pr-user">User ${route.params.id}</p>
      <div style="height: 3000px"></div>
      <p class="pr-posts" id="posts">Posts</p>
    </div>
  `,
);
