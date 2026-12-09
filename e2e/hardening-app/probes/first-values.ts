import { defineComponent, html, signal } from 'thane';

// A signal's literal first value is in the static template. Each of these holds characters that markup reads as
// something else: a tag, a character reference, the end of an attribute's value, whitespace that collapses. The
// page shows the value itself. Nothing writes these signals before the button does, so what the page shows
// first is what the template holds.
export const FirstValues = defineComponent('hardening-first-values', () => {
  const tag = signal('<b>x</b> & more');
  const said = signal('say "hi" now');
  const its = signal("it's");
  const wide = signal('a  b');
  const lines = signal('one\ntwo');
  const pad = signal(' x ');
  const ent = signal('&lt; &amp;');
  const tick = signal('`${1}` C:\\dir');
  const count = signal(0);
  const change = () => {
    tag('<i>y</i>');
    said('"');
    its("'");
    wide('c   d');
    lines('1\n2');
    pad('  ');
    ent('&gt;');
    tick('`');
    count(count() + 1);
  };
  // The quotes around each attribute's value are what the probe is about
  // prettier-ignore
  return html`
    <div>
      <p class="fv-tag" title=${tag()}>${tag()}</p>
      <p class="fv-said" title=${said()} data-a="${said()}" data-b='${its()}'>${said()} ${its()}</p>
      <p class="fv-wide" title=${wide()}>${wide()}</p>
      <pre class="fv-lines">${lines()}</pre>
      <p class="fv-pad" title=${pad()}>[${pad()}]</p>
      <p class="fv-ent" title=${ent()}>${ent()}</p>
      <p class="fv-tick" title=${tick()}>${tick()}</p>
      <p class="fv-count" data-n=${count()}>${count()}</p>
      <button class="fv-change" @click=${change}>change</button>
    </div>
  `;
});
