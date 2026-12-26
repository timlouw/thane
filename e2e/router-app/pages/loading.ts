import { css, definePage, html, when } from 'thane';

/** One loading page for every route: it is told which one is on its way */
export const LoadingPage = definePage('loading', ({ route }) => ({
  template: html`
    <p data-testid="loading-page">Loading ${route.title || route.pattern} ${route.params.id} at ${route.path}</p>
    ${when(route.pattern === '/notes/:id', html`<small data-testid="loading-note">A note takes a moment</small>`)}
  `,
  styles: css`
    :host {
      width: auto;
      height: auto;
      margin: 0;
      border: 0;
      background: rgb(255 255 255 / 80%);
    }
  `,
}));
