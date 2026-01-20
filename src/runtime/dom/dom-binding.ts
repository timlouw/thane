import { type Signal, signal as createSignal } from '../signal/index.js';

// ============================================================================
// Types
// ============================================================================

/**
 * Root element type that works with both Shadow DOM and native DOM modes.
 * In Shadow DOM mode: ShadowRoot
 * In Native DOM mode: HTMLElement with getElementById method
 */
type ComponentRoot = ShadowRoot | (HTMLElement & { getElementById(id: string): HTMLElement | null });

// ============================================================================
// Event Delegation System
// ============================================================================

/** Keyboard key codes for modifier support */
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

/**
 * Set up event delegation for a component's root element.
 * Attaches a single listener per event type at the root boundary,
 * then delegates to the appropriate handler based on data-evt-{id} attributes.
 *
 * Supports modifiers encoded in handler IDs:
 * - .stop - calls event.stopPropagation()
 * - .prevent - calls event.preventDefault()
 * - .self - only trigger if event.target is the element itself
 * - .once - remove handler after first invocation (handled at compile time)
 * - .{keyCode} - for keyboard events, only trigger on specific keys
 *
 * @param root - The root element to attach delegation listeners to
 * @param eventMap - Map of event types to handler maps (event type -> { handlerId -> handler })
 * @returns Cleanup function to remove all delegation listeners
 */
export const __setupEventDelegation = (root: ComponentRoot, eventMap: Record<string, Record<string, (event: Event) => void>>): (() => void) => {
  const cleanups: (() => void)[] = [];

  for (const eventType in eventMap) {
    const handlers = eventMap[eventType];
    const attrName = `data-evt-${eventType}`;

    const delegatedHandler = (event: Event) => {
      // Walk up from target to find the element with our data attribute
      let target = event.target as Element | null;

      while (target && target !== (root as unknown as Element)) {
        if (target instanceof HTMLElement) {
          const handlerIdWithModifiers = target.getAttribute(attrName);
          if (handlerIdWithModifiers) {
            // Parse handler ID and modifiers: "e0" or "e0:stop:prevent"
            const parts = handlerIdWithModifiers.split(':');
            const handlerId = parts[0];
            if (!handlerId) continue;

            const handler = handlers?.[handlerId];
            if (handler) {
              // Check .self modifier - only trigger if target matches
              if (parts.includes('self') && event.target !== target) {
                target = target.parentElement;
                continue;
              }

              // Check keyboard modifiers for keyboard events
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

              // Apply modifiers
              if (parts.includes('prevent')) event.preventDefault();
              if (parts.includes('stop')) event.stopPropagation();

              // Call the handler
              handler.call(null, event);

              // Stop walking up - we found and executed a handler
              return;
            }
          }
        }
        target = target.parentElement;
      }
    };

    // Use capture phase to ensure we catch all events, even those that don't bubble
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

// Reusable template element for parsing HTML
const tempEl = document.createElement('template');

/**
 * Shared element finder for nested bindings.
 * Searches within an array of elements for an element by ID or data-bind-id attribute.
 */
export const __findEl = (elements: Element[], id: string): Element | null => {
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (!el) continue;
    // Check standard id attribute
    if (el.id === id) return el;
    // Check data-bind-id attribute (used for item elements in repeat)
    if (el.getAttribute?.('data-bind-id') === id) return el;
    // Search descendants by id
    const foundById = el.querySelector?.(`#${id}`);
    if (foundById) return foundById;
    // Search descendants by data-bind-id
    const foundByBindId = el.querySelector?.(`[data-bind-id="${id}"]`);
    if (foundByBindId) return foundByBindId;
  }
  return null;
};

/**
 * Core conditional binding logic shared by __bindIf and __bindIfExpr
 */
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

  // Check initial state - determine if we start with content shown or hidden
  const initialElement = root.getElementById(id);
  const initiallyShowing = initialElement?.tagName !== 'TEMPLATE';

  // Get or create the content element
  let contentEl: HTMLElement;
  if (initiallyShowing) {
    contentEl = initialElement as HTMLElement;
  } else {
    tempEl.innerHTML = template;
    contentEl = (tempEl.content.cloneNode(true) as DocumentFragment).firstElementChild as HTMLElement;
  }

  let currentlyShowing = initiallyShowing;

  // If initially showing, initialize bindings immediately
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

  // Subscribe with skipInitial, then sync to current state
  const unsubscribes = subscribe(update);
  update();

  return () => {
    for (let i = 0; i < unsubscribes.length; i++) unsubscribes[i]?.();
    for (let i = 0; i < cleanups.length; i++) cleanups[i]?.();
    cleanups = [];
  };
};

/**
 * Bind conditional rendering to a single signal.
 */
export const __bindIf = (root: ComponentRoot, signal: Signal<any>, id: string, template: string, initNested: () => (() => void)[]): (() => void) =>
  bindConditional(
    root,
    id,
    template,
    initNested,
    (update) => [signal.subscribe(update, true)],
    () => Boolean(signal()),
  );

/**
 * Bind conditional rendering to a complex expression with multiple signals.
 */
export const __bindIfExpr = (root: ComponentRoot, signals: Signal<any>[], evalExpr: () => boolean, id: string, template: string, initNested: () => (() => void)[]): (() => void) =>
  bindConditional(root, id, template, initNested, (update) => signals.map((s) => s.subscribe(update, true)), evalExpr);

// ============================================================================
// Fine-Grained Repeat Binding (Signal-per-Item)
// ============================================================================

/**
 * Managed item state for fine-grained repeat
 * Optimized: store root element directly for O(1) DOM removal
 */
interface ManagedItem<T> {
  itemSignal: Signal<T>;
  el: Element; // Root element for O(1) removal
  cleanups: (() => void)[];
}

/**
 * Key extraction function type - enables keyed reconciliation for O(1) remove
 */
type KeyFn<T> = (item: T, index: number) => string | number;

/**
 * Fine-grained repeat binding that wraps each item in its own signal.
 *
 * ## Performance Optimizations (matching vanillajs-lite):
 * - Cached DOM element references (like vanillajs r.$label, r.$id pattern)
 * - Single element reference for O(1) removal
 * - Minimal closure allocations
 * - Direct DOM manipulation without intermediate abstractions
 * - **Keyed reconciliation** for O(1) single-item removal (when keyFn provided)
 *
 * @param root - Root element to render into (ShadowRoot or HTMLElement)
 * @param arraySignal - Signal containing the array
 * @param anchorId - ID of the template anchor element
 * @param templateFn - Function that generates HTML for each item (receives item signal)
 * @param initItemBindings - Function that sets up bindings for each item (receives item signal)
 * @param emptyTemplate - Optional template to show when array is empty
 * @param itemEventHandlers - Optional event handlers map for events inside repeat items
 * @param keyFn - Optional key extraction function for keyed reconciliation (enables O(1) remove)
 */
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
  // Managed items array - position matches array index
  const managedItems: ManagedItem<T>[] = [];
  
  // Key-to-ManagedItem map for O(1) lookup (only used when keyFn provided)
  const keyMap: Map<string | number, ManagedItem<T>> | null = keyFn ? new Map() : null;

  // Get anchor and container
  const anchor = root.getElementById(anchorId);
  if (!anchor) return () => {};

  const container = anchor.parentNode as ParentNode & Element;
  if (!container) return () => {};
  
  // Cache container's parent for detach/reattach optimization (like vanillajs-lite)
  const containerParent = container.parentNode;
  const containerNextSibling = container.nextSibling;

  // Empty state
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

  /**
   * Create a new managed item with its own signal
   * Optimized: minimal object allocation, single element reference
   */
  const createItem = (item: T, index: number, refNode: Node): ManagedItem<T> => {
    const itemSignal = createSignal(item);

    // Generate HTML with initial value
    const html = templateFn(itemSignal, index);
    tempEl.innerHTML = html;
    const fragment = tempEl.content.cloneNode(true) as DocumentFragment;
    
    // Get root element for O(1) removal (like vanillajs pattern)
    const el = fragment.firstElementChild!;
    const elements = [el];

    // Insert entire fragment at once
    container.insertBefore(fragment, refNode);

    // Initialize bindings (these subscribe to itemSignal)
    const cleanups = initItemBindings(elements, itemSignal, index);

    // Set up event handlers for this item (if any)
    if (itemEventHandlers) {
      for (const eventType in itemEventHandlers) {
        const handlers = itemEventHandlers[eventType];
        // Find all elements with data-evt-{eventType} attribute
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
    
    // Add to key map for O(1) lookup if using keyed reconciliation
    if (keyMap && keyFn) {
      keyMap.set(keyFn(item, index), managed);
    }
    
    return managed;
  };

  /**
   * Remove a managed item and cleanup - O(1) with single element reference
   */
  const removeItem = (managed: ManagedItem<T>) => {
    // Fast cleanup - iterate with for loop
    const cleanups = managed.cleanups;
    for (let i = 0, len = cleanups.length; i < len; i++) {
      cleanups[i]!();
    }
    // O(1) removal - single element like vanillajs r.remove()
    managed.el.remove();
  };

  /**
   * Fast bulk clear - uses Range API for O(1) DOM removal
   * Skips individual DOM removal since we're clearing everything at once
   */
  const clearAll = () => {
    const len = managedItems.length;
    if (len === 0) return;
    
    // Run signal subscription cleanups (event listeners auto-cleanup when DOM is removed)
    for (let i = 0; i < len; i++) {
      const cleanups = managedItems[i]!.cleanups;
      for (let j = 0, clen = cleanups.length; j < clen; j++) {
        cleanups[j]!();
      }
    }
    
    // Fast DOM clear using Range API - O(1) bulk removal like vanillajs textContent=''
    // Range.deleteContents() is much faster than looping through elements
    const firstEl = managedItems[0]?.el;
    if (firstEl) {
      const range = document.createRange();
      range.setStartBefore(firstEl);
      range.setEndBefore(anchor);
      range.deleteContents();
    }
    
    managedItems.length = 0;
    
    // Clear key map if using keyed reconciliation
    if (keyMap) {
      keyMap.clear();
    }
  };

  /**
   * Bulk create items with detach/reattach optimization.
   * Like vanillajs-lite: TBODY.remove() → insert all → TABLE.appendChild(TBODY)
   * Reduces layout thrashing for large inserts (>= 100 items)
   */
  const bulkCreate = (items: T[], startIndex: number = 0) => {
    const count = items.length;
    
    // Only detach for large batches (threshold: 100+ items)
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

  /**
   * Reconcile array changes - keyed or position-based approach
   * 
   * When keyFn is provided:
   * - O(1) single item removal by key lookup
   * - O(1) single item update by key lookup  
   * - Items maintain DOM identity across array changes
   * 
   * Without keyFn:
   * - Position-based reconciliation (original behavior)
   * - Items update signals when their position data changes
   */
  const reconcile = (newItems: T[]) => {
    const newLength = newItems?.length ?? 0;
    const oldLength = managedItems.length;

    // Handle empty state - use fast bulk clear
    if (newLength === 0) {
      clearAll();
      showEmpty();
      return;
    }
    hideEmpty();

    // =========================================================================
    // KEYED RECONCILIATION - optimized for common operations
    // =========================================================================
    if (keyMap && keyFn) {
      
      // -----------------------------------------------------------------------
      // FAST PATH: Single item removal (remove_row benchmark)
      // Instead of building a Set of all keys, we find the removal point by
      // walking arrays in parallel - O(removal_position) not O(n)
      // -----------------------------------------------------------------------
      if (oldLength === newLength + 1) {
        // Find where the arrays diverge
        let removedIdx = -1;
        
        // Walk until we find the first mismatch
        for (let i = 0; i < newLength; i++) {
          const newKey = keyFn(newItems[i]!, i);
          const oldKey = keyFn(managedItems[i]!.itemSignal(), i);
          if (newKey !== oldKey) {
            // Found divergence - the old item at position i was removed
            removedIdx = i;
            break;
          }
        }
        
        // If no divergence found in the loop, the last item was removed
        if (removedIdx === -1) {
          removedIdx = oldLength - 1;
        }
        
        // Verify this is actually a removal (not a replacement)
        const removedManaged = managedItems[removedIdx]!;
        const removedKey = keyFn(removedManaged.itemSignal(), removedIdx);
        
        // Check that the removed key doesn't exist in new items after the removal point
        let isActualRemoval = true;
        for (let i = removedIdx; i < newLength; i++) {
          if (keyFn(newItems[i]!, i) === removedKey) {
            isActualRemoval = false;
            break;
          }
        }
        
        if (isActualRemoval) {
          // O(1) DOM removal
          removeItem(removedManaged);
          
          // Remove from key map - O(1)
          keyMap.delete(removedKey);
          
          // Remove from managed array using copyWithin for better perf than splice
          // copyWithin is still O(n) but has better constant factors
          for (let i = removedIdx; i < oldLength - 1; i++) {
            managedItems[i] = managedItems[i + 1]!;
          }
          managedItems.length = oldLength - 1;
          
          return;
        }
      }
      
      // -----------------------------------------------------------------------
      // FAST PATH: Same length with all keys existing (swap/update)
      // When same length and all keys exist, it's either a reorder or in-place update
      // -----------------------------------------------------------------------
      if (oldLength === newLength) {
        // Quick check: do all new keys exist in old?
        let allKeysExist = true;
        for (let i = 0; i < newLength && allKeysExist; i++) {
          const key = keyFn(newItems[i]!, i);
          if (!keyMap.has(key)) {
            allKeysExist = false;
          }
        }
        
        if (allKeysExist) {
          // Build new managed items array and detect changes
          const newManagedItems: ManagedItem<T>[] = [];
          let mismatchCount = 0;
          let mismatch1 = -1, mismatch2 = -1;
          
          for (let i = 0; i < newLength; i++) {
            const newItem = newItems[i]!;
            const key = keyFn(newItem, i);
            const existing = keyMap.get(key)!;
            
            // Update signal if data changed (critical for update benchmark)
            if (existing.itemSignal() !== newItem) {
              existing.itemSignal(newItem);
            }
            
            // Track position mismatches for swap detection
            if (managedItems[i] !== existing) {
              mismatchCount++;
              if (mismatchCount === 1) mismatch1 = i;
              else if (mismatchCount === 2) mismatch2 = i;
            }
            
            newManagedItems.push(existing);
          }
          
          // CASE 1: Pure update - no DOM reordering needed
          if (mismatchCount === 0) {
            // managedItems already correct, no changes needed
            return;
          }
          
          // CASE 2: Simple swap - exactly 2 elements exchanged positions
          if (mismatchCount === 2 &&
              managedItems[mismatch1] === newManagedItems[mismatch2] &&
              managedItems[mismatch2] === newManagedItems[mismatch1]) {
            // Swap with just 2 DOM operations
            const el1 = newManagedItems[mismatch1]!.el;
            const el2 = newManagedItems[mismatch2]!.el;
            
            // Get references before any moves
            const next1 = el1.nextSibling;
            const next2 = el2.nextSibling;
            
            // Swap the elements efficiently
            if (next1 === el2) {
              // Adjacent: el1 -> el2, make it el2 -> el1
              container.insertBefore(el2, el1);
            } else if (next2 === el1) {
              // Adjacent: el2 -> el1, make it el1 -> el2
              container.insertBefore(el1, el2);
            } else {
              // Non-adjacent: swap positions
              container.insertBefore(el1, next2);
              container.insertBefore(el2, next1);
            }
            
            // Update managed items array
            managedItems[mismatch1] = newManagedItems[mismatch1]!;
            managedItems[mismatch2] = newManagedItems[mismatch2]!;
            return;
          }
          
          // CASE 3: General reorder - use forward iteration with minimal moves
          let currentEl: Element | null = managedItems[0]?.el || null;
          for (let i = 0; i < newLength; i++) {
            const wanted = newManagedItems[i]!.el;
            if (wanted === currentEl) {
              // Already in correct position, advance
              currentEl = currentEl?.nextElementSibling || null;
            } else {
              // Move wanted element to current position
              container.insertBefore(wanted, currentEl);
            }
          }
          
          // Update managed items array
          managedItems.length = 0;
          for (let i = 0; i < newLength; i++) {
            managedItems.push(newManagedItems[i]!);
          }
          return;
        }
      }
      
      // -----------------------------------------------------------------------
      // FAST PATH: Full replacement - all new keys, none match old
      // Much faster to clear and rebuild than diff when everything changes
      // -----------------------------------------------------------------------
      if (oldLength > 0 && oldLength === newLength) {
        // Quick check: does the first new key exist in old?
        const firstNewKey = keyFn(newItems[0]!, 0);
        if (!keyMap.has(firstNewKey)) {
          // Likely full replacement - verify by checking last key too
          const lastNewKey = keyFn(newItems[newLength - 1]!, newLength - 1);
          if (!keyMap.has(lastNewKey)) {
            // Full replacement detected - clear and rebuild with detach optimization
            clearAll();
            bulkCreate(newItems);
            return;
          }
        }
      }
      
      // -----------------------------------------------------------------------
      // GENERAL PATH: For other changes (add, replace, multi-item removal)
      // Build set of new keys for general diffing
      // -----------------------------------------------------------------------
      const newKeys = new Set<string | number>();
      for (let i = 0; i < newLength; i++) {
        newKeys.add(keyFn(newItems[i]!, i));
      }
      
      // Find items to remove (in old but not in new)
      const toRemove: number[] = [];
      for (let i = 0; i < oldLength; i++) {
        const managed = managedItems[i]!;
        const key = keyFn(managed.itemSignal(), i);
        if (!newKeys.has(key)) {
          toRemove.push(i);
          keyMap.delete(key);
        }
      }
      
      // Remove items from end to start to preserve indices
      for (let i = toRemove.length - 1; i >= 0; i--) {
        const idx = toRemove[i]!;
        removeItem(managedItems[idx]!);
        managedItems.splice(idx, 1);
      }
      
      // Now match remaining items to new positions and add new items
      const newManagedItems: ManagedItem<T>[] = [];
      
      for (let i = 0; i < newLength; i++) {
        const newItem = newItems[i]!;
        const key = keyFn(newItem, i);
        const existing = keyMap.get(key);
        
        if (existing) {
          // Reuse existing item - just update signal if needed
          if (existing.itemSignal() !== newItem) {
            existing.itemSignal(newItem);
          }
          newManagedItems.push(existing);
        } else {
          // Create new item
          const refNode = i < managedItems.length ? managedItems[i]!.el : anchor;
          const managed = createItem(newItem, i, refNode);
          newManagedItems.push(managed);
        }
      }
      
      // Handle DOM reordering if needed - use forward iteration with minimal moves
      let currentEl: Element | null = newManagedItems[0]?.el.previousElementSibling?.nextElementSibling || container.firstElementChild;
      for (let i = 0; i < newLength; i++) {
        const wanted = newManagedItems[i]!.el;
        if (wanted === currentEl) {
          currentEl = currentEl?.nextElementSibling || null;
        } else {
          container.insertBefore(wanted, currentEl);
        }
      }
      
      // Update managed items array
      managedItems.length = 0;
      for (let i = 0; i < newLength; i++) {
        managedItems.push(newManagedItems[i]!);
      }
      
      return;
    }

    // =========================================================================
    // POSITION-BASED RECONCILIATION (original behavior when no keyFn)
    // =========================================================================
    
    // Full replacement optimization: if replacing all rows with new data,
    // clear and rebuild is often faster than updating each signal
    if (oldLength > 0 && newLength > 0 && oldLength === newLength) {
      // Check if this looks like a full replacement (first item changed)
      // For partial updates, signals handle it efficiently
      const firstChanged = managedItems[0]!.itemSignal() !== newItems[0];
      const lastChanged = managedItems[oldLength - 1]!.itemSignal() !== newItems[newLength - 1];
      
      if (firstChanged && lastChanged) {
        // Likely a full replacement - update all signals
        for (let i = 0; i < newLength; i++) {
          const managed = managedItems[i]!;
          if (managed.itemSignal() !== newItems[i]) {
            managed.itemSignal(newItems[i]!);
          }
        }
        return;
      }
    }

    // Update existing items (just update their signals - DOM auto-updates)
    const minLength = Math.min(oldLength, newLength);
    for (let i = 0; i < minLength; i++) {
      const managed = managedItems[i]!;
      // Only update signal if value actually changed
      if (managed.itemSignal() !== newItems[i]) {
        managed.itemSignal(newItems[i]!);
      }
    }

    // Remove excess items from the end
    if (newLength < oldLength) {
      for (let i = newLength; i < oldLength; i++) {
        removeItem(managedItems[i]!);
      }
      managedItems.length = newLength;
    }

    // Add new items at the end - use bulk optimization for large inserts
    if (newLength > oldLength) {
      const itemsToAdd = newItems.slice(oldLength);
      bulkCreate(itemsToAdd, oldLength);
    }
  };

  // Initial render
  reconcile(arraySignal());

  // Subscribe to array changes
  const unsubscribe = arraySignal.subscribe((items) => {
    reconcile(items);
  }, true);

  // Cleanup
  return () => {
    unsubscribe();
    hideEmpty();
    clearAll();
  };
};

// ============================================================================
// Nested Repeat Binding (for repeats inside repeats)
// ============================================================================

/**
 * Nested repeat binding that works within a parent repeat's item elements.
 * Similar to __bindRepeat but searches for elements within a provided element array
 * and subscribes to a parent signal to trigger updates.
 *
 * @param elements - Array of elements to search within (from parent repeat item)
 * @param parentSignal - Signal to subscribe to for updates (typically the parent item signal)
 * @param getArray - Function that returns the array to iterate over
 * @param anchorId - ID of the template anchor element
 * @param templateFn - Function that generates HTML for each item
 * @param initItemBindings - Function that sets up bindings for each item
 * @param emptyTemplate - Optional template to show when array is empty
 */
export const __bindNestedRepeat = <P, T>(
  elements: Element[],
  parentSignal: Signal<P>,
  getArray: () => T[],
  anchorId: string,
  templateFn: (itemSignal: Signal<T>, index: number) => string,
  initItemBindings: (elements: Element[], itemSignal: Signal<T>, index: number) => (() => void)[],
  emptyTemplate?: string,
): (() => void) => {
  // Use the shared element finder
  const anchor = __findEl(elements, anchorId);
  if (!anchor) return () => {};

  const container = anchor.parentNode as ParentNode;
  if (!container) return () => {};

  // Managed items
  const managedItems: ManagedItem<T>[] = [];

  // Empty state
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

    // Insert entire fragment at once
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

  // Initial render
  reconcile(getArray());

  // Subscribe to parent signal changes - when parent changes, re-evaluate the array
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
