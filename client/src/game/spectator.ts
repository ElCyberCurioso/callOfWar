/**
 * Espectador: quien entra como observador y quien muere en un modo sin reaparición.
 *
 *  - Observador puro (`start.spectator`): el servidor envía `snapshotSpectator` (todos los jugadores). Puede
 *    seguir a cualquiera, en primera o tercera persona, o volar con la cámara libre.
 *  - Muerto sin reaparición: solo compañeros vivos de su equipo. Se pide `spectate` al servidor, que pasa a
 *    enviar lo que ve ese compañero; aquí solo se dibuja lo recibido. Nunca hay cámara libre.
 *
 * Controles: disparar = siguiente, apuntar = anterior, saltar = cambiar de vista. En cámara libre: moverse,
 * saltar/agacharse para subir/bajar, esprintar para ir más rápido; disparar o apuntar vuelve a seguir.
 */
import type { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Btn } from '@zf/shared/constants/index';
import type { RayHit } from '@zf/shared/sim/collision';
import { eyeHeightForHull } from '@zf/shared/sim/movement';
import type { WeaponLoadout } from '@zf/shared/types/content';
import type { Vec3 } from '@zf/shared/types/math';
import { horizontalFovToVerticalRad } from '../engine/graphicsSettings';
import { codeLabel } from '../settings/model';
import { t } from '../localization';
import { weaponName } from '../weapons/weaponInfo';
import type { GameScreen } from './GameScreen';
import type { Remote } from './remotes';
import { PovView } from './replay/pov';

export type SpectatorView = 'first' | 'third' | 'free';

/** Espera tras morir antes de pasar a mirar a un compañero (se ve la caída y el resumen). */
export const DEATH_VIEW_MS = 2500;
const THIRD_DIST = 3.2;
const THIRD_UP = 0.35;
const FREE_SPEED = 9;

/**
 * Siguiente (`dir` 1) o anterior (−1) de la lista. `ids` debe venir en orden estable. Si el actual ya no está
 * (murió, se fue), continúa desde el hueco que deja en vez de volver al principio.
 */
export function cycleTarget(ids: readonly number[], current: number | null, dir: 1 | -1): number | null {
  const n = ids.length;
  if (n === 0) return null;
  if (current === null) return ids[dir === 1 ? 0 : n - 1] as number;
  const i = ids.indexOf(current);
  if (i >= 0) return ids[(i + dir + n) % n] as number;
  // ausente: primer id mayor (siguiente) o último menor (anterior)
  if (dir === 1) return ids.find((x) => x > current) ?? (ids[0] as number);
  for (let k = n - 1; k >= 0; k--) if ((ids[k] as number) < current) return ids[k] as number;
  return ids[n - 1] as number;
}

/** Vista siguiente al pulsar saltar. La libre solo existe para observadores puros. */
export function nextView(v: SpectatorView, freeAllowed: boolean): SpectatorView {
  if (v === 'first') return 'third';
  if (v === 'third') return freeAllowed ? 'free' : 'first';
  return 'first';
}

export interface SpectatorHud { name: string; detail: string; keys: string; /** 0..1, -1 = desconocida */ hp: number }

export class SpectatorController {
  view: SpectatorView = 'first';
  targetId: number | null = null;
  readonly hud: SpectatorHud = { name: '', detail: '', keys: '', hp: -1 };
  private readonly pov: PovView;
  private readonly ids: number[] = [];
  private on = false;
  private diedAt = -Infinity;
  private asked: number | null = null;
  private fwd = 0;
  private str = 0;
  private btn = 0;
  private freeReady = false;
  private eyeH = 1.62;
  private readonly free: Vec3 = { x: 0, y: 3, z: 0 };
  private readonly dir: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly from: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly ray: RayHit = { dist: 0, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, boxIndex: -1, surface: 'concrete' };
  private keysFor = '';

  constructor(private readonly g: GameScreen) { this.pov = new PovView(g); }

  /** ¿La cámara está en modo espectador este frame? */
  get active(): boolean { return this.on; }
  /** Jugador en cuyos ojos está la cámara. */
  get firstPersonId(): number | null { return this.on && this.view === 'first' ? this.targetId : null; }

  onDeath(): void { this.diedAt = performance.now(); }

  /** ¿Toca observar? (observador puro, o muerto sin reaparición una vez vista la propia caída). */
  private wanted(): boolean {
    const g = this.g;
    if (g.state !== 'playing') return this.on && g.isSpectator; // fin de partida: el observador no pierde la cámara
    if (g.replay.busy) return false;
    if (g.isSpectator) return true;
    const s = g.self;
    return !!s && !s.alive && s.respawnInMs < 0 && performance.now() - this.diedAt > DEATH_VIEW_MS;
  }

  private candidate(r: Remote): boolean {
    return r.alive && r.shown && (this.g.isSpectator || r.relation === 'ally');
  }

  private collect(): readonly number[] {
    const ids = this.ids;
    ids.length = 0;
    for (const r of this.g.remotes.map.values()) if (this.candidate(r)) ids.push(r.id);
    ids.sort(byId);
    return ids;
  }

  private follow(id: number | null): void {
    this.targetId = id;
    this.pov.reset();
    if (id === null) return;
    const r = this.g.remotes.map.get(id);
    if (r && this.view === 'third') { this.g.viewYaw = r.pose.yaw; this.g.viewPitch = -0.12; }
    if (!this.g.isSpectator && this.asked !== id) { this.asked = id; this.g.session.spectate(id); }
  }

  /** Entrada de juego muestreada mientras se observa. `pressed` = flancos de subida. */
  input(pressed: number, fwd: number, str: number, btn: number): void {
    this.fwd = fwd; this.str = str; this.btn = btn;
    if (!this.on) return;
    if ((pressed & (Btn.FIRE | Btn.ADS)) !== 0) {
      if (this.view === 'free') this.view = 'first';
      this.follow(cycleTarget(this.collect(), this.targetId, (pressed & Btn.FIRE) !== 0 ? 1 : -1));
    } else if ((pressed & Btn.JUMP) !== 0 && this.view !== 'free') {
      this.view = nextView(this.view, this.g.isSpectator);
      if (this.view === 'free') { this.freeReady = false; this.pov.reset(); }
      else this.follow(this.targetId);
    }
  }

  /** Cámara del frame; true si la controla el espectador. */
  update(cam: FreeCamera, dtMs: number): boolean {
    const want = this.wanted();
    if (want !== this.on) {
      this.on = want;
      if (!want) this.leave();
    }
    if (!want) return false;
    const g = this.g;
    let r = this.targetId !== null ? g.remotes.map.get(this.targetId) : undefined;
    if (this.view !== 'free' && (!r || !this.candidate(r))) {
      this.follow(cycleTarget(this.collect(), this.targetId, 1));
      r = this.targetId !== null ? g.remotes.map.get(this.targetId) : undefined;
    }
    if (this.view === 'free' || !r) {
      g.vmOverride = null;
      g.remotes.hiddenId = null;
      this.fillHud(null);
      if (!g.isSpectator) { this.watching(false); return false; } // sin compañeros vivos: se queda en su última posición
      this.flyFree(cam, dtMs);
      return true;
    }
    this.watching(true);
    const p = r.pose;
    const target = eyeHeightForHull(p.stance === 0 ? 1.8 : p.stance === 1 ? 1.2 : 0.6);
    this.eyeH += (target - this.eyeH) * (1 - Math.exp(-dtMs / 60));
    if (this.view === 'first') {
      this.pov.setWeapons(this.weaponsOf(r));
      this.pov.update(cam, dtMs, p, this.eyeH);
      g.vmOverride = this.pov.vm;
      g.remotes.hiddenId = r.id;
    } else {
      g.vmOverride = null;
      g.remotes.hiddenId = null;
      this.orbit(cam, p.pos);
    }
    this.fillHud(r);
    return true;
  }

  private single: WeaponLoadout[] = [];
  private singleKey = '';
  private weaponsOf(r: Remote): WeaponLoadout[] {
    const key = `${r.id}|${r.weaponId}`;
    if (key === this.singleKey) return this.single;
    this.singleKey = key;
    const re = this.g.session.roster.get(r.id);
    const own = re?.primary.weaponId === r.weaponId ? re.primary : re?.secondary.weaponId === r.weaponId ? re.secondary : null;
    this.single = r.weaponId ? [own ?? { weaponId: r.weaponId, attachments: [], camo: '' }] : [];
    return this.single;
  }

  private look(): void {
    const g = this.g;
    const cp = Math.cos(g.viewPitch);
    this.dir.x = Math.sin(g.viewYaw) * cp;
    this.dir.y = Math.sin(g.viewPitch);
    this.dir.z = Math.cos(g.viewYaw) * cp;
  }

  /** Tercera persona: gira con el ratón alrededor del jugador y se acerca si hay una pared detrás. */
  private orbit(cam: FreeCamera, feet: Vec3): void {
    const g = this.g;
    this.look();
    const d = this.dir;
    const o = this.from;
    o.x = feet.x; o.y = feet.y + this.eyeH + THIRD_UP; o.z = feet.z;
    d.x = -d.x; d.y = -d.y; d.z = -d.z;
    const hit = g.world.raycast(o, d, THIRD_DIST + 0.3, 'sight', this.ray);
    const dist = hit ? Math.max(0.4, hit.dist - 0.3) : THIRD_DIST;
    cam.position.set(o.x + d.x * dist, o.y + d.y * dist, o.z + d.z * dist);
    cam.rotation.set(-g.viewPitch, g.viewYaw, 0);
    cam.fov = horizontalFovToVerticalRad(g.settings.graphics.fov);
  }

  private flyFree(cam: FreeCamera, dtMs: number): void {
    const g = this.g;
    const f = this.free;
    if (!this.freeReady) {
      this.freeReady = true;
      f.x = cam.position.x; f.y = cam.position.y; f.z = cam.position.z;
      g.viewYaw = cam.rotation.y;
      g.viewPitch = Math.max(-1.5, Math.min(1.5, -cam.rotation.x));
    }
    this.look();
    const d = this.dir;
    const k = (FREE_SPEED * ((this.btn & Btn.SPRINT) !== 0 ? 2.5 : 1) * Math.min(100, dtMs)) / 1000;
    const up = ((this.btn & Btn.JUMP) !== 0 ? 1 : 0) - ((this.btn & Btn.CROUCH) !== 0 ? 1 : 0);
    f.x += (d.x * this.fwd + Math.cos(g.viewYaw) * this.str) * k;
    f.y += (d.y * this.fwd + up) * k;
    f.z += (d.z * this.fwd - Math.sin(g.viewYaw) * this.str) * k;
    const b = g.map.bounds;
    f.x = Math.max(b.min.x - 20, Math.min(b.max.x + 20, f.x));
    // el suelo de los mapas está en y = 0.
    f.y = Math.max(Math.max(0, b.min.y) + 0.35, Math.min(b.max.y + 40, f.y));
    f.z = Math.max(b.min.z - 20, Math.min(b.max.z + 20, f.z));
    cam.position.set(f.x, f.y, f.z);
    cam.rotation.set(-g.viewPitch, g.viewYaw, 0);
    cam.fov = horizontalFovToVerticalRad(g.settings.graphics.fov);
  }

  private fillHud(r: Remote | null): void {
    const h = this.hud;
    const B = this.g.settings.controls.bindings;
    const free = this.view === 'free';
    const kf = `${this.view}|${B.fire}|${B.ads}|${B.jump}|${B.crouch}|${B.sprint}`;
    if (kf !== this.keysFor) {
      this.keysFor = kf;
      h.keys = free
        ? t('spec.keysFree', { up: codeLabel(B.jump), down: codeLabel(B.crouch), fast: codeLabel(B.sprint), next: codeLabel(B.fire) })
        : t('spec.keys', { next: codeLabel(B.fire), prev: codeLabel(B.ads), view: codeLabel(B.jump) });
    }
    if (!r) {
      h.name = free ? t('spec.view.free') : '';
      h.detail = '';
      h.hp = -1;
      return;
    }
    h.name = this.g.nameOf(r.id);
    h.detail = `${weaponName(r.weaponId)} · ${t(this.view === 'first' ? 'spec.view.first' : 'spec.view.third')}`;
    const hp = this.hpOf(r.id);
    h.hp = hp === null ? -1 : Math.max(0, Math.min(1, hp / Math.max(1, this.g.start.rules.maxHealth)));
  }

  /** Vida, solo si el servidor la ha enviado. */
  private hpOf(id: number): number | null {
    const ps = this.g.snap?.players;
    if (ps) for (let i = 0; i < ps.length; i++) { const p = ps[i]; if (p && p.id === id) return p.hp ?? null; }
    return null;
  }

  /** Fin de la observación (reaparición, fin de partida, repetición): repone lo propio. */
  /** Observando a alguien: el panel de muerte y los datos propios (vida, munición) dejan sitio a los suyos. */
  private watching(on: boolean): void {
    if (on === this.isWatching) return;
    this.isWatching = on;
    this.g.overlays.setDeathCompact(on);
    this.g.hud.root.classList.toggle('spectating', on || this.g.isSpectator);
  }
  private isWatching = false;

  private leave(): void {
    const g = this.g;
    if (g.vmOverride === this.pov.vm) g.vmOverride = null;
    g.remotes.hiddenId = null;
    this.watching(false);
    this.asked = null;
    this.pov.reset();
    if (!g.isSpectator) { this.targetId = null; g.restoreViewModel(); }
  }

  /** El viewmodel se ha usado para otra cosa (repetición): volver a montar el arma del observado. */
  refresh(): void { this.pov.reset(); }
}

function byId(a: number, b: number): number { return a - b; }
