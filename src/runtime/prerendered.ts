/**
 * What an app built with `thane build --prerender` does with the content its page came with.
 *
 * A prerendered page holds what the app showed when the build opened it, so the browser paints it before the
 * app's script has arrived. The app then mounts as it does on any page, and its own content takes the place of
 * the page's in one step: nothing is adopted node by node, so nothing can disagree with what the app would have
 * made. With routes, a shell takes the place of the page's shell at once, and what the page shows in the outlet
 * stays there until the first route's page has loaded. What the user typed into a field meanwhile goes into the
 * app's own field.
 *
 * Every use of this module is behind `__THANE_PRERENDER__`, which only such a build sets: an app built without
 * the option holds none of it.
 */

/** The comment the app's content follows in its mount target: the build's browser puts it there, the page keeps it */
const MARKER = 'thane-prerender';

/**
 * Keeps a stylesheet's text on the sheet. The build's browser reads it from there (cli/prerender/page.ts): the
 * rules a browser gives back are its own longer writing of them, and the page should carry the text as written.
 */
export const keepText = (sheet: CSSStyleSheet, css: string): void => {
  (sheet as CSSStyleSheet & { thaneCss?: string }).thaneCss = css;
};

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

interface Typed {
  /** The field's place in the target: the index and the tag of each element on the way down to it */
  path: [index: number, tag: string][];
  field: Field;
  /** The user typed, ticked or chose in it: a field that only has the focus keeps the app's own value */
  changed: boolean;
  focused: boolean;
}

const isTicked = (field: Field): field is HTMLInputElement => /^(checkbox|radio)$/.test(field.type);

/** Gives a field the focus, with the selection another one had (or itself, before it left the document) */
const focus = (field: HTMLElement, start: number | null, end: number | null): void => {
  field.focus({ preventScroll: true });
  try {
    (field as HTMLInputElement).setSelectionRange(start, end);
  } catch {
    /* a field without a text selection (a checkbox, a select, an email field) */
  }
};

/** The selection of a field, where it has one */
const selection = (field: Element): [number | null, number | null] => {
  try {
    return [(field as HTMLInputElement).selectionStart ?? null, (field as HTMLInputElement).selectionEnd ?? null];
  } catch {
    return [null, null];
  }
};

/** The fields in `target` that hold something the user typed, ticked or chose, and the one with the focus */
const typedIn = (target: Element): Typed[] => {
  const typed: Typed[] = [];
  for (const field of target.querySelectorAll<Field>('input,textarea,select')) {
    const focused = field === document.activeElement;
    const changed = isTicked(field)
      ? field.checked !== field.defaultChecked
      : 'options' in field
        ? [...field.options].some((option) => option.selected !== option.defaultSelected)
        : field.value !== field.defaultValue;
    if (!changed && !focused) continue;
    const path: Typed['path'] = [];
    for (let at: Element = field; at !== target; at = at.parentElement!) {
      path.unshift([[...at.parentElement!.children].indexOf(at), at.tagName]);
    }
    typed.push({ path, field, changed, focused });
  }
  return typed;
};

/**
 * Gives the app's own fields what the user put into the page's: the field at the same place under the same
 * elements, when it is the same field (its type, name, id and placeholder). A page whose markup is not the app's
 * there keeps the app's value: nothing is put into another field. The events a user's typing fires go with it, so
 * a signal bound to the field has the value; a text field's `change` is left to the browser, which fires it when
 * the user leaves the field.
 */
const giveTyped = (target: Element, typed: Typed[], [start, end]: [number | null, number | null]): void => {
  for (const { path, field, changed, focused } of typed) {
    let own: Element | undefined = target;
    for (const [index, tag] of path) {
      own = own?.children[index];
      if (own?.tagName !== tag) own = undefined;
    }
    // The same element: a field of the page's own markup, which the app did not replace
    if (!own || own === field) continue;
    const mine = own as Field;
    if (
      mine.type !== field.type ||
      mine.name !== field.name ||
      mine.id !== field.id ||
      mine.getAttribute('placeholder') !== field.getAttribute('placeholder')
    ) {
      continue;
    }
    let given = false;
    if (!changed) {
      // Only the focus was the user's
    } else if (isTicked(field)) {
      given = (mine as HTMLInputElement).checked !== field.checked;
      (mine as HTMLInputElement).checked = field.checked;
    } else if ('options' in field) {
      const chosen = new Set([...field.selectedOptions].map((option) => option.value));
      for (const option of (mine as HTMLSelectElement).options) {
        if (option.selected !== chosen.has(option.value)) {
          option.selected = !option.selected;
          given = true;
        }
      }
    } else {
      given = mine.value !== field.value;
      mine.value = field.value;
    }
    if (given) {
      mine.dispatchEvent(new Event('input', { bubbles: true }));
      if (isTicked(field) || 'options' in field) mine.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (focused) focus(mine, start, end);
  }
};

/** The pieces of the page's content that are still on screen, each until the app's own content is there for it */
let _waiting = 0;

/**
 * Once nothing of the page's content is left: the styles the page carried for it go, as the app has adopted its
 * own, and a page served for another path than its own (a host's fallback), hidden until now, shows. It runs
 * after the script that mounted, so that a second `mount()` of that script has its say first.
 */
const settle = (): void => {
  if (_waiting) return;
  for (const style of document.querySelectorAll('style[data-thane-prerender]')) style.remove();
  document.documentElement.style.visibility = '';
};

/** A page served for another path than its own is hidden until the app shows that path (cli/prerender/page.ts) */
const isHidden = (): boolean => document.documentElement.style.visibility === 'hidden';

/**
 * The step that puts the app's content in the place of the page's. `exchange` changes the DOM (it may be left
 * to the caller, which then does so before it returns to the browser); what was typed into the page's fields
 * goes into the app's once they are all mounted, and the page is where the user had scrolled it. A hidden page
 * nobody has scrolled: the app's is where the router puts it, at the section its address names.
 */
export const takeOver = (target: Element, exchange?: () => void): void => {
  const typed = typedIn(target);
  const selected = selection(document.activeElement!);
  const x = scrollX;
  const y = scrollY;
  const hidden = isHidden();
  exchange?.();
  queueMicrotask(() => {
    giveTyped(target, typed, selected);
    if (!hidden && (scrollX !== x || scrollY !== y)) scrollTo(x, y);
    settle();
  });
};

/**
 * For content that stays until the app has its own for it (the first route's page): holds the page's styles for
 * it, and gives the step that hands `target` over. The step runs just before the app puts its content there,
 * or when it turns out that it never will (the router stops).
 */
export const takeLater = (target: Element): (() => void) => {
  _waiting++;
  return () => {
    _waiting--;
    takeOver(target);
  };
};

/**
 * The page's content in a mount target: the nodes after the marker. A page that was not prerendered has no
 * marker and gets one with nothing after it, which is how the build's browser marks where the app's content
 * starts.
 */
export const pageContent = (target: Element): ChildNode[] => {
  let marker = [...target.childNodes].find(
    (node): node is Comment => node.nodeType === 8 && (node as Comment).data === MARKER,
  );
  if (!marker) {
    marker = document.createComment(MARKER);
    target.append(marker);
  }
  const nodes: ChildNode[] = [];
  for (let node = marker.nextSibling; node; node = node.nextSibling) nodes.push(node);
  return nodes;
};

/** What a shell's mount found in its target, and how the user had left it (see holdPage) */
let _held:
  | {
      typed: Typed[];
      /** What the page shows in its outlet, and the classes the outlet has for it */
      outlet: Element | undefined;
      active: HTMLElement | null;
      selected: [number | null, number | null];
      x: number;
      y: number;
    }
  | undefined;

/**
 * For a shell whose pages load after it: takes the page's content out of the target, so that the shell mounts
 * after the marker as it does on any page. `placePage()` follows it, before the browser paints.
 */
export const holdPage = (target: Element): void => {
  const nodes = pageContent(target);
  const active = document.activeElement as HTMLElement | null;
  let outlet: Element | undefined;
  for (const node of nodes) {
    if (!outlet && node.nodeType === 1) {
      const element = node as Element;
      outlet = element.matches('router-outlet') ? element : (element.querySelector('router-outlet') ?? undefined);
    }
  }
  _held = {
    typed: typedIn(target),
    outlet,
    active,
    selected: active ? selection(active) : [null, null],
    x: scrollX,
    y: scrollY,
  };
  for (const node of nodes) node.remove();
};

/**
 * The shell is the app's own from here on, with what the user typed into the page's shell. What the page showed
 * in its outlet goes into the app's `outlet`, as the user left it (the field with the focus, the scroll), and
 * stays until the first route's page is there: the step this gives runs just before that page is mounted. A
 * page that was written for another path (it is hidden until now) shows nothing of that path's page.
 */
export const placePage = (target: Element, outlet: Element): (() => void) => {
  const { typed, outlet: written, active, selected, x, y } = _held!;
  _held = undefined;
  let classes: string[] = [];
  if (isHidden()) outlet.textContent = '';
  else if (written && !outlet.firstChild) {
    // The page's scoped styles name the outlet by the class of the page that was in it
    classes = [...written.classList].filter((name) => !outlet.classList.contains(name));
    outlet.classList.add(...classes);
    outlet.append(...written.childNodes);
  }
  // An outlet of the page itself (index.html), outside the shell, holds the page's content already. An empty one has
  // nothing to hand over
  const hand = outlet.firstChild ? takeLater(outlet) : undefined;
  giveTyped(target, typed, selected);
  if (active?.isConnected && document.activeElement !== active) focus(active, ...selected);
  if (scrollX !== x || scrollY !== y) scrollTo(x, y);
  queueMicrotask(settle);
  return () => {
    outlet.classList.remove(...classes);
    hand?.();
  };
};
