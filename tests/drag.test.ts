import { describe, expect, it } from 'vitest';
import { isLinkDragFrom, linkDragData, linkSourceType, parseLinkDrag } from '../src/lib/drag';

const event = (types: string[]) => ({ dataTransfer: { types } }) as unknown as DragEvent;

describe('link drag data', () => {
  it('carries the address along with the place', () => {
    const data = linkDragData('g1', 3, 'https://a.test/x?y=1');
    expect(parseLinkDrag(data)).toEqual({ groupId: 'g1', index: 3, url: 'https://a.test/x?y=1' });
  });

  it('still reads data without an address', () => {
    expect(parseLinkDrag(linkDragData('g1', 0))).toEqual({ groupId: 'g1', index: 0 });
    expect(parseLinkDrag('g1\n2')).toEqual({ groupId: 'g1', index: 2 });
  });

  it('rejects what is not a link drag', () => {
    expect(parseLinkDrag(undefined)).toBeUndefined();
    expect(parseLinkDrag('')).toBeUndefined();
    expect(parseLinkDrag('g1')).toBeUndefined();
    expect(parseLinkDrag('g1\n-1\nhttps://a.test')).toBeUndefined();
    expect(parseLinkDrag('g1\nx')).toBeUndefined();
  });
});

describe('link drag source', () => {
  it('is told from the types, which are all that can be read while dragging', () => {
    const types = ['text/plain', 'application/x-tabivore-link', linkSourceType('ABC-1')];
    expect(isLinkDragFrom(event(types), 'abc-1')).toBe(true);
    expect(isLinkDragFrom(event(types), 'other')).toBe(false);
    expect(isLinkDragFrom(event([]), 'abc-1')).toBe(false);
  });
});
