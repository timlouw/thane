import { computed, defineComponent, html, signal, when } from 'thane';

export const PrHome = defineComponent(() => {
  const name = signal('');
  const agree = signal(false);
  const plan = signal('basic');
  const note = signal('');
  const saved = signal('');
  // Asked of a server, which a build does not reach: the page is written while this loads
  const tip = computed(async (signal) => {
    const response = await fetch('/api/tip', { signal });
    return (await response.json()) as string;
  });
  const save = () => saved(`saved ${name()}`);

  return html`
    <main>
      <h1 class="pr-title">Home</h1>
      <form class="pr-form" @submit.prevent=${save}>
        <input class="pr-name" name="name" bind:value=${name} />
        <input class="pr-agree" name="agree" type="checkbox" bind:checked=${agree} />
        <select class="pr-plan" name="plan" bind:value=${plan}>
          <option value="basic">Basic</option>
          <option value="pro">Pro</option>
        </select>
        <textarea class="pr-note" name="note" bind:value=${note}></textarea>
        <button class="pr-save">Save</button>
      </form>
      <output class="pr-name-out">${name()}</output>
      <output class="pr-agree-out">${agree() ? 'yes' : 'no'}</output>
      <output class="pr-plan-out">${plan()}</output>
      <output class="pr-note-out">${note()}</output>
      <output class="pr-saved">${saved()}</output>
      ${when(tip, (text) => html`<p class="pr-tip">${text}</p>`, {
        loading: html`<p class="pr-tip-loading">Loading tip</p>`,
        failed: html`<p class="pr-tip-failed">${tip.error()?.message}</p>`,
      })}
      <div class="pr-tall" style="height: 3000px"></div>
      <p class="pr-end" id="end">The end</p>
    </main>
  `;
});
