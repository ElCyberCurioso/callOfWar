/**
 * Subtítulos: el texto de lo que solo se oye. Dos líneas independientes: el anunciador (objetivos, rondas,
 * rachas) y los sonidos importantes del entorno, con la dirección de la que vienen.
 */
import { ABILITY_BY_ID } from '@zf/shared/content/abilities';
import { STREAK_BY_ID } from '@zf/shared/content/streaks';
import type { AbilityId, StreakId } from '@zf/shared/types/content';
import { t } from '../localization';

interface CaptionRule { key: string; prio: number; maxDist: number; ms: number; /** Silencio mínimo antes de repetir el mismo rótulo. */ every: number }
const GUNSHOT: CaptionRule = { key: 'sub.gunshot', prio: 2, maxDist: 60, ms: 1300, every: 2500 };
const FOOTSTEP: CaptionRule = { key: 'sub.footstep', prio: 1, maxDist: 14, ms: 1000, every: 2500 };
const EXPLOSION: CaptionRule = { key: 'sub.explosion', prio: 4, maxDist: 80, ms: 1600, every: 600 };
const GRENADE: CaptionRule = { key: 'sub.grenade', prio: 5, maxDist: 25, ms: 1600, every: 600 };
const RELOAD: CaptionRule = { key: 'sub.reload', prio: 3, maxDist: 15, ms: 1300, every: 1500 };
const LAND: CaptionRule = { key: 'sub.land', prio: 1, maxDist: 14, ms: 1000, every: 2500 };
const NAMED: CaptionRule = { key: 'sub.named', prio: 3, maxDist: 60, ms: 1600, every: 1500 };

/** Rótulo para un sonido 3D, o null si no lo merece. */
export function captionRule(key: string, category: string): CaptionRule | null {
  if (key === 'grenade_pin') return GRENADE;
  if (key === 'explosion_smoke') return null;
  if (category === 'explosion') return EXPLOSION;
  if (category === 'gunshot') return GUNSHOT;
  if (key.startsWith('reload_')) return RELOAD;
  if (key === 'land_hard') return LAND;
  if (key.startsWith('ability_') || key.startsWith('streak_')) return NAMED;
  if (key.startsWith('step_') || key.startsWith('sprint_')) return FOOTSTEP;
  return null;
}

/** Sector de un ángulo relativo a la vista (0 = delante, positivo = derecha). */
export function directionKey(ang: number): 'sub.front' | 'sub.right' | 'sub.back' | 'sub.left' {
  const a = Math.atan2(Math.sin(ang), Math.cos(ang));
  if (Math.abs(a) <= Math.PI / 4) return 'sub.front';
  if (Math.abs(a) >= (3 * Math.PI) / 4) return 'sub.back';
  return a > 0 ? 'sub.right' : 'sub.left';
}

function nameOf(key: string): string {
  if (key.startsWith('ability_')) return ABILITY_BY_ID[key.slice(8) as AbilityId]?.name ?? '';
  return STREAK_BY_ID[key.slice(7) as StreakId]?.name ?? '';
}

export class SubtitleTrack {
  enabled = false;
  private voice = '';
  private voiceUntil = 0;
  private sound = '';
  private soundUntil = 0;
  private soundPrio = 0;
  private readonly lastAt = new Map<string, number>();
  private shown = '';

  /** `out` recibe el texto completo (una o dos líneas) solo cuando cambia; null = ocultar. */
  constructor(private readonly out: (text: string | null) => void) {}

  /** Frase del anunciador. */
  announce(text: string, now: number, ms = 3000): void {
    if (!this.enabled || !text) return;
    this.voice = text;
    this.voiceUntil = now + ms;
    this.refresh(now);
  }

  onSound(key: string, category: string, dist: number, angle: number, now: number): void {
    if (!this.enabled || dist < 1.5) return; // lo propio no se rotula
    const r = captionRule(key, category);
    if (!r || dist > r.maxDist) return;
    if (now < this.soundUntil && r.prio < this.soundPrio) return;
    const id = r === NAMED ? key : r.key;
    if (now - (this.lastAt.get(id) ?? -Infinity) < r.every) return;
    this.lastAt.set(id, now);
    this.sound = `[${r === NAMED ? nameOf(key) : t(r.key)}, ${t(directionKey(angle))}]`;
    this.soundPrio = r.prio;
    this.soundUntil = now + r.ms;
    this.refresh(now);
  }

  /** Por frame: retira lo que ha caducado. */
  update(now: number): void {
    if (this.shown === '') return;
    if (!this.enabled) { this.voiceUntil = this.soundUntil = 0; this.refresh(now); return; }
    if ((this.voice !== '' && now >= this.voiceUntil) || (this.sound !== '' && now >= this.soundUntil)) this.refresh(now);
  }

  private refresh(now: number): void {
    if (now >= this.voiceUntil) this.voice = '';
    if (now >= this.soundUntil) this.sound = '';
    const text = this.voice && this.sound ? `${this.voice}\n${this.sound}` : this.voice || this.sound;
    if (text === this.shown) return;
    this.shown = text;
    this.out(text || null);
  }
}
