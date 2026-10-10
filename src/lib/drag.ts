/** The drag data type carrying the id of a stashed tab, so a group card can tell it from other drags. */
export const TAB_DRAG_TYPE = 'application/x-tabivore-tab';

/** Is a tab from the shelf being dragged? (Only the types are readable while dragging, not the data.) */
export const isTabDrag = (event: DragEvent): boolean => !!event.dataTransfer?.types.includes(TAB_DRAG_TYPE);

/** The drag data type carrying "group id, position" of a link dragged out of an open group. */
export const LINK_DRAG_TYPE = 'application/x-tabivore-link';

export const isLinkDrag = (event: DragEvent): boolean => !!event.dataTransfer?.types.includes(LINK_DRAG_TYPE);

export const linkDragData = (groupId: string, index: number): string => `${groupId}\n${index}`;

/** The group id and position carried by a link drag, or undefined for data that is not one. */
export function parseLinkDrag(data: string | undefined): { groupId: string; index: number } | undefined {
  if (!data) return undefined;
  const [groupId, position] = data.split('\n');
  const index = Number(position);
  return groupId && position !== undefined && Number.isInteger(index) && index >= 0 ? { groupId, index } : undefined;
}
