/** Emisor de eventos mínimo y tipado. */
export class Emitter<E> {
  private map = new Map<keyof E, Set<(v: never) => void>>();
  on<K extends keyof E>(ev: K, cb: (v: E[K]) => void): () => void {
    let s = this.map.get(ev);
    if (!s) this.map.set(ev, (s = new Set()));
    s.add(cb as (v: never) => void);
    return () => {
      s?.delete(cb as (v: never) => void);
    };
  }
  emit<K extends keyof E>(ev: K, v: E[K]): void {
    const s = this.map.get(ev);
    if (!s) return;
    for (const cb of [...s]) {
      try {
        (cb as (v: E[K]) => void)(v);
      } catch (e) {
        console.error('[emitter]', String(ev), e);
      }
    }
  }
  clear(): void {
    this.map.clear();
  }
}
