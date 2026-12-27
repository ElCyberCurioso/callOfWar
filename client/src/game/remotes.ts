/**
 * Jugadores remotos: un `PlayerAvatar` por jugador (creado al verlo por primera vez y reutilizado toda la
 * partida), alimentado con la pose interpolada (`Interpolator`). Pasos remotos por distancia recorrida y
 * superficie, LOD por distancia, resaltado de enemigos revelados, animaciones de disparo/recarga/muerte.
 */
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { DEFAULT_COSMETICS, OPERATOR_BY_ID, OPERATORS } from '@zf/shared/content/cosmetics';
import { GAME_TUNING } from '@zf/shared/game/tuning';
import type { RosterEntry } from '@zf/shared/protocol/messages';
import type { CollisionWorld, RayHit } from '@zf/shared/sim/collision';
import type { OperatorDef } from '@zf/shared/types/content';
import { PF } from '@zf/shared/types/game';
import type { Vec3 } from '@zf/shared/types/math';
import type { AssetManager } from '../engine/assets';
import type { Steps } from '../core/slices';
import { PlayerAvatar, prepareSoldier, type AvatarState } from '../render/avatar';
import type { Gait } from '../audio/synth/gear';
import type { Relation } from '../render/entities';
import { attachmentDefs, camoDef, weaponDef } from '../weapons/weaponInfo';
import { landVolume, MoveSound, newMoveSoundState, stepMoveSounds, type MoveSoundState } from './moveSounds';
import { newPose, type Interpolator, type RemotePose } from './interpolation';

const LOD_DIST = 28;
/** Alcance de los sonidos de movimiento ajenos (el mismo con el que el servidor marca el sigilo). */
const EARSHOT2 = GAME_TUNING.earshotM ** 2;
const DEATH_KEEP_MS = 3600;
const PLAYER_HEIGHTS = [1.8, 1.2, 0.6] as const;

export interface RemoteAudio {
  footstep(surface: RayHit['surface'], pos: Vec3, gait: Gait, loudness: number): void;
  slide(surface: RayHit['surface'], pos: Vec3, loudness: number): void;
  oneShot(key: 'jump' | 'land_soft' | 'land_hard', pos: Vec3, loudness: number): void;
}

export interface Remote {
  id: number;
  avatar: PlayerAvatar;
  relation: Relation;
  weaponId: string;
  pose: RemotePose;
  /** Visible este frame (tiene pose y está vivo o muriendo). */
  shown: boolean;
  alive: boolean;
  deadAt: number;
  /** Hora de servidor de la muerte: las poses anteriores (render ≈100 ms en el pasado) no lo resucitan. */
  deadServerT: number;
  stepDist: number;
  lastX: number;
  lastZ: number;
  lastLosAt: number;
  los: boolean;
  firedAt: number;
  head: Vector3;
  sounds: MoveSoundState;
}

const DOWN: Vec3 = { x: 0, y: -1, z: 0 };

export class RemotePlayers {
  readonly map = new Map<number, Remote>();
  private readonly st: AvatarState = {
    pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, stance: 0, speed: 0, localVel: { fwd: 0, right: 0 },
    sprinting: false, sliding: false, airborne: false, ads: false, reloading: false, alive: true, visible: true, height: 1.8,
  };
  private readonly ray: RayHit = { dist: 0, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, boxIndex: -1, surface: 'concrete' };
  private readonly probe: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly eyeTmp: Vec3 = { x: 0, y: 0, z: 0 };
  myTeam = -1;
  teams = true;
  /** Repetición en curso: ningún avatar vivo se dibuja ni suena, pero su estado se sigue actualizando. */
  suppressed = false;
  /** Avatar que no se dibuja (el observado en primera persona). */
  hiddenId: number | null = null;
  /** Espectador puro: todo lo recibido puede salir en el minimapa. */
  showAll = false;

  private readonly warmQueue: { id: number; lod: 0 | 1 }[] = [];
  private warming: Promise<void> | null = null;
  private disposed = false;

  constructor(
    private readonly scene: Scene,
    private readonly assets: AssetManager,
    private readonly world: CollisionWorld,
    private readonly roster: Map<number, RosterEntry>,
    private readonly audio: RemoteAudio,
  ) {}

  relationOf(team: number): Relation {
    return this.teams && team === this.myTeam && team >= 0 ? 'ally' : 'enemy';
  }

  private ensure(id: number, team: number, weaponId: string): Remote {
    let r = this.map.get(id);
    const rel = this.relationOf(team);
    if (!r) {
      const re = this.roster.get(id);
      const cos = re?.cosmetics ?? DEFAULT_COSMETICS;
      const op: OperatorDef = OPERATOR_BY_ID[cos.operator] ?? (OPERATORS[0] as OperatorDef);
      const avatar = new PlayerAvatar(this.scene, this.assets, cos, op, rel, { lod: 1, weaponLod: 1, castShadows: true });
      r = {
        id, avatar, relation: rel, weaponId: '', pose: newPose(), shown: false, alive: true, deadAt: -Infinity, deadServerT: -Infinity, stepDist: 0,
        lastX: NaN, lastZ: NaN, lastLosAt: -Infinity, los: false, firedAt: -Infinity, head: new Vector3(), sounds: newMoveSoundState(),
      };
      this.map.set(id, r);
    }
    if (r.relation !== rel) { r.relation = rel; r.avatar.setRelation(rel); }
    if (!r.weaponId && weaponId) this.setWeapon(r, weaponId);
    return r;
  }

  /** Crea los jugadores de la plantilla, uno por paso: si no, se crean todos en el primer fotograma de la partida. */
  *createSteps(you: number): Steps<void> {
    for (const re of [...this.roster.values()]) {
      if (re.id === you) continue;
      this.ensure(re.id, re.team, re.primary.weaponId);
      yield;
    }
  }

  /** Ensayo durante la carga (ver `PlayerAvatar.rehearse`). Devuelve cómo dejarlo todo como estaba. */
  rehearse(): () => void {
    const list = [...this.map.values()].map((r) => r.avatar);
    for (const a of list) a.rehearse(true);
    return () => { for (const a of list) a.rehearse(false); };
  }

  /** `switching`: el arma nueva sale cuando el soldado ha guardado la vieja. */
  private setWeapon(r: Remote, weaponId: string, switching = false): void {
    r.weaponId = weaponId;
    const re = this.roster.get(r.id);
    const wl = re?.primary.weaponId === weaponId ? re.primary : re?.secondary.weaponId === weaponId ? re.secondary : null;
    r.avatar.setWeapon(weaponDef(weaponId), wl ? attachmentDefs(wl.attachments) : [], wl ? camoDef(wl.camo) : null, switching);
  }

  /**
   * Prepara el cuerpo de los jugadores antes de verlos, uno por turno del navegador: hacerlo al aparecer congelaría la
   * imagen justo entonces. Se resuelve al terminar o al agotar `waitMs`; lo que quede sigue en segundo plano.
   */
  prewarm(ids: Iterable<number>, waitMs = 0): Promise<void> {
    for (const id of ids) for (const lod of [1, 0] as const) this.warmQueue.push({ id, lod });
    if (!this.warming) {
      this.warming = (async () => {
        for (let q = this.warmQueue.shift(); q; q = this.warmQueue.shift()) {
          await new Promise((r) => setTimeout(r, 0));
          if (this.disposed) return;
          const cos = this.roster.get(q.id)?.cosmetics;
          const op = cos && (OPERATOR_BY_ID[cos.operator] ?? OPERATORS[0]);
          if (cos && op) prepareSoldier(this.assets, cos, op, q.lod);
        }
      })().finally(() => { this.warming = null; });
    }
    return Promise.race([this.warming, new Promise<void>((r) => setTimeout(r, waitMs))]);
  }

  /** Cambios de cosméticos/arma en la plantilla. */
  refreshRoster(id: number): void {
    const r = this.map.get(id);
    const re = this.roster.get(id);
    if (!re) return;
    if (!r) { void this.prewarm([id]); return; }
    const op = OPERATOR_BY_ID[re.cosmetics.operator] ?? (OPERATORS[0] as OperatorDef);
    r.avatar.setCosmetics(re.cosmetics, op);
    if (r.weaponId) this.setWeapon(r, r.weaponId);
  }

  remove(id: number): void {
    const r = this.map.get(id);
    if (!r) return;
    r.avatar.dispose();
    this.map.delete(id);
  }

  onFire(id: number, now: number): void {
    const r = this.map.get(id);
    if (!r) return;
    r.firedAt = now;
    if (r.shown && r.alive) r.avatar.fire();
  }
  onReload(id: number): void { const r = this.map.get(id); if (r?.shown) r.avatar.playGesture('reload'); }
  onDeath(id: number, fromDir: Vec3 | null, now: number, serverNow: number): void {
    const r = this.map.get(id);
    if (!r || !r.alive) return;
    r.alive = false;
    r.deadAt = now;
    r.deadServerT = serverNow;
    r.avatar.die(fromDir);
  }

  /** Posición de la cabeza (para marcadores/LOS); false si no está visible. */
  headOf(id: number, out: Vector3): boolean {
    const r = this.map.get(id);
    if (!r || !r.shown) return false;
    r.avatar.getHeadPosition(out);
    return true;
  }

  /**
   * Actualiza todos los avatares a la pose del instante `renderT` (ms de servidor).
   * `eye` = cámara local (LOD, línea de visión para el minimapa).
   */
  update(dtMs: number, interp: Interpolator, renderT: number, eye: Vec3, now: number): void {
    for (const [id, b] of interp.buffers) {
      const newest = b.newest();
      if (!newest) continue;
      const r = this.ensure(id, newest.team, newest.weaponId);
      void r;
    }
    const st = this.st;
    for (const r of this.map.values()) {
      const has = interp.sample(r.id, renderT, r.pose);
      const p = r.pose;
      const aliveFlag = has && (p.flags & PF.ALIVE) !== 0;
      if (has) {
        if (p.weaponId && p.weaponId !== r.weaponId) this.setWeapon(r, p.weaponId, r.shown && (p.flags & PF.SWITCHING) !== 0);
        const rel = this.relationOf(p.team);
        if (rel !== r.relation) { r.relation = rel; r.avatar.setRelation(rel); }
      }
      if (aliveFlag && !r.alive && renderT > r.deadServerT) { r.alive = true; r.deadAt = -Infinity; r.stepDist = 0; r.lastX = NaN; }
      else if (has && !aliveFlag && r.alive) { r.alive = false; r.deadAt = now; r.avatar.die(null); }
      if (this.suppressed) {
        // Quien muera durante la repetición no debe caer al suelo cuando esta termine.
        if (!r.alive) r.deadAt = -Infinity;
        r.shown = false;
        r.lastX = NaN;
        r.sounds.known = false;
        r.avatar.update(dtMs, this.hiddenState());
        continue;
      }
      const dying = !r.alive && now - r.deadAt < DEATH_KEEP_MS;
      r.shown = has ? (r.alive || dying) : dying;
      if (!r.shown) {
        r.sounds.known = false;
        if (r.avatar && st) { st.visible = false; st.alive = r.alive; r.avatar.update(dtMs, this.hiddenState()); }
        continue;
      }
      // estado del avatar
      st.pos.x = p.pos.x; st.pos.y = p.pos.y; st.pos.z = p.pos.z;
      st.yaw = p.yaw;
      st.pitch = p.pitch;
      st.stance = p.stance;
      const vx = p.vel.x, vz = p.vel.z;
      const speed = Math.sqrt(vx * vx + vz * vz);
      st.speed = speed;
      const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
      st.localVel.fwd = vx * s + vz * c;
      st.localVel.right = vx * c - vz * s;
      st.sprinting = (p.flags & PF.SPRINT) !== 0;
      st.sliding = (p.flags & PF.SLIDE) !== 0;
      st.airborne = (p.flags & PF.AIR) !== 0;
      st.ads = (p.flags & PF.ADS) !== 0;
      st.reloading = (p.flags & PF.RELOAD) !== 0;
      st.flags = has ? p.flags : 0;
      st.alive = r.alive;
      st.visible = r.id !== this.hiddenId;
      st.height = PLAYER_HEIGHTS[p.stance] ?? 1.8;
      const dx = p.pos.x - eye.x, dy = p.pos.y - eye.y, dz = p.pos.z - eye.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      r.avatar.setLod(d2 > LOD_DIST * LOD_DIST ? 1 : 0);
      r.avatar.setHighlighted(r.relation === 'enemy' && (p.flags & PF.REVEALED) !== 0 && r.alive);
      r.avatar.update(dtMs, st);
      // salto, caída y deslizamiento
      if (!r.alive || !has) r.sounds.known = false;
      else {
        const snd = stepMoveSounds(r.sounds, p.flags, p.vel.y, now);
        // La cámara en primera persona de un observado también los oye: suenan en su posición.
        if (snd !== MoveSound.None && d2 < EARSHOT2) this.moveSound(r, snd);
      }
      // pasos
      if (r.alive && !st.airborne && !st.sliding && Number.isFinite(r.lastX)) {
        const mx = p.pos.x - r.lastX, mz = p.pos.z - r.lastZ;
        const m = Math.sqrt(mx * mx + mz * mz);
        if (m < 3) r.stepDist += m;
        const stride = st.sprinting ? 2.3 : p.stance === 0 ? 1.9 : 1.4;
        if (r.stepDist >= stride && speed > 1.2) {
          r.stepDist = 0;
          if (d2 < EARSHOT2) {
            const loud = st.sprinting ? 1 : p.stance === 0 ? 0.7 : p.stance === 1 ? 0.3 : 0.12;
            this.audio.footstep(this.surfaceUnder(p.pos), p.pos, st.sprinting ? 'sprint' : p.stance === 0 ? 'walk' : 'stealth', loud * r.sounds.volume);
          }
        }
      }
      r.lastX = p.pos.x; r.lastZ = p.pos.z;
      // línea de visión (minimapa legítimo), 4 Hz
      if (r.relation === 'enemy' && now - r.lastLosAt > 250) {
        r.lastLosAt = now;
        const e = this.eyeTmp;
        e.x = p.pos.x; e.y = p.pos.y + (st.height ?? 1.8) * 0.85; e.z = p.pos.z;
        r.los = r.alive && this.world.segmentClear(eye, e, 'sight');
      }
    }
  }

  private surfaceUnder(pos: Vec3): RayHit['surface'] {
    const pr = this.probe;
    pr.x = pos.x; pr.y = pos.y + 0.3; pr.z = pos.z;
    const hit = this.world.raycast(pr, DOWN, 1.2, 'move', this.ray);
    return hit ? hit.surface : 'concrete';
  }

  private moveSound(r: Remote, snd: MoveSound): void {
    const pos = r.pose.pos;
    const v = r.sounds.volume;
    if (snd === MoveSound.Slide) this.audio.slide(this.surfaceUnder(pos), pos, v);
    else if (snd === MoveSound.Jump) this.audio.oneShot('jump', pos, 0.6 * v);
    else this.audio.oneShot(snd === MoveSound.LandHard ? 'land_hard' : 'land_soft', pos, landVolume(r.sounds.fall) * v);
  }

  private readonly hidden: AvatarState = {
    pos: { x: 0, y: -1000, z: 0 }, yaw: 0, pitch: 0, stance: 0, speed: 0, localVel: { fwd: 0, right: 0 },
    sprinting: false, sliding: false, airborne: false, ads: false, reloading: false, alive: true, visible: false,
  };
  private hiddenState(): AvatarState { return this.hidden; }

  /** ¿Enemigo que puede aparecer en el minimapa? (revelado, a la vista o disparando sin silenciador). */
  onMinimap(r: Remote, now: number): boolean {
    if (!r.shown || !r.alive) return false;
    if (r.relation === 'ally' || this.showAll) return true;
    return (r.pose.flags & PF.REVEALED) !== 0 || r.los || now - r.firedAt < 1500;
  }

  drawCalls(): number {
    let n = 0;
    for (const r of this.map.values()) if (r.shown) n += r.avatar.drawCalls();
    return n;
  }

  dispose(): void {
    this.disposed = true;
    for (const r of this.map.values()) r.avatar.dispose();
    this.map.clear();
  }
}
