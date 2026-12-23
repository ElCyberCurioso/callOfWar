/**
 * Entrada del jugador.
 *
 * - `InputMapper` (puro, testeable): códigos físicos (`KeyboardEvent.code` / `Mouse0..2`) → acciones
 *   según los atajos de los ajustes; resuelve hold/toggle de apuntar y agacharse, tumbarse (Z, alterna),
 *   auto-sprint, y genera el `btn` (bitmask `Btn`) y `fwd/str` de cada paso de 60 Hz. Las pulsaciones
 *   breves (bajar y soltar entre dos pasos) se conservan al menos un paso (latch).
 * - `InputController` (DOM): pointer lock (clic para capturar; Esc suelta y abre la pausa), teclado,
 *   ratón (deltas crudos acumulados por frame), rueda, pérdida de foco. Ignora la entrada mientras el chat
 *   u otros overlays tienen el foco (`enabled = false`).
 */
import { Btn } from '@zf/shared/constants/index';
import { ACTIONS, type ActionId, type Bindings, type HoldToggle } from '../settings/model';

/** Acciones que no son botones de la simulación (se notifican como eventos). */
export type UiAction = 'streak1' | 'streak2' | 'streak3' | 'chat' | 'teamChat' | 'scoreboard' | 'pause' | 'quickMessage' | 'ping' | 'diagnostics';

export interface InputPrefs {
  bindings: Bindings;
  adsMode: HoldToggle;
  crouchMode: HoldToggle;
  autoSprint: boolean;
}

const BTN_OF: Partial<Record<ActionId, number>> = {
  jump: Btn.JUMP,
  fire: Btn.FIRE,
  reload: Btn.RELOAD,
  melee: Btn.MELEE,
  lethal: Btn.LETHAL,
  tactical: Btn.TACTICAL,
  ability: Btn.ABILITY,
  interact: Btn.INTERACT,
  inspect: Btn.INSPECT,
  weapon1: Btn.SLOT1,
  weapon2: Btn.SLOT2,
};

const UI_ACTIONS: ReadonlySet<string> = new Set(['streak1', 'streak2', 'streak3', 'chat', 'teamChat', 'scoreboard', 'pause', 'quickMessage', 'ping']);
/** Tecla fija del panel de diagnóstico. */
export const DIAG_CODE = 'F3';

export interface StepInput { fwd: number; str: number; btn: number }

export class InputMapper {
  private codeToActions = new Map<string, ActionId[]>();
  private held = new Set<ActionId>();
  /** Botones pulsados desde el último muestreo (para no perder toques breves). */
  private latched = 0;
  private adsToggled = false;
  private crouchToggled = false;
  private proneToggled = false;
  private wheelSwitch = 0;
  prefs: InputPrefs;
  /** Acciones de interfaz: (acción, pulsada). */
  onUiAction: ((a: UiAction, down: boolean) => void) | null = null;

  constructor(prefs: InputPrefs) {
    this.prefs = prefs;
    this.setPrefs(prefs);
  }

  setPrefs(p: InputPrefs): void {
    this.prefs = p;
    this.codeToActions.clear();
    for (const a of ACTIONS) {
      const code = p.bindings[a];
      if (!code) continue;
      const list = this.codeToActions.get(code);
      if (list) list.push(a);
      else this.codeToActions.set(code, [a]);
    }
    if (p.adsMode === 'hold') this.adsToggled = false;
    if (p.crouchMode === 'hold') this.crouchToggled = false;
  }

  /** ¿Este código está asignado a alguna acción? */
  isBound(code: string): boolean { return this.codeToActions.has(code) || code === DIAG_CODE; }

  isHeld(a: ActionId): boolean { return this.held.has(a); }

  /** Devuelve true si el código es del juego (para preventDefault). */
  keyDown(code: string): boolean {
    if (code === DIAG_CODE) { this.onUiAction?.('diagnostics', true); return true; }
    const acts = this.codeToActions.get(code);
    if (!acts) return false;
    for (const a of acts) {
      if (this.held.has(a)) continue; // auto-repetición del teclado
      this.held.add(a);
      this.press(a);
    }
    return true;
  }

  keyUp(code: string): boolean {
    const acts = this.codeToActions.get(code);
    if (!acts) return code === DIAG_CODE;
    for (const a of acts) {
      if (!this.held.delete(a)) continue;
      if (UI_ACTIONS.has(a)) this.onUiAction?.(a as UiAction, false);
    }
    return true;
  }

  private press(a: ActionId): void {
    const P = this.prefs;
    switch (a) {
      case 'ads':
        if (P.adsMode === 'toggle') this.adsToggled = !this.adsToggled;
        this.latched |= Btn.ADS;
        return;
      case 'crouch':
        if (P.crouchMode === 'toggle') this.crouchToggled = !this.crouchToggled;
        else this.crouchToggled = false;
        this.proneToggled = false;
        this.latched |= Btn.CROUCH;
        return;
      case 'prone':
        this.proneToggled = !this.proneToggled;
        if (this.proneToggled) this.crouchToggled = false;
        this.latched |= this.proneToggled ? Btn.PRONE : 0;
        return;
      case 'jump':
        // Saltar desde tumbado/agachado levanta: los botones deben "coincidir" con la nueva postura.
        if (this.proneToggled) { this.proneToggled = false; this.crouchToggled = P.crouchMode === 'toggle'; }
        else if (this.crouchToggled) this.crouchToggled = false;
        this.latched |= Btn.JUMP;
        return;
      case 'sprint':
        this.crouchToggled = false;
        this.proneToggled = false;
        this.latched |= Btn.SPRINT;
        return;
      default: {
        const b = BTN_OF[a];
        if (b !== undefined) { this.latched |= b; return; }
        if (UI_ACTIONS.has(a)) this.onUiAction?.(a as UiAction, true);
      }
    }
  }

  /** Rueda del ratón: cambia de arma (un pulso de SWITCH). */
  wheel(): void { this.wheelSwitch = 2; }

  /** Suelta todo (pérdida de foco, pausa, chat). Los toggles se conservan salvo apuntar. */
  releaseAll(): void {
    for (const a of this.held) if (UI_ACTIONS.has(a)) this.onUiAction?.(a as UiAction, false);
    this.held.clear();
    this.latched = 0;
    this.adsToggled = false;
    this.wheelSwitch = 0;
  }

  /** Resetea también las posturas (al morir/reaparecer). */
  resetStance(): void { this.crouchToggled = false; this.proneToggled = false; this.adsToggled = false; }

  get crouchOn(): boolean { return this.prefs.crouchMode === 'toggle' ? this.crouchToggled : this.held.has('crouch'); }
  get proneOn(): boolean { return this.proneToggled; }
  get adsOn(): boolean { return this.prefs.adsMode === 'toggle' ? this.adsToggled : this.held.has('ads'); }

  /** Muestrea el estado de un paso de simulación (consume los latches). */
  sample(out: StepInput): StepInput {
    const H = this.held;
    let fwd = (H.has('forward') ? 1 : 0) - (H.has('back') ? 1 : 0);
    let str = (H.has('right') ? 1 : 0) - (H.has('left') ? 1 : 0);
    if (fwd !== 0 && str !== 0) { fwd *= Math.SQRT1_2; str *= Math.SQRT1_2; }
    let btn = 0;
    for (const [a, b] of BTN_ENTRIES) if (H.has(a)) btn |= b;
    if (H.has('sprint') || (this.prefs.autoSprint && H.has('forward') && !H.has('back'))) btn |= Btn.SPRINT;
    if (this.adsOn) btn |= Btn.ADS;
    if (this.proneOn) btn |= Btn.PRONE;
    else if (this.crouchOn) btn |= Btn.CROUCH;
    if (this.wheelSwitch > 0) { btn |= Btn.SWITCH; this.wheelSwitch--; }
    // Un toque breve se mantiene un paso; CROUCH/PRONE/ADS ya resueltos arriba.
    btn |= this.latched & ~(Btn.CROUCH | Btn.PRONE | Btn.ADS);
    if (this.latched & Btn.ADS && this.prefs.adsMode === 'hold') btn |= Btn.ADS;
    if (this.latched & Btn.CROUCH && this.prefs.crouchMode === 'hold' && !this.proneOn) btn |= Btn.CROUCH;
    this.latched = 0;
    out.fwd = fwd;
    out.str = str;
    out.btn = btn;
    return out;
  }
}

const BTN_ENTRIES: Array<[ActionId, number]> = Object.entries(BTN_OF) as Array<[ActionId, number]>;

// ======================================================================= DOM

export interface LookSettings {
  sensitivity: number;
  adsSensitivityMult: number;
  invertY: boolean;
}

/** Radianes por píxel de ratón con sensibilidad 1. */
export const BASE_RAD_PER_PX = 0.0022;

/** Convierte deltas de ratón en giro (yaw, pitch) — puro. `zoomRatio` = tan(fov/2)/tan(fovBase/2). */
export function lookDelta(dx: number, dy: number, s: LookSettings, adsT: number, zoomRatio: number, out: { yaw: number; pitch: number }): void {
  const ads = Math.max(0, Math.min(1, adsT));
  const k = BASE_RAD_PER_PX * s.sensitivity * (1 + (s.adsSensitivityMult * zoomRatio - 1) * ads);
  out.yaw = dx * k;
  out.pitch = -dy * k * (s.invertY ? -1 : 1);
}

export interface InputControllerOptions {
  canvas: HTMLCanvasElement;
  mapper: InputMapper;
  /** Pausa por Esc / pérdida del pointer lock. */
  onPauseRequest: () => void;
  /** Permite jugar sin pointer lock (automatización: `?devinput=1`). */
  devInput?: boolean;
}

export class InputController {
  /** false mientras el chat/pausa/overlays tienen el foco. */
  enabled = true;
  /** Deltas de ratón acumulados desde el último `takeLook`. */
  private dx = 0;
  private dy = 0;
  private locked = false;
  private wantLock = false;
  private releasing = false;
  private readonly offs: Array<() => void> = [];

  constructor(private readonly o: InputControllerOptions) {
    const on = <K extends keyof WindowEventMap>(t: Window, ev: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions): void => {
      t.addEventListener(ev, fn as EventListener, opts);
      this.offs.push(() => t.removeEventListener(ev, fn as EventListener, opts));
    };
    const doc = document;
    on(window, 'keydown', (e) => this.onKey(e, true), { capture: true });
    on(window, 'keyup', (e) => this.onKey(e, false), { capture: true });
    on(window, 'mousedown', (e) => this.onMouse(e, true));
    on(window, 'mouseup', (e) => this.onMouse(e, false));
    on(window, 'mousemove', (e) => {
      if (!this.enabled) return;
      if (this.locked || (this.o.devInput && (e.buttons & 4) !== 0)) { this.dx += e.movementX || 0; this.dy += e.movementY || 0; }
    });
    on(window, 'wheel', (e) => { if (this.active) { this.o.mapper.wheel(); e.preventDefault(); } }, { passive: false });
    on(window, 'blur', () => this.o.mapper.releaseAll());
    on(window, 'contextmenu', (e) => { if (this.locked || this.o.devInput) e.preventDefault(); });
    const plc = (): void => {
      const now = doc.pointerLockElement === this.o.canvas;
      const was = this.locked;
      this.locked = now;
      if (!now && (was || this.wantLock)) {
        // `wantLock` sin `was`: se concedió y se perdió antes de este aviso (Esc nada más capturar, con pocos fps).
        this.o.mapper.releaseAll();
        if (!this.releasing) { this.wantLock = false; this.o.onPauseRequest(); }
      }
      if (now) this.wantLock = false;
      this.releasing = false;
    };
    doc.addEventListener('pointerlockchange', plc);
    this.offs.push(() => doc.removeEventListener('pointerlockchange', plc));
    const plErr = (): void => { this.wantLock = false; };
    doc.addEventListener('pointerlockerror', plErr);
    this.offs.push(() => doc.removeEventListener('pointerlockerror', plErr));
  }

  get isLocked(): boolean { return this.locked; }
  /**
   * El navegador fija `pointerLockElement` al conceder la captura, pero emite `pointerlockchange` en el fotograma
   * siguiente. Sin esto, una tecla o un disparo en ese hueco se pierden y Tab se lleva el foco fuera del juego.
   */
  private syncLock(): void {
    if (!this.locked && document.pointerLockElement === this.o.canvas) this.locked = true;
  }
  /** ¿Se aceptan acciones de juego ahora? */
  get active(): boolean { return this.enabled && (this.locked || !!this.o.devInput); }

  /** Pide el pointer lock (debe venir de un gesto del usuario). */
  lock(): void {
    if (this.locked) return;
    this.wantLock = true;
    const c = this.o.canvas as HTMLCanvasElement & { requestPointerLock(o?: { unadjustedMovement?: boolean }): Promise<void> | void };
    try {
      const r = c.requestPointerLock({ unadjustedMovement: true });
      if (r && typeof (r as Promise<void>).catch === 'function') {
        (r as Promise<void>).catch(() => { this.wantLock = true; try { const r2 = c.requestPointerLock(); if (r2 && typeof (r2 as Promise<void>).catch === 'function') (r2 as Promise<void>).catch(() => undefined); } catch { /* sin pointer lock */ } });
      }
    } catch {
      try { c.requestPointerLock(); } catch { /* sin pointer lock */ }
    }
  }

  /** Suelta el pointer lock sin abrir la pausa. */
  unlock(): void {
    this.syncLock();
    this.wantLock = false;
    if (!this.locked) return;
    this.releasing = true;
    try { document.exitPointerLock(); } catch { /* ignorado */ }
  }

  /** Inyecta un delta de vista (depuración / automatización). */
  injectLook(dx: number, dy: number): void { this.dx += dx; this.dy += dy; }

  takeLook(out: { dx: number; dy: number }): void {
    out.dx = this.dx;
    out.dy = this.dy;
    this.dx = 0;
    this.dy = 0;
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const m = this.o.mapper;
    this.syncLock();
    if (!down) { if (m.keyUp(e.code) && this.active) e.preventDefault(); return; }
    if (e.code === 'Escape') {
      // Con pointer lock el navegador lo consume (pointerlockchange abre la pausa).
      if (!this.locked) this.o.onPauseRequest();
      e.preventDefault();
      return;
    }
    if (e.code === DIAG_CODE) { m.keyDown(e.code); e.preventDefault(); return; }
    if (!this.active) return;
    if (m.keyDown(e.code)) e.preventDefault();
  }

  private onMouse(e: MouseEvent, down: boolean): void {
    const code = `Mouse${e.button}`;
    this.syncLock();
    const m = this.o.mapper;
    if (!down) { m.keyUp(code); return; }
    if (!this.enabled) return;
    if (!this.locked) {
      // Primer clic sobre el lienzo: capturar el puntero (no dispara).
      if (e.target === this.o.canvas && e.button === 0) { this.lock(); if (!this.o.devInput) return; }
      if (!this.o.devInput) return;
    }
    if (m.keyDown(code)) e.preventDefault();
  }

  dispose(): void {
    for (const f of this.offs) f();
    this.offs.length = 0;
    this.unlock();
  }
}
