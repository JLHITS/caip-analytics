/**
 * Shared cache primitives for the national-data repository.
 *
 * AsyncRequestCache deduplicates work by key without coupling a shared request
 * to the first caller's AbortSignal. Each caller is a subscriber: aborting one
 * subscriber rejects only that subscriber, while the underlying request is
 * aborted once no subscribers remain. Rejected work is never cached, so the
 * next caller can retry.
 */

export const createAbortError = (reason) => {
  if (reason?.name === 'AbortError') return reason;

  const message = typeof reason === 'string' && reason
    ? reason
    : 'The operation was aborted.';

  if (typeof DOMException === 'function') {
    return new DOMException(message, 'AbortError');
  }

  const error = new Error(message);
  error.name = 'AbortError';
  return error;
};

const detachSubscriber = (entry, subscriber) => {
  if (!subscriber.active) return;
  subscriber.active = false;
  entry.subscribers.delete(subscriber);
  subscriber.signal?.removeEventListener('abort', subscriber.onAbort);
};

export class AsyncRequestCache {
  constructor({ shouldCache = () => true } = {}) {
    this.shouldCache = shouldCache;
    this.entries = new Map();
  }

  /**
   * Get or start work for a key.
   *
   * loader receives a cache-owned AbortSignal. Callers must not pass their own
   * signal into the shared underlying operation; subscriber cancellation is
   * handled by this class.
   */
  get(key, loader, { signal } = {}) {
    if (signal?.aborted) {
      return Promise.reject(createAbortError(signal.reason));
    }

    let entry = this.entries.get(key);
    if (entry?.state === 'fulfilled') {
      return Promise.resolve(entry.value);
    }

    if (!entry) {
      entry = this.#start(key, loader);
    }

    return this.#subscribe(key, entry, signal);
  }

  #start(key, loader) {
    const entry = {
      state: 'pending',
      controller: new AbortController(),
      subscribers: new Set(),
      value: undefined,
    };
    this.entries.set(key, entry);

    // Start in a microtask so the first subscriber is attached before a loader
    // that returns synchronously can settle.
    Promise.resolve()
      .then(() => loader({ signal: entry.controller.signal }))
      .then(
        (value) => this.#fulfill(key, entry, value),
        (error) => this.#reject(key, entry, error),
      );

    return entry;
  }

  #subscribe(key, entry, signal) {
    return new Promise((resolve, reject) => {
      const subscriber = {
        active: true,
        signal,
        resolve,
        reject,
        onAbort: null,
      };

      subscriber.onAbort = () => {
        if (!subscriber.active) return;
        detachSubscriber(entry, subscriber);
        reject(createAbortError(signal?.reason));

        // Nobody is waiting for this work anymore. Remove it before aborting so
        // a new caller can immediately start a clean retry.
        if (entry.state === 'pending' && entry.subscribers.size === 0) {
          if (this.entries.get(key) === entry) this.entries.delete(key);
          entry.controller.abort(createAbortError(signal?.reason));
        }
      };

      entry.subscribers.add(subscriber);
      signal?.addEventListener('abort', subscriber.onAbort, { once: true });

      // Defensive check for AbortSignal implementations that could change state
      // between the initial get() check and listener registration.
      if (signal?.aborted) subscriber.onAbort();
    });
  }

  #fulfill(key, entry, value) {
    if (entry.state !== 'pending') return;

    let cacheValue;
    try {
      cacheValue = this.shouldCache(value, key);
    } catch (error) {
      this.#reject(key, entry, error);
      return;
    }
    entry.state = 'fulfilled';
    entry.value = value;
    entry.controller = null;

    if (this.entries.get(key) === entry && !cacheValue) {
      this.entries.delete(key);
    }

    for (const subscriber of [...entry.subscribers]) {
      detachSubscriber(entry, subscriber);
      subscriber.resolve(value);
    }
  }

  #reject(key, entry, error) {
    if (entry.state !== 'pending') return;

    entry.state = 'rejected';
    if (this.entries.get(key) === entry) this.entries.delete(key);

    for (const subscriber of [...entry.subscribers]) {
      detachSubscriber(entry, subscriber);
      subscriber.reject(error);
    }
  }

  /** Remove one entry. Pending subscribers are aborted by default. */
  delete(key, { abortInFlight = true } = {}) {
    const entry = this.entries.get(key);
    if (!entry) return false;
    this.entries.delete(key);

    if (entry.state === 'pending' && abortInFlight) {
      const error = createAbortError('The cached request was cleared.');
      entry.state = 'rejected';
      entry.controller.abort(error);
      for (const subscriber of [...entry.subscribers]) {
        detachSubscriber(entry, subscriber);
        subscriber.reject(error);
      }
    }

    return true;
  }

  /** Clear completed values and, by default, cancel pending work. */
  clear({ abortInFlight = true } = {}) {
    for (const key of [...this.entries.keys()]) {
      this.delete(key, { abortInFlight });
    }
  }

  peek(key) {
    const entry = this.entries.get(key);
    return entry?.state === 'fulfilled' ? entry.value : undefined;
  }

  get size() {
    return this.entries.size;
  }
}

/**
 * Small completed-value LRU used by bounded snapshot and entity repositories.
 */
export class LruCache {
  constructor(maxEntries, { onEvict } = {}) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new TypeError('maxEntries must be a positive integer');
    }
    this.maxEntries = maxEntries;
    this.onEvict = onEvict;
    this.entries = new Map();
  }

  has(key) {
    return this.entries.has(key);
  }

  get(key) {
    if (!this.entries.has(key)) return undefined;
    const value = this.entries.get(key);
    this.entries.delete(key);
    this.entries.set(key, value);
    return value;
  }

  peek(key) {
    return this.entries.get(key);
  }

  set(key, value) {
    if (this.entries.has(key)) this.entries.delete(key);
    this.entries.set(key, value);

    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      const oldestValue = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      this.onEvict?.(oldestValue, oldestKey, 'capacity');
    }

    return this;
  }

  delete(key) {
    return this.entries.delete(key);
  }

  clear() {
    this.entries.clear();
  }

  get size() {
    return this.entries.size;
  }

  keys() {
    return this.entries.keys();
  }
}
