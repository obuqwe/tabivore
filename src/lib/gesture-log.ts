import { storage } from '@wxt-dev/storage';
import { addGestureEntry, type GestureEntry, type GestureEvent } from './gesture-trace';
import { withLock } from './lock';

export const gestureLogItem = storage.defineItem<GestureEntry[]>('local:gestureLog', { fallback: [], version: 1 });

/** Note a decision of the swipe. Never throws: a trail must not get in the way of the gesture. */
export async function traceGesture(event: GestureEvent, detail?: string, now: number = Date.now()): Promise<void> {
  try {
    await withLock('gesture-log', async () => {
      await gestureLogItem.setValue(addGestureEntry(await gestureLogItem.getValue(), event, detail, now));
    });
  } catch {
    // nothing sensible left to do
  }
}

export const clearGestureLog = (): Promise<void> => withLock('gesture-log', () => gestureLogItem.setValue([]));
