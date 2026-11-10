/**
 * The top folders of the bookmarks tree. Chromium numbers them ("1" is the bar); Firefox names them
 * ("toolbar_____", "unfiled_____"…), so the ids differ by browser.
 */
export type BookmarkRoot = 'bar' | 'other' | 'mobile';

const CHROMIUM: Record<string, BookmarkRoot> = { '1': 'bar', '2': 'other', '3': 'mobile' };
const FIREFOX: Record<string, BookmarkRoot> = { toolbar_____: 'bar', unfiled_____: 'other', mobile______: 'mobile' };

/** Which top folder an id is, in either browser; undefined for any other folder (Firefox's menu among them). */
export const bookmarkRoot = (id: string, firefox = !!import.meta.env.FIREFOX): BookmarkRoot | undefined =>
  (firefox ? FIREFOX : CHROMIUM)[id];

/** The id of the bookmarks bar, open by default and shown even when it is empty. */
export const bookmarkBarId = (firefox = !!import.meta.env.FIREFOX): string => (firefox ? 'toolbar_____' : '1');
