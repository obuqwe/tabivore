import { describe, expect, it } from 'vitest';
import { MAX_GESTURE_ENTRIES, addGestureEntry, cleanDetail, isGestureEvent, type GestureEntry } from '../src/lib/gesture-trace';

describe('gesture trail', () => {
  it('knows its events and nothing else', () => {
    expect(['opened-by-link', 'left-to-browser', 'triggered', 'cancelled', 'closed', 'no-target'].every(isGestureEvent)).toBe(true);
    expect(isGestureEvent('https://x.example')).toBe(false);
    expect(isGestureEvent(undefined)).toBe(false);
  });

  it('lets only a short plain note through, never an address', () => {
    expect(cleanDetail('41%')).toBe('41%');
    expect(cleanDetail('history=3 canGoBack=false entries=3')).toBe('history=3 canGoBack=false entries=3');
    expect(cleanDetail('yes')).toBe('yes');
    expect(cleanDetail('https://secret.example/a')).toBeUndefined();
    expect(cleanDetail('go to secret.example://x')).toBeUndefined();
    expect(cleanDetail('Title of a <page>?q=1&b')).toBeUndefined();
    expect(cleanDetail('')).toBeUndefined();
    expect(cleanDetail(42)).toBeUndefined();
    expect(cleanDetail('x'.repeat(200))).toBe('x'.repeat(60));
  });

  it('counts the same event in a row, keeping the latest detail', () => {
    let list: GestureEntry[] = [];
    list = addGestureEntry(list, 'cancelled', '20%', 1);
    list = addGestureEntry(list, 'cancelled', '35%', 2);
    list = addGestureEntry(list, 'cancelled', undefined, 3);
    expect(list).toEqual([{ at: 3, event: 'cancelled', count: 3 }]);
    list = addGestureEntry(list, 'triggered', undefined, 4);
    list = addGestureEntry(list, 'cancelled', '10%', 5);
    expect(list.map((e) => [e.event, e.count])).toEqual([['cancelled', 3], ['triggered', 1], ['cancelled', 1]]);
  });

  it('keeps only the latest entries', () => {
    let list: GestureEntry[] = [];
    for (let i = 0; i < MAX_GESTURE_ENTRIES + 10; i++) {
      list = addGestureEntry(list, i % 2 ? 'triggered' : 'closed', `n=${i}`, i);
    }
    expect(list).toHaveLength(MAX_GESTURE_ENTRIES);
    expect(list.at(-1)?.detail).toBe(`n=${MAX_GESTURE_ENTRIES + 9}`);
    expect(list[0]?.detail).toBe('n=10');
  });

  it('does not change the list it was given', () => {
    const list: GestureEntry[] = [{ at: 1, event: 'closed', count: 1 }];
    addGestureEntry(list, 'closed', undefined, 2);
    expect(list).toEqual([{ at: 1, event: 'closed', count: 1 }]);
  });
});
