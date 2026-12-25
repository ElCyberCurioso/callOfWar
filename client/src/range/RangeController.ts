/**
 * Campo de tiro: une la sesión local (`rangeTransport`), `GameScreen` y las piezas puras de esta carpeta.
 *
 * El movimiento, el arma y el retroceso son los de una partida (predicción + `MatchSim`); cada disparo predicho
 * se resuelve contra las dianas en `onLocalShot`. No hay nada que limpiar a mano: `dispose` se registra en la
 * pantalla y se ejecuta antes de liberar la escena.
 */
import { EQUIPMENT_BY_ID } from '@zf/shared/content/equipment';
import { RANGE_TARGETS } from '@zf/shared/maps/range';
import { fireIntervalMs } from '@zf/shared/sim/weapon';
import type { EquipmentId, WeaponLoadout } from '@zf/shared/types/content';
import type { Vec3 } from '@zf/shared/types/math';
import { saveRangeRecord, saveRangeTestResult } from '../core/state';
import type { GameScreen } from '../game/GameScreen';
import { t } from '../localization';
import type { StepResult } from '../player/prediction';
import type { UiAction } from '../player/input';
import { codeLabel } from '../settings/model';
import { toast } from '../ui/components/kit';
import { listen } from '../ui/dom';
import { DamageNumbers } from './damageNumbers';
import { testedWeapon, withEquipment, withWeapon, type RangeSetup } from './loadout';
import { RangeHud, type RangeKeys } from './rangeHud';
import { RangePanel } from './rangePanel';
import type { RangeTransport } from './rangeTransport';
import type { SkillTestId } from './records';
import { createSkillTest, type SkillTest, type TestInput } from './skillTests';
import { RangeStats, theoreticalTtk } from './stats';
import { TargetVisuals } from './targetVisuals';
import { TargetField, type TargetHit } from './targets';

const HUD_MS = 80;
/** Disparos mínimos para que la sesión con un arma cuente como marca. */
const MIN_SHOTS_FOR_RECORD = 20;
const BLAST_INTERVAL_MS = 1000;

export class RangeController {
  readonly field = new TargetField(RANGE_TARGETS);
  readonly stats = new RangeStats();
  test: SkillTest | null = null;
  readonly panel: RangePanel;
  private lastTest: SkillTestId = 'precision';
  private bestScore = 0;
  private readonly visuals: TargetVisuals;
  private readonly numbers: DamageNumbers;
  private readonly hud: RangeHud;
  private readonly keys: RangeKeys = { panel: '', reset: '', ammo: '', test: '' };
  private readonly testIn: TestInput = { aimed: null };
  private readonly dir: Vec3 = { x: 0, y: 0, z: 1 };
  private readonly offs: Array<() => void> = [];
  private hudAt = 0;
  private drawn = -1;
  private theoryKey = '';
  private justOpened = false;

  constructor(private readonly g: GameScreen, private readonly transport: RangeTransport, private setup: RangeSetup, private other: WeaponLoadout | null) {
    const layer = document.getElementById('game-layer') as HTMLElement;
    this.visuals = new TargetVisuals(g.scene, g.assets, this.field.targets);
    this.field.onImpact = (x, point, dir, damage, bullet) => this.visuals.impact(x, point, dir, damage, bullet);
    this.numbers = new DamageNumbers(layer);
    this.hud = new RangeHud(layer);
    this.panel = new RangePanel(layer, {
      setup: () => this.setup,
      infinite: () => this.infinite,
      compare: () => this.other,
      onCompare: (w) => { this.other = w; },
      onWeapon: (w) => this.setWeapon(w),
      onEquipment: (kind, id) => this.setEquipment(kind, id),
      onInfinite: (on) => this.setInfinite(on),
      onRefill: () => { this.transport.refill(); toast(t('range.refilled'), 'success', 1500); },
      onResetStats: () => this.resetStats(),
      onTest: (id) => { this.closePanel(); this.startTest(id); },
      onClose: () => this.closePanel(),
    });
    g.onLocalShot = (eye, pellets, slot) => this.onShot(eye, pellets, slot);
    g.onLocalStep = (res) => this.onStep(res);
    g.onExplosion = (pos, kind, radius) => this.onExplosion(pos, kind, radius);
    g.onAction = (a, down) => this.onAction(a, down);
    g.onEscape = () => { if (!this.panel.isOpen) return false; this.closePanel(); return true; };
    g.pauseAction = { label: t('range.panel'), run: () => { g.overlays.hidePause(); this.openPanel(); } };
    g.onFrame = (dt) => this.frame(dt);
    // Con el panel abierto la entrada de juego está apagada: la misma tecla debe poder cerrarlo.
    this.offs.push(listen(window, 'keydown', (e) => {
      const k = e as KeyboardEvent;
      if (!this.panel.isOpen || this.justOpened || k.repeat || k.code !== g.settings.controls.bindings.scoreboard) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.closePanel();
    }, { capture: true }));
    g.addCleanup(() => this.dispose());
  }

  get infinite(): boolean { return this.g.start.rules.infiniteAmmo; }

  // ----------------------------------------------------------------- acciones

  private onAction(a: UiAction, down: boolean): boolean {
    if (a === 'pause' || a === 'diagnostics') return false;
    if (down) {
      if (a === 'scoreboard') this.openPanel();
      else if (a === 'streak1') this.resetStats();
      else if (a === 'streak2') this.setInfinite(!this.infinite);
      else if (a === 'streak3') { if (this.test) this.cancelTest(); else this.startTest(this.lastTest); }
    }
    return true; // chat, mensajes y marcadores no tienen a quién llegar
  }

  openPanel(): void {
    if (this.panel.isOpen) return;
    if (this.test) this.cancelTest();
    const input = this.g.inputController;
    if (input) { input.enabled = false; input.unlock(); }
    this.hud.setVisible(false);
    this.panel.open();
    // La pulsación que lo abre todavía va a llegar al oyente que lo cierra.
    this.justOpened = true;
    setTimeout(() => { this.justOpened = false; }, 0);
  }

  closePanel(): void {
    if (!this.panel.isOpen) return;
    this.panel.close();
    this.hud.setVisible(true);
    this.g.resume();
  }

  setWeapon(w: WeaponLoadout): void {
    const prev = testedWeapon(this.setup);
    this.setup = withWeapon(this.setup, w, this.g.start.rules);
    if (prev.weaponId !== w.weaponId) this.saveSession(prev.weaponId);
    // Otro arma u otros accesorios: las medidas anteriores ya no describen lo que se dispara.
    this.stats.reset();
    this.equip();
  }

  private setEquipment(kind: 'lethal' | 'tactical', id: EquipmentId): void {
    this.setup = withEquipment(this.setup, kind, id, this.g.start.rules);
    this.equip();
  }

  private equip(): void {
    this.transport.nextSlot = this.setup.slot;
    this.g.session.setLoadout(this.setup.loadout);
  }

  setInfinite(on: boolean): void {
    this.transport.setInfiniteAmmo(on);
    this.g.start.rules.infiniteAmmo = on;
    if (!this.panel.isOpen) this.g.hud.notification(t(on ? 'range.ammoOn' : 'range.ammoOff'), 1500);
  }

  resetStats(): void { this.saveSession(testedWeapon(this.setup).weaponId); this.stats.reset(); }

  startTest(id: SkillTestId): void {
    this.lastTest = id;
    this.hud.hideResult();
    this.transport.toFiringPoint(); // también repone munición y equipo
    this.stats.resetTrace();
    this.test = createSkillTest(id, this.field, this.activeWeaponId());
  }

  cancelTest(why: string = 'range.cancelled'): void {
    if (!this.test) return;
    this.test = null;
    this.field.setFree();
    this.g.hud.notification(t(why), 2000);
  }

  private activeWeaponId(): string {
    const lo = this.g.lo;
    return lo ? lo.weaponIds[this.g.predictor.weapon.active] : testedWeapon(this.setup).weaponId;
  }

  private saveSession(weaponId: string): void {
    const s = this.stats;
    if (s.shots < MIN_SHOTS_FOR_RECORD) return;
    saveRangeRecord({ weaponId, bestScore: this.bestScore, bestAccuracy: s.accuracy, bestTtkMs: Math.max(0, s.bestTtkMs), runs: 1, at: Date.now() });
    this.bestScore = 0;
  }

  // ----------------------------------------------------------------- combate

  private onShot(eye: Vec3, pellets: readonly Vec3[], slot: 0 | 1): readonly number[] | null {
    const g = this.g;
    const lo = g.lo;
    if (!lo) return null;
    const def = lo.defs[slot], st = lo.stats[slot];
    const out = this.field.shoot(g.world, eye, pellets, def, st);
    const rc = g.camFx.recoil, fl = g.camFx.flinch;
    const yaw = g.viewYaw + rc.climbYaw + fl.yaw, pitch = g.viewPitch + rc.climbPitch + fl.pitch;
    this.stats.onShot(this.field.now, yaw, pitch, pellets, out.pelletDist, out.hits, fireIntervalMs(st));
    this.feedback(out.hits);
    this.test?.shot(out.hits, yaw, pitch);
    return out.pelletDist;
  }

  private feedback(hits: readonly TargetHit[]): void {
    if (hits.length === 0) return;
    let head = false, kill = false;
    for (const x of hits) { this.numbers.show(x); head ||= x.headshot; kill ||= x.killed; }
    this.g.hud.hitmarker(kill ? 'kill' : head ? 'headshot' : 'normal');
    this.g.audio()?.play2D(kill ? 'ui_kill_confirm' : head ? 'ui_headshot_ding' : 'ui_hitmarker', { volume: 0.8 });
  }

  private onStep(res: StepResult): void { this.test?.weapon(res.weapon); }

  private onExplosion(pos: Vec3, kind: string, radius: number): void {
    const def = EQUIPMENT_BY_ID[kind as EquipmentId];
    if (!def || def.damage <= 0 || this.test) return; // las pruebas son de puntería
    const hits = this.field.explode(this.g.world, pos, radius, def.damage);
    this.stats.onDamage(this.field.now, hits, BLAST_INTERVAL_MS);
    this.feedback(hits);
  }

  // ----------------------------------------------------------------- frame

  private frame(dtMs: number): void {
    const g = this.g;
    if (g.state !== 'playing') return;
    const dt = g.overlays.pauseVisible ? 0 : Math.min(100, dtMs);
    if (dt > 0) {
      this.field.update(dt);
      if (this.test) this.updateTest(this.test, dt);
      this.hud.tick(dt);
    }
    this.visuals.update(dt);
    const c = g.ge.canvas;
    this.numbers.update(dtMs, g.camera, c.clientWidth, c.clientHeight);
    this.hudAt += dtMs;
    if (this.hudAt < HUD_MS) return;
    this.hudAt = 0;
    this.drawHud();
  }

  private updateTest(test: SkillTest, dt: number): void {
    this.testIn.aimed = test.id === 'tracking' && test.phase === 'running' ? this.aimed() : null;
    // Tras el margen de colocación: cruzar el mostrador acercaría las dianas y la marca no sería comparable.
    if (test.phase === 'running' && this.g.eye.z > 0) { this.cancelTest('range.leftLine'); return; }
    test.update(dt, this.testIn);
    if (test.phase !== 'done') return;
    this.test = null;
    const r = test.result();
    if (!r) return;
    const { best, record } = saveRangeTestResult(r);
    this.bestScore = Math.max(this.bestScore, r.score);
    this.hud.showResult(r, best, record.bestScore);
    this.g.audio()?.play2D(best ? 'ui_medal' : 'ui_notification', { volume: 0.8 });
  }

  /** Diana bajo la puntería real (incluida la subida por retroceso) sin pared delante. */
  private aimed(): TestInput['aimed'] {
    const g = this.g;
    const yaw = g.viewYaw + g.camFx.recoil.climbYaw, pitch = g.viewPitch + g.camFx.recoil.climbPitch;
    const d = this.dir;
    const cp = Math.cos(pitch);
    d.x = Math.sin(yaw) * cp; d.y = Math.sin(pitch); d.z = Math.cos(yaw) * cp;
    return this.field.aimedAt(g.eye, d, 100);
  }

  private drawHud(): void {
    const g = this.g;
    const B = g.settings.controls.bindings;
    const k = this.keys;
    k.panel = codeLabel(B.scoreboard); k.reset = codeLabel(B.streak1); k.ammo = codeLabel(B.streak2); k.test = codeLabel(B.streak3);
    this.hud.setKeys(k, this.infinite, this.test !== null, this.lastTest);
    this.hud.drawTest(this.test);
    const lo = g.lo;
    if (!lo) return;
    const slot = g.predictor.weapon.active;
    const dist = this.stats.lastDist > 0 ? this.stats.lastDist : 10;
    const tk = `${lo.weaponIds[slot]}|${lo.stats[slot].damage}|${lo.stats[slot].rpm}|${Math.round(dist)}`;
    if (this.stats.version === this.drawn && tk === this.theoryKey) return;
    this.drawn = this.stats.version;
    this.theoryKey = tk;
    this.hud.drawStats(this.stats, theoreticalTtk(lo.defs[slot], lo.stats[slot], 'chest', dist), dist);
  }

  dispose(): void {
    this.saveSession(testedWeapon(this.setup).weaponId);
    for (const f of this.offs) f();
    this.offs.length = 0;
    const g = this.g;
    g.onLocalShot = g.onLocalStep = g.onExplosion = g.onAction = g.onEscape = g.onFrame = null;
    g.pauseAction = null;
    this.test = null;
    this.panel.close();
    this.hud.dispose();
    this.numbers.dispose();
    this.visuals.dispose();
  }
}
