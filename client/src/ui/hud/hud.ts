/**
 * HUD: vista pura dirigida por datos. El integrador llama `hud.update(frame)` cada frame de render
 * y los métodos de evento (killfeed, hitmarker...) cuando ocurren. Solo se toca el DOM cuando cambian los valores.
 */
import { drawSweep, type RadarSweep } from './radarSweep';
import { h, svgEl } from '../dom';
import { t } from '../../localization';
import { hudPalette, type CrosshairSettings, type Settings } from '../../settings/model';
import { renderCrosshair } from './crosshair';
import { artImg } from '../components/art';
import { minimapMatrix } from './minimapView';

export type HudMode = 'full' | 'reduced' | 'limited';
export type Side = 'ally' | 'enemy' | 'neutral';

export interface HudZone { id: string; label: string; owner: Side; /** 0..1 progreso de captura */ progress: number; contested: boolean; active?: boolean }
export interface HudStreakSlot { id: string | null; name: string; icon: string; /** 0..1 */ progress: number; ready: boolean }
export interface MinimapPoint { x: number; z: number }
export interface MinimapObjective extends MinimapPoint { label: string; side: Side }
export interface MinimapMarker extends MinimapPoint { kind: 'enemy' | 'help' | 'defend' | 'attack' | 'generic' }

export interface HudFrame {
  mode?: HudMode;
  health: { hp: number; max: number; armor: number; /** ids de efectos (texto ya localizado) */ effects: string[] };
  ability: { label: string; /** 0..1 restante del enfriamiento (0 = listo) */ cooldown: number; ready: boolean } | null;
  weapon: { name: string; mag: number; reserve: number; magMax: number; reloading: boolean; infinite?: boolean };
  lethal: { label: string; count: number } | null;
  tactical: { label: string; count: number } | null;
  streaks: [HudStreakSlot | null, HudStreakSlot | null, HudStreakSlot | null];
  score: { ally: number; enemy: number; limit: number; timeMs: number; teams: boolean; label?: string };
  objective?: { zones?: HudZone[]; text?: string; rounds?: { ally: number; enemy: number }; timerMs?: number };
  crosshair: { spreadPx: number; visible: boolean };
  /** Rumbo en radianes (0 = +Z/norte del juego, horario). */
  yaw: number;
  minimap?: {
    self: MinimapPoint; allies: MinimapPoint[]; /** solo detectados legítimamente */ enemies: MinimapPoint[];
    objectives: MinimapObjective[]; markers: MinimapMarker[]; rotating: boolean; jammed?: boolean;
    /** Último barrido del radar (null si no hay), y la hora actual (performance.now) para apagarlo. */
    sweeps?: readonly RadarSweep[]; now?: number;
  };
  /** Latencia en ms; null = no mostrar (ajuste desactivado o partida local). */
  ping?: number | null;
  prompt?: { key: string; text: string; progress?: number } | null;
  /** A quién se observa; `hp` 0..1 (−1 = el servidor no la envía). */
  spectator?: { name: string; detail: string; keys: string; hp: number } | null;
}

export interface KillfeedEntry { killer: string; victim: string; weapon: string; headshot: boolean; killerSide: Side; victimSide: Side; self?: boolean }
export type HitKind = 'normal' | 'headshot' | 'kill';

function setText(el: HTMLElement, v: string): void { if (el.textContent !== v) el.textContent = v; }

export type { RadarSweep } from './radarSweep';

export class Hud {
  readonly root: HTMLElement;
  private cache = new Map<string, unknown>();
  private minimapCanvas = h('canvas', { width: 180, height: 180 });
  private base: HTMLCanvasElement | null = null;
  private w2m: ((x: number, z: number) => { u: number; v: number }) | null = null;
  private pxPerWorld = 1;
  private el = {
    compass: h('div', { class: 'compass' }), ping: h('div', { class: 'hud-ping hidden' }), scoreA: h('span', { class: 'a' }), scoreE: h('span', { class: 'e' }), time: h('span', { class: 'time' }),
    zones: h('div', { class: 'obj-row' }), objText: h('div', { class: 'obj-text' }), killfeed: h('div', { class: 'killfeed' }),
    hp: h('div', { class: 'hp-bar' }, h('i')), armor: h('div', { class: 'hp-bar armor' }, h('i')), hpText: h('div', { class: 'hp-text' }), fx: h('div', { class: 'status-fx' }),
    ability: h('div', { class: 'ability' }), weaponName: h('div', { class: 'wn' }), mag: h('div', { class: 'mag' }), warn: h('div', { class: 'warn' }),
    equip: h('div', { class: 'equip' }), streaks: h('div', { class: 'streak-slots' }), crosshair: h('div', { class: 'crosshair' }),
    hit: h('div', { class: 'hitmarker' }), popups: h('div', { class: 'popups' }), medals: h('div', { class: 'medals' }), prompt: h('div', { class: 'prompt hidden' }),
    spectator: h('div', { class: 'spectator hidden' }), subtitle: h('div', { class: 'subtitle hidden' }), notif: h('div', { class: 'notif hidden' }), dir: h('div', { class: 'dmg-ind' }),
    sounds: h('div', { class: 'sound-ind' }), grenades: h('div'),
  };
  private ammoBox = h('div', { class: 'ammo' });
  private streakEls: HTMLElement[] = [];
  private hitTimer: ReturnType<typeof setTimeout> | undefined;
  private crosshairCfg: CrosshairSettings | null = null;
  private lastSpread = -1;
  private specName = '';
  private specDetail = '';
  private specKeys = '';
  private specHp = -1;
  private minimapOn = true;
  private lastPing: number | null = null;
  private pal = { ally: '#3cc8e6', enemy: '#e5484d', objective: '#f0a020' };

  constructor(parent: HTMLElement) {
    const e = this.el;
    e.hit.appendChild(((): SVGElement => { const s = svgEl('svg', { viewBox: '0 0 26 26', fill: 'none', 'stroke-width': 2 }); s.appendChild(svgEl('path', { d: 'M3 3l6 6M23 3l-6 6M3 23l6-6M23 23l-6-6' })); return s; })());
    for (let i = 0; i < 3; i++) { const s = h('div', { class: 'sslot empty' }, h('span', { class: 'key' }, String(i + 3)), h('i', { class: 'prog' })); this.streakEls.push(s); e.streaks.appendChild(s); }
    this.ammoBox.append(e.weaponName, e.mag, e.warn, e.equip, e.streaks);
    this.root = h('div', { class: 'hud', 'aria-hidden': 'true' },
      h('div', { class: 'hud-scale tl' }, h('div', { class: 'minimap-wrap' }, this.minimapCanvas), e.ping),
      h('div', { class: 'hud-scale tc' }, h('div', { class: 'score-top' }, e.scoreA, e.time, e.scoreE), e.zones, e.objText, e.compass),
      h('div', { class: 'hud-scale tr' }, e.killfeed),
      h('div', { class: 'hud-scale bl' }, h('div', { class: 'vitals' }, e.fx, e.hpText, e.hp, e.armor), e.ability),
      h('div', { class: 'hud-scale br' }, this.ammoBox),
      h('div', { class: 'ctr' }, e.crosshair, e.hit, e.dir, e.sounds, e.grenades), e.popups, e.medals, e.prompt, e.spectator, e.subtitle, e.notif);
    e.compass.style.position = 'static'; e.compass.style.transform = 'none'; e.compass.style.textAlign = 'center';
    parent.appendChild(this.root);
  }

  /** Aplica ajustes de accesibilidad (mira, HUD reducido). */
  applySettings(s: Settings): void {
    this.pal = hudPalette(s);
    this.crosshairCfg = s.accessibility.crosshair;
    this.lastSpread = -1;
    this.root.classList.toggle('reduced', s.accessibility.reducedHud);
  }

  setMode(mode: HudMode): void { this.root.classList.toggle('limited', mode === 'limited'); this.root.classList.toggle('reduced', mode === 'reduced'); }

  /** Imagen base del minimapa (vista cenital del mapa) y conversión mundo -> píxel de esa imagen. */
  setMinimapBase(base: HTMLCanvasElement, worldToMinimap: (x: number, z: number) => { u: number; v: number }): void {
    this.base = base; this.w2m = worldToMinimap;
    const a = worldToMinimap(0, 0), b = worldToMinimap(10, 0);
    this.pxPerWorld = Math.hypot(b.u - a.u, b.v - a.v) / 10 || 1;
    this.warmSweep();
  }

  update(f: HudFrame): void {
    const e = this.el;
    if (f.mode) this.setMode(f.mode);
    // Puntuación
    setText(e.scoreA, String(f.score.ally)); setText(e.scoreE, String(f.score.enemy));
    const s = Math.max(0, Math.ceil(f.score.timeMs / 1000));
    setText(e.time, f.score.timeMs < 0 ? '∞' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
    e.scoreE.style.display = f.score.teams ? '' : 'none';
    // Objetivo
    const o = f.objective;
    const zk = o?.zones ? o.zones.map((z) => `${z.id}${z.owner}${Math.round(z.progress * 20)}${z.contested ? 1 : 0}`).join('|') : '';
    if (this.cache.get('zones') !== zk) {
      this.cache.set('zones', zk);
      e.zones.replaceChildren(...(o?.zones ?? []).map((z) => { const d = h('div', { class: `zone ${z.owner === 'neutral' ? '' : z.owner}${z.contested ? ' contested' : ''}` }, z.label); d.appendChild(h('i', { style: `height:${Math.round(z.progress * 100)}%` })); return d; }));
    }
    const ot = (o?.text ?? '') + (o?.rounds ? `  ${o.rounds.ally}-${o.rounds.enemy}` : '');
    setText(e.objText, ot);
    // Rumbo
    const deg = Math.round(((f.yaw * 180) / Math.PI + 360) % 360);
    if (this.cache.get('deg') !== deg) { this.cache.set('deg', deg); const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']; setText(e.compass, `${dirs[Math.round(deg / 45) % 8]} ${String(deg).padStart(3, '0')}°`); }
    // Vida
    const hpPct = Math.max(0, Math.min(100, (f.health.hp / Math.max(1, f.health.max)) * 100));
    const hk = `${Math.round(hpPct)}|${f.health.armor}`;
    if (this.cache.get('hp') !== hk) {
      this.cache.set('hp', hk);
      (e.hp.firstElementChild as HTMLElement).style.width = `${hpPct}%`; e.hp.classList.toggle('low', hpPct <= 30);
      setText(e.hpText, String(Math.ceil(f.health.hp)));
      (e.armor.firstElementChild as HTMLElement).style.width = `${Math.min(100, f.health.armor)}%`; e.armor.style.display = f.health.armor > 0 ? '' : 'none';
    }
    const fxk = f.health.effects.join(',');
    if (this.cache.get('fx') !== fxk) { this.cache.set('fx', fxk); e.fx.replaceChildren(...f.health.effects.map((x) => h('span', null, x))); }
    // Habilidad
    if (f.ability) {
      const ak = `${f.ability.label}${f.ability.ready}${Math.round(f.ability.cooldown * 50)}`;
      if (this.cache.get('ab') !== ak) { this.cache.set('ab', ak); e.ability.className = `ability${f.ability.ready ? ' ready' : ''}`; e.ability.style.setProperty('--cd', `${Math.round(f.ability.cooldown * 100)}%`); e.ability.replaceChildren(h('div', { class: 'cd' }), f.ability.label.slice(0, 4).toUpperCase()); }
      e.ability.style.display = '';
    } else e.ability.style.display = 'none';
    // Arma
    const w = f.weapon;
    setText(e.weaponName, w.name);
    const low = w.magMax > 0 && w.mag / w.magMax <= 0.25 && !w.infinite;
    const mk = `${w.mag}|${w.reserve}|${w.infinite}`;
    if (this.cache.get('mag') !== mk) { this.cache.set('mag', mk); e.mag.replaceChildren(String(w.mag), h('small', null, ` / ${w.infinite ? '∞' : w.reserve}`)); }
    this.ammoBox.classList.toggle('low', low);
    setText(e.warn, w.reloading ? t('hud.reloading') : w.mag === 0 ? (w.reserve > 0 || w.infinite ? t('hud.reload') : t('hud.noAmmo')) : low ? t('hud.lowAmmo') : '');
    const ek = `${f.lethal?.label}${f.lethal?.count}${f.tactical?.label}${f.tactical?.count}`;
    if (this.cache.get('eq') !== ek) { this.cache.set('eq', ek); e.equip.className = 'equip ammo-extra'; e.equip.replaceChildren(...[f.lethal, f.tactical].filter(Boolean).map((q) => h('span', null, `${(q as { label: string }).label} `, h('b', null, `×${(q as { count: number }).count}`)))); }
    f.streaks.forEach((sl, i) => {
      const el = this.streakEls[i] as HTMLElement;
      const k = sl ? `${sl.id}${sl.ready}${Math.round(sl.progress * 100)}` : 'x';
      if (this.cache.get(`sl${i}`) === k) return;
      this.cache.set(`sl${i}`, k);
      el.className = `sslot${sl ? '' : ' empty'}${sl?.ready ? ' ready' : ''}`;
      // La imagen solo se rehace al cambiar de racha: el progreso cambia a menudo y no debe volver a cargarla.
      if (this.cache.get(`sli${i}`) !== (sl?.id ?? '')) {
        this.cache.set(`sli${i}`, sl?.id ?? '');
        el.replaceChildren(h('span', { class: 'key' }, String(i + 3)), sl?.id ? artImg('streaks', sl.id, { eager: true }) : '', h('i', { class: 'prog' }));
        el.title = sl?.name ?? '';
      }
      (el.lastElementChild as HTMLElement).style.width = `${Math.round((sl?.ready ? 1 : sl?.progress ?? 0) * 100)}%`;
    });
    // Mira
    if (this.crosshairCfg) {
      const sp = Math.round(f.crosshair.spreadPx);
      if (sp !== this.lastSpread) { this.lastSpread = sp; renderCrosshair(e.crosshair, this.crosshairCfg, sp); }
      e.crosshair.classList.toggle('hidden', !f.crosshair.visible);
    }
    // Aviso de interacción / espectador
    const p = f.prompt;
    const pk = p ? `${p.key}${p.text}${Math.round((p.progress ?? -1) * 20)}` : '';
    if (this.cache.get('prompt') !== pk) { this.cache.set('prompt', pk); e.prompt.classList.toggle('hidden', !p); if (p) e.prompt.replaceChildren(h('span', { class: 'k' }, p.key), p.text, p.progress !== undefined ? h('div', { class: 'pg', style: `width:${Math.round(p.progress * 100)}%` }) : null); }
    const sp = f.spectator;
    const spHp = sp ? Math.round(sp.hp * 100) : -1;
    if (this.specName !== (sp?.name ?? '') || this.specDetail !== (sp?.detail ?? '') || this.specKeys !== (sp?.keys ?? '') || this.specHp !== spHp) {
      this.specName = sp?.name ?? ''; this.specDetail = sp?.detail ?? ''; this.specKeys = sp?.keys ?? ''; this.specHp = spHp;
      e.spectator.classList.toggle('hidden', !sp);
      e.spectator.replaceChildren(...(sp ? [
        h('div', { class: 'spec-name' }, sp.detail ? t('hud.spectating', { name: sp.name }) : sp.name),
        ...(sp.hp >= 0 ? [h('div', { class: `spec-hp${sp.hp <= 0.3 ? ' low' : ''}` }, h('i', { style: `width:${spHp}%` }))] : []),
        ...(sp.detail ? [h('div', { class: 'spec-detail' }, sp.detail)] : []),
        h('div', { class: 'spec-keys' }, sp.keys),
      ] : []));
    }
    // Ping
    const ping = f.ping == null ? null : Math.round(f.ping);
    if (ping !== this.lastPing) {
      this.lastPing = ping;
      e.ping.className = `hud-ping${ping === null ? ' hidden' : ping > 150 ? ' bad' : ping > 80 ? ' warn' : ''}`;
      if (ping !== null) setText(e.ping, `${ping} ms`);
    }
    if (f.minimap) this.drawMinimap(f.minimap, f.yaw);
  }

  /** Una onda y un punto antes de que haya nada que ver: la primera vez, el navegador prepara cómo pintarlos y se para. */
  private warmSweep(): void {
    const g = this.minimapCanvas.getContext('2d');
    if (!g) return;
    const S = this.minimapCanvas.width, c = { u: S / 2, v: S / 2 };
    const s: RadarSweep = { at: 0, ms: 2600, from: { x: 0, z: 0 }, contacts: [{ x: 0, z: 0, yaw: 0 }, { x: S, z: 0 }] };
    for (const age of [200, 1400, 3000]) drawSweep(g, s, age, { me: c, sc: 1.1, ang: 0, S, w: S, h: S, color: this.pal.enemy, pt: (p) => ({ u: c.u + p.x, v: c.v - p.z }) });
  }

  private drawMinimap(m: NonNullable<HudFrame['minimap']>, yaw: number): void {
    const c = this.minimapCanvas, g = c.getContext('2d');
    if (!g || !this.minimapOn) return;
    const S = c.width;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, S, S);
    if (m.jammed) { for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.25})`; g.fillRect(Math.random() * S, Math.random() * S, 3, 3); } return; }
    if (!this.base || !this.w2m) return;
    const sc = 1.1; // zoom relativo
    const me = this.w2m(m.self.x, m.self.z);
    g.save();
    g.setTransform(...minimapMatrix(me.u, me.v, yaw, m.rotating, sc, S));
    g.globalAlpha = 0.85; g.drawImage(this.base, 0, 0); g.globalAlpha = 1;
    const pt = (p: MinimapPoint): { u: number; v: number } => (this.w2m as (x: number, z: number) => { u: number; v: number })(p.x, p.z);
    const dot = (p: MinimapPoint, col: string, r: number): void => { const q = pt(p); g.fillStyle = col; g.beginPath(); g.arc(q.u, q.v, r / sc, 0, Math.PI * 2); g.fill(); };
    const { ally, enemy, objective } = this.pal;
    for (const o of m.objectives) { const q = pt(o); g.strokeStyle = o.side === 'ally' ? ally : o.side === 'enemy' ? enemy : objective; g.lineWidth = 2 / sc; g.beginPath(); g.arc(q.u, q.v, 7 / sc, 0, Math.PI * 2); g.stroke(); g.fillStyle = g.strokeStyle; g.font = `${9 / sc}px monospace`; g.textAlign = 'center'; g.save(); g.translate(q.u, q.v); if (m.rotating) g.rotate(yaw); g.fillText(o.label, 0, 3 / sc); g.restore(); } // la letra, siempre derecha
    for (const a of m.allies) dot(a, ally, 3);
    for (const en of m.enemies) dot(en, enemy, 3.5);
    for (const mk of m.markers) dot(mk, objective, 4);
    if (m.sweeps?.length) {
      const view = { me, sc, ang: m.rotating ? -yaw : 0, S, w: this.base.width, h: this.base.height, color: enemy, pt };
      for (const s of m.sweeps) drawSweep(g, s, (m.now ?? 0) - s.at, view);
    }
    g.restore();
    // Flecha propia
    g.save(); g.translate(S / 2, S / 2); if (!m.rotating) g.rotate(yaw); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 6); g.lineTo(0, 3); g.lineTo(-5, 6); g.closePath(); g.fill(); g.restore();
    void this.pxPerWorld;
  }

  // ------------------------------------------------------------------ Eventos
  killfeed(k: KillfeedEntry): void {
    const row = h('div', { class: `kf${k.self ? ' me' : ''}` }, h('span', { class: k.killerSide === 'neutral' ? '' : k.killerSide }, k.killer), h('span', { class: 'wpn' }, `[${k.weapon}]${k.headshot ? ' ◎' : ''}`), h('span', { class: k.victimSide === 'neutral' ? '' : k.victimSide }, k.victim));
    this.el.killfeed.appendChild(row);
    while (this.el.killfeed.children.length > 6) this.el.killfeed.firstElementChild?.remove();
    setTimeout(() => row.remove(), 6000);
  }
  hitmarker(kind: HitKind): void {
    const hm = this.el.hit; hm.className = `hitmarker ${kind === 'normal' ? '' : kind}`; void hm.offsetWidth; hm.classList.add('show');
    clearTimeout(this.hitTimer); this.hitTimer = setTimeout(() => hm.classList.remove('show'), 260);
  }
  scorePopup(amount: number, reason: string): void {
    const p = h('div', { class: 'popup' }, `+${amount}`, h('span', null, reason)); this.el.popups.appendChild(p);
    while (this.el.popups.children.length > 5) this.el.popups.firstElementChild?.remove();
    setTimeout(() => p.remove(), 1400);
  }
  /** `angle`: radianes relativos a la vista (0 = delante, positivo = derecha). */
  damageIndicator(angle: number): void {
    const d = h('div', { style: `position:absolute;transform:rotate(${angle}rad)` }, h('i')); this.el.dir.appendChild(d); setTimeout(() => d.remove(), 1200);
  }
  grenadeNearby(angle: number, kind: string): void {
    const d = h('div', { class: 'grenade-ind', style: `transform:rotate(${angle}rad) translateY(-130px) rotate(${-angle}rad) translate(-50%,-50%)` }, `⚠ ${kind}`); this.el.grenades.appendChild(d); setTimeout(() => d.remove(), 900);
  }
  soundIndicator(angle: number, loudness: number): void {
    const d = h('div', { style: `position:absolute;transform:rotate(${angle}rad) translateY(-${90 + loudness * 40}px)` }, h('i')); this.el.sounds.appendChild(d); setTimeout(() => d.remove(), 900);
  }
  medal(name: string): void { const m = h('div', { class: 'medal' }, name); this.el.medals.appendChild(m); while (this.el.medals.children.length > 3) this.el.medals.firstElementChild?.remove(); setTimeout(() => m.remove(), 2200); }
  banner(text: string, sub?: string): void { const b = h('div', { class: 'banner' }, text, sub ? h('small', null, sub) : null); this.root.appendChild(b); setTimeout(() => b.remove(), 2700); }
  notification(text: string, ms = 3000): void { const n = this.el.notif; n.textContent = text; n.classList.remove('hidden'); clearTimeout((n as unknown as { _t?: ReturnType<typeof setTimeout> })._t); (n as unknown as { _t?: ReturnType<typeof setTimeout> })._t = setTimeout(() => n.classList.add('hidden'), ms); }
  subtitle(text: string | null): void { const s = this.el.subtitle; s.classList.toggle('hidden', !text); if (text) s.textContent = text; }
  /** Confirmación de baja grande en el centro. */
  killConfirm(name: string): void { this.hitmarker('kill'); this.notification(t('hud.killed', { name }), 1500); }
  dispose(): void { this.root.remove(); }
}
