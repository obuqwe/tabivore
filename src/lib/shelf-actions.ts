/** Removals and moves on the shelf that can be undone: they act at once and offer "Undo" (see undo.svelte.ts). */

import { logError } from './error-log';
import {
  describeSaveError,
  insertAnnotation,
  moveTabToGroup,
  removeAnnotation,
  removeMany,
  restoreRemoved,
  tabAddressTaken,
  tabsCount,
  undoMoveToGroup,
  type Annotation,
  type Removed,
  type StashedGroup,
  type StashedTab,
} from './shelf';
import { stashedGroupsItem, stashedTabsItem, updateItem } from './shelf-storage';
import { t } from './t';
import { notifyFailure, offerUndo } from './undo.svelte';

const fail = (e: unknown): void => {
  void logError('newtab', e);
  notifyFailure(describeSaveError(e));
};

/** Remove tabs from the shelf at once; "Deleted · Undo" brings them back to their places. */
export async function deleteTabs(ids: string[]): Promise<void> {
  let removed: Removed<StashedTab>[] = [];
  try {
    await updateItem(stashedTabsItem, (list) => {
      const result = removeMany(list, ids);
      removed = result.removed;
      return result.list;
    });
  } catch (e) {
    fail(e);
    return;
  }
  if (removed.length === 0) return;
  offerUndo(removed.length === 1 ? t('undo.removed') : t('undo.removedMany', tabsCount(removed.length)), () =>
    updateItem(stashedTabsItem, (list) => restoreRemoved(list, removed, tabAddressTaken)),
  );
}

export async function deleteGroup(id: string): Promise<void> {
  let removed: Removed<StashedGroup>[] = [];
  try {
    await updateItem(stashedGroupsItem, (list) => {
      const result = removeMany(list, [id]);
      removed = result.removed;
      return result.list;
    });
  } catch (e) {
    fail(e);
    return;
  }
  if (removed.length === 0) return;
  offerUndo(t('undo.removed'), () => updateItem(stashedGroupsItem, (list) => restoreRemoved(list, removed)));
}

/** Remove one quote or note of a tab; undoing puts it back at its place on that tab. */
export async function deleteAnnotation(tabId: string, at: number): Promise<void> {
  let gone: Annotation | undefined;
  try {
    await updateItem(stashedTabsItem, (list) =>
      list.map((tab) => {
        if (tab.id !== tabId) return tab;
        gone = tab.annotations?.[at];
        return gone ? removeAnnotation(tab, at) : tab;
      }),
    );
  } catch (e) {
    fail(e);
    return;
  }
  const annotation = gone;
  if (!annotation) return;
  offerUndo(t('undo.removed'), () =>
    updateItem(stashedTabsItem, (list) => list.map((tab) => (tab.id === tabId ? insertAnnotation(tab, at, annotation) : tab))),
  );
}

/**
 * Drop a separate tab into a group: its link joins the group and the tab leaves the list. The group is
 * saved first, so a failure in between leaves a copy rather than loses the link. Returns what happened.
 */
export async function addTabToGroup(tabId: string, groupId: string): Promise<'added' | 'duplicate' | 'missing' | 'failed'> {
  try {
    const tabs = await stashedTabsItem.getValue();
    let status = 'missing' as 'added' | 'duplicate' | 'missing';
    let at = 0;
    await updateItem(stashedGroupsItem, (groups) => {
      const result = moveTabToGroup(tabs, groups, tabId, groupId);
      status = result.status;
      if (result.status !== 'added') return groups;
      at = result.at;
      return result.groups;
    });
    if (status !== 'added') return status;

    let removed: Removed<StashedTab>[] = [];
    await updateItem(stashedTabsItem, (list) => {
      const result = removeMany(list, [tabId]);
      removed = result.removed;
      return result.list;
    });
    const [first] = removed;
    if (first) {
      offerUndo(t('undo.moved'), async () => {
        await updateItem(stashedGroupsItem, (groups) => undoMoveToGroup([], groups, groupId, first, at).groups);
        await updateItem(stashedTabsItem, (list) => restoreRemoved(list, removed, tabAddressTaken));
      });
    }
    return 'added';
  } catch (e) {
    fail(e);
    return 'failed';
  }
}
