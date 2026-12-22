/**
 * Ganchos de depuración/automatización: solo en desarrollo con `?devinput=1` (el pointer lock no está
 * disponible en navegadores automatizados). Expone `window.__zf.game` y `window.__zf.debug`.
 * No añade ninguna capacidad que el servidor no valide: solo pulsa los mismos atajos que el jugador.
 */
import type { InputMapper } from '../player/input';
import type { ActionId } from '../settings/model';
import type { GameScreen } from './GameScreen';

export interface ZfDebug {
  down(a: ActionId): void;
  up(a: ActionId): void;
  /** Pulsa y suelta tras `ms`. */
  press(a: ActionId, ms?: number): Promise<void>;
  /** Delta de ratón en píxeles. */
  look(dx: number, dy: number): void;
  setView(yaw: number, pitch: number): void;
  /** Apunta al enemigo visible más cercano (pruebas automáticas en local). */
  aimNearest(): { id: number; dist: number } | null;
  state(): Record<string, unknown>;
}

export function installDebugHooks(g: GameScreen, mapper: InputMapper): void {
  const code = (a: ActionId): string => mapper.prefs.bindings[a];
  const r2 = (v: number): number => Math.round(v * 100) / 100;
  const debug: ZfDebug = {
    down: (a) => { mapper.keyDown(code(a)); },
    up: (a) => { mapper.keyUp(code(a)); },
    press: (a, ms = 80) => new Promise((res) => { mapper.keyDown(code(a)); setTimeout(() => { mapper.keyUp(code(a)); res(); }, ms); }),
    look: (dx, dy) => g.inputController?.injectLook(dx, dy),
    setView: (yaw, pitch) => { g.viewYaw = yaw; g.viewPitch = pitch; },
    aimNearest: () => {
      let best: { id: number; dist: number } | null = null;
      for (const r of g.remotes.map.values()) {
        if (!r.shown || !r.alive || r.relation !== 'enemy' || !r.los) continue;
        const dx = r.pose.pos.x - g.eye.x, dy = r.pose.pos.y + 1.25 - g.eye.y, dz = r.pose.pos.z - g.eye.z;
        const d = Math.hypot(dx, dy, dz);
        if (best && d >= best.dist) continue;
        best = { id: r.id, dist: d };
        // Compensa la subida por retroceso, como haría el jugador tirando del ratón.
        g.viewYaw = Math.atan2(dx, dz) - g.camFx.recoil.climbYaw;
        g.viewPitch = Math.atan2(dy, Math.hypot(dx, dz)) - g.camFx.recoil.climbPitch;
      }
      return best;
    },
    state: () => {
      const m = g.predictor?.move;
      const w = g.predictor?.weapon;
      const es = g.ge?.getStats();
      return {
        state: g.state, mode: g.mode, you: g.you, myTeam: g.myTeam,
        pos: m ? [r2(m.pos.x), r2(m.pos.y), r2(m.pos.z)] : null, yaw: r2(g.viewYaw), pitch: r2(g.viewPitch),
        hp: g.self?.hp, alive: g.self?.alive, respawnInMs: g.self?.respawnInMs, ammo: w ? [...w.ammo] : null, reserve: w ? [...w.reserve] : null, active: w?.active,
        ping: Math.round(g.session.rttMs), jitter: r2(g.session.jitterMs), snapshots: g.session.snapshotsIn, snapMs: r2(g.session.snapshotIntervalMs),
        steps: g.stats.steps, sent: g.stats.sent, frames: g.stats.frames, pending: g.predictor?.pendingCount,
        avgCorrection: g.predictor ? Math.round(g.predictor.avgCorrection * 1e5) / 1e5 : null, corrections: g.predictor?.corrections, snaps: g.predictor?.snaps,
        fps: es ? r2(es.fps) : null, cpuMs: es ? r2(es.cpuMs) : null, drawCalls: es?.drawCalls, meshes: g.scene?.meshes.length,
        remotes: g.remotes ? [...g.remotes.map.values()].map((r) => ({ id: r.id, name: g.nameOf(r.id), rel: r.relation, shown: r.shown, alive: r.alive, pos: [r2(r.pose.pos.x), r2(r.pose.pos.y), r2(r.pose.pos.z)], w: r.weaponId })) : [],
        score: g.session.scoreboard?.teams, timeLeftMs: g.snap?.timeLeftMs,
      };
    },
  };
  const w = window as unknown as { __zf?: Record<string, unknown> };
  w.__zf = { ...(w.__zf ?? {}), game: g, debug };
}
