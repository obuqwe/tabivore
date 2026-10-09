/** The drag data type carrying the id of a stashed tab, so a group card can tell it from other drags. */
export const TAB_DRAG_TYPE = 'application/x-tabivore-tab';

/** Is a tab from the shelf being dragged? (Only the types are readable while dragging, not the data.) */
export const isTabDrag = (event: DragEvent): boolean => !!event.dataTransfer?.types.includes(TAB_DRAG_TYPE);
