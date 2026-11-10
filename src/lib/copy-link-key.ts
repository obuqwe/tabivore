/**
 * Whether the swipe script may take Cmd/Ctrl+Shift+C on pages for "copy the link". It does so while the command
 * has that key or none at all (Chromium may leave it unassigned when the key is taken); once the user gives the
 * command another key, the old one goes back to the page. The background keeps the answer in storage, where
 * content scripts can read it without waking the worker on every key press.
 */
import { storage } from '@wxt-dev/storage';
import { pageTakesCopyKey } from './shortcuts';

export const copyLinkKeyItem = storage.defineItem<boolean>('local:copyLinkKeyOnPages', { fallback: true });

/** Read the command's key and store whether the pages should take Cmd/Ctrl+Shift+C; writes only on a change. */
export async function syncCopyLinkKey(): Promise<void> {
  if (import.meta.env.FIREFOX) return; // Firefox keeps the key for its inspector: the pages never take it there
  const commands = await chrome.commands.getAll();
  const next = pageTakesCopyKey(commands.find((c) => c.name === 'copy-link')?.shortcut);
  if ((await copyLinkKeyItem.getValue()) !== next) await copyLinkKeyItem.setValue(next);
}
