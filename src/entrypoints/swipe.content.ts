import { ClosableCache } from '@/lib/closable';
import { DEFAULT_GESTURE_CONFIG, SwipeDetector, type GestureUpdate } from '@/lib/gesture';
import { HINT_COOLDOWN_MS, hintDue, showHint } from '@/lib/hint-toast';
import { probeHistory } from '@/lib/history';
import { quietly } from '@/lib/quietly';
import { isHostExcluded } from '@/lib/excluded-host';
import { SwipeIndicator } from '@/lib/indicator';
import type { GestureEvent } from '@/lib/gesture-trace';
import type {
  BackgroundMessage,
  CommandResult,
  ContentMessage,
  QueryClosableResponse,
  SwipeCloseResponse,
} from '@/lib/messages';
import { SLIDE_OUT_MS, armReveal, prefersReducedMotion, slideOut } from '@/lib/motion';
import { closeNoteDialog, openNoteDialog } from '@/lib/note-dialog';
import { hasUnsavedInput } from '@/lib/unsaved-input';
import type { Anchor } from '@/lib/place-near';
import { copyOnPage } from '@/lib/copy-link';
import { copyLinkKeyItem } from '@/lib/copy-link-key';
import { isCopyLinkKey, isMac, isTextTarget } from '@/lib/platform';
import { canScrollInDirection } from '@/lib/scrollable';
import { playStashed } from '@/lib/stash-feedback';
import { DEFAULT_SETTINGS, loadSettings, watchSettings, type Settings } from '@/lib/storage';

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_start',
  main(ctx) {
    let settings: Settings = DEFAULT_SETTINGS;
    const detector = new SwipeDetector({ ...DEFAULT_GESTURE_CONFIG });
    const indicator = new SwipeIndicator();

    // Asked as soon as the settings are known (and only if the swipe is on for this site), then cached: a tab
    // never changes whether a link opened it. Asking only on the first swipe would drop that swipe whenever
    // it ends before the worker replies.
    const closable = new ClosableCache(async () => {
      const reply = await chrome.runtime.sendMessage<ContentMessage, QueryClosableResponse>({ type: 'query-closable' });
      hint = reply?.hint;
      return reply?.closable;
    });
    // A second detector for tabs that cannot be closed: it only decides whether to explain why nothing happened.
    const hintDetector = new SwipeDetector({ ...DEFAULT_GESTURE_CONFIG });
    let hint: string | undefined;
    let lastHint: number | undefined;
    let active: SwipeDetector = detector;
    let endTimer: ReturnType<typeof setTimeout> | undefined;
    let peak = 0;
    let lastRejectLog = -Infinity;

    /** Note what the swipe decided, for the trail in a bug report. Fire and forget; no addresses go in it. */
    const trace = (event: GestureEvent, detail?: string) => {
      quietly(() => chrome.runtime.sendMessage<ContentMessage>({ type: 'gesture-trace', event, detail }));
    };

    /** The swipe is off, or off for this site: nothing here should bother the worker. */
    const idleHere = (s: Settings) => !s.enabled || isHostExcluded(location.hostname, s.excludedHosts);

    function applySettings(next: Settings) {
      settings = next;
      detector.setConfig({ threshold: next.threshold });
      hintDetector.setConfig({ threshold: next.threshold });
      // Early ask for the first gesture; also when the swipe is switched on later.
      if (!idleHere(next) && closable.closable === undefined) void closable.refresh();
    }
    void loadSettings().then(applySettings).catch(() => {});
    ctx.onInvalidated(watchSettings(applySettings));

    async function closeTab() {
      const animate = !prefersReducedMotion();
      try {
        // The worker answers once it knows there is somewhere to return to, then waits out the animation.
        const reply = await chrome.runtime.sendMessage<ContentMessage, SwipeCloseResponse>({
          type: 'swipe-close',
          delayMs: animate ? SLIDE_OUT_MS + 5 : 0,
        });
        if (!reply?.closed) return indicator.hide();
        if (animate) {
          const animation = slideOut();
          // Still here long after the animation: the tab was not closed, so bring the page back.
          setTimeout(() => animation.cancel(), SLIDE_OUT_MS + 1500);
        }
      } catch {
        indicator.hide();
      }
    }

    function apply(update: GestureUpdate) {
      switch (update.phase) {
        case 'tracking':
          peak = Math.max(peak, update.progress);
          indicator.update(update.progress);
          break;
        case 'triggered':
          trace('triggered');
          peak = 0;
          try {
            indicator.complete();
          } finally {
            void closeTab();
          }
          break;
        case 'cancelled':
          trace('cancelled', `${Math.round(peak * 100)}%`);
          peak = 0;
          indicator.hide();
          break;
      }
    }

    /** A full back swipe on a tab that has no parent: say why nothing happens, but not over and over. */
    function applyHint(update: GestureUpdate) {
      if (update.phase !== 'triggered' || !hint || !hintDue(lastHint, Date.now(), HINT_COOLDOWN_MS)) return;
      lastHint = Date.now();
      trace('opened-by-link', 'no'); // a real decision of the swipe, and rate-limited with the hint
      showHint(hint);
    }

    function scheduleEnd() {
      clearTimeout(endTimer);
      endTimer = setTimeout(() => {
        endTimer = undefined;
        try {
          if (active === detector) apply(detector.end());
          else hintDetector.end();
        } catch {
          indicator.hide(); // whatever went wrong, the drop must not stay on the page
        }
      }, DEFAULT_GESTURE_CONFIG.gapMs + 20);
    }

    function onWheel(event: WheelEvent) {
      // The extension was updated or reloaded under this page: this script is orphaned and cannot do
      // anything. Reading `isInvalid` also detaches the listeners, so the drop is never drawn for nothing.
      if (ctx.isInvalid) return indicator.hide();
      if (!event.isTrusted) return; // a page must not be able to close its own tab by dispatching wheel events
      if (event.ctrlKey || event.shiftKey) return; // pinch-zoom, mouse horizontal scroll
      const dx = settings.invertDirection ? -event.deltaX : event.deltaX;
      const dy = event.deltaY;

      const inGesture = endTimer !== undefined;
      if (!inGesture) {
        // Cheap filter: a gesture can only begin by moving toward the left edge.
        if (!(dx < 0 && -dx > Math.abs(dy))) return;
        if (idleHere(settings)) return;

        const probe = probeHistory();
        if (!probe.noBack) {
          // Often not a problem at all (a normal back swipe), so only now and then.
          if (event.timeStamp - lastRejectLog > 10_000) {
            lastRejectLog = event.timeStamp;
            trace('left-to-browser', `history=${probe.historyLength} canGoBack=${probe.canGoBack} entries=${probe.visibleEntries}`);
          }
          return;
        }
        if (closable.closable === undefined) {
          void closable.refresh(); // the early ask failed: retry, this swipe is lost
          return;
        }
        active = closable.closable ? detector : hintDetector;
      }

      // Both must be read while the event is dispatching; defaultPrevented only after the page had its say.
      const scrollable = canScrollInDirection(event, settings.invertDirection);
      const t = event.timeStamp;
      const target = active;
      setTimeout(() => {
        if (ctx.isInvalid) return;
        const update = target.feed({ dx, dy, t, canScrollLeft: scrollable, consumed: event.defaultPrevented });
        if (target === detector) apply(update);
        else applyHint(update);
      }, 0);
      scheduleEnd();
    }

    ctx.addEventListener(window, 'wheel', onWheel, { passive: true });

    // We are the tab a swipe-close just returned to.
    const onMessage = (message: BackgroundMessage, _sender: chrome.runtime.MessageSender, sendResponse: (value: unknown) => void) => {
      if (ctx.isInvalid) return;
      if (message.type === 'copy-link-here') {
        void copyOnPage(location.href).then(sendResponse, () => sendResponse(false));
        return true;
      }
      if (message.type === 'has-unsaved-input') {
        sendResponse(hasUnsavedInput());
        return;
      }
      if (message.type === 'link-text') {
        sendResponse(lastLink?.url === message.url ? lastLink.text : '');
        return;
      }
      if (message.type === 'compose-note') {
        if (!(document.documentElement instanceof HTMLElement)) {
          sendResponse(false);
          return;
        }
        // The live selection keeps line breaks the menu's copy loses.
        const quote = window.getSelection()?.toString().trim() || message.quote;
        openNoteDialog({
          quote,
          anchor: selectionAnchor(),
          texts: message.texts,
          colorScheme: message.colorScheme,
          onsave: async (note) => {
            try {
              const reply = await chrome.runtime.sendMessage<ContentMessage, CommandResult>({
                type: 'stash-with-note',
                quote,
                note,
              });
              return reply?.ok ? undefined : (reply?.error ?? message.texts.failed);
            } catch {
              return message.texts.noReply;
            }
          },
        });
        sendResponse(true);
        return;
      }
      if (message.type === 'stashed') playStashed(message.label);
      // Not rate-limited like the swipe hint: a failed stash must be said every time.
      if (message.type === 'stash-failed' || message.type === 'link-copied') showHint(message.text);
      if (message.type === 'reveal' && !prefersReducedMotion()) armReveal();
      sendResponse(true); // lets the worker wait until we are armed before it switches tabs
    };
    chrome.runtime.onMessage.addListener(onMessage);
    ctx.onInvalidated(() => {
      clearTimeout(endTimer);
      indicator.destroy();
      closeNoteDialog();
      // The extension may be reloaded already: its runtime API can be gone or throw by now.
      quietly(() => chrome.runtime.onMessage?.removeListener(onMessage));
    });

    /** Where the current selection is on screen, or undefined when there is none to measure. */
    function selectionAnchor(): Anchor | undefined {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return undefined;
      const lines = [...selection.getRangeAt(0).getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      const first = lines[0];
      const last = lines.at(-1);
      if (!first || !last) return undefined; // a selection inside a field has no measurable range
      return { top: first.top, bottom: last.bottom, left: Math.min(...lines.map((r) => r.left)) };
    }

    // Chromium gives Cmd+Shift+C to the DevTools element picker before the extension's command whenever the page
    // does not keep the key for itself, so take it here first and copy while the key press lasts; the worker then
    // says so on the page. Firefox opens its inspector whatever the page does, so it keeps the command's Alt+Shift+C.
    // Not when the user gave the command another key, and not in a text field off macOS: web terminals and
    // editors copy with Ctrl+Shift+C there, and must keep the key.
    if (!import.meta.env.FIREFOX) {
      let takeCopyKey = true;
      void copyLinkKeyItem.getValue().then((value) => (takeCopyKey = value), () => {});
      ctx.onInvalidated(copyLinkKeyItem.watch((value) => (takeCopyKey = value ?? true)));
      ctx.addEventListener(
        window,
        'keydown',
        (event) => {
          if (ctx.isInvalid || !event.isTrusted) return;
          if (!takeCopyKey || !isCopyLinkKey(event)) return;
          if (!isMac() && isTextTarget(event.composedPath()[0] ?? event.target)) return;
          event.preventDefault();
          event.stopImmediatePropagation();
          if (event.repeat) return;
          void copyOnPage(location.href).catch(() => false).then((copied) =>
            quietly(() => chrome.runtime.sendMessage<ContentMessage>({ type: 'copy-link', copied })),
          );
        },
        { capture: true },
      );
    }

    // The context menu API does not say what a link is called, so remember the last right-clicked one.
    let lastLink: { url: string; text: string } | undefined;
    ctx.addEventListener(
      window,
      'contextmenu',
      (event) => {
        if (ctx.isInvalid) return;
        const anchor = event.composedPath().find((node): node is HTMLAnchorElement => node instanceof HTMLAnchorElement);
        const text = anchor?.innerText || anchor?.title || anchor?.getAttribute('aria-label') || '';
        lastLink = anchor ? { url: anchor.href, text: text.trim() } : undefined;
      },
      { capture: true },
    );
  },
});
