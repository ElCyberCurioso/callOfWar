/**
 * Sesión local del campo de tiro: ejecuta `MatchSim` (la misma simulación que el servidor) con un único
 * jugador en el mapa `range` y habla el protocolo de sala con `NetRoomSession`, igual que los demás transportes.
 *
 * No usa `RoomCore` porque el mapa `range` no está en el catálogo multijugador y porque aquí hace falta algo que
 * una sala real no permite: cambiar de arma en el acto, munición ilimitada a voluntad y reponer equipo.
 * No hay red, rivales, marcador ni progresión.
 */
import { DEFAULT_TICK_HZ, PROTOCOL_VERSION } from '@zf/shared/constants/index';
import { DEFAULT_RULES } from '@zf/shared/content/modes';
import { MatchSim } from '@zf/shared/game/match';
import type { Vec3 } from '@zf/shared/types/math';
import { refillPlayer, spawnPlayer } from '@zf/shared/game/players';
import type { SimPlayer } from '@zf/shared/game/state';
import { SnapshotEncoder, roundDeep } from '@zf/shared/protocol/codec';
import type { JoinRequest, LobbyState } from '@zf/shared/protocol/lobby';
import type { C2S, RosterEntry, S2C } from '@zf/shared/protocol/messages';
import type { ClassLoadout, RulesConfig } from '@zf/shared/types/content';
import type { GameEvent, OutEvent } from '@zf/shared/types/game';
import type { MapDef } from '@zf/shared/types/map';
import { preciseInterval, type PreciseHandle } from '../offline/localRoom';
import { LocalBase } from '../offline/localTransport';

export const RANGE_CODE = 'RANGE1';
export const RANGE_PLAYER_ID = 1;
/** Con munición ilimitada, el equipo gastado se repone tras esta espera. */
export const EQUIP_REFILL_MS = 1200;

export function rangeRules(): RulesConfig {
  return {
    ...DEFAULT_RULES, scoreLimit: 0, timeLimitSec: 0, botCount: 0, streaks: false, abilities: false, radar: false, killcam: false,
    spawnProtectionMs: 0, respawnDelayMs: 800, infiniteAmmo: true, unlockAll: true, allowJoinInProgress: false,
  };
}

export class RangeTransport extends LocalBase {
  sim: MatchSim | null = null;
  private readonly encoder = new SnapshotEncoder();
  private timer: PreciseHandle | null = null;
  private equipSpentAt = 0;
  private closed = false;
  private placed = false;
  /** Ranura activa tras el próximo cambio de clase. */
  nextSlot: 0 | 1 = 0;
  private readonly startedAt: number;
  readonly rules = rangeRules();

  constructor(private readonly loadMap: (id: string) => Promise<MapDef>, private readonly clock: () => number = () => performance.now()) {
    super();
    this.startedAt = clock();
  }

  private get player(): SimPlayer | undefined { return this.sim?.g.players.get(RANGE_PLAYER_ID); }

  connect(): void {
    if (this.st !== 'idle') return;
    this.setState('connecting');
    this.loadMap('range').then((map) => {
      if (this.closed) return;
      this.sim = new MatchSim({ map, modeId: 'training', rules: this.rules, seed: (Math.random() * 0x7fffffff) | 0, ranked: false });
      this.setState('open');
      this.onOpen?.();
    }).catch((e: unknown) => {
      console.error('[range] mapa', e);
      this.remoteClosed(4500, 'map load failed');
    });
  }

  private emit(m: S2C): void { this.deliver(JSON.stringify(m)); }

  send(msg: C2S): void {
    const sim = this.sim;
    if (this.st !== 'open' || !sim) return;
    this.encode(msg);
    switch (msg.t) {
      case 'hello': this.join(sim, msg); break;
      case 'ping': this.emit({ t: 'pong', c: msg.c, s: this.clock() }); break;
      case 'in': for (const c of msg.cmds) sim.queueInput(RANGE_PLAYER_ID, c); break;
      case 'loadout': this.equip(msg.loadout); break;
      case 'act': if (msg.action.a === 'skip') sim.action(RANGE_PLAYER_ID, msg.action); break;
      case 'resync': this.encoder.reset(); break;
      default: break; // lobby, chat, votos, marcadores: sin sentido en solitario
    }
  }

  private join(sim: MatchSim, j: JoinRequest): void {
    // Respuesta asíncrona, como en un socket: `NetRoomSession.open` aún está registrando su promesa.
    queueMicrotask(() => {
      if (this.closed || this.timer) return;
      const me: RosterEntry = {
        id: RANGE_PLAYER_ID, name: j.name, team: 0, bot: false, level: j.level, prestige: j.prestige, cosmetics: j.cosmetics,
        primary: j.loadout.primary, secondary: j.loadout.secondary,
      };
      const room: LobbyState = {
        code: RANGE_CODE, phase: 'playing', hostId: RANGE_PLAYER_ID, teamsLocked: true, hasPassword: false, countdownEndsAt: null, countdownPaused: false,
        vote: null, matchNumber: 1,
        settings: { mapId: 'range', modeId: 'training', rules: this.rules, mutators: [], maxPlayers: 1, isPublic: false, name: 'range' },
        players: [{ id: RANGE_PLAYER_ID, name: j.name, team: 0, level: j.level, prestige: j.prestige, ready: true, ping: 0, bot: false, connected: true, host: true, cosmetics: j.cosmetics }],
      };
      this.emit({ t: 'welcome', you: RANGE_PLAYER_ID, reconnectToken: '', serverTime: this.clock(), tickHz: DEFAULT_TICK_HZ, room, isAdmin: true, protocol: PROTOCOL_VERSION, resumed: false });
      sim.addPlayer({ id: RANGE_PLAYER_ID, name: j.name, team: 0, bot: false, loadout: j.loadout, cosmetics: j.cosmetics, level: Math.max(1, j.level) }, this.clock());
      this.emit({
        t: 'start', mapId: 'range', modeId: 'training', rules: this.rules, seed: sim.config.seed, tickHz: DEFAULT_TICK_HZ, roster: [me],
        startedAt: this.startedAt, matchNumber: 1, ranked: false, spectator: false,
      });
      this.timer = preciseInterval(() => this.tick(), 1000 / DEFAULT_TICK_HZ, this.clock);
    });
  }

  /** Aplica la clase en el acto: reaparición en el mismo sitio, con munición y equipo completos. */
  private equip(l: ClassLoadout): void {
    const sim = this.sim;
    const p = this.player;
    if (!sim || !p) return;
    sim.action(RANGE_PLAYER_ID, { a: 'loadout', loadout: l });
    if (!p.alive) return; // se aplicará al reaparecer
    spawnPlayer(sim.g, p, { pos: { x: p.move.pos.x, y: p.move.pos.y, z: p.move.pos.z }, yaw: p.move.yaw });
    p.weapon.active = this.nextSlot;
    p.weapon.switchTo = this.nextSlot;
  }

  /** Lleva al jugador al puesto de tiro (al entrar y al empezar cada prueba: todas se miden desde el mismo sitio). */
  toFiringPoint(): void {
    const sim = this.sim;
    const p = this.player;
    if (!sim || !p?.alive) return;
    const slot = p.weapon.active;
    spawnPlayer(sim.g, p, { pos: { ...FIRING_POINT }, yaw: this.placed ? p.move.yaw : 0 });
    p.weapon.active = this.placed ? slot : this.nextSlot;
    p.weapon.switchTo = p.weapon.active;
    this.placed = true;
  }

  setInfiniteAmmo(on: boolean): void { this.rules.infiniteAmmo = on; }

  /** Munición y equipo al máximo. */
  refill(): void {
    const sim = this.sim;
    const p = this.player;
    if (sim && p?.alive) refillPlayer(sim.g, p, false);
  }

  /** Un paso del bucle (público para las pruebas). */
  tick(): void {
    const sim = this.sim;
    if (!sim || this.closed) return;
    const now = this.clock();
    sim.step(now);
    if (!this.placed) this.toFiringPoint();
    this.refillEquipment(now);
    // Los eventos primero: el `spawn` de un cambio de arma debe llegar antes que el snapshot que lo refleja.
    const evs: GameEvent[] = [];
    for (const o of sim.drainEvents()) if (reaches(o)) evs.push(o.ev);
    if (evs.length) this.emit({ t: 'ev', evs: roundDeep(evs, 1000) });
    this.emit({ t: 's', ...this.encoder.encode(sim.snapshotFor(RANGE_PLAYER_ID)) });
  }

  private refillEquipment(now: number): void {
    const p = this.player;
    if (!p?.alive || !this.rules.infiniteAmmo || (p.lethalCount >= p.lo.lethalMax && p.tacticalCount >= p.lo.tacticalMax)) { this.equipSpentAt = 0; return; }
    if (this.equipSpentAt === 0) { this.equipSpentAt = now; return; }
    if (now - this.equipSpentAt < EQUIP_REFILL_MS) return;
    this.equipSpentAt = 0;
    p.lethalCount = p.lo.lethalMax;
    p.tacticalCount = p.lo.tacticalMax;
  }

  close(): void {
    this.closed = true;
    if (this.timer) { this.timer.stopped = true; if (this.timer.t) clearTimeout(this.timer.t); }
    this.timer = null;
    this.sim = null;
    this.setState('closed');
  }
}

/**
 * Puesto de tiro: pegado al mostrador de la calle central, entre el rótulo y el separador. Desde los puntos de
 * aparición del mapa (3 m más atrás) los separadores tapan las dianas laterales.
 */
export const FIRING_POINT: Readonly<Vec3> = { x: 1.57, y: 0, z: -0.97 };

/** ¿El evento va dirigido al jugador? (`except` = lo que el cliente ya predice, p. ej. su propio disparo). */
function reaches(o: OutEvent): boolean {
  const to = o.to;
  if (to === 'all') return true;
  if ('player' in to) return to.player === RANGE_PLAYER_ID;
  if ('team' in to) return to.team === 0;
  return to.except !== RANGE_PLAYER_ID;
}
