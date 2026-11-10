import { describe, expect, it } from 'vitest';
import { copyLinkKeyLabel, isCopyLinkKey } from '../src/lib/platform';
import { displayShortcut, pageTakesCopyKey } from '../src/lib/shortcuts';

describe('displayShortcut', () => {
  it('writes Firefox shortcuts with Mac symbols on a Mac', () => {
    expect(displayShortcut('Alt+Shift+S', true)).toBe('⌥⇧S');
    expect(displayShortcut('Shift+Ctrl+Comma', true)).toBe('⇧⌘,');
    expect(displayShortcut('MacCtrl+Alt+G', true)).toBe('⌃⌥G');
  });

  it('leaves Chrome Mac shortcuts, other systems and empty values as they are', () => {
    expect(displayShortcut('⌥⇧S', true)).toBe('⌥⇧S');
    expect(displayShortcut('Alt+Shift+S', false)).toBe('Alt+Shift+S');
    expect(displayShortcut('', true)).toBe('');
  });

  it('keeps a shortcut with an unknown modifier untouched', () => {
    expect(displayShortcut('Hyper+S', true)).toBe('Hyper+S');
  });
});

describe('isCopyLinkKey', () => {
  const key = (init: Partial<KeyboardEvent>) => ({ key: 'C', code: 'KeyC', ctrlKey: false, metaKey: false, shiftKey: true, altKey: false, ...init });

  it('is Cmd+Shift+C on a Mac and Ctrl+Shift+C elsewhere', () => {
    expect(isCopyLinkKey(key({ metaKey: true }), true)).toBe(true);
    expect(isCopyLinkKey(key({ ctrlKey: true }), false)).toBe(true);
    expect(isCopyLinkKey(key({ ctrlKey: true }), true)).toBe(false);
    expect(isCopyLinkKey(key({ metaKey: true }), false)).toBe(false);
  });

  it('leaves plain copy, Alt and other letters alone', () => {
    expect(isCopyLinkKey(key({ metaKey: true, shiftKey: false }), true)).toBe(false);
    expect(isCopyLinkKey(key({ metaKey: true, altKey: true }), true)).toBe(false);
    expect(isCopyLinkKey(key({ metaKey: true, key: 'I', code: 'KeyI' }), true)).toBe(false);
  });
});

describe('copyLinkKeyLabel', () => {
  it('names the key the swipe script takes on pages', () => {
    expect(copyLinkKeyLabel(true)).toBe('⇧⌘C');
    expect(copyLinkKeyLabel(false)).toBe('Ctrl+Shift+C');
  });
});

describe('pageTakesCopyKey', () => {
  it('takes the key while the command has the default one', () => {
    expect(pageTakesCopyKey('Ctrl+Shift+C')).toBe(true);
    expect(pageTakesCopyKey('⇧⌘C')).toBe(true);
  });

  it('takes the key while the command has none (the browser left it unassigned)', () => {
    expect(pageTakesCopyKey('')).toBe(true);
    expect(pageTakesCopyKey(undefined)).toBe(true);
  });

  it('gives the key back to the page once the user assigned another one', () => {
    expect(pageTakesCopyKey('Alt+Shift+C')).toBe(false);
    expect(pageTakesCopyKey('⌥⇧L')).toBe(false);
    expect(pageTakesCopyKey('Ctrl+Shift+L')).toBe(false);
  });
});
