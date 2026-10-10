import { describe, expect, it } from 'vitest';
import { mergeMessages } from '../src/lib/announce-merge';

describe('mergeMessages', () => {
  it('says a single message as it is', () => {
    expect(mergeMessages(['Deleted'])).toBe('Deleted');
  });

  it('keeps every message of the same moment, as sentences', () => {
    expect(mergeMessages(['Moved', 'Note saved.'])).toBe('Moved. Note saved.');
  });

  it('drops repeats and blanks', () => {
    expect(mergeMessages(['Saved', ' ', 'Saved'])).toBe('Saved');
  });
});
