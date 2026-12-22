/** Matemática espacial pura: atenuación, orientación del oyente, oclusión -> filtro. */
import type { Vec3 } from '@zf/shared/types/math';
import type { SoundCategory } from './soundKeys';

export interface SpatialProfile {
  refDistance: number;
  rolloff: number;
  /** Distancia a partir de la cual el sonido se descarta (inaudible). */
  maxDistance: number;
  /** Loudness base (0..1) para indicadores de accesibilidad. */
  loudness: number;
}

export const SPATIAL_PROFILES: Record<SoundCategory, SpatialProfile> = {
  gunshot: { refDistance: 8, rolloff: 0.85, maxDistance: 260, loudness: 1.0 },
  footstep: { refDistance: 1.5, rolloff: 1.5, maxDistance: 38, loudness: 0.35 },
  explosion: { refDistance: 14, rolloff: 0.65, maxDistance: 320, loudness: 1.0 },
  impact: { refDistance: 2.5, rolloff: 1.4, maxDistance: 50, loudness: 0.3 },
  voice: { refDistance: 3, rolloff: 1.0, maxDistance: 70, loudness: 0.5 },
  ability: { refDistance: 4, rolloff: 1.0, maxDistance: 80, loudness: 0.5 },
  misc: { refDistance: 3, rolloff: 1.1, maxDistance: 60, loudness: 0.3 },
};

export function distanceBetween(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** Atenuación del modelo 'inverse' de Web Audio: ref / (ref + rolloff * (d - ref)). */
export function inverseGain(distance: number, ref: number, rolloff: number): number {
  const d = Math.max(distance, ref);
  return ref / (ref + rolloff * (d - ref));
}

export function attenuation(category: SoundCategory, distance: number): number {
  const p = SPATIAL_PROFILES[category];
  return inverseGain(distance, p.refDistance, p.rolloff);
}

/** Sonoridad percibida (0..1) para indicadores visuales. */
export function loudnessAt(category: SoundCategory, distance: number, volume = 1, occlusion = 0): number {
  const p = SPATIAL_PROFILES[category];
  const a = attenuation(category, distance);
  return Math.max(0, Math.min(1, p.loudness * volume * a * 1.6 * (1 - 0.6 * occlusion)));
}

export function isAudible(category: SoundCategory, distance: number): boolean {
  return distance <= SPATIAL_PROFILES[category].maxDistance;
}

/** Dirección de mirada (sistema del juego: +Y arriba, yaw 0 -> +Z). */
export function forwardFromYawPitch(yaw: number, pitch: number): Vec3 {
  const cp = Math.cos(pitch);
  return { x: Math.sin(yaw) * cp, y: Math.sin(pitch), z: Math.cos(yaw) * cp };
}

/**
 * Web Audio es mano derecha (adelante por defecto = -Z); el juego es mano izquierda (adelante = +Z).
 * Reflejar Z en posiciones y orientación mantiene derecha=+X a ambos lados.
 */
export function toAudioSpace(v: Vec3): Vec3 {
  return { x: v.x, y: v.y, z: -v.z };
}

/** Corte de paso bajo (Hz) por oclusión (0..1) y distancia (absorción del aire). */
export function lowpassCutoff(occlusion: number, distance: number): number {
  const occ = Math.max(0, Math.min(1, occlusion));
  const air = Math.max(2500, 20000 / (1 + distance * 0.035));
  const occCut = 18000 * Math.pow(650 / 18000, occ);
  return Math.max(400, Math.min(air, occCut));
}

export function occlusionGain(occlusion: number): number {
  return 1 - 0.55 * Math.max(0, Math.min(1, occlusion));
}
