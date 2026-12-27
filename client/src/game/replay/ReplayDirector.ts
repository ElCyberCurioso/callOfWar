/**
 * Repeticiones 3D: killcam (`killcam` del servidor) y mejor jugada (`MatchResult.bestPlay`).
 *
 * Mientras dura una repetición el mundo vivo se oculta (avatares, entidades, efectos, sonido 3D) y la cámara
 * pertenece a esta clase. El estado autoritativo no se toca: snapshots, predicción y reaparición siguen su curso
 * y `stop()` vuelve a mostrar lo que diga el último snapshot. Una reaparición, el fin de la partida o salir
 * cortan la repetición al instante.
 */
import type { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { ATTACHMENT_BY_ID } from '@zf/shared/content/attachments';
import { DEFAULT_COSMETICS, OPERATOR_BY_ID, OPERATORS } from '@zf/shared/content/cosmetics';
import { WEAPON_BY_ID } from '@zf/shared/content/weapons';
import type { OperatorDef, WeaponLoadout } from '@zf/shared/types/content';
import { PF, type KillcamData } from '@zf/shared/types/game';
import type { Vec3 } from '@zf/shared/types/math';
import { t } from '../../localization';
import { PlayerAvatar, type AvatarState } from '../../render/avatar';
import { awaitWeaponModel } from '../../render/weapon/baked';
import { listen } from '../../ui/dom';
import { attachmentDefs, camoDef, weaponDef } from '../../weapons/weaponInfo';
import { causeName } from '../feedback';
import type { GameScreen } from '../GameScreen';
import { PovView } from './pov';
import { KILLCAM_DELAY_MS, ReplayTimeline, isReplayable, isSkipPress, killcamLength, newReplayPose, type ClipLength } from './timeline';

export type ReplayKind = 'killcam' | 'best';
const BEST_LENGTH: ClipLength = { leadMs: 5000, holdMs: 1500 };
/** Distancia (m) de un impacto al eje de la víctima para pintarlo como alcance. */
const HIT_RADIUS = 0.6;

interface Active {
  kind: ReplayKind;
  data: KillcamData;
  tl: ReplayTimeline;
  /** Reloj de la repetición (hora del servidor). */
  t: number;
  dead: boolean;
  victim: PlayerAvatar;
  onDone: (() => void) | null;
  offs: Array<() => void>;
}

export class ReplayDirector {
  readonly pov: PovView;
  private active: Active | null = null;
  private pending: { data: KillcamData; at: number } | null = null;
  private readonly killer = newReplayPose();
  private readonly victimPose = newReplayPose();
  private readonly dir: Vec3 = { x: 0, y: 0, z: 1 };
  private readonly st: AvatarState = {
    pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, stance: 0, speed: 0, localVel: { fwd: 0, right: 0 },
    sprinting: false, sliding: false, airborne: false, ads: false, reloading: false, alive: true, visible: true, height: 1.8,
  };
  /** Repeticiones reproducidas (diagnóstico y pruebas). */
  played = 0;

  constructor(private readonly g: GameScreen) { this.pov = new PovView(g); }

  get playing(): boolean { return this.active !== null; }
  /** Repetición en curso o a punto de empezar. */
  get busy(): boolean { return this.active !== null || this.pending !== null; }

  /** Programa la killcam. Devuelve false si faltan datos (el llamante muestra el resumen de texto). */
  queueKillcam(data: KillcamData): boolean {
    if (!isReplayable(data)) return false;
    this.pending = { data, at: performance.now() + KILLCAM_DELAY_MS };
    // el arma del rival, de cerca: si empieza a llegar ahora, no hay que montarla dos veces
    for (const w of this.killerWeapons(data, -Infinity)) void awaitWeaponModel(this.g.assets, w.weaponId, w.attachments.map((id) => ({ id })), 0);
    return true;
  }

  /** Mejor jugada de la partida. `onDone` se llama una vez, al acabar u omitirla. */
  playBest(data: KillcamData | null, onDone: () => void): boolean {
    if (!isReplayable(data)) return false;
    this.cancel();
    return this.begin('best', data, BEST_LENGTH, onDone);
  }

  /** Cámara del frame; true si la repetición la controla. */
  update(cam: FreeCamera, dtMs: number): boolean {
    if (this.pending && performance.now() >= this.pending.at) {
      const { data } = this.pending;
      this.pending = null;
      const s = this.g.self;
      if (s && !s.alive && this.g.state === 'playing') this.begin('killcam', data, killcamLength(this.g.start.rules.respawnDelayMs, s.respawnInMs >= 0), null);
    }
    const a = this.active;
    if (!a) return false;
    a.t += Math.min(dtMs, 100);
    if (a.t >= a.tl.endAt) { this.finish(); return false; }
    a.tl.sample(a.t, this.killer, this.victimPose);
    this.pov.update(cam, dtMs, this.killer, this.killer.eyeH);
    for (let s = a.tl.nextShot(a.t); s; s = a.tl.nextShot(a.t)) {
      this.pov.shot(s.origin, s.end);
      const v = this.victimPose.pos;
      if (Math.hypot(s.end.x - v.x, s.end.z - v.z) < HIT_RADIUS) this.g.effects.playerHit(s.end, this.direction(s.origin, s.end));
    }
    if (!a.dead && a.t >= a.tl.killAt) {
      a.dead = true;
      a.victim.die(this.direction(this.killer.pos, this.victimPose.pos));
      this.g.audio()?.play2D(a.data.headshot ? 'ui_headshot_ding' : 'ui_hitmarker', { volume: 0.7 });
    }
    this.poseVictim(a, dtMs);
    this.g.overlays.updateReplay((a.t - a.tl.startAt) / a.tl.durationMs, a.kind === 'killcam' ? this.respawnText() : '');
    return true;
  }

  /** Omitir (botón, clic o Espacio). En la killcam también pide reaparecer en cuanto el servidor lo permita. */
  skip(): void {
    const a = this.active;
    if (!a && !this.pending) return;
    const kill = !a || a.kind === 'killcam';
    this.finish();
    if (kill) this.g.requestRespawn(true);
  }

  /** Corta sin avisar a nadie: reaparición, fin de partida o salida. */
  cancel(): void {
    this.pending = null;
    if (this.active) this.active.onDone = null;
    this.finish();
  }

  dispose(): void { this.cancel(); }

  // ----------------------------------------------------------------- interno

  private respawnText(): string {
    const ms = this.g.self?.respawnInMs ?? -1;
    if (ms < 0) return t('game.noRespawn');
    return ms === 0 ? t('game.respawnPress') : t('game.respawnIn', { s: (ms / 1000).toFixed(1) });
  }

  private direction(a: Vec3, b: Vec3): Vec3 {
    const d = this.dir;
    d.x = b.x - a.x; d.y = b.y - a.y; d.z = b.z - a.z;
    const l = Math.hypot(d.x, d.y, d.z) || 1;
    d.x /= l; d.y /= l; d.z /= l;
    return d;
  }

  /** Armas del tirador que aparecen en la repetición, con los accesorios y camuflaje que se conocen de él. */
  private killerWeapons(data: KillcamData, from: number): WeaponLoadout[] {
    const re = this.g.session.roster.get(data.killerId);
    const ids: string[] = [];
    for (const f of data.frames) if (f.t >= from && !ids.includes(f.killer.weaponId)) ids.push(f.killer.weaponId);
    return ids.slice(-2).map((id) => {
      const own = re?.primary.weaponId === id ? re.primary : re?.secondary.weaponId === id ? re.secondary : null;
      return { weaponId: id, attachments: id === data.weaponId ? data.attachments : own?.attachments ?? [], camo: own?.camo ?? '' };
    });
  }

  private begin(kind: ReplayKind, data: KillcamData, len: ClipLength, onDone: (() => void) | null): boolean {
    const g = this.g;
    const re = g.session.roster.get(data.victimId);
    const cos = re?.cosmetics ?? DEFAULT_COSMETICS;
    const op = OPERATOR_BY_ID[cos.operator] ?? (OPERATORS[0] as OperatorDef);
    const tl = new ReplayTimeline(data, len);
    const victim = new PlayerAvatar(g.scene, g.assets, cos, op, data.victimId === g.you ? 'self' : g.sideOf(data.victimId) === 'ally' ? 'ally' : 'enemy', { lod: 0, weaponLod: 1, castShadows: true });
    const vw = re?.primary;
    if (vw) victim.setWeapon(weaponDef(vw.weaponId), attachmentDefs(vw.attachments), camoDef(vw.camo));
    this.active = { kind, data, tl, t: tl.startAt, dead: false, victim, onDone, offs: [] };
    this.played++;
    g.setReplaying(true);
    this.pov.reset();
    this.pov.setWeapons(this.killerWeapons(data, tl.startAt));
    g.vmOverride = this.pov.vm;
    const best = kind === 'best';
    g.overlays.showReplay({
      title: t(best ? 'end.bestPlay' : 'killcam.title'),
      name: data.killerName,
      victim: best ? data.victimName : '',
      weapon: causeName(data.weaponId),
      attachments: data.attachments.map((x) => ATTACHMENT_BY_ID[x]?.name ?? x),
      facts: [
        `${Math.round(data.distance)} m`,
        // El servidor cuenta los impactos del último disparo: solo dice algo con perdigones.
        ...(data.hits > 1 && WEAPON_BY_ID[data.weaponId] ? [t('killcam.hits', { n: data.hits })] : []),
        ...(data.headshot ? [t('killcam.headshot')] : []),
        t('killcam.hpLeft', { n: data.killerHpLeft }),
      ],
      best,
      onSkip: () => this.skip(),
    });
    if (best) {
      // La partida ha terminado: la entrada de juego está apagada, así que se escucha aquí.
      const shownAt = performance.now();
      const skipKey = (e: Event): void => {
        if (!isSkipPress(e as KeyboardEvent, performance.now() - shownAt)) return;
        e.preventDefault();
        e.stopPropagation();
        this.skip();
      };
      this.active.offs.push(listen(window, 'keydown', skipKey, { capture: true }));
    }
    return true;
  }

  private poseVictim(a: Active, dtMs: number): void {
    const p = this.victimPose;
    const s = this.st;
    s.pos.x = p.pos.x; s.pos.y = p.pos.y; s.pos.z = p.pos.z;
    s.yaw = p.yaw;
    s.pitch = p.pitch;
    s.stance = p.stance;
    s.speed = Math.sqrt(p.vel.x * p.vel.x + p.vel.z * p.vel.z);
    const sn = Math.sin(p.yaw), c = Math.cos(p.yaw);
    s.localVel.fwd = p.vel.x * sn + p.vel.z * c;
    s.localVel.right = p.vel.x * c - p.vel.z * sn;
    s.sprinting = (p.flags & PF.SPRINT) !== 0;
    s.sliding = (p.flags & PF.SLIDE) !== 0;
    s.airborne = (p.flags & PF.AIR) !== 0;
    s.ads = (p.flags & PF.ADS) !== 0;
    s.reloading = (p.flags & PF.RELOAD) !== 0;
    s.flags = p.flags;
    s.alive = !a.dead;
    s.height = p.stance === 0 ? 1.8 : p.stance === 1 ? 1.2 : 0.6;
    a.victim.update(dtMs, s);
  }

  private finish(): void {
    this.pending = null;
    const a = this.active;
    if (!a) return;
    this.active = null;
    for (const off of a.offs) off();
    a.victim.dispose();
    const g = this.g;
    g.overlays.hideReplay();
    if (g.vmOverride === this.pov.vm) g.vmOverride = null;
    g.setReplaying(false);
    g.restoreViewModel();
    g.spectator.refresh();
    a.onDone?.();
  }
}
