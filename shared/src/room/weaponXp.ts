/**
 * XP de arma de una partida: bajas, bajas a la cabeza y asistencias. Lo usan el servidor (perfil
 * verificado) y el cliente (perfil local), para que los dos lleguen al mismo número.
 *
 * La simulación no guarda con qué arma se hizo cada asistencia, así que su XP va al arma con la que el
 * jugador acertó más disparos en la partida.
 */
import { XP_VALUES } from '../content/progression';
import type { PlayerMatchStats } from '../types/game';

const int = (v: unknown, max = 1e6): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.floor(v))) : 0);

/** Arma con más impactos (a igualdad, más bajas); null si no acertó con ninguna. */
export function mainWeapon(s: Pick<PlayerMatchStats, 'weapons'>): string | null {
  let best: string | null = null;
  let bh = 0;
  let bk = 0;
  for (const [id, w] of Object.entries(s.weapons ?? {})) {
    const hits = int(w.hits);
    const kills = int(w.kills);
    if (hits + kills === 0) continue;
    if (best === null || hits > bh || (hits === bh && kills > bk)) {
      best = id;
      bh = hits;
      bk = kills;
    }
  }
  return best;
}

export function matchWeaponXp(s: Pick<PlayerMatchStats, 'weapons' | 'assists'>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, w] of Object.entries(s.weapons ?? {})) {
    const kills = int(w.kills);
    out[id] = kills * XP_VALUES.weaponKill + Math.min(int(w.headshots), kills) * XP_VALUES.weaponHeadshot;
  }
  const main = mainWeapon(s);
  if (main) out[main] = (out[main] ?? 0) + int(s.assists, 1000) * XP_VALUES.assist;
  return out;
}
