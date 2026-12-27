/**
 * Efectos de pantalla en DOM (sobre el lienzo, bajo el HUD): cegado (flash), aturdimiento, PEM,
 * viñeta de daño / vida baja y velo de protección de aparición. Con `reduceFlashes` el cegado es gris
 * y atenuado. Solo toca estilos cuando cambia el valor redondeado.
 */
export interface ScreenFxState {
  blindMs: number;
  stunMs: number;
  empMs: number;
  /** 0..1 */
  lowHealth: number;
  dead: boolean;
}

function layer(css: string): HTMLDivElement {
  const d = document.createElement('div');
  d.setAttribute('aria-hidden', 'true');
  d.style.cssText = `position:absolute;inset:0;pointer-events:none;opacity:0;transition:none;${css}`;
  return d;
}

export class ScreenFx {
  readonly root: HTMLDivElement;
  private readonly flash = layer('background:#fff;');
  private readonly stun = layer('backdrop-filter:blur(3px) saturate(0.6);background:rgba(120,110,160,0.12);');
  private readonly emp = layer('background:repeating-linear-gradient(0deg,rgba(120,200,255,0.10) 0 2px,transparent 2px 4px);mix-blend-mode:screen;');
  private readonly vignette = layer('background:radial-gradient(ellipse at center,transparent 45%,rgba(160,0,0,0.85) 100%);');
  private readonly hit = layer('background:radial-gradient(ellipse at center,transparent 55%,rgba(200,20,20,0.55) 100%);');
  private readonly death = layer('background:rgba(40,0,0,0.35);filter:grayscale(1);');
  private readonly last = new Map<HTMLElement, number>();
  private hitT = 0;
  private flashPeakMs = 1;
  reduceFlashes = false;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'zf-screenfx';
    this.root.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:0;overflow:hidden;';
    this.root.append(this.vignette, this.hit, this.stun, this.emp, this.death, this.flash);
    parent.prepend(this.root);
  }

  /** Nuevo cegado: guarda la duración máxima para el desvanecido. */
  blind(ms: number): void { this.flashPeakMs = Math.max(250, ms); }
  /** Pulso de daño recibido (0..1). */
  damage(amount: number): void { this.hitT = Math.max(this.hitT, Math.min(1, 0.35 + amount)); }

  private set(el: HTMLElement, v: number): void {
    const r = Math.round(v * 50) / 50;
    if (this.last.get(el) === r) return;
    this.last.set(el, r);
    el.style.opacity = String(r);
  }

  /**
   * Durante la carga: todas las capas y la flecha de daño, casi transparentes. Chrome prepara cada tipo de dibujo la
   * primera vez que aparece, y con el primer impacto la imagen se paraba más de 100 ms. Devuelve cómo quitarlas.
   */
  rehearse(): () => void {
    const layers = [this.vignette, this.hit, this.stun, this.emp, this.death, this.flash];
    const mark = document.createElement('div');
    mark.className = 'dmg-ind';
    mark.style.opacity = '0.02';
    mark.append(document.createElement('i'));
    this.root.append(mark);
    for (const el of layers) this.set(el, 0.02);
    return () => { mark.remove(); for (const el of layers) this.set(el, 0); };
  }

  update(dtMs: number, s: ScreenFxState): void {
    // cegado: blanco pleno durante la mayor parte, desvanecido al final
    const bf = s.blindMs > 0 ? Math.min(1, (s.blindMs / this.flashPeakMs) * 1.6) : 0;
    this.flash.style.background = this.reduceFlashes ? '#777' : '#fff';
    this.set(this.flash, this.reduceFlashes ? bf * 0.6 : bf);
    this.set(this.stun, s.stunMs > 0 ? Math.min(1, s.stunMs / 600) : 0);
    this.set(this.emp, s.empMs > 0 ? Math.min(0.9, 0.4 + 0.25 * Math.sin(performance.now() / 60)) : 0);
    this.set(this.vignette, s.dead ? 0 : Math.max(0, Math.min(1, s.lowHealth)) * 0.8);
    this.hitT = Math.max(0, this.hitT - dtMs / 450);
    this.set(this.hit, this.hitT);
    this.set(this.death, s.dead ? 1 : 0);
  }

  dispose(): void { this.root.remove(); }
}
