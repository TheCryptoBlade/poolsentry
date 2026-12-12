/** Tiny in-memory TTL cache. Keys always include network + address, so
 * entries can never leak across tokens or pools. */
const store = new Map<string, { exp: number; value: unknown }>();

export function cacheGet<T>(key: string): T | undefined {
  const hit = store.get(key);
  if (!hit) return undefined;
  if (hit.exp < Date.now()) {
    store.delete(key);
    return undefined;
  }
  return hit.value as T;
}

export function cacheSet<T>(key: string, value: T, ttlMs: number) {
  if (store.size > 2000) {
    const now = Date.now();
    for (const [k, v] of store) if (v.exp < now) store.delete(k);
    if (store.size > 2000) store.clear();
  }
  store.set(key, { exp: Date.now() + ttlMs, value });
}
