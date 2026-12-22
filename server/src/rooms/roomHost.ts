/**
 * Construcción del RoomHost de servidor (común a Durable Object y Node).
 */
import { loadMap } from '@zf/shared/maps/index';
import { base64url } from '@zf/shared/room/codes';
import type { LogLevel, RoomHost, RoomSummary } from '@zf/shared/room/types';
import type { IMatchSim, MatchConfig } from '@zf/shared/types/game';
import type { MapDef } from '@zf/shared/types/map';
import { createMatchSim as defaultCreateMatchSim } from '../game/simFactory';
import { cryptoRandomBytes, sha256Hex } from '../http/util';
import type { Persistence } from '../persistence/Persistence';
import { applyRoomResult } from '../tournaments/service';

export interface ServerHostOptions {
  code: string;
  region: string;
  persistence?: Persistence | null;
  createMatchSim?: (cfg: MatchConfig) => IMatchSim;
  loadMap?: (id: string) => Promise<MapDef>;
  onSummary?: (s: RoomSummary) => void;
  onEmpty?: () => void;
  onClosed?: () => void;
  onStateChange?: () => void;
  onMatchEnded?: () => void;
  logLevel?: LogLevel;
  /**
   * Intervalos con compensación de deriva (Node). En Windows la resolución del temporizador del
   * SO (~15,6 ms) convierte un setInterval de 33,3 ms en ~24 Hz; esto mantiene la media en tickHz.
   */
  preciseTimers?: boolean;
}

export interface PreciseHandle {
  t: ReturnType<typeof setTimeout> | null;
  stopped: boolean;
}

export function preciseInterval(fn: () => void, ms: number): PreciseHandle {
  const h: PreciseHandle = { t: null, stopped: false };
  const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  let next = clock() + ms;
  const loop = () => {
    if (h.stopped) return;
    fn();
    if (h.stopped) return;
    next += ms;
    const now = clock();
    // Periodos perdidos en un parón: no se recuperan. La simulación avanza por reloj; repetirlos duplicaría el tick.
    if (now > next) next = now + ms;
    h.t = setTimeout(loop, Math.max(0, next - now));
  };
  h.t = setTimeout(loop, ms);
  return h;
}

const LEVELS: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

export function createServerRoomHost(o: ServerHostOptions): RoomHost {
  const minLevel = LEVELS[o.logLevel ?? 'info'];
  const persistence = o.persistence ?? null;
  const host: RoomHost = {
    region: o.region,
    now: () => Date.now(),
    perfNow: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
    setInterval: (fn, ms) => (o.preciseTimers ? preciseInterval(fn, ms) : setInterval(fn, ms)),
    clearInterval: (h) => {
      if (h && typeof h === 'object' && 'stopped' in h) {
        const p = h as PreciseHandle;
        p.stopped = true;
        if (p.t) clearTimeout(p.t);
      } else clearInterval(h as ReturnType<typeof setInterval>);
    },
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    randomBytes: (n) => cryptoRandomBytes(n),
    sha256: (text) => sha256Hex(text),
    loadMap: o.loadMap ?? ((id) => loadMap(id)),
    createMatchSim: o.createMatchSim ?? defaultCreateMatchSim,
    log(level, msg, data) {
      if (LEVELS[level] < minLevel) return;
      const line = `[room ${o.code}] ${msg}`;
      if (level === 'error') console.error(line, data ?? '');
      else if (level === 'warn') console.warn(line, data ?? '');
      else console.log(line, data ?? '');
    },
    onSummary: o.onSummary,
    onEmpty: o.onEmpty,
    onClosed: o.onClosed,
    onStateChange: o.onStateChange,
  };
  if (persistence) {
    host.persistMatch = async (result, participants, xp, roomCode) => {
      o.onMatchEnded?.();
      await persistence.recordMatch({
        matchId: base64url(cryptoRandomBytes(16)),
        roomCode,
        result,
        participants,
        xp,
        endedAt: Date.now(),
      });
    };
    host.onTournamentResult = async (ref, outcome, roomCode) => {
      // Un fallo puntual de la base de datos dejaría el cuadro parado: se reintenta con espera.
      for (let i = 0; ; i++) {
        try {
          const r = await applyRoomResult(persistence, ref, outcome, roomCode, Date.now());
          if (!r.ok) host.log('warn', 'tournament result rejected', { tournament: ref.code, match: ref.matchId, error: r.error });
          return;
        } catch (err) {
          if (i >= 3) throw err;
          await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** i));
        }
      }
    };
    host.verifyProfile = async (profileId, token) => {
      if (!(await persistence.verifyToken(profileId, await sha256Hex(token)))) return null;
      return persistence.getProgress(profileId);
    };
  } else {
    host.persistMatch = () => {
      o.onMatchEnded?.();
    };
  }
  return host;
}
