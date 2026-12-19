/**
 * What an app built with `thane build --prerender` does with the content its page came with.
 *
 * A prerendered page holds what the app showed when the build opened it, so the browser paints it before the
 * app's script has arrived. The app then mounts as it does on any page, and its own content takes the place of
 * the page's in one step: nothing is adopted node by node, so nothing can disagree with what the app would have
 * made. The page's content stays on screen until the app's is complete (with routes: until the first route's
 * page has loaded), and what the user typed into a field meanwhile goes into the app's own field.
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
  /** The field's place in the target: the index of each element on the way down to it */
  path: number[];
  field: Field;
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
    const path: number[] = [];
    for (let at: Element = field; at !== target; at = at.parentElement!) {
      path.unshift([...at.parentElement!.children].indexOf(at));
    }
    typed.push({ path, field, focused });
  }
  return typed;
};

/**
 * Gives the app's own fields what the page's held: the field at the same place, when it is the same kind of field
 * with the same name. The events a user's typing fires go with it, so a signal bound to the field has the value.
 */
const giveTyped = (target: Element, typed: Typed[], [start, end]: [number | null, number | null]): void => {
  for (const { path, field, focused } of typed) {
    let own: Element | undefined = target;
    for (const index of path) own = own?.children[index];
    // The same element: a field of the page's own markup, which the app did not replace
    if (!own || own === field || own.tagName !== field.tagName) continue;
    const mine = own as Field;
    if (mine.type !== field.type || mine.name !== field.name) continue;
    let changed = false;
    if (isTicked(field)) {
      changed = (mine as HTMLInputElement).checked !== field.checked;
      (mine as HTMLInputElement).checked = field.checked;
    } else if ('options' in field) {
      [...field.options].forEach((option, index) => {
        const other = (mine as HTMLSelectElement).options[index];
        if (other && other.selected !== option.selected) {
          other.selected = option.selected;
          changed = true;
        }
      });
    } else {
      changed = mine.value !== field.value;
      mine.value = field.value;
    }
    if (changed) {
      mine.dispatchEvent(new Event('input', { bubbles: true }));
      mine.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (focused) focus(mine, start, end);
  }
};

/**
 * The step that puts the app's content in the place of the page's. `exchange` changes the DOM (it may be left
 * to the caller, which then does so before it returns to the browser); what was typed into the page's fields
 * goes into the app's once they are all mounted, the page is where the user had scrolled it, and the styles the
 * page carried for its content go, as the app has adopted its own.
 */
export const takeOver = (target: Element, exchange?: () => void): void => {
  const typed = typedIn(target);
  const selected = selection(document.activeElement!);
  const x = scrollX;
  const y = scrollY;
  exchange?.();
  for (const style of document.querySelectorAll('style[data-thane-prerender]')) style.remove();
  // A page served for another path than its own (a host's fallback) was hidden until now
  document.documentElement.style.visibility = '';
  queueMicrotask(() => {
    giveTyped(target, typed, selected);
    if (scrollX !== x || scrollY !== y) scrollTo(x, y);
  });
};

const after = (marker: Comment): ChildNode[] => {
  const nodes: ChildNode[] = [];
  for (let node = marker.nextSibling; node; node = node.nextSibling) nodes.push(node);
  return nodes;
};

/**
 * The page's content in a mount target: the nodes after the marker. A page that was not prerendered has no
 * marker and gets one with nothing after it, which is how the build's browser marks where the app's content
 * starts.
 */
export const pageContent = (target: Element): { marker: Comment; nodes: ChildNode[] } => {
  let marker = [...target.childNodes].find(
    (node): node is Comment => node.nodeType === 8 && (node as Comment).data === MARKER,
  );
  if (!marker) {
    marker = document.createComment(MARKER);
    target.append(marker);
  }
  return { marker, nodes: after(marker) };
};

/** The page's content while a shell mounts in its place, and how the user had left it (see makeRoom) */
let _room:
  | {
      marker: Comment;
      page: ChildNode[];
      active: HTMLElement | null;
      selected: [number | null, number | null];
      x: number;
      y: number;
    }
  | undefined;

/**
 * For a shell whose pages load after it: takes the page's content out of the target, so that the shell mounts
 * after the marker as it does on any page. `showLater()` follows it, before the browser paints.
 */
export const makeRoom = (target: Element): void => {
  const { marker, nodes: page } = pageContent(target);
  const active = document.activeElement as HTMLElement | null;
  _room = { marker, page, active, selected: active ? selection(active) : [null, null], x: scrollX, y: scrollY };
  for (const node of page) node.remove();
};

/**
 * Sets what the shell has mounted aside, and has the page's content on screen again as the user left it (the
 * field with the focus, the scroll). Gives the step that shows the shell's content instead (see takeOver), for
 * when the first route's page is there to go into it.
 */
export const showLater = (target: Element): (() => void) => {
  const { marker, page, active, selected, x, y } = _room!;
  _room = undefined;
  const own = after(marker);
  for (const node of own) node.remove();
  marker.after(...page);
  if (active?.isConnected && document.activeElement !== active) focus(active, ...selected);
  if (scrollX !== x || scrollY !== y) scrollTo(x, y);
  return () =>
    takeOver(target, () => {
      for (const node of page) node.remove();
      marker.after(...own);
    });
};
