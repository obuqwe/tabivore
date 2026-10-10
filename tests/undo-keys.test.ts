import { describe, expect, it } from 'vitest';
import { isTextTarget, isUndoKey, undoKeyShortcut } from '../src/lib/platform';

const key = (over: Partial<Parameters<typeof isUndoKey>[0]>) => ({ key: 'z', code: 'KeyZ', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, repeat: false, ...over });

describe('undo shortcut', () => {
  it('is Cmd+Z on macOS and Ctrl+Z elsewhere', () => {
    expect(isUndoKey(key({ metaKey: true }), true)).toBe(true);
    expect(isUndoKey(key({ ctrlKey: true }), true)).toBe(false);
    expect(isUndoKey(key({ ctrlKey: true }), false)).toBe(true);
    expect(isUndoKey(key({ metaKey: true }), false)).toBe(false);
    expect(undoKeyShortcut(true)).toBe('Meta+Z');
    expect(undoKeyShortcut(false)).toBe('Control+Z');
  });

  it('ignores redo, plain Z, repeats and other letters', () => {
    expect(isUndoKey(key({ ctrlKey: true, shiftKey: true }), false)).toBe(false);
    expect(isUndoKey(key({}), false)).toBe(false);
    expect(isUndoKey(key({ ctrlKey: true, repeat: true }), false)).toBe(false);
    expect(isUndoKey(key({ ctrlKey: true, key: 'x', code: 'KeyX' }), false)).toBe(false);
  });

  it('works on other keyboard layouts through the key code', () => {
    expect(isUndoKey(key({ ctrlKey: true, key: 'я', code: 'KeyZ' }), false)).toBe(true);
  });

  it('leaves text controls their own undo', () => {
    const fake = (selectors: string) => ({ closest: (q: string) => (q.includes(selectors) ? {} : null) }) as unknown as EventTarget;
    expect(isTextTarget(fake('textarea'))).toBe(true);
    expect(isTextTarget(null)).toBe(false);
    expect(isTextTarget({} as EventTarget)).toBe(false);
  });
});
