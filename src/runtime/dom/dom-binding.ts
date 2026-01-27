import { type Signal, signal as createSignal } from '../signal/index.js';

type ComponentRoot = ShadowRoot | (HTMLElement & { getElementById(id: string): HTMLElement | null });

const KEY_CODES: Record<string, string[]> = {
  enter: ['Enter'],
  tab: ['Tab'],
  delete: ['Backspace', 'Delete'],
  esc: ['Escape'],
  escape: ['Escape'],
  space: [' '],
  up: ['ArrowUp'],
  down: ['ArrowDown'],
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
};

export const __setupEventDelegation = (root: ComponentRoot, eventMap: Record<string, Record<string, (event: Event) => void>>): (() => void) => {
  const cleanups: (() => void)[] = [];

  for (const eventType in eventMap) {
    const handlers = eventMap[eventType];
    const attrName = `data-evt-${eventType}`;

    const delegatedHandler = (event: Event) => {
      let target = event.target as Element | null;

      while (target && target !== (root as unknown as Element)) {
        if (target instanceof HTMLElement) {
          const handlerIdWithModifiers = target.getAttribute(attrName);
          if (handlerIdWithModifiers) {
            const parts = handlerIdWithModifiers.split(':');
            const handlerId = parts[0];
            if (!handlerId) continue;

            const handler = handlers?.[handlerId];
            if (handler) {
              if (parts.includes('self') && event.target !== target) {
                target = target.parentElement;
                continue;
              }

              if (event instanceof KeyboardEvent) {
                let keyMatched = true;
                for (let i = 1; i < parts.length; i++) {
                  const mod = parts[i];
                  const keyCodes = mod ? KEY_CODES[mod] : undefined;
                  if (keyCodes) {
                    keyMatched = keyCodes.includes(event.key);
                    if (!keyMatched) break;
                  }
                }
                if (!keyMatched) {
                  target = target.parentElement;
                  continue;
                }
              }

              if (parts.includes('prevent')) event.preventDefault();
              if (parts.includes('stop')) event.stopPropagation();

              handler.call(null, event);

              return;
            }
          }
        }
        target = target.parentElement;
      }
    };

    root.addEventListener(eventType, delegatedHandler, true);

    cleanups.push(() => {
      root.removeEventListener(eventType, delegatedHandler, true);
    });
  }

  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
};

const tempEl = document.createElement('template');

export const __findEl = (elements: Element[], id: string): Element | null => {
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (!el) continue;
    if (el.id === id) return el;
    if (el.getAttribute?.('data-bind-id') === id) return el;
    const foundById = el.querySelector?.(`#${id}`);
    if (foundById) return foundById;
    const foundByBindId = el.querySelector?.(`[data-bind-id="${id}"]`);
    if (foundByBindId) return foundByBindId;
  }
  return null;
};

const bindConditional = (
  root: ComponentRoot,
  id: string,
  template: string,
  initNested: () => (() => void)[],
  subscribe: (update: () => void) => (() => void)[],
  evalCondition: () => boolean,
): (() => void) => {
  let cleanups: (() => void)[] = [];
  let bindingsInitialized = false;

  const initialElement = root.getElementById(id);
  const initiallyShowing = initialElement?.tagName !== 'TEMPLATE';

  let contentEl: HTMLElement;
  if (initiallyShowing) {
    contentEl = initialElement as HTMLElement;
  } else {
    tempEl.innerHTML = template;
    contentEl = (tempEl.content.cloneNode(true) as DocumentFragment).firstElementChild as HTMLElement;
  }

  let currentlyShowing = initiallyShowing;

  if (initiallyShowing) {
    bindingsInitialized = true;
    cleanups = initNested();
  }

  const show = () => {
    if (currentlyShowing) return;
    currentlyShowing = true;
    const current = root.getElementById(id);
    if (current && contentEl) {
      current.replaceWith(contentEl);
      if (!bindingsInitialized) {
        bindingsInitialized = true;
        cleanups = initNested();
      }
    }
  };

  const hide = () => {
    if (!currentlyShowing) return;
    currentlyShowing = false;
    const current = root.getElementById(id);
    if (current) {
      const p = document.createElement('template');
      p.id = id;
      current.replaceWith(p);
    }
  };

  const update = () => {
    if (evalCondition()) {
      show();
    } else {
      hide();
    }
  };

  const unsubscribes = subscribe(update);
  update();

  return () => {
    for (let i = 0; i < unsubscribes.length; i++) unsubscribes[i]?.();
    for (let i = 0; i < cleanups.length; i++) cleanups[i]?.();
    cleanups = [];
  };
};

export const __bindIf = (root: ComponentRoot, signal: Signal<any>, id: string, template: string, initNested: () => (() => void)[]): (() => void) =>
  bindConditional(
    root,
    id,
    template,
    initNested,
    (update) => [signal.subscribe(update, true)],
    () => Boolean(signal()),
  );

export const __bindIfExpr = (root: ComponentRoot, signals: Signal<any>[], evalExpr: () => boolean, id: string, template: string, initNested: () => (() => void)[]): (() => void) =>
  bindConditional(root, id, template, initNested, (update) => signals.map((s) => s.subscribe(update, true)), evalExpr);

interface ManagedItem<T> {
  itemSignal: Signal<T>;
  el: Element;
  cleanups: (() => void)[];
}

type KeyFn<T> = (item: T, index: number) => string | number;

export const __bindRepeat = <T>(
  root: ComponentRoot,
  arraySignal: Signal<T[]>,
  anchorId: string,
  templateFn: (itemSignal: Signal<T>, index: number) => string,
  initItemBindings: (elements: Element[], itemSignal: Signal<T>, index: number) => (() => void)[],
  emptyTemplate?: string,
  itemEventHandlers?: Record<string, Record<string, (itemSignal: Signal<T>, index: number, e: Event) => void>>,
  keyFn?: KeyFn<T>,
): (() => void) => {
  const managedItems: ManagedItem<T>[] = [];
  
  const keyMap: Map<string | number, ManagedItem<T>> | null = keyFn ? new Map() : null;

  const anchor = root.getElementById(anchorId);
  if (!anchor) return () => {};

  const container = anchor.parentNode as ParentNode & Element;
  if (!container) return () => {};
  
  const containerParent = container.parentNode;
  const containerNextSibling = container.nextSibling;

  let emptyElement: Element | null = null;
  let emptyShowing = false;

  const showEmpty = () => {
    if (emptyShowing || !emptyTemplate) return;
    emptyShowing = true;
    tempEl.innerHTML = emptyTemplate;
    emptyElement = (tempEl.content.cloneNode(true) as DocumentFragment).firstElementChild;
    if (emptyElement) container.insertBefore(emptyElement, anchor);
  };

  const hideEmpty = () => {
    if (!emptyShowing || !emptyElement) return;
    emptyShowing = false;
    emptyElement.remove();
    emptyElement = null;
  };

  const createItem = (item: T, index: number, refNode: Node): ManagedItem<T> => {
    const itemSignal = createSignal(item);

    const html = templateFn(itemSignal, index);
    tempEl.innerHTML = html;
    const fragment = tempEl.content.cloneNode(true) as DocumentFragment;
    
    const el = fragment.firstElementChild!;
    const elements = [el];

    container.insertBefore(fragment, refNode);

    const cleanups = initItemBindings(elements, itemSignal, index);

    if (itemEventHandlers) {
      for (const eventType in itemEventHandlers) {
        const handlers = itemEventHandlers[eventType];
        const nested = el.querySelectorAll(`[data-evt-${eventType}]`);
        const targets: Element[] = [];
        if (el.hasAttribute(`data-evt-${eventType}`)) targets.push(el);
        for (let i = 0; i < nested.length; i++) {
          const nestedEl = nested[i];
          if (nestedEl) targets.push(nestedEl);
        }

        for (const target of targets) {
          const handlerId = target.getAttribute(`data-evt-${eventType}`)?.split(':')[0];
          if (handlerId && handlers?.[handlerId]) {
            const handler = handlers[handlerId];
            const listener = (e: Event) => handler(itemSignal, index, e);
            target.addEventListener(eventType, listener);
            cleanups.push(() => target.removeEventListener(eventType, listener));
          }
        }
      }
    }

    const managed = { itemSignal, el, cleanups };
    
    if (keyMap && keyFn) {
      keyMap.set(keyFn(item, index), managed);
    }
    
    return managed;
  };

  const removeItem = (managed: ManagedItem<T>) => {
    const cleanups = managed.cleanups;
    for (let i = 0, len = cleanups.length; i < len; i++) {
      cleanups[i]!();
    }
    managed.el.remove();
  };

  const clearAll = () => {
    const len = managedItems.length;
    if (len === 0) return;
    
    for (let i = 0; i < len; i++) {
      const cleanups = managedItems[i]!.cleanups;
      for (let j = 0, clen = cleanups.length; j < clen; j++) {
        cleanups[j]!();
      }
    }
    
    const firstEl = managedItems[0]?.el;
    if (firstEl) {
      const range = document.createRange();
      range.setStartBefore(firstEl);
      range.setEndBefore(anchor);
      range.deleteContents();
    }
    
    managedItems.length = 0;
    
    if (keyMap) {
      keyMap.clear();
    }
  };

  const bulkCreate = (items: T[], startIndex: number = 0) => {
    const count = items.length;
    
    const shouldDetach = count >= 100 && containerParent;
    
    if (shouldDetach) {
      container.remove();
    }
    
    for (let i = 0; i < count; i++) {
      const managed = createItem(items[i]!, startIndex + i, anchor);
      managedItems.push(managed);
    }
    
    if (shouldDetach && containerParent) {
      containerParent.insertBefore(container, containerNextSibling);
    }
  };

  const reconcile = (newItems: T[]) => {
    const newLength = newItems?.length ?? 0;
    const oldLength = managedItems.length;

    if (newLength === 0) {
      clearAll();
      showEmpty();
      return;
    }
    hideEmpty();

    if (keyMap && keyFn) {
      
      if (oldLength === newLength + 1) {
        let removedIdx = -1;
        
        for (let i = 0; i < newLength; i++) {
          const newKey = keyFn(newItems[i]!, i);
          const oldKey = keyFn(managedItems[i]!.itemSignal(), i);
          if (newKey !== oldKey) {
            removedIdx = i;
            break;
          }
        }
        
        if (removedIdx === -1) {
          removedIdx = oldLength - 1;
        }
        
        const removedManaged = managedItems[removedIdx]!;
        const removedKey = keyFn(removedManaged.itemSignal(), removedIdx);
        
        let isActualRemoval = true;
        for (let i = removedIdx; i < newLength; i++) {
          if (keyFn(newItems[i]!, i) === removedKey) {
            isActualRemoval = false;
            break;
          }
        }
        
        if (isActualRemoval) {
          removeItem(removedManaged);
          
          keyMap.delete(removedKey);
          
          for (let i = removedIdx; i < oldLength - 1; i++) {
            managedItems[i] = managedItems[i + 1]!;
          }
          managedItems.length = oldLength - 1;
          
          return;
        }
      }
      
      if (oldLength === newLength) {
        let allKeysExist = true;
        for (let i = 0; i < newLength && allKeysExist; i++) {
          const key = keyFn(newItems[i]!, i);
          if (!keyMap.has(key)) {
            allKeysExist = false;
          }
        }
        
        if (allKeysExist) {
          const newManagedItems: ManagedItem<T>[] = [];
          let mismatchCount = 0;
          let mismatch1 = -1, mismatch2 = -1;
          
          for (let i = 0; i < newLength; i++) {
            const newItem = newItems[i]!;
            const key = keyFn(newItem, i);
            const existing = keyMap.get(key)!;
            
            if (existing.itemSignal() !== newItem) {
              existing.itemSignal(newItem);
            }
            
            if (managedItems[i] !== existing) {
              mismatchCount++;
              if (mismatchCount === 1) mismatch1 = i;
              else if (mismatchCount === 2) mismatch2 = i;
            }
            
            newManagedItems.push(existing);
          }
          
          if (mismatchCount === 0) {
            return;
          }
          
          if (mismatchCount === 2 &&
              managedItems[mismatch1] === newManagedItems[mismatch2] &&
              managedItems[mismatch2] === newManagedItems[mismatch1]) {
            const el1 = newManagedItems[mismatch1]!.el;
            const el2 = newManagedItems[mismatch2]!.el;
            
            const next1 = el1.nextSibling;
            const next2 = el2.nextSibling;
            
            if (next1 === el2) {
              container.insertBefore(el2, el1);
            } else if (next2 === el1) {
              container.insertBefore(el1, el2);
            } else {
              container.insertBefore(el1, next2);
              container.insertBefore(el2, next1);
            }
            
            managedItems[mismatch1] = newManagedItems[mismatch1]!;
            managedItems[mismatch2] = newManagedItems[mismatch2]!;
            return;
          }
          
          let currentEl: Element | null = managedItems[0]?.el || null;
          for (let i = 0; i < newLength; i++) {
            const wanted = newManagedItems[i]!.el;
            if (wanted === currentEl) {
              currentEl = currentEl?.nextElementSibling || null;
            } else {
              container.insertBefore(wanted, currentEl);
            }
          }
          
          managedItems.length = 0;
          for (let i = 0; i < newLength; i++) {
            managedItems.push(newManagedItems[i]!);
          }
          return;
        }
      }
      
      if (oldLength > 0 && oldLength === newLength) {
        const firstNewKey = keyFn(newItems[0]!, 0);
        if (!keyMap.has(firstNewKey)) {
          const lastNewKey = keyFn(newItems[newLength - 1]!, newLength - 1);
          if (!keyMap.has(lastNewKey)) {
            clearAll();
            bulkCreate(newItems);
            return;
          }
        }
      }
      
      const newKeys = new Set<string | number>();
      for (let i = 0; i < newLength; i++) {
        newKeys.add(keyFn(newItems[i]!, i));
      }
      
      const toRemove: number[] = [];
      for (let i = 0; i < oldLength; i++) {
        const managed = managedItems[i]!;
        const key = keyFn(managed.itemSignal(), i);
        if (!newKeys.has(key)) {
          toRemove.push(i);
          keyMap.delete(key);
        }
      }
      
      for (let i = toRemove.length - 1; i >= 0; i--) {
        const idx = toRemove[i]!;
        removeItem(managedItems[idx]!);
        managedItems.splice(idx, 1);
      }
      
      const newManagedItems: ManagedItem<T>[] = [];
      
      for (let i = 0; i < newLength; i++) {
        const newItem = newItems[i]!;
        const key = keyFn(newItem, i);
        const existing = keyMap.get(key);
        
        if (existing) {
          if (existing.itemSignal() !== newItem) {
            existing.itemSignal(newItem);
          }
          newManagedItems.push(existing);
        } else {
          const refNode = i < managedItems.length ? managedItems[i]!.el : anchor;
          const managed = createItem(newItem, i, refNode);
          newManagedItems.push(managed);
        }
      }
      
      let currentEl: Element | null = newManagedItems[0]?.el.previousElementSibling?.nextElementSibling || container.firstElementChild;
      for (let i = 0; i < newLength; i++) {
        const wanted = newManagedItems[i]!.el;
        if (wanted === currentEl) {
          currentEl = currentEl?.nextElementSibling || null;
        } else {
          container.insertBefore(wanted, currentEl);
        }
      }
      
      managedItems.length = 0;
      for (let i = 0; i < newLength; i++) {
        managedItems.push(newManagedItems[i]!);
      }
      
      return;
    }

    if (oldLength > 0 && newLength > 0 && oldLength === newLength) {
      const firstChanged = managedItems[0]!.itemSignal() !== newItems[0];
      const lastChanged = managedItems[oldLength - 1]!.itemSignal() !== newItems[newLength - 1];
      
      if (firstChanged && lastChanged) {
        for (let i = 0; i < newLength; i++) {
          const managed = managedItems[i]!;
          if (managed.itemSignal() !== newItems[i]) {
            managed.itemSignal(newItems[i]!);
          }
        }
        return;
      }
    }

    const minLength = Math.min(oldLength, newLength);
    for (let i = 0; i < minLength; i++) {
      const managed = managedItems[i]!;
      if (managed.itemSignal() !== newItems[i]) {
        managed.itemSignal(newItems[i]!);
      }
    }

    if (newLength < oldLength) {
      for (let i = newLength; i < oldLength; i++) {
        removeItem(managedItems[i]!);
      }
      managedItems.length = newLength;
    }

    if (newLength > oldLength) {
      const itemsToAdd = newItems.slice(oldLength);
      bulkCreate(itemsToAdd, oldLength);
    }
  };

  reconcile(arraySignal());

  const unsubscribe = arraySignal.subscribe((items) => {
    reconcile(items);
  }, true);

  return () => {
    unsubscribe();
    hideEmpty();
    clearAll();
  };
};

export const __bindNestedRepeat = <P, T>(
  elements: Element[],
  parentSignal: Signal<P>,
  getArray: () => T[],
  anchorId: string,
  templateFn: (itemSignal: Signal<T>, index: number) => string,
  initItemBindings: (elements: Element[], itemSignal: Signal<T>, index: number) => (() => void)[],
  emptyTemplate?: string,
): (() => void) => {
  const anchor = __findEl(elements, anchorId);
  if (!anchor) return () => {};

  const container = anchor.parentNode as ParentNode;
  if (!container) return () => {};

  const managedItems: ManagedItem<T>[] = [];

  let emptyElement: Element | null = null;
  let emptyShowing = false;

  const showEmpty = () => {
    if (emptyShowing || !emptyTemplate) return;
    emptyShowing = true;
    tempEl.innerHTML = emptyTemplate;
    emptyElement = (tempEl.content.cloneNode(true) as DocumentFragment).firstElementChild;
    if (emptyElement) container.insertBefore(emptyElement, anchor);
  };

  const hideEmpty = () => {
    if (!emptyShowing || !emptyElement) return;
    emptyShowing = false;
    emptyElement.remove();
    emptyElement = null;
  };

  const createItem = (item: T, index: number, refNode: Node): ManagedItem<T> => {
    const itemSignal = createSignal(item);

    const html = templateFn(itemSignal, index);
    tempEl.innerHTML = html;
    const fragment = tempEl.content.cloneNode(true) as DocumentFragment;
    const el = fragment.firstElementChild!;
    const itemElements = [el];

    container.insertBefore(fragment, refNode);

    const cleanups = initItemBindings(itemElements, itemSignal, index);

    return { itemSignal, el, cleanups };
  };

  const removeItem = (managed: ManagedItem<T>) => {
    const cleanups = managed.cleanups;
    for (let i = 0, len = cleanups.length; i < len; i++) {
      cleanups[i]!();
    }
    managed.el.remove();
  };

  const reconcile = (newItems: T[]) => {
    const newLength = newItems?.length ?? 0;
    const oldLength = managedItems.length;

    if (newLength === 0) {
      for (let i = 0; i < oldLength; i++) {
        removeItem(managedItems[i]!);
      }
      managedItems.length = 0;
      showEmpty();
      return;
    }
    hideEmpty();

    const minLength = Math.min(oldLength, newLength);
    for (let i = 0; i < minLength; i++) {
      const managed = managedItems[i]!;
      if (managed.itemSignal() !== newItems[i]) {
        managed.itemSignal(newItems[i]!);
      }
    }

    if (newLength < oldLength) {
      for (let i = newLength; i < oldLength; i++) {
        removeItem(managedItems[i]!);
      }
      managedItems.length = newLength;
    }

    if (newLength > oldLength) {
      for (let i = oldLength; i < newLength; i++) {
        const managed = createItem(newItems[i]!, i, anchor);
        managedItems.push(managed);
      }
    }
  };

  reconcile(getArray());

  const unsubscribe = parentSignal.subscribe(() => {
    reconcile(getArray());
  }, true);

  return () => {
    unsubscribe();
    hideEmpty();
    for (let i = 0; i < managedItems.length; i++) {
      removeItem(managedItems[i]!);
    }
    managedItems.length = 0;
  };
};