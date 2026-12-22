/** Almacén clave-valor asíncrono: IndexedDB con respaldo a localStorage y a memoria. */

export interface KVStore {
  readonly kind: 'indexeddb' | 'localstorage' | 'memory';
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export class MemoryStore implements KVStore {
  readonly kind = 'memory' as const;
  private m = new Map<string, string>();
  async get<T>(key: string): Promise<T | undefined> {
    const v = this.m.get(key);
    return v === undefined ? undefined : (JSON.parse(v) as T);
  }
  async set(key: string, value: unknown): Promise<void> { this.m.set(key, JSON.stringify(value)); }
  async delete(key: string): Promise<void> { this.m.delete(key); }
  async keys(): Promise<string[]> { return [...this.m.keys()]; }
}

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
  key(i: number): string | null;
  readonly length: number;
}

export class LocalStorageStore implements KVStore {
  readonly kind = 'localstorage' as const;
  constructor(private ls: StorageLike, private prefix = 'zf:') {}
  async get<T>(key: string): Promise<T | undefined> {
    const v = this.ls.getItem(this.prefix + key);
    if (v === null) return undefined;
    try { return JSON.parse(v) as T; } catch { return undefined; }
  }
  async set(key: string, value: unknown): Promise<void> { this.ls.setItem(this.prefix + key, JSON.stringify(value)); }
  async delete(key: string): Promise<void> { this.ls.removeItem(this.prefix + key); }
  async keys(): Promise<string[]> {
    const out: string[] = [];
    for (let i = 0; i < this.ls.length; i++) {
      const k = this.ls.key(i);
      if (k && k.startsWith(this.prefix)) out.push(k.slice(this.prefix.length));
    }
    return out;
  }
}

const DB_NAME = 'zerofront';
const STORE = 'kv';

export class IndexedDbStore implements KVStore {
  readonly kind = 'indexeddb' as const;
  private constructor(private db: IDBDatabase) {}
  static open(idb: IDBFactory, timeoutMs = 3000): Promise<IndexedDbStore> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('idb timeout')), timeoutMs);
      let req: IDBOpenDBRequest;
      try { req = idb.open(DB_NAME, 1); } catch (e) { clearTimeout(timer); reject(e); return; }
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => { clearTimeout(timer); resolve(new IndexedDbStore(req.result)); };
      req.onerror = () => { clearTimeout(timer); reject(req.error ?? new Error('idb error')); };
      req.onblocked = () => { clearTimeout(timer); reject(new Error('idb blocked')); };
    });
  }
  private tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const r = fn(this.db.transaction(STORE, mode).objectStore(STORE));
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  async get<T>(key: string): Promise<T | undefined> { return (await this.tx('readonly', (s) => s.get(key))) as T | undefined; }
  async set(key: string, value: unknown): Promise<void> { await this.tx('readwrite', (s) => s.put(value, key)); }
  async delete(key: string): Promise<void> { await this.tx('readwrite', (s) => s.delete(key)); }
  async keys(): Promise<string[]> { return (await this.tx('readonly', (s) => s.getAllKeys())).map(String); }
}

export interface StoreEnv {
  indexedDB?: IDBFactory | undefined;
  localStorage?: StorageLike | undefined;
}

/** Abre el mejor almacén disponible. Nunca lanza. */
export async function openStore(env?: StoreEnv): Promise<KVStore> {
  const g = globalThis as unknown as StoreEnv;
  const e: StoreEnv = env ?? { indexedDB: g.indexedDB, localStorage: safeLocalStorage() };
  if (e.indexedDB) {
    try {
      const s = await IndexedDbStore.open(e.indexedDB);
      await s.set('__probe', 1);
      return s;
    } catch { /* cae a localStorage */ }
  }
  if (e.localStorage) {
    try {
      e.localStorage.setItem('zf:__probe', '1');
      e.localStorage.removeItem('zf:__probe');
      return new LocalStorageStore(e.localStorage);
    } catch { /* cae a memoria */ }
  }
  return new MemoryStore();
}

function safeLocalStorage(): StorageLike | undefined {
  try { return (globalThis as unknown as { localStorage?: StorageLike }).localStorage; } catch { return undefined; }
}

// ---------------- Migraciones versionadas ----------------
export const SCHEMA_KEY = '__schema';
export type Migration = (store: KVStore) => Promise<void>;

/** Ejecuta las migraciones pendientes (índice i = migración a la versión i+1). Devuelve la versión final. */
export async function runMigrations(store: KVStore, migrations: Migration[]): Promise<number> {
  let v = (await store.get<number>(SCHEMA_KEY)) ?? 0;
  while (v < migrations.length) {
    await (migrations[v] as Migration)(store);
    v++;
    await store.set(SCHEMA_KEY, v);
  }
  return v;
}

/** Guardado diferido: coalesce escrituras por clave. */
export class DebouncedSaver {
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private pending = new Map<string, () => unknown>();
  constructor(private store: KVStore, private delayMs = 400) {}
  schedule(key: string, getValue: () => unknown): void {
    this.pending.set(key, getValue);
    const t = this.timers.get(key);
    if (t) clearTimeout(t);
    this.timers.set(key, setTimeout(() => void this.flushKey(key), this.delayMs));
  }
  private async flushKey(key: string): Promise<void> {
    const get = this.pending.get(key);
    this.pending.delete(key);
    this.timers.delete(key);
    if (!get) return;
    try { await this.store.set(key, get()); } catch (e) { console.warn('[persistence] save failed', key, e); }
  }
  async flush(): Promise<void> {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    await Promise.all([...this.pending.keys()].map((k) => this.flushKey(k)));
  }
}
