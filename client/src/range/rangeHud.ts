/** HUD del campo de tiro: estadísticas en vivo con el trazado de disparos, teclas, prueba en curso y resultado. */
import { h } from '../ui/dom';
import { t } from '../localization';
import type { SkillTestId, SkillTestResult } from './records';
import type { SkillTest } from './skillTests';
import type { RangeStats, TtkEstimate } from './stats';

const TRACE_W = 274;
const TRACE_H = 170;

export interface RangeKeys { panel: string; reset: string; ammo: string; test: string }

export function resultMetric(r: Pick<SkillTestResult, 'testId' | 'metric' | 'accuracy'>): string {
  if (r.testId === 'reaction') return r.metric > 0 ? t('range.metric.reaction', { n: Math.round(r.metric) }) : t('range.metric.acc', { n: percent(r.accuracy) });
  if (r.testId === 'tracking') return t('range.metric.tracking', { n: percent(r.metric) });
  if (r.testId === 'recoil' && r.metric > 0) return t('range.metric.recoil', { n: r.metric.toFixed(2) });
  return t('range.metric.acc', { n: percent(r.accuracy) });
}

/** 0..1 → «87 %». */
export const percent = (f: number): string => `${Math.round(f * 100)} %`;
const secs = (ms: number): string => (ms / 1000).toFixed(1);

function set(el: HTMLElement, v: string): void { if (el.textContent !== v) el.textContent = v; }

export class RangeHud {
  private readonly last = h('b');
  private readonly dps = h('b');
  private readonly acc = h('b');
  private readonly shots = h('b');
  private readonly heads = h('b');
  private readonly ttk = h('b');
  private readonly theory = h('b');
  private readonly theoryLabel = h('span');
  private readonly scale = h('div', { class: 'scale' });
  private readonly canvas = h('canvas', { width: TRACE_W * 2, height: TRACE_H * 2 });
  private readonly live: HTMLElement;
  private readonly keysEl = h('div', { class: 'range-keys' });
  private readonly testEl: HTMLElement;
  private readonly testName = h('span');
  private readonly testProgress = h('span');
  private readonly testTime = h('span');
  private readonly testScore = h('span');
  private readonly testDo = h('div', { class: 'do' });
  private readonly count = h('div', { class: 'range-count', style: 'display:none' });
  private result: HTMLElement | null = null;
  private resultMs = 0;
  private keysFor = '';

  constructor(private readonly parent: HTMLElement) {
    const row = (label: string | HTMLElement, v: HTMLElement): HTMLElement => h('div', { class: 'l' }, typeof label === 'string' ? h('span', null, label) : label, v);
    this.live = h('div', { class: 'range-live' }, h('h4', null, t('range.stats')),
      row(t('range.last'), this.last), row(t('range.dps'), this.dps), row(t('range.acc'), this.acc), row(t('range.shots'), this.shots), row(t('range.heads'), this.heads),
      row(t('range.ttk'), this.ttk), row(this.theoryLabel, this.theory),
      h('h4', { style: 'margin-top:10px' }, t('range.trace')), this.canvas, this.scale);
    this.testEl = h('div', { class: 'range-test', style: 'display:none' }, h('div', { class: 'top' }, this.testName, this.testProgress, this.testTime, this.testScore), this.testDo);
    parent.append(this.live, this.keysEl, this.testEl, this.count);
  }

  setKeys(k: RangeKeys, infinite: boolean, testing: boolean, lastTest: SkillTestId): void {
    const key = `${k.panel}|${k.reset}|${k.ammo}|${k.test}|${infinite}|${testing}|${lastTest}`;
    if (key === this.keysFor) return;
    this.keysFor = key;
    const row = (c: string, label: string): HTMLElement => h('div', null, h('span', { class: 'k' }, c), label);
    this.keysEl.replaceChildren(row(k.panel, t('range.keyPanel')), row(k.reset, t('range.keyReset')),
      row(k.ammo, `${t('range.infinite')}: ${t(infinite ? 'range.on' : 'range.off')}`),
      row(k.test, testing ? t('range.keyCancel') : `${t('range.keyTest')}: ${t(`range.test.${lastTest}`)}`));
  }

  drawStats(s: RangeStats, theory: TtkEstimate | null, dist: number): void {
    set(this.last, s.lastZone ? `${s.lastDamage} · ${t(`range.zone.${s.lastZone}`)} · ${s.lastDist.toFixed(0)} m` : '—');
    set(this.dps, s.dps > 0 ? s.dps.toFixed(0) : '—');
    set(this.acc, s.shots > 0 ? percent(s.accuracy) : '—');
    set(this.shots, `${s.hits} / ${s.shots}`);
    set(this.heads, s.hits > 0 ? `${s.headshots} · ${percent(s.headshotRate)}` : '—');
    set(this.ttk, s.lastTtkMs < 0 ? '—' : s.lastTtkMs === 0 ? t('range.oneShot') : `${Math.round(s.lastTtkMs)} ms`);
    set(this.theoryLabel, t('range.ttkTheory', { m: Math.round(dist) }));
    set(this.theory, theory ? (theory.shots === 1 ? t('range.oneShot') : t('range.ttkShots', { ms: Math.round(theory.ttkMs), n: theory.shots })) : '—');
    this.drawTrace(s);
  }

  private drawTrace(s: RangeStats): void {
    const c = this.canvas.getContext('2d');
    if (!c) return;
    const W = this.canvas.width, H = this.canvas.height;
    let far = 0.5;
    for (const p of s.trace) far = Math.max(far, Math.abs(p.x) * 1.1, Math.abs(p.y) * 1.1);
    const ring = far <= 1 ? 0.25 : far <= 2.5 ? 0.5 : far <= 5 ? 1 : 2;
    // El retroceso sube: el origen queda en el tercio inferior.
    const ox = W / 2, oy = H * 0.72;
    const k = Math.min(W / 2, H * 0.66) / far;
    c.clearRect(0, 0, W, H);
    c.strokeStyle = 'rgba(255,255,255,.13)';
    c.lineWidth = 1.5;
    for (let r = ring; r * k < W; r += ring) { c.beginPath(); c.arc(ox, oy, r * k, 0, Math.PI * 2); c.stroke(); }
    c.beginPath(); c.moveTo(0, oy); c.lineTo(W, oy); c.moveTo(ox, 0); c.lineTo(ox, H); c.stroke();
    c.strokeStyle = 'rgba(240,160,32,.55)';
    c.lineWidth = 2;
    c.beginPath();
    let first = true;
    for (const p of s.trace) {
      if (!p.lead) continue;
      const x = ox + p.x * k, y = oy - p.y * k;
      if (first) c.moveTo(x, y); else c.lineTo(x, y);
      first = false;
    }
    c.stroke();
    for (let i = 0; i < s.trace.length; i++) {
      const p = s.trace[i];
      if (!p) continue;
      c.fillStyle = p.hit ? '#f0a020' : 'rgba(230,235,240,.75)';
      c.beginPath();
      c.arc(ox + p.x * k, oy - p.y * k, i === s.trace.length - 1 ? 6 : 4, 0, Math.PI * 2);
      c.fill();
    }
    set(this.scale, t('range.traceScale', { n: ring }));
  }

  drawTest(test: SkillTest | null): void {
    if (!test || test.phase === 'done') {
      this.testEl.style.display = 'none';
      this.count.style.display = 'none';
      return;
    }
    const counting = test.phase === 'countdown';
    this.count.style.display = counting ? '' : 'none';
    this.testEl.style.display = counting ? 'none' : '';
    if (counting) {
      const n = String(Math.ceil(test.countdownMs / 1000));
      if (this.count.dataset.n !== n) { this.count.dataset.n = n; this.count.replaceChildren(n, h('small', null, `${t(`range.test.${test.id}`)} · ${t('range.getReady')}`)); }
      return;
    }
    this.count.dataset.n = '';
    set(this.testName, t(`range.test.${test.id}`));
    set(this.testProgress, test.progress);
    set(this.testTime, `${secs(test.timeLeftMs)} s`);
    set(this.testScore, `${t('range.score')} ${Math.round(test.score)}`);
    const p = test.prompt;
    set(this.testDo, t(p.key, p.params));
  }

  showResult(r: SkillTestResult, best: boolean, record: number): void {
    this.hideResult();
    this.result = h('div', { class: `range-result${best ? ' best' : ''}` },
      h('div', { class: 'muted' }, `${t(`range.test.${r.testId}`)} · ${t(r.completed ? 'range.done' : 'range.timeUp')}`),
      h('div', { class: 'big' }, String(r.score)),
      h('div', { class: best ? 'rec' : 'muted' }, best ? t('range.newRecord') : t('range.prevBest', { n: record })),
      h('div', { class: 'mono' }, `${resultMetric(r)} · ${secs(r.timeMs)} s`));
    this.parent.appendChild(this.result);
    this.resultMs = 6000;
  }
  hideResult(): void { this.result?.remove(); this.result = null; }

  tick(dtMs: number): void { if (this.result && (this.resultMs -= dtMs) <= 0) this.hideResult(); }

  /** Oculta el HUD mientras el panel está abierto. */
  setVisible(on: boolean): void { this.live.style.display = this.keysEl.style.display = on ? '' : 'none'; if (!on) this.hideResult(); }

  dispose(): void { this.live.remove(); this.keysEl.remove(); this.testEl.remove(); this.count.remove(); this.hideResult(); }
}
