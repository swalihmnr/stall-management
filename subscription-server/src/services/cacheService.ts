import crypto from 'crypto';

export interface CacheStats {
  backend: 'memory' | 'redis';
  hits: number;
  misses: number;
  sets: number;
  invalidations: number;
  errors: number;
  entries: number;
}

interface MemoryEntry {
  value: unknown;
  expiresAt: number;
  tags: Set<string>;
}

/**
 * Cache key builders following a consistent hierarchical key scheme so mutations
 * can perform targeted prefix and tag invalidation without flushing unrelated keys.
 */
export const CacheKeys = {
  dashboardSummary: (dateRange = '30d') => `dashboard:summary:${dateRange}`,
  dashboardRegistrationTrends: (dateRange = '30d') => `dashboard:registration-trends:${dateRange}`,
  dashboardSubscriptionTrends: (dateRange = '30d') => `dashboard:subscription-trends:${dateRange}`,
  plansList: (status = 'all') => `plans:list:${status}`,
  planDetail: (planId: string) => `plans:detail:${planId}`,
  usersList: (filtersHash: string, page: number, limit: number) =>
    `users:list:${filtersHash}:${page}:${limit}`,
  userDetail: (userId: string) => `users:detail:${userId}`,
  subscriptionDetail: (subscriptionId: string) => `subscriptions:detail:${subscriptionId}`,
  subscriptionByUser: (userId: string) => `subscriptions:user:${userId}`,
  paymentsSummary: (filtersHash: string, page: number, limit: number) =>
    `payments:list:${filtersHash}:${page}:${limit}`,
} as const;

export function normalizeFilterKey(params: Record<string, unknown>): string {
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(params).sort()) {
    const val = params[key];
    if (val !== undefined && val !== null && val !== '') {
      sorted[key] = typeof val === 'string' ? val.trim().toLowerCase() : val;
    }
  }
  const canonical = JSON.stringify(sorted);
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 16);
}

/**
 * Cache-aside manager using an in-memory bounded TTL/LRU store by default,
 * with fail-open guarantees so cache errors never block MongoDB-backed reads.
 * Optional custom store injection makes cache-failure resilience straightforward to test.
 */
export interface CacheStoreAdapter {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds: number, tags?: string[]): Promise<void>;
  del(key: string): Promise<void>;
  invalidateByPrefix(prefix: string): Promise<number>;
  invalidateByTag(tag: string): Promise<number>;
  size(): number;
  clearAll(): void;
}

class InMemoryCacheStore implements CacheStoreAdapter {
  private readonly store = new Map<string, MemoryEntry>();
  private readonly maxEntries: number;

  constructor(maxEntries = 1000) {
    this.maxEntries = maxEntries;
  }

  async get<T>(key: string): Promise<T | null> {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    // Refresh insertion order for LRU eviction
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value as T;
  }

  async set<T>(key: string, value: T, ttlSeconds: number, tags: string[] = []): Promise<void> {
    if (ttlSeconds <= 0) return;
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      // Evict oldest entry (FIFO/LRU)
      const oldestKey = this.store.keys().next().value;
      if (oldestKey) this.store.delete(oldestKey);
    }
    this.store.set(key, {
      value: structuredCloneSafe(value),
      expiresAt: Date.now() + ttlSeconds * 1000,
      tags: new Set(tags),
    });
  }

  async del(key: string): Promise<void> {
    this.store.delete(key);
  }

  async invalidateByPrefix(prefix: string): Promise<number> {
    let count = 0;
    for (const key of Array.from(this.store.keys())) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        count++;
      }
    }
    return count;
  }

  async invalidateByTag(tag: string): Promise<number> {
    let count = 0;
    for (const [key, entry] of Array.from(this.store.entries())) {
      if (entry.tags.has(tag)) {
        this.store.delete(key);
        count++;
      }
    }
    return count;
  }

  size(): number {
    const now = Date.now();
    for (const [key, entry] of Array.from(this.store.entries())) {
      if (now > entry.expiresAt) {
        this.store.delete(key);
      }
    }
    return this.store.size;
  }

  clearAll(): void {
    this.store.clear();
  }
}

function structuredCloneSafe<T>(val: T): T {
  try {
    return JSON.parse(JSON.stringify(val)) as T;
  } catch {
    return val;
  }
}

class CacheService {
  private adapter: CacheStoreAdapter = new InMemoryCacheStore(1000);
  private readonly backendMode: 'memory' | 'redis' = 'memory';
  private stats = {
    hits: 0,
    misses: 0,
    sets: 0,
    invalidations: 0,
    errors: 0,
  };

  /** Allows swapping the underlying store adapter (e.g., in tests to simulate cache outages). */
  setAdapter(adapter: CacheStoreAdapter): void {
    this.adapter = adapter;
  }

  resetDefaultAdapter(): void {
    this.adapter = new InMemoryCacheStore(1000);
    this.stats = { hits: 0, misses: 0, sets: 0, invalidations: 0, errors: 0 };
  }

  getStats(): CacheStats {
    return {
      backend: this.backendMode,
      ...this.stats,
      entries: this.adapter.size(),
    };
  }

  async getOrSet<T>(
    key: string,
    ttlSeconds: number,
    loader: () => Promise<T>,
    tags: string[] = []
  ): Promise<T> {
    try {
      const cached = await this.adapter.get<T>(key);
      if (cached !== null && cached !== undefined) {
        this.stats.hits++;
        return cached;
      }
    } catch (err) {
      this.stats.errors++;
      console.warn(`[cache] Read error for ${key}; falling back to MongoDB:`, (err as Error).message);
    }

    this.stats.misses++;
    const fresh = await loader();

    if (fresh !== undefined && fresh !== null) {
      try {
        await this.adapter.set(key, fresh, ttlSeconds, tags);
        this.stats.sets++;
      } catch (err) {
        this.stats.errors++;
        console.warn(`[cache] Write error for ${key}; continuing:`, (err as Error).message);
      }
    }

    return fresh;
  }

  async deleteKey(key: string): Promise<void> {
    try {
      await this.adapter.del(key);
      this.stats.invalidations++;
    } catch (err) {
      this.stats.errors++;
      console.warn(`[cache] Delete error for ${key}:`, (err as Error).message);
    }
  }

  async invalidatePrefix(prefix: string): Promise<void> {
    try {
      const removed = await this.adapter.invalidateByPrefix(prefix);
      this.stats.invalidations += removed;
    } catch (err) {
      this.stats.errors++;
      console.warn(`[cache] Prefix invalidation error for ${prefix}:`, (err as Error).message);
    }
  }

  async invalidateTag(tag: string): Promise<void> {
    try {
      const removed = await this.adapter.invalidateByTag(tag);
      this.stats.invalidations += removed;
    } catch (err) {
      this.stats.errors++;
      console.warn(`[cache] Tag invalidation error for ${tag}:`, (err as Error).message);
    }
  }

  async invalidateUserCache(userId?: string): Promise<void> {
    if (userId) {
      await this.deleteKey(CacheKeys.userDetail(userId));
      await this.deleteKey(CacheKeys.subscriptionByUser(userId));
    }
    await this.invalidatePrefix('users:list:');
    await this.invalidatePrefix('dashboard:');
  }

  async invalidateSubscriptionCache(subscriptionId?: string, userId?: string): Promise<void> {
    if (subscriptionId) {
      await this.deleteKey(CacheKeys.subscriptionDetail(subscriptionId));
    }
    if (userId) {
      await this.deleteKey(CacheKeys.subscriptionByUser(userId));
      await this.deleteKey(CacheKeys.userDetail(userId));
    }
    await this.invalidatePrefix('users:list:');
    await this.invalidatePrefix('dashboard:');
  }

  async invalidatePlanCache(planId?: string): Promise<void> {
    if (planId) {
      await this.deleteKey(CacheKeys.planDetail(planId));
    }
    await this.invalidatePrefix('plans:list:');
    await this.invalidatePrefix('subscriptions:');
    await this.invalidatePrefix('dashboard:');
  }

  async invalidatePaymentCache(userId?: string): Promise<void> {
    await this.invalidatePrefix('payments:list:');
    if (userId) {
      await this.deleteKey(CacheKeys.userDetail(userId));
      await this.deleteKey(CacheKeys.subscriptionByUser(userId));
    }
    await this.invalidatePrefix('users:list:');
    await this.invalidatePrefix('dashboard:');
  }

  clearAll(): void {
    this.adapter.clearAll();
  }
}

export const cacheService = new CacheService();

