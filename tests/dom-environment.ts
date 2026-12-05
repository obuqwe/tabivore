import { parseHTML } from 'linkedom';

/**
 * LinkeDOM shares its prototypes between parseHTML() calls, so every patch below is undone in teardown:
 * otherwise each test file would wrap the previous file's wrappers again.
 */
function patcher() {
  const saved: Array<{ target: object; key: PropertyKey; descriptor: PropertyDescriptor | undefined }> = [];
  return {
    define(target: object, key: PropertyKey, descriptor: PropertyDescriptor) {
      saved.push({ target, key, descriptor: Object.getOwnPropertyDescriptor(target, key) });
      Object.defineProperty(target, key, { configurable: true, ...descriptor });
    },
    restore() {
      for (const { target, key, descriptor } of saved.reverse()) {
        if (descriptor) Object.defineProperty(target, key, descriptor);
        else Reflect.deleteProperty(target, key);
      }
      saved.length = 0;
    },
  };
}

// WXT already includes LinkeDOM. Only tests that mount extension UI request this environment.
export default {
  name: 'extension-dom',
  viteEnvironment: 'client',
  setup(global: Record<string, unknown>) {
    const { window } = parseHTML('<html><head></head><body></body></html>');
    const patches = patcher();
    // Svelte caches the native Node getters. LinkeDOM implements them on individual node classes.
    for (const key of ['firstChild', 'nextSibling'] as const) {
      patches.define(window.Node.prototype, key, {
        get(this: Node) {
          let proto = Object.getPrototypeOf(this);
          while (proto && proto !== window.Node.prototype) {
            const getter = Object.getOwnPropertyDescriptor(proto, key)?.get;
            if (getter) return getter.call(this);
            proto = Object.getPrototypeOf(proto);
          }
          return null;
        },
      });
    }
    // Delegated listeners run with currentTarget as their receiver in the browser.
    const events = window.EventTarget.prototype;
    const add = events.addEventListener;
    const remove = events.removeEventListener;
    const listeners = new WeakMap<object, EventListener>();
    patches.define(events, 'addEventListener', {
      writable: true,
      value(this: EventTarget, type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) {
        if (typeof listener === 'function') {
          if (!listeners.has(listener)) listeners.set(listener, function (e) { listener.call(e.currentTarget, e); });
          return add.call(this, type, listeners.get(listener)!, options);
        }
        return add.call(this, type, listener, options);
      },
    });
    patches.define(events, 'removeEventListener', {
      writable: true,
      value(this: EventTarget, type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions) {
        return remove.call(this, type, listener && (listeners.get(listener) ?? listener), options);
      },
    });
    const select = window.HTMLSelectElement.prototype;
    patches.define(select, 'value', {
      ...Object.getOwnPropertyDescriptor(select, 'value'),
      set(this: HTMLSelectElement, value: string) {
        for (const option of this.options) option.selected = option.value === value;
      },
    });
    // LinkeDOM has no text selection; the note editor places the caret when it opens.
    patches.define(window.HTMLTextAreaElement.prototype, 'setSelectionRange', { writable: true, value() {} });
    const bindings = { window, document: window.document, Node: window.Node, Element: window.Element,
      MutationObserver: window.MutationObserver, HTMLMediaElement: window.HTMLMediaElement, HTMLInputElement: window.HTMLInputElement,
      HTMLTextAreaElement: window.HTMLTextAreaElement, HTMLElement: window.HTMLElement, Text: window.Text, Comment: window.Comment, Event: window.Event };
    const previous = Object.getOwnPropertyDescriptors(global);
    for (const [key, value] of Object.entries(bindings)) Object.defineProperty(global, key, { configurable: true, writable: true, value });
    return { teardown() {
      for (const key of Object.keys(bindings)) {
        if (previous[key]) Object.defineProperty(global, key, previous[key]!);
        else Reflect.deleteProperty(global, key);
      }
      patches.restore();
    } };
  },
};
