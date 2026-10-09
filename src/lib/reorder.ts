import { moveItem } from './shelf';

/**
 * The list with the item `id` moved one place up/left (delta -1) or down/right (delta +1), as the
 * drag-and-drop does it. The same list when the item is already at that end or is not in the list.
 */
export function stepItem<T extends { id: string }>(list: T[], id: string, delta: -1 | 1): T[] {
  const from = list.findIndex((item) => item.id === id);
  const to = from + delta;
  if (from === -1 || to < 0 || to >= list.length) return list;
  return moveItem(list, from, to);
}

/**
 * Svelte action: calls `onkey` for each keydown on the element. Used where the element is a list item
 * (not an interactive control), so the keyboard move does not change its role.
 */
export function onKeydown(node: HTMLElement, onkey: (event: KeyboardEvent) => void) {
  let handler = onkey;
  const listen = (event: KeyboardEvent) => handler(event);
  node.addEventListener('keydown', listen);
  return {
    update(next: (event: KeyboardEvent) => void) {
      handler = next;
    },
    destroy() {
      node.removeEventListener('keydown', listen);
    },
  };
}
