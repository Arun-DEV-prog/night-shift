/**
 * Per-session asynchronous mutex so events within one session are serialized
 * while different sessions run concurrently without blocking each other.
 */
export class SessionLockManager {
  private readonly queues = new Map<string, Promise<void>>();

  async runExclusive<T>(sessionId: string, fn: () => Promise<T> | T): Promise<T> {
    const previous = this.queues.get(sessionId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });

    const tail = previous.then(() => current);
    this.queues.set(sessionId, tail);

    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (this.queues.get(sessionId) === tail) {
        this.queues.delete(sessionId);
      }
    }
  }
}
