/**
 * Run a fire-and-forget call to the extension. After the extension was updated or reloaded, a page that
 * was already open keeps its old content script, and `chrome.runtime.sendMessage` then throws at once
 * ("Extension context invalidated") instead of returning a rejected promise: a plain `.catch()` misses it.
 * Nothing that only reports what happened may be allowed to stop the code that follows.
 */
export function quietly(send: () => unknown): void {
  try {
    void Promise.resolve(send()).catch(() => {});
  } catch {
    // the context is gone: nobody is listening
  }
}
