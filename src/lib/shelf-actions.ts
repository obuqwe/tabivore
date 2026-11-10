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
  resolveAnnotationIndex,
  resolveLinkIndex,
  restoreRemoved,
  restoreStashedTabs,
  tabsCount,
  undoMoveBetweenGroupsChecked,
  undoMoveOutOfGroup,
  undoMoveToGroup,
  undoName,
  type Annotation,
  type MoveOutOfGroup,
  type MoveToGroup,
  type Removed,
  type StashedGroup,
  type StashedTab,
} from './shelf';
import { focusRestored, planAfterAnnotationRemoval, planAfterRemoval } from './shelf-focus';
import { stashedGroupsItem, stashedTabsItem, updateItem, updateShelf } from './shelf-storage';
import { t } from './t';
import { notifyFailure, offerUndo } from './undo.svelte';

const fail = (e: unknown): void => {
  void logError('newtab', e);
  notifyFailure(describeSaveError(e));
};

/**
 * Remove tabs from the shelf at once; "Deleted · Undo" brings them back to their places. The undo returns whether
 * it put anything back (false: the tabs are on the shelf again already, nothing was done).
 */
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
  const message = removed.length === 1 ? t('undo.removedNamed', undoName(removed[0]!.item)) : t('undo.removedMany', tabsCount(removed.length));
  offerUndo(message, async (): Promise<boolean> => {
    let applied = false;
    await updateItem(stashedTabsItem, (list) => {
      const result = restoreStashedTabs(list, removed);
      applied = result.applied;
      return result.list;
    });
    if (applied && back[0]) focusRestored({ kind: 'tab', id: back[0] });
    return applied;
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
  offerUndo(t('undo.removed'), async (): Promise<boolean> => {
    let applied = false;
    await updateItem(stashedGroupsItem, (list) => {
      const next = restoreRemoved(list, removed);
      applied = next.length !== list.length;
      return applied ? next : list;
    });
    if (applied) focusRestored({ kind: 'group', id });
    return applied;
  });
}

/**
 * Remove one quote or note of a tab; undoing puts it back at its place on that tab. `expected` is the
 * annotation as the user saw it at position `at`: when the list changed meanwhile it is found by its content,
 * and when it is gone nothing is removed (the result is false).
 */
export async function deleteAnnotation(tabId: string, at: number, expected?: Annotation): Promise<boolean> {
  const refocus = planAfterAnnotationRemoval(tabId, at);
  let gone: Annotation | undefined;
  let goneAt = at;
  try {
    await updateItem(stashedTabsItem, (list) =>
      list.map((tab) => {
        if (tab.id !== tabId) return tab;
        goneAt = resolveAnnotationIndex(tab, at, expected);
        gone = tab.annotations?.[goneAt];
        return gone ? removeAnnotation(tab, goneAt) : tab;
      }),
    );
  } catch (e) {
    fail(e);
    return false;
  }
  const annotation = gone;
  if (!annotation) return false;
  refocus();
  const index = goneAt;
  offerUndo(t('undo.removed'), async (): Promise<boolean> => {
    let applied = false;
    await updateItem(stashedTabsItem, (list) =>
      list.map((tab) => {
        // the tab may be gone, or the user may have put the same words back by hand
        if (tab.id !== tabId || tab.annotations?.some((a) => a.quote === annotation.quote && a.note === annotation.note)) return tab;
        applied = true;
        return insertAnnotation(tab, index, annotation);
      }),
    );
    if (applied) focusRestored({ kind: 'tab', id: tabId, annotationAt: index });
    return applied;
  });
  return true;
}

/**
 * Drop a separate tab into a group: its link joins the group and the tab leaves the list. Both lists are
 * written in one step (the group first: if the second write fails the first is put back), and the tab is read
 * under the lock, so a repeated call finds it gone ('missing'). Returns what happened.
 */
export async function addTabToGroup(tabId: string, groupId: string): Promise<'added' | 'duplicate' | 'missing' | 'failed'> {
  const refocus = planAfterRemoval('tab', [tabId]);
  try {
    const outcome = await updateShelf<MoveToGroup>((tabs, groups) => {
      const result = moveTabToGroup(tabs, groups, tabId, groupId);
      if (result.status !== 'added') return { result };
      return { tabs: result.tabs, groups: result.groups, first: 'groups', result };
    });
    if (outcome.status !== 'added') return outcome.status;

    const { removed, at } = outcome;
    refocus();
    // The tab goes back first, then the link leaves the group: a failure in between leaves a copy, not a loss.
    offerUndo(t('undo.moved'), async (): Promise<boolean> => {
      const applied = await updateShelf((tabs, groups) => {
        const undone = undoMoveToGroup(tabs, groups, groupId, removed, at);
        return undone.applied ? { tabs: undone.tabs, groups: undone.groups, first: 'tabs', result: true } : { result: false };
      });
      if (applied) focusRestored({ kind: 'tab', id: tabId });
      return applied;
    });
    return 'added';
  } catch (e) {
    fail(e);
    return 'failed';
  }
}

/**
 * Take a link out of a group and make it a separate tab on the shelf. The plan is made from the stored lists
 * under the lock and both are written in one step, so there is no half-done state and no 'moved' without a move.
 * `expectedUrl` is the address the user saw at `at`; when the group changed meanwhile the link is found by it,
 * and when it is gone 'missing' comes back and nothing is changed. The undo returns whether it applied.
 */
export async function moveOutOfGroup(groupId: string, at: number, expectedUrl?: string): Promise<'moved' | 'missing' | 'failed'> {
  try {
    const plan = await updateShelf<MoveOutOfGroup>((tabs, groups) => {
      const group = groups.find((g) => g.id === groupId);
      const index = group ? resolveLinkIndex(group.tabs, at, expectedUrl) : -1;
      const moved = moveTabOutOfGroup(tabs, groups, groupId, index, newId());
      if (moved.status !== 'moved') return { result: moved };
      return { tabs: moved.tabs, groups: moved.groups, first: 'tabs', result: moved };
    });
    if (plan.status !== 'moved') return 'missing';

    offerUndo(t('undo.movedOut'), () =>
      updateShelf((tabs, groups) => {
        // the link goes back first, then the new tab goes: a failure in between leaves a copy
        const undone = undoMoveOutOfGroup(tabs, groups, groupId, plan);
        return undone.applied ? { tabs: undone.tabs, groups: undone.groups, first: 'groups', result: true } : { result: false };
      }),
    );
    return 'moved';
  } catch (e) {
    fail(e);
    return 'failed';
  }
}

/**
 * Move a link from one group to the end of another. Returns what happened; the move can be undone (the undo
 * returns whether it applied). `expectedUrl`: as in moveOutOfGroup.
 */
export async function moveLinkToGroup(
  fromId: string,
  at: number,
  toId: string,
  expectedUrl?: string,
): Promise<'moved' | 'duplicate' | 'missing' | 'same' | 'failed'> {
  try {
    const result: { plan: ReturnType<typeof moveLinkBetweenGroups> } = { plan: { status: 'missing' } };
    await updateItem(stashedGroupsItem, (list) => {
      const from = list.find((g) => g.id === fromId);
      const index = from ? resolveLinkIndex(from.tabs, at, expectedUrl) : -1;
      result.plan = index === -1 && fromId !== toId ? { status: 'missing' } : moveLinkBetweenGroups(list, fromId, index, toId);
      return result.plan.status === 'moved' ? result.plan.groups : list;
    });
    const moved = result.plan;
    if (moved.status !== 'moved') return moved.status;
    offerUndo(t('undo.linkMoved'), async (): Promise<boolean> => {
      let applied = false;
      await updateItem(stashedGroupsItem, (list) => {
        const undone = undoMoveBetweenGroupsChecked(list, fromId, toId, moved);
        applied = undone.applied;
        return undone.groups;
      });
      return applied;
    });
    return 'moved';
  } catch (e) {
    fail(e);
    return 'failed';
  }
}
