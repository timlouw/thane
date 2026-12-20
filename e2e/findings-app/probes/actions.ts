import { action, computed, defineComponent, html, repeat, signal, when } from 'thane';
import { later } from '../shared/async-store.js';

type Item = { id: number; title: string };

/** After `ms` */
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** A reply that arrives a word at a time */
async function* words(): AsyncGenerator<string> {
  for (const word of ['Hello', ' there', ' world']) {
    await later(null);
    yield word;
  }
}

// Actions, and the optimistic values they show over an async computed. The value an action expects is on screen
// at once; when the action throws it is taken away, and when the action returns it stays until the computed has
// loaded again, so the screen goes from the expected value to the saved one with nothing between them.
export const ActionsProbe = defineComponent(() => {
  // What the requests read and write
  const server = { name: 'Ada', items: [{ id: 1, title: 'one' }] as Item[], nextId: 2 };

  const name = computed(async (signal) => later(server.name, signal));
  const rename = action(async (next: string) => {
    name.optimistic(next);
    await later(null);
    if (next === 'refused') throw new Error('The name was refused');
    // The server keeps a name in its own form: what loads is not what was expected
    server.name = next.toUpperCase();
  });

  const items = computed(async (signal) => later([...server.items], signal));
  // Two of these in flight show both of their items, each for as long as its own save takes
  const add = action(async (title: string, takes: number) => {
    items.optimistic((list) => [...list, { id: -takes, title: `${title}…` }]);
    await wait(takes);
    server.items.push({ id: server.nextId++, title });
  });

  // An action may write a signal after an `await`: here on each turn of a `for await`
  const reply = signal('');
  const ask = action(async () => {
    reply('');
    for await (const word of words()) reply(reply() + word);
  });

  return html`
    <section class="act-name">
      ${when(name, (n) => html`<h1 class="act-name-value" class:saving=${rename.pending()}>${n}</h1>`, {
        loading: html`<p class="act-name-loading">Loading…</p>`,
        failed: html`<p class="act-name-failed">${String(name.error())}</p>`,
      })}
      <button class="act-rename" @click=${rename('grace')}>Rename</button>
      <button class="act-refuse" @click=${rename('refused')}>Rename to a name that is refused</button>
      ${when(rename.error(), html`<p class="act-name-error">${String(rename.error())}</p>`)}
      ${when(name.error(), html`<p class="act-name-unread">${String(name.error())}</p>`)}
    </section>
    <section class="act-list">
      <ul>
        ${repeat(items() ?? [], (item) => html`<li class="act-item">${item.title}</li>`, { key: 'id' })}
      </ul>
      <button class="act-add-slow" @click=${add('two', 120)}>Add two, slowly</button>
      <button class="act-add-fast" @click=${add('three', 30)}>Add three</button>
      <b class="act-adding">${add.pending() ? 'saving' : 'saved'}</b>
      ${when(items.error(), html`<p class="act-list-failed">${String(items.error())}</p>`)}
      ${when(add.error(), html`<p class="act-add-error">${String(add.error())}</p>`)}
    </section>
    <section class="act-reply">
      <p class="act-reply-text">${reply()}</p>
      <button class="act-ask" @click=${ask()} disabled=${ask.pending()}>Ask</button>
      ${when(ask.error(), html`<p class="act-ask-error">${String(ask.error())}</p>`)}
    </section>
  `;
});
