import { definePage, html, repeat } from 'thane';
import { setMeta } from 'thane/router';

type Note = { title: string; lines: string[] };

/** A page that shows what it loads: the tests answer `/api/notes/…` */
export const NotePage = definePage(
  '/notes/:id',
  async ({ params }, signal) => {
    const response = await fetch(`/api/notes/${params.id}`, { signal });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Note ${params.id}: ${response.status}`);
    return (await response.json()) as Note;
  },
  ({ route, data }) => {
    setMeta({ title: data.title });
    return html`
      <section data-testid="note-page">
        <h2 data-testid="page-title">${data.title}</h2>
        <p data-testid="note-id">${route.params.id}</p>
        <ul style="padding-bottom: 1500px">
          ${repeat(data.lines, (line) => html`<li data-testid="note-line">${line}</li>`, { key: (line) => line })}
        </ul>
        <h3 id="end" data-testid="note-end">End</h3>
        <a data-testid="note-next" href="/notes/2">Next</a>
      </section>
    `;
  },
);
