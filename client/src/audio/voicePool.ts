/** Lógica pura de limitación de voces: prioridad por categoría y distancia, robo de la de menor prioridad. */
import type { SoundCategory } from './soundKeys';

export const CATEGORY_PRIORITY: Record<SoundCategory, number> = {
  voice: 6,
  gunshot: 5,
  explosion: 5,
  ability: 4,
  impact: 3,
  footstep: 3,
  misc: 2,
};

export interface VoiceInfo {
  category: SoundCategory;
  /** Distancia al oyente (m). 0 para sonidos propios/2D. */
  distance: number;
  /** Los sonidos propios/UI nunca se roban salvo por otros propios. */
  self?: boolean;
  /** Bucles: prioridad extra para no cortar ambientes. */
  loop?: boolean;
}

/** Mayor = más importante. */
export function voiceScore(v: VoiceInfo): number {
  const base = CATEGORY_PRIORITY[v.category] * 1000;
  const self = v.self ? 5000 : 0;
  const loop = v.loop ? 1500 : 0;
  return base + self + loop - Math.min(999, v.distance * 4);
}

export interface PoolEntry<T> extends VoiceInfo {
  id: number;
  handle: T;
  score: number;
}

export type AdmitResult<T> = { admit: false } | { admit: true; steal?: PoolEntry<T> };

export class VoicePool<T> {
  private readonly entries = new Map<number, PoolEntry<T>>();
  private nextId = 1;

  constructor(readonly maxVoices = 32) {}

  get size(): number {
    return this.entries.size;
  }

  /** Decide si una nueva voz entra y, si el pool está lleno, cuál robar. No modifica el pool. */
  evaluate(info: VoiceInfo): AdmitResult<T> {
    if (this.entries.size < this.maxVoices) return { admit: true };
    const s = voiceScore(info);
    let worst: PoolEntry<T> | undefined;
    for (const e of this.entries.values()) {
      if (!worst || e.score < worst.score) worst = e;
    }
    if (worst && s > worst.score) return { admit: true, steal: worst };
    return { admit: false };
  }

  add(info: VoiceInfo, handle: T): PoolEntry<T> {
    const e: PoolEntry<T> = { ...info, id: this.nextId++, handle, score: voiceScore(info) };
    this.entries.set(e.id, e);
    return e;
  }

  remove(id: number): boolean {
    return this.entries.delete(id);
  }

  update(id: number, patch: Partial<VoiceInfo>): void {
    const e = this.entries.get(id);
    if (!e) return;
    Object.assign(e, patch);
    e.score = voiceScore(e);
  }

  values(): IterableIterator<PoolEntry<T>> {
    return this.entries.values();
  }

  clear(): void {
    this.entries.clear();
  }
}
