/** The drag data type carrying the id of a stashed tab, so a group card can tell it from other drags. */
export const TAB_DRAG_TYPE = 'application/x-tabivore-tab';

/** Is a tab from the shelf being dragged? (Only the types are readable while dragging, not the data.) */
export const isTabDrag = (event: DragEvent): boolean => !!event.dataTransfer?.types.includes(TAB_DRAG_TYPE);

/** The drag data type carrying "group id, position" of a link dragged out of an open group. */
export const LINK_DRAG_TYPE = 'application/x-tabivore-link';

export const isLinkDrag = (event: DragEvent): boolean => !!event.dataTransfer?.types.includes(LINK_DRAG_TYPE);

/**
 * The data of a link drag: "group id, position, address". The address lets the drop check that the link is
 * still the one that was picked up (the group may have changed while it was in the air).
 */
export const linkDragData = (groupId: string, index: number, url?: string): string =>
  url === undefined ? `${groupId}\n${index}` : `${groupId}\n${index}\n${url}`;

/**
 * The group id, position and, when the drag carries it, the address of a link drag; undefined for data
 * that is not one. Older data without an address still parses.
 */
export function parseLinkDrag(data: string | undefined): { groupId: string; index: number; url?: string } | undefined {
  if (!data) return undefined;
  const [groupId, position, ...rest] = data.split('\n');
  const index = Number(position);
  if (!groupId || position === undefined || !Number.isInteger(index) || index < 0) return undefined;
  const url = rest.join('\n');
  return url ? { groupId, index, url } : { groupId, index };
}

/**
 * While dragging only the types of the data can be read, not the data. So the source group is also put in a
 * type of its own, which lets a card tell that a link is being dragged over the group it came from.
 */
const LINK_FROM_PREFIX = 'application/x-tabivore-from.';
export const linkSourceType = (groupId: string): string => `${LINK_FROM_PREFIX}${groupId.toLowerCase()}`;

/** Is this a link drag that started in the group `groupId`? */
export const isLinkDragFrom = (event: DragEvent, groupId: string): boolean =>
  !!event.dataTransfer?.types.includes(linkSourceType(groupId));

/**
 * Call `reset` when a drag can be over without the element hearing about it: the drag ended or was dropped
 * elsewhere, the pointer was released, or Escape cancelled it. Returns the function that stops listening.
 */
export function onDragFinished(reset: () => void): () => void {
  const key = (event: KeyboardEvent) => event.key === 'Escape' && reset();
  window.addEventListener('dragend', reset);
  window.addEventListener('drop', reset);
  window.addEventListener('pointerup', reset);
  window.addEventListener('keydown', key);
  return () => {
    window.removeEventListener('dragend', reset);
    window.removeEventListener('drop', reset);
    window.removeEventListener('pointerup', reset);
    window.removeEventListener('keydown', key);
  };
}
