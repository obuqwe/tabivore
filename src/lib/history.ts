interface NavigationLike {
  canGoBack: boolean;
  entries(): unknown[];
}

export interface HistoryProbe {
  noBack: boolean;
  historyLength: number;
  canGoBack: boolean | undefined;
  visibleEntries: number | undefined;
}

/**
 * Is there nothing to go back to in this tab? Errs toward "there is history" so
 * we never close a tab the browser could have navigated back in.
 *
 * history.length counts every entry of the tab (cross-origin too, forward ones
 * included). The Navigation API is exact about back/forward, but only sees
 * contiguous same-origin entries, so its canGoBack is trusted only when it sees
 * every entry history.length counts.
 */
export function probeHistory(): HistoryProbe {
  const historyLength = history.length;
  const nav = (window as unknown as { navigation?: NavigationLike }).navigation;
  const canGoBack = nav?.canGoBack;
  const visibleEntries = nav?.entries().length;

  const noBack =
    historyLength <= 1 || (nav !== undefined && !nav.canGoBack && visibleEntries === historyLength);
  return { noBack, historyLength, canGoBack, visibleEntries };
}
