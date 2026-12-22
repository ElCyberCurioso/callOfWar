/**
 * Overlays dentro de partida: marcador, pantalla de muerte, killcam (etiquetas), pausa, chat, rueda de mensajes,
 * mapa táctico, conexión perdida y diagnóstico (F3). Vistas puras: el integrador las alimenta con datos.
 */
import { h, fmtNum, clamp } from '../dom';
import { t } from '../../localization';
import type { KillcamData, Scoreboard, ScoreRow } from '@zf/shared/types/game';
import type { ClassLoadout } from '@zf/shared/types/content';
import { ATTACHMENT_BY_ID, QUICK_MESSAGES, WEAPON_BY_ID } from '@zf/shared/content/index';
import { getLanguage } from '../../localization';
import type { ChatChannel, ConnectionState } from '../../core/services';
import { cosmeticsOf, isSilenced, onlineSession } from '../../net/active';
import type { ModalHandle } from '../components/kit';
import { callingCard, canStartVote, openHostDialog, openPlayersDialog, openVoiceDialog, openVoteDialog } from '../components/social';
import { MatchSocial } from './matchSocial';
import { emblemSvg } from '../icons';

export interface ScoreboardMeta { modeName: string; mapName: string; teams: boolean; limit?: number }
export interface DeathInfo {
  killerName: string; killerLevel: number; weaponId: string; attachments: string[]; distance: number;
  damageDealt: number; damageReceived: number;
  /** ms hasta poder reaparecer; negativo = no hay reaparición. */
  respawnMs: number; suicide?: boolean; canChangeClass?: boolean;
}
export interface ReplayInfo {
  title: string; name: string; /** solo en la mejor jugada */ victim: string; weapon: string; attachments: string[]; facts: string[];
  /** Mejor jugada: el puntero está libre y el botón se puede pulsar. */
  best: boolean; onSkip: () => void;
}
export interface DiagData { fps: number; frameMs: number; pingMs: number; jitterMs: number; tickRate: number; kbIn: number; kbOut: number; drawCalls: number; entities: number; memoryMB: number }

export class GameOverlays {
  readonly root: HTMLElement;
  private sb: HTMLElement | null = null;
  private death: { el: HTMLElement; resp: HTMLElement } | null = null;
  private killcam: HTMLElement | null = null;
  private replay: { el: HTMLElement; bar: HTMLElement; status: HTMLElement; text: string; pct: number } | null = null;
  private pauseEl: HTMLElement | null = null;
  /** Diálogo social abierto desde la pausa: se cierra con ella. */
  private pauseDialog: ModalHandle | null = null;
  private offPause: (() => void) | null = null;
  private readonly social: MatchSocial;
  private wheel: HTMLElement | null = null;
  private tac: HTMLElement | null = null;
  private connEl: HTMLElement | null = null;
  private diagEl: HTMLElement | null = null;
  private diagVals: Record<string, HTMLElement> = {};
  readonly chat: ChatBox;

  constructor(parent: HTMLElement) {
    this.root = h('div', { class: 'overlays', style: 'position:absolute;inset:0;pointer-events:none' });
    parent.appendChild(this.root);
    this.chat = new ChatBox(this.root);
    this.social = new MatchSocial(this.root);
  }

  // ---------------- Marcador
  showScoreboard(sb: Scoreboard, myId: number, meta: ScoreboardMeta): void {
    this.hideScoreboard();
    const rowsOf = (team: number): ScoreRow[] => sb.rows.filter((r) => r.team === team).sort((a, b) => b.score - a.score);
    const tbl = (title: string, rows: ScoreRow[], cls: string): HTMLElement => h('section', { class: 'panel' }, h('h3', { class: `panel-title ${cls}` }, title),
      h('table', { class: 'table sb-table' }, h('thead', null, h('tr', null, [t('name.label'), 'K', 'D', 'A', t('hud.score'), 'OBJ', 'PING'].map((x, i) => h('th', { class: i ? 'num' : '' }, x)))),
        h('tbody', null, rows.map((r) => h('tr', { class: r.id === myId ? 'me' : '', style: r.alive ? '' : 'opacity:.55' }, h('td', null, r.name, r.bot ? ' [BOT]' : ''), h('td', { class: 'num' }, r.kills), h('td', { class: 'num' }, r.deaths), h('td', { class: 'num' }, r.assists), h('td', { class: 'num' }, fmtNum(r.score)), h('td', { class: 'num' }, r.objectives), h('td', { class: 'num' }, r.bot ? '—' : r.ping))))));
    const me = sb.rows.find((r) => r.id === myId);
    const myTeam = me?.team ?? 0;
    const body = meta.teams
      ? [tbl(`${t('lobby.teamA')} · ${sb.teams[0]}`, rowsOf(myTeam === 1 ? 1 : 0), 'sb-team0'), tbl(`${t('lobby.teamB')} · ${sb.teams[1]}`, rowsOf(myTeam === 1 ? 0 : 1), 'sb-team1')]
      : [tbl(t('hud.players'), [...sb.rows].sort((a, b) => b.score - a.score), '')];
    this.sb = h('div', { class: 'overlay-full light', style: 'z-index:30' }, h('div', { class: 'overlay-box col' }, h('div', { class: 'row between' }, h('h2', null, meta.modeName), h('span', { class: 'muted' }, meta.mapName + (meta.limit ? ` · ${t('hud.limit', { n: meta.limit })}` : ''))), body));
    this.root.appendChild(this.sb);
  }
  hideScoreboard(): void { this.sb?.remove(); this.sb = null; }
  get scoreboardVisible(): boolean { return this.sb !== null; }

  // ---------------- Muerte
  showDeath(info: DeathInfo): void {
    this.hideDeath();
    const w = WEAPON_BY_ID[info.weaponId];
    const look = info.suicide ? undefined : cosmeticsOf({ name: info.killerName });
    const resp = h('div', { class: 'resp' });
    const el = h('div', { class: 'death', style: 'position:absolute;bottom:12%;left:0;right:0;pointer-events:none' },
      h('div', { class: 'muted' }, t(info.suicide ? 'death.suicide' : 'death.killedBy')),
      info.suicide ? null : h('div', { class: 'killer' }, info.killerName, h('span', { class: 'mono muted' }, ` · ${t('common.lvl')} ${info.killerLevel}`)),
      look ? h('div', { class: 'death-card' }, emblemSvg(look.emblem, 28), callingCard(look)) : null,
      info.suicide ? null : h('div', { class: 'mono' }, `${w?.name ?? info.weaponId}${info.attachments.length ? ' · ' + info.attachments.map((a) => ATTACHMENT_BY_ID[a]?.name ?? a).join(', ') : ''}`),
      info.suicide ? null : h('div', { class: 'mono muted' }, `${info.distance.toFixed(0)} m · ${t('death.dealt')} ${Math.round(info.damageDealt)} · ${t('death.received')} ${Math.round(info.damageReceived)}`),
      resp,
      // Con el puntero capturado un botón no se puede pulsar: la clase se cambia desde la pausa.
      info.canChangeClass ? h('div', { class: 'muted death-hint' }, t('death.changeClassHint')) : null);
    this.root.appendChild(el);
    this.death = { el, resp };
    this.updateDeath(info.respawnMs);
  }
  updateDeath(respawnMs: number): void {
    if (!this.death) return;
    const r = this.death.resp;
    const text = respawnMs < 0 ? t('game.noRespawn') : respawnMs === 0 ? t('death.ready') : (respawnMs / 1000).toFixed(1);
    if (r.textContent === text) return;
    r.textContent = text;
    r.classList.toggle('text', respawnMs < 0);
  }
  hideDeath(): void { this.death?.el.remove(); this.death = null; }
  /** Mientras se observa a un compañero, el resumen de la muerte deja sitio. */
  setDeathCompact(on: boolean): void { this.root.classList.toggle('watching', on); }

  // ---------------- Repetición 3D (killcam / mejor jugada): bandas, rótulo y omitir
  showReplay(o: ReplayInfo): void {
    this.hideReplay();
    const bar = h('i');
    const status = h('div', { class: 'replay-status' });
    const el = h('div', { class: `replay${o.best ? ' best' : ''}` },
      h('div', { class: 'replay-band top' }, h('div', { class: 'replay-title' }, o.title)),
      h('div', { class: 'replay-band bottom' },
        h('div', { class: 'replay-who' },
          h('div', { class: 'replay-name' }, o.name, o.victim ? h('span', { class: 'muted' }, ` ▸ ${o.victim}`) : null),
          h('div', { class: 'replay-weapon' }, o.weapon, o.attachments.length ? h('span', { class: 'muted' }, ` · ${o.attachments.join(' · ')}`) : null),
          h('div', { class: 'replay-facts' }, o.facts.map((f) => h('span', null, f)))),
        h('div', { class: 'replay-side' }, status,
          o.best ? h('button', { class: 'btn', onclick: o.onSkip }, t('replay.skip')) : h('div', { class: 'replay-skip' }, t('replay.skipKeys')))),
      h('div', { class: 'replay-progress' }, bar));
    this.root.appendChild(el);
    this.replay = { el, bar, status, text: '', pct: -1 };
  }
  updateReplay(frac: number, status: string): void {
    const r = this.replay;
    if (!r) return;
    const pct = Math.round(clamp(frac, 0, 1) * 200) / 2;
    if (pct !== r.pct) { r.pct = pct; r.bar.style.width = `${pct}%`; }
    if (status !== r.text) { r.text = status; r.status.textContent = status; }
  }
  hideReplay(): void { this.replay?.el.remove(); this.replay = null; }
  get replayVisible(): boolean { return this.replay !== null; }

  // ---------------- Killcam: resumen de texto cuando no hay fotogramas para la repetición
  showKillcam(k: Pick<KillcamData, 'killerName' | 'weaponId' | 'distance' | 'headshot'>, onSkip?: () => void): void {
    this.hideKillcam();
    this.killcam = h('div', { class: 'killcam-tag' }, h('div', { class: 'muted' }, t('killcam.title')), h('div', { style: 'font-size:20px' }, k.killerName), h('div', { class: 'mono' }, `${WEAPON_BY_ID[k.weaponId]?.name ?? k.weaponId} · ${k.distance.toFixed(0)} m${k.headshot ? ' · ◎' : ''}`),
      onSkip ? h('button', { class: 'btn small', style: 'pointer-events:auto;margin-top:6px', onclick: onSkip }, t('death.skipKillcam')) : null);
    this.root.appendChild(this.killcam);
  }
  hideKillcam(): void { this.killcam?.remove(); this.killcam = null; }

  // ---------------- Pausa
  showPause(a: { onResume: () => void; onSettings: () => void; onChangeClass?: () => void; changeClassLabel?: string; onLeave: () => void }): void {
    this.hidePause();
    const item = (label: string, fn: () => void): HTMLElement => h('button', { class: 'menu-item', onclick: fn }, label);
    // Solo en salas en línea: anfitrión, votaciones, jugadores y voz. Se repinta si cambia el anfitrión.
    const s = onlineSession();
    const extra = h('div', { class: 'col pause-social' });
    const drawExtra = (): void => {
      if (!s) return;
      const open = (fn: typeof openHostDialog) => (): void => { this.pauseDialog?.close(); this.pauseDialog = fn(s, () => { this.pauseDialog = null; }); };
      extra.replaceChildren(...[
        s.lobby.hostId === s.you ? item(t('host.title'), open(openHostDialog)) : null,
        canStartVote(s) ? item(t('vote.propose'), open(openVoteDialog)) : null,
        item(t('social.players'), open(openPlayersDialog)),
        item(t('voice.title'), open(openVoiceDialog)),
      ].filter((x): x is HTMLElement => x !== null));
    };
    drawExtra();
    if (s) this.offPause = s.on('lobby', drawExtra);
    this.pauseEl = h('div', { class: 'overlay-full', style: 'z-index:50' }, h('div', { class: 'panel pause-menu col' }, h('h2', null, t('pause.title')), item(t('pause.resume'), a.onResume), item(t('pause.settings'), a.onSettings), a.onChangeClass ? item(a.changeClassLabel ?? t('pause.changeClass'), a.onChangeClass) : null, s ? extra : null, item(t('pause.leave'), a.onLeave)));
    this.root.appendChild(this.pauseEl);
    (this.pauseEl.querySelector('button') as HTMLElement | null)?.focus();
  }
  hidePause(): void {
    this.offPause?.();
    this.offPause = null;
    this.pauseDialog?.close();
    this.pauseEl?.remove();
    this.pauseEl = null;
  }
  get pauseVisible(): boolean { return this.pauseEl !== null; }

  // ---------------- Rueda de mensajes rápidos (B)
  showQuickWheel(onPick: (index: number) => void): void {
    this.hideQuickWheel();
    const lang = getLanguage();
    this.wheel = h('div', { class: 'overlay-full light', style: 'z-index:45;background:rgba(0,0,0,.3)' }, h('div', { class: 'quickwheel' }, QUICK_MESSAGES.map((m, i) => h('button', { onclick: () => { onPick(i); this.hideQuickWheel(); } }, h('span', { class: 'mono muted' }, `${i + 1} `), m[lang]))));
    this.root.appendChild(this.wheel);
  }
  hideQuickWheel(): void { this.wheel?.remove(); this.wheel = null; }

  // ---------------- Mapa táctico para rachas de objetivo
  showTacticalMap(o: { map: HTMLCanvasElement; /** píxel de la imagen -> mundo */ toWorld: (u: number, v: number) => { x: number; z: number }; title?: string; onPick: (x: number, z: number) => void; onCancel: () => void }): void {
    this.hideTacticalMap();
    const size = Math.min(window.innerHeight * 0.8, window.innerWidth * 0.8);
    const cv = h('canvas', { width: o.map.width, height: o.map.height, style: `width:${size}px;height:${size}px` });
    cv.getContext('2d')?.drawImage(o.map, 0, 0);
    const reticle = h('div', { style: 'position:absolute;width:24px;height:24px;border:2px solid var(--enemy);border-radius:50%;pointer-events:none;display:none;transform:translate(-50%,-50%)' });
    cv.addEventListener('mousemove', (e) => { const r = cv.getBoundingClientRect(); reticle.style.display = 'block'; reticle.style.left = `${e.clientX - r.left}px`; reticle.style.top = `${e.clientY - r.top}px`; });
    cv.addEventListener('click', (e) => { const r = cv.getBoundingClientRect(); const u = clamp((e.clientX - r.left) / r.width, 0, 1) * o.map.width, v = clamp((e.clientY - r.top) / r.height, 0, 1) * o.map.height; const w = o.toWorld(u, v); this.hideTacticalMap(); o.onPick(w.x, w.z); });
    this.tac = h('div', { class: 'overlay-full', style: 'z-index:55' }, h('div', { class: 'col', style: 'align-items:center' }, h('h3', null, o.title ?? t('tac.title')), h('div', { class: 'tacmap' }, cv, reticle), h('button', { class: 'btn', onclick: () => { this.hideTacticalMap(); o.onCancel(); } }, t('common.cancel'))));
    this.root.appendChild(this.tac);
  }
  hideTacticalMap(): void { this.tac?.remove(); this.tac = null; }

  // ---------------- Conexión
  setConnection(state: ConnectionState): void {
    if (state === 'open' || state === 'connecting') { this.connEl?.remove(); this.connEl = null; return; }
    const text = state === 'reconnecting' ? t('conn.reconnecting') : t('conn.lost');
    if (!this.connEl) { this.connEl = h('div', { class: 'conn-lost' }); this.root.appendChild(this.connEl); }
    this.connEl.textContent = text;
  }

  // ---------------- Diagnóstico (F3)
  toggleDiagnostics(force?: boolean): void {
    const on = force ?? this.diagEl === null;
    if (!on) { this.diagEl?.remove(); this.diagEl = null; this.diagVals = {}; return; }
    if (this.diagEl) return;
    const keys = ['fps', 'frame', 'ping', 'jitter', 'tick', 'in', 'out', 'draw', 'ents', 'mem'];
    this.diagEl = h('div', { class: 'diag' }, keys.flatMap((k) => { const v = h('b', null, '—'); this.diagVals[k] = v; return [h('span', null, `${k.toUpperCase()}: `, v)]; }));
    this.root.appendChild(this.diagEl);
  }
  updateDiagnostics(d: DiagData): void {
    if (!this.diagEl) return;
    const set = (k: string, v: string): void => { const el = this.diagVals[k]; if (el && el.textContent !== v) el.textContent = v; };
    set('fps', d.fps.toFixed(0)); set('frame', `${d.frameMs.toFixed(1)}ms`); set('ping', `${d.pingMs.toFixed(0)}ms`); set('jitter', `${d.jitterMs.toFixed(0)}ms`);
    set('tick', `${d.tickRate.toFixed(0)}Hz`); set('in', `${d.kbIn.toFixed(1)}kB/s`); set('out', `${d.kbOut.toFixed(1)}kB/s`); set('draw', String(d.drawCalls)); set('ents', String(d.entities)); set('mem', `${d.memoryMB.toFixed(0)}MB`);
  }

  dispose(): void { this.hidePause(); this.social.dispose(); this.root.remove(); }
}

/** Caja de chat en partida: T = todos, Y = equipo. */
export class ChatBox {
  private box = h('div', { class: 'chatbox' });
  private lines = h('div', { class: 'lines' });
  private input = h('input', { type: 'text', maxlength: 160, class: 'hidden' });
  private channel: ChatChannel = 'lobby';
  private history: string[] = [];
  onSend: ((text: string, channel: ChatChannel) => void) | null = null;
  /** Se invoca al abrir/cerrar el input para que el integrador suspenda/reanude el control del jugador. */
  onFocusChange: ((open: boolean) => void) | null = null;
  constructor(parent: HTMLElement) {
    this.box.append(this.lines, this.input);
    parent.appendChild(this.box);
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { const v = this.input.value.trim(); if (v) { this.onSend?.(v, this.channel); } this.close(); }
      else if (e.key === 'Escape') this.close();
    });
  }
  get isOpen(): boolean { return !this.input.classList.contains('hidden'); }
  open(channel: ChatChannel): void { this.channel = channel; this.input.placeholder = channel === 'team' ? t('chat.team') : t('chat.all'); this.input.classList.remove('hidden'); this.input.value = ''; this.input.focus(); this.onFocusChange?.(true); }
  close(): void { this.input.classList.add('hidden'); this.input.blur(); this.onFocusChange?.(false); }
  add(name: string, text: string, channel: ChatChannel): void {
    if (isSilenced(name)) return;
    const l = h('div', null, channel === 'team' ? h('b', { style: 'color:var(--ally)' }, `[${t('chat.team')}] `) : null, h('b', null, `${name}: `), text);
    this.lines.appendChild(l); this.history.push(text);
    while (this.lines.children.length > 8) this.lines.firstElementChild?.remove();
    setTimeout(() => l.remove(), 12000);
  }
}
