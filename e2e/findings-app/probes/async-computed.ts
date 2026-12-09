import { computed, defineComponent, effect, html, signal } from 'thane';
import { later, settings, size } from '../shared/async-store.js';
import { countCall, expose } from '../shared/expose.js';

// An async computed in a component: it follows a signal read after an `await`, keeps its value while it loads
// again and when it fails, is read by another async computed with `load()`, and is aborted with the component.
// One that a template shows has its `error()` shown too (THANE420); `unseen`, which an effect reads and nothing
// shows, has no reader of its `error()`.
export const AsyncComputedProbe = defineComponent('async-computed-probe', () => {
  const id = signal(1);
  const region = signal('eu');
  const down = signal(false);
  const signals: AbortSignal[] = [];

  const user = computed(async (signal) => {
    signals.push(signal);
    countCall('asyncComputed', 'user');
    const found = await later({ id: id(), teamId: id() * 10 }, signal);
    if (down()) throw new Error('user is down');
    return { ...found, region: region() };
  });
  const team = computed(async () => {
    const { teamId, region } = await user.load();
    return `team ${teamId} in ${region}`;
  });
  const both = computed(async () => {
    const [loaded, chosen] = await Promise.all([user.load(), settings.load()]);
    return `${loaded.id} ${chosen.theme} ${chosen.size}`;
  });
  const unseen = computed(async () => (await user.load()).id);
  effect(() => void unseen());

  expose('asyncComputed', { id, region, down, size, signals });
  return html`
    <p class="ac-user">${user()?.id ?? 'none'} ${user()?.region ?? ''}</p>
    <p class="ac-state">${user.loading() ? 'loading' : 'idle'}</p>
    <p class="ac-error">${String(user.error() ?? 'no error')}</p>
    <p class="ac-team">${team() ?? 'no team'}</p>
    <p class="ac-team-error">${String(team.error() ?? 'no error')}</p>
    <p class="ac-both">${both() ?? 'neither'}</p>
    <p class="ac-both-error">${String(both.error() ?? 'no error')}</p>
    <p class="ac-settings">${settings()?.theme ?? 'none'} ${settings()?.size ?? ''}</p>
    <button class="ac-reload" @click=${user.reload()}>Reload</button>
  `;
});
