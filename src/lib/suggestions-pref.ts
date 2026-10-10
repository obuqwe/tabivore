import { storage } from '@wxt-dev/storage';

/**
 * Whether the "frequently visited" suggestions under the favorite sites are shown. On by default;
 * kept apart from the settings, and not part of the backup.
 */
export const suggestionsEnabledItem = storage.defineItem<boolean>('local:suggestTopSites', { fallback: true, version: 1 });
