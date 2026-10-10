/** Removals and moves on the shelf that can be undone: they act at once and offer "Undo" (see undo.svelte.ts). */

import { logError } from './error-log';
import {
  describeSaveError,
  insertAnnotation,
  moveLinkBetweenGroups,
  moveTabOutOfGroup,
  moveTabToGroup,
  newId,
  removeAnnotation,
  removeMany,
  restoreRemoved,
  tabAddressTaken,
  tabsCount,
  undoMoveBetweenGroups,
  undoMoveOutOfGroup,
  undoMoveToGroup,
  type Annotation,
  type Removed,
  type StashedGroup,
  type StashedTab,
} from './shelf';
import { focusRestored, planAfterAnnotationRemoval, planAfterRemoval } from './shelf-focus';
import { stashedGroupsItem, stashedTabsItem, updateItem } from './shelf-storage';
import { t } from './t';
import { notifyFailure, offerUndo } from './undo.svelte';

const fail = (e: unknown): void => {
  void logError('newtab', e);
  notifyFailure(describeSaveError(e));
};

/** Remove tabs from the shelf at once; "Deleted · Undo" brings them back to their places. */
export async function deleteTabs(ids: string[]): Promise<void> {
  const refocus = planAfterRemoval('tab', ids);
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
  refocus();
  const back = removed.map((r) => r.item.id);
  offerUndo(removed.length === 1 ? t('undo.removed') : t('undo.removedMany', tabsCount(removed.length)), async () => {
    await updateItem(stashedTabsItem, (list) => restoreRemoved(list, removed, tabAddressTaken));
    if (back[0]) focusRestored({ kind: 'tab', id: back[0] });
  });
}

export async function deleteGroup(id: string): Promise<void> {
  const refocus = planAfterRemoval('group', [id]);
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
  refocus();
  offerUndo(t('undo.removed'), async () => {
    await updateItem(stashedGroupsItem, (list) => restoreRemoved(list, removed));
    focusRestored({ kind: 'group', id });
  });
}

/** Remove one quote or note of a tab; undoing puts it back at its place on that tab. */
export async function deleteAnnotation(tabId: string, at: number): Promise<void> {
  const refocus = planAfterAnnotationRemoval(tabId, at);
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
  refocus();
  offerUndo(t('undo.removed'), async () => {
    await updateItem(stashedTabsItem, (list) => list.map((tab) => (tab.id === tabId ? insertAnnotation(tab, at, annotation) : tab)));
    focusRestored({ kind: 'tab', id: tabId, annotationAt: at });
  });
}

/**
 * Drop a separate tab into a group: its link joins the group and the tab leaves the list. The group is
 * saved first, so a failure in between leaves a copy rather than loses the link. Returns what happened.
 */
export async function addTabToGroup(tabId: string, groupId: string): Promise<'added' | 'duplicate' | 'missing' | 'failed'> {
  const refocus = planAfterRemoval('tab', [tabId]);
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
      refocus();
      offerUndo(t('undo.moved'), async () => {
        await updateItem(stashedGroupsItem, (groups) => undoMoveToGroup([], groups, groupId, first, at).groups);
        await updateItem(stashedTabsItem, (list) => restoreRemoved(list, removed, tabAddressTaken));
        focusRestored({ kind: 'tab', id: tabId });
      });
    }
    return 'added';
  } catch (e) {
    fail(e);
    return 'failed';
  }
}

/**
 * Take a link out of a group and make it a separate tab on the shelf. The tab is saved first, so a failure in
 * between leaves a copy rather than loses the link. Returns what happened.
 */
export async function moveOutOfGroup(groupId: string, at: number): Promise<'moved' | 'missing' | 'failed'> {
  try {
    const [tabs, groups] = await Promise.all([stashedTabsItem.getValue(), stashedGroupsItem.getValue()]);
    const plan = moveTabOutOfGroup(tabs, groups, groupId, at, newId());
    if (plan.status !== 'moved') return 'missing';

    if (plan.created) {
      const created = plan.created;
      await updateItem(stashedTabsItem, (list) => (list.some((tab) => tab.url === created.url) ? list : [created, ...list]));
    }
    await updateItem(stashedGroupsItem, (list) => {
      const again = moveTabOutOfGroup([], list, groupId, at, plan.created?.id ?? '');
      return again.status === 'moved' && again.link.url === plan.link.url ? again.groups : list;
    });
    offerUndo(t('undo.movedOut'), async () => {
      await updateItem(stashedGroupsItem, (list) => undoMoveOutOfGroup([], list, groupId, plan).groups);
      await updateItem(stashedTabsItem, (list) => undoMoveOutOfGroup(list, [], groupId, plan).tabs);
    });
    return 'moved';
  } catch (e) {
    fail(e);
    return 'failed';
  }
}

/** Move a link from one group to the end of another. Returns what happened; the move can be undone. */
export async function moveLinkToGroup(
  fromId: string,
  at: number,
  toId: string,
): Promise<'moved' | 'duplicate' | 'missing' | 'same' | 'failed'> {
  try {
    const result: { plan: ReturnType<typeof moveLinkBetweenGroups> } = { plan: { status: 'missing' } };
    await updateItem(stashedGroupsItem, (list) => {
      result.plan = moveLinkBetweenGroups(list, fromId, at, toId);
      return result.plan.status === 'moved' ? result.plan.groups : list;
    });
    const moved = result.plan;
    if (moved.status !== 'moved') return moved.status;
    offerUndo(t('undo.linkMoved'), () =>
      updateItem(stashedGroupsItem, (list) => undoMoveBetweenGroups(list, fromId, toId, moved)),
    );
    return 'moved';
  } catch (e) {
    fail(e);
    return 'failed';
  }
}
