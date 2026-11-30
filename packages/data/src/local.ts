// Browser storage for demos: one JSON document in localStorage, re-seeded
// every day so visitors always see clean sample data. Tabs on the same
// device stay in sync through BroadcastChannel (book on the site, see it in
// the dashboard). Falls back to memory when storage is blocked.

export interface LocalDoc {
  version: number;
  seededOn: string;
}

export interface LocalDB<T extends LocalDoc> {
  read(): T;
  write(next: T, event: ChangeEvent): void;
  subscribe(fn: (e: ChangeEvent) => void): () => void;
  reset(): T;
}

export interface ChangeEvent {
  type: string;
  id?: string;
  [k: string]: unknown;
}

export function createLocalDB<T extends LocalDoc>({
  key, version, today, seed,
}: {
  key: string;
  version: number;
  today: () => string;
  seed: () => T;
}): LocalDB<T> {
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(key) : null;
  const listeners = new Set<(e: ChangeEvent) => void>();
  let memory: T | null = null;
  let cache: { raw: string | null; doc: T } | null = null;

  function load(): T | null {
    try {
      const raw = localStorage.getItem(key);
      if (cache && cache.raw === raw) return cache.doc;
      const doc = raw ? (JSON.parse(raw) as T) : null;
      if (doc) cache = { raw, doc };
      return doc;
    } catch {
      return memory;
    }
  }

  function save(doc: T) {
    memory = doc;
    try {
      const raw = JSON.stringify(doc);
      localStorage.setItem(key, raw);
      cache = { raw, doc };
    } catch { /* private mode or full: memory only */ }
  }

  const emit = (e: ChangeEvent) => listeners.forEach(fn => fn(e));

  channel?.addEventListener('message', e => emit(e.data as ChangeEvent));
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', e => { if (e.key === key && !channel) emit({ type: 'sync' }); });
  }

  const db: LocalDB<T> = {
    read() {
      const doc = load() ?? memory;
      if (doc && doc.version === version && doc.seededOn === today()) return doc;
      return db.reset();
    },
    write(next, event) {
      save(next);
      channel?.postMessage(event);
      emit(event);
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    reset() {
      const doc = seed();
      save(doc);
      channel?.postMessage({ type: 'reset' });
      emit({ type: 'reset' });
      return doc;
    },
  };
  return db;
}

/** Small deterministic random generator so seeds look the same all day. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const hashString = (s: string) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;

export const uid = (prefix = '') =>
  prefix + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
