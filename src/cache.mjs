export function createCache({ ttlMs = 30_000, now = () => Date.now() } = {}) {
  const entries = new Map();
  return {
    // `keep` says whether a computed value may be served again: a section that failed is asked
    // for anew on the next request, so a reload is a real second try.
    async get(key, compute, { keep = () => true } = {}) {
      const hit = entries.get(key);
      if (hit && hit.expires > now()) return hit.value;
      const value = await compute();
      if (keep(value)) entries.set(key, { value, expires: now() + ttlMs });
      return value;
    },
    clear() {
      entries.clear();
    },
  };
}
