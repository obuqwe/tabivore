import { storage } from '@wxt-dev/storage';

/** The user chose to stop being reminded that the stash shortcut is not assigned. */
export const shortcutNoticeHiddenItem = storage.defineItem<boolean>('local:shortcutNoticeHidden', {
  fallback: false,
  version: 1,
});
