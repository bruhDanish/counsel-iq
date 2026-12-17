/**
 * Lightweight in-memory TTL cache with single-flight request deduplication.
 * Safe for bounded reference/directory datasets and short-TTL read coalescing;
 * callers remain responsible for role/center authorization checks and explicit
 * invalidation on writes.
 */
export class TtlCache<T> {
  private readonly store = new Map<string, { value: T; expiresAt: number }>();
  private readonly inFlight = new Map<string, Promise<T>>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(ttlMs: number, maxEntries = 64) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
  }

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T): void {
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, {
      value,
      expiresAt: Date.now() + this.ttlMs,
    });
  }

  async getOrLoad(key: string, loader: () => Promise<T>): Promise<T> {
    const cached = this.get(key);
    if (cached !== undefined) {
      return cached;
    }

    const pending = this.inFlight.get(key);
    if (pending) {
      return pending;
    }

    const promise = loader()
      .then((value) => {
        this.set(key, value);
        return value;
      })
      .finally(() => {
        this.inFlight.delete(key);
      });

    this.inFlight.set(key, promise);
    return promise;
  }

  invalidate(key?: string): void {
    if (key === undefined) {
      this.store.clear();
      this.inFlight.clear();
      return;
    }
    this.store.delete(key);
    this.inFlight.delete(key);
  }

  invalidatePrefix(prefix: string): void {
    for (const key of Array.from(this.store.keys())) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
    for (const key of Array.from(this.inFlight.keys())) {
      if (key.startsWith(prefix)) {
        this.inFlight.delete(key);
      }
    }
  }
}

export type CacheTag =
  | 'users'
  | 'centers'
  | 'institutions'
  | 'invitations'
  | 'auditLogs'
  | 'leads'
  | 'tasks'
  | 'search';

type InvalidationListener = () => void;
const tagListeners = new Map<CacheTag, Set<InvalidationListener>>();

export function onCacheInvalidate(tags: CacheTag[], listener: InvalidationListener): void {
  for (const tag of tags) {
    let set = tagListeners.get(tag);
    if (!set) {
      set = new Set();
      tagListeners.set(tag, set);
    }
    set.add(listener);
  }
}

export function emitCacheInvalidate(...tags: CacheTag[]): void {
  for (const tag of tags) {
    const set = tagListeners.get(tag);
    if (!set) continue;
    for (const fn of set) {
      try {
        fn();
      } catch {
        // Ignore cache invalidation listener errors
      }
    }
  }
}

