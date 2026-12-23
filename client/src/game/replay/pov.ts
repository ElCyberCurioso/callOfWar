/**
 * Vista en primera persona de OTRO jugador: la usan la repetición (killcam, mejor jugada) y el modo espectador.
 * Coloca la cámara en sus ojos y anima el viewmodel con su arma a partir de su estado público (marcas `PF`).
 *
 * El arma propia del `ViewModel` se sustituye mientras dura la vista; `GameScreen.restoreViewModel` la repone.
 */
import type { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import type { WeaponLoadout, WeaponStats } from '@zf/shared/types/content';
import { PF } from '@zf/shared/types/game';
import type { Vec3 } from '@zf/shared/types/math';
import { horizontalFovToVerticalRad } from '../../engine/graphicsSettings';
import { FovController } from '../../render/cameraFx';
import type { ViewModelInput } from '../../render/viewmodel';
import { effectiveStats } from '../../ui/weaponStats';
import { isBigGun, visualWeapon, weaponDef, weaponKey } from '../../weapons/weaponInfo';
import type { GameScreen } from '../GameScreen';
import { angleDelta } from '../interpolation';

export interface PovPose {
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  pitch: number;
  stance: number;
  flags: number;
  weaponId: string;
}

export class PovView {
  readonly vm: ViewModelInput = {
    activeSlot: 0, adsT: 0, moveSpeed: 0, sprinting: false, sliding: false, crouched: false, prone: false, airborne: false, landed: 0,
    reloadT: null, reloadEmpty: false, switchT: null, inspectT: null, meleeT: null, throwT: null, lookDeltaYaw: 0, lookDeltaPitch: 0,
    reduceMotion: false, hidden: false,
  };
  private readonly fov = new FovController();
  private weapons: WeaponLoadout[] = [];
  private stats: Array<WeaponStats | null> = [];
  private key = '';
  private reloadMs = -1;
  private lastYaw = 0;
  private lastPitch = 0;
  private fresh = true;

  constructor(private readonly g: GameScreen) {}

  /** Empieza una vista nueva: sin arrastrar mira, recarga ni inercia de la anterior. */
  reset(): void {
    this.vm.adsT = 0;
    this.reloadMs = -1;
    this.fresh = true;
    this.key = '';
  }

  /** Armas que puede empuñar (máx. 2); los modelos solo se reconstruyen si cambian. */
  setWeapons(list: readonly WeaponLoadout[]): void {
    const key = list.map(weaponKey).join('/');
    if (key === this.key) return;
    this.key = key;
    this.weapons = list.slice(0, 2);
    this.stats = this.weapons.map((w) => effectiveStats(w.weaponId, w.attachments));
    const [a, b] = this.weapons;
    try { this.g.vm.setWeapons(a ? visualWeapon(a) : null, b ? visualWeapon(b) : null); } catch (e) { console.warn('[game] viewmodel ajeno', e); }
  }

  /** Coloca cámara y viewmodel. `eyeH` = altura de los ojos sobre los pies. */
  update(cam: FreeCamera, dtMs: number, p: PovPose, eyeH: number): void {
    const v = this.vm;
    const S = this.g.settings;
    const slot = Math.max(0, this.weapons.findIndex((w) => w.weaponId === p.weaponId)) as 0 | 1;
    const st = this.stats[slot] ?? null;
    const sprinting = (p.flags & PF.SPRINT) !== 0;
    const ads = (p.flags & PF.ADS) !== 0;
    const step = dtMs / Math.max(60, st?.adsMs ?? 250);
    v.activeSlot = slot;
    v.adsT = Math.max(0, Math.min(1, v.adsT + (ads ? step : -step)));
    v.moveSpeed = Math.sqrt(p.vel.x * p.vel.x + p.vel.z * p.vel.z);
    v.sprinting = sprinting;
    v.sliding = (p.flags & PF.SLIDE) !== 0;
    v.crouched = p.stance === 1;
    v.prone = p.stance === 2;
    v.airborne = (p.flags & PF.AIR) !== 0;
    if ((p.flags & PF.RELOAD) !== 0) {
      this.reloadMs = this.reloadMs < 0 ? 0 : this.reloadMs + dtMs;
      v.reloadT = Math.min(0.98, this.reloadMs / Math.max(200, st?.reloadMs ?? 2000));
    } else { this.reloadMs = -1; v.reloadT = null; }
    if (this.fresh) { this.lastYaw = p.yaw; this.lastPitch = p.pitch; this.fresh = false; }
    v.lookDeltaYaw = angleDelta(this.lastYaw, p.yaw);
    v.lookDeltaPitch = p.pitch - this.lastPitch;
    this.lastYaw = p.yaw;
    this.lastPitch = p.pitch;
    v.reduceMotion = S.graphics.reduceMotion || S.accessibility.reduceCameraMotion;
    v.hidden = this.weapons.length === 0;

    cam.position.set(p.pos.x, p.pos.y + eyeH, p.pos.z);
    cam.rotation.set(-p.pitch, p.yaw, 0);
    this.fov.baseFovDeg = S.graphics.fov;
    this.fov.reduceMotion = v.reduceMotion;
    cam.fov = horizontalFovToVerticalRad(this.fov.update(dtMs, { adsT: v.adsT, adsZoom: st?.adsZoom ?? 1, opticZoom: this.g.vm.getAdsInfo().opticZoom, sprinting }));
  }

  /** Disparo visto desde sus ojos: retroceso del modelo, fogonazo, trazadora y sonido (sin marcas de bala). */
  shot(origin: Vec3, end: Vec3): void {
    const g = this.g;
    const w = this.weapons[this.vm.activeSlot];
    if (!w) return;
    const def = weaponDef(w.weaponId);
    const big = isBigGun(def);
    const s = g.vm.fire(big ? 1.3 : 1);
    g.effects.muzzleFlash(s.pos, s.dir, { suppressed: s.suppressed, big });
    g.effects.tracer(s.pos, end);
    g.audio()?.playWeaponShot(def.id, def.sound, origin, { self: true, suppressed: s.suppressed, bolt: def.fireMode === 'bolt' });
  }
}
