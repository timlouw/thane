import { computed, defineComponent, signal, linked, html, when } from 'thane';
import { expose } from '../shared/expose.js';

/** The loaded user, which outlives the form that edits it */
const user = signal({ id: 1, name: 'ada' });

// A field that starts from a prop: its draft is the prop's value again when a signal the prop reads changes
const NickField = defineComponent<{ nick: string }>('hardening-linked-nick', ({ props }) => {
  const draft = linked(() => props.nick);
  return html`<label><input class="lf-nick" bind:value=${draft} /> <i class="lf-nick-out">${draft()}</i></label>`;
});

// A form whose field starts from the loaded user: the linked signal keeps what is typed until the user changes,
// and stops following the user when the form is destroyed. One child's prop reads the user, and the other's a
// computed, which changes only when its value does.
const EditForm = defineComponent('hardening-linked-form', () => {
  const name = linked(() => user().name);
  const short = computed(() => user().name.slice(0, 2));
  expose('linkedForm', { name });
  return html`<form>
    <input class="lf-name" bind:value=${name} />
    <p class="lf-out">${user().name} / ${name()}</p>
    <div class="lf-direct">${NickField({ nick: user().name.slice(0, 2) })}</div>
    <div class="lf-computed">${NickField({ nick: short() })}</div>
  </form>`;
});

export const LinkedField = defineComponent('hardening-linked-field', () => {
  const open = signal(true);
  const subscribers = () => (user as unknown as { _s: unknown[] })._s.filter((s) => s !== null).length;
  expose('linkedField', { open, user, subscribers });
  return html`<div>${when(open(), html`${EditForm()}`)}</div>`;
});
