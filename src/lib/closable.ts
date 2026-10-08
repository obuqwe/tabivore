/**
 * Remembers whether this tab was opened by a link. The answer lives in the worker, so it is asked for
 * ahead of the first swipe: a swipe that ends before the reply would otherwise be lost.
 */
export class ClosableCache {
  private value: boolean | undefined;
  private asking = false;

  constructor(private readonly ask: () => Promise<boolean | undefined>) {}

  /** undefined until the worker has answered. */
  get closable(): boolean | undefined {
    return this.value;
  }

  /** Ask once at a time; a failed ask (worker asleep, extension reloaded) leaves the value unknown for a retry. */
  async refresh(): Promise<void> {
    if (this.asking) return;
    this.asking = true;
    try {
      this.value = (await this.ask()) ?? false;
    } catch {
      // ask again on the next swipe
    } finally {
      this.asking = false;
    }
  }
}
