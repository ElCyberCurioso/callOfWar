/** Resumen de fin de partida. Aplica la progresión local (una sola vez por resultado). */
import { h, copyText, fmtNum, fmtTime } from '../dom';
import { noXpReason } from './noXp';
import { t } from '../../localization';
import type { MatchResult, ScoreRow } from '@zf/shared/types/game';
import { MEDAL_BY_ID, MODE_BY_ID, levelFromXp } from '@zf/shared/content/index';
import { applyMatchResult, didWin, type MatchProgressReport, type XpAward } from '../../progression/apply';
import { getProfile, setProfile } from '../../core/state';
import { bar, toast } from '../components/kit';
import { callingCard } from '../components/social';
import { WEAPON_BY_ID } from '@zf/shared/content/index';
import { cosmeticsOf, onlineSession } from '../../net/active';
import { getLanguage } from '../../localization';
import { emblemSvg } from '../icons';
import { services } from '../../core/services';
import type { VoteState } from '@zf/shared/protocol/lobby';

const applied = new WeakMap<MatchResult, MatchProgressReport>();

/** Aplica el resultado al perfil local (idempotente por objeto resultado) y devuelve el informe. */
export function finalizeMatch(result: MatchResult, myId: number, xpAward?: XpAward): MatchProgressReport {
  const prev = applied.get(result);
  if (prev) return prev;
  const { profile, report } = applyMatchResult(getProfile(), result, myId, xpAward, Date.now(), onlineSession() !== null);
  setProfile(profile);
  applied.set(result, report);
  return report;
}

export interface EndOptions {
  onClose?: () => void;
  xpAward?: XpAward;
  /** Procedencia: decide cómo se explica una partida que no da experiencia. */
  context?: 'online' | 'training';
  /** Quien mira no ha jugado: ni progresión ni victoria/derrota propias. */
  spectator?: boolean;
  /** Reproduce la mejor jugada en 3D. Sin él no se ofrece el botón. */
  onBestPlay?: () => void;
  vote?: VoteState | null;
  onVote?: (choice: number) => void;
  /** Cuenta atrás de revancha (ms restantes). */
  rematchMs?: number;
  onRematch?: () => void;
  mapNames?: Record<string, string>;
}

export interface EndHandle { el: HTMLElement; close(): void; updateVote(v: VoteState | null): void; setRematch(ms: number): void }

function teamName(team: number): string { return team === 0 ? t('lobby.teamA') : team === 1 ? t('lobby.teamB') : ''; }

/** Por qué la partida no da experiencia (claves `end.<x>Title` / `end.<x>Note`). */
export { noXpReason } from './noXp';

/** Titular para quien observa: el ganador, no «victoria» o «derrota». */
function neutralBanner(r: MatchResult): string {
  if (r.winnerTeam === 0 || r.winnerTeam === 1) return t('end.teamWins', { team: teamName(r.winnerTeam) });
  const w = r.winnerId !== null ? r.rows.find((x) => x.id === r.winnerId) : undefined;
  return w ? t('end.playerWins', { name: w.name }) : t('end.draw');
}

export function resultText(result: MatchResult, myId: number): string {
  const me = result.rows.find((r) => r.id === myId);
  const mode = MODE_BY_ID[result.modeId]?.name ?? result.modeId;
  return `ZERO FRONT · ${mode} · ${result.mapId} · ${result.teamScores[0]}-${result.teamScores[1]}${me ? ` · K/D/A ${me.kills}/${me.deaths}/${me.assists} · ${me.score} pts` : ''}`;
}

/** Informe vacío: un espectador no toca el perfil. */
function spectatorReport(): MatchProgressReport {
  return {
    training: true, won: null, xpGained: 0, breakdown: [], levelBefore: 1, levelAfter: 1, fracBefore: 0, fracAfter: 0, levelUps: [], newUnlocks: [],
    weaponLevelUps: [], challengesCompleted: [], challengeDeltas: [], event: null, medals: [], summary: null,
  };
}

export function showEndOfMatch(result: MatchResult, myId: number, o: EndOptions = {}): EndHandle {
  const report = o.spectator ? spectatorReport() : finalizeMatch(result, myId, o.xpAward);
  const won = o.spectator ? null : didWin(result, myId);
  const why = noXpReason(result, o);
  const rows = [...result.rows].sort((a, b) => b.score - a.score);
  const mvp = result.rows.find((r) => r.id === result.mvpId);
  const teams = result.rows.some((r) => r.team === 0 || r.team === 1);
  const top3 = rows.slice(0, 3);
  const root = h('div', { class: 'overlay-full', role: 'dialog', 'aria-label': t('end.title') });
  const xpBar = bar(report.fracBefore);
  const lvText = h('span', { class: 'mono' }, `${t('common.lvl')} ${report.levelBefore}`);
  const voteHost = h('div');
  const rematch = h('div', { class: 'mono muted' });
  const close = (): void => { root.remove(); o.onClose?.(); };

  const look = (r: ScoreRow): HTMLElement | null => {
    const c = cosmeticsOf({ id: r.id, name: r.name });
    return c ? h('div', { class: 'podium-card' }, emblemSvg(c.emblem, 26), callingCard(c)) : null;
  };
  const progressRow = (name: string, before: number, after: number, target: number): HTMLElement =>
    h('div', { class: 'ch-row' }, h('div', { class: 'row between' }, h('span', null, name), h('span', { class: 'mono' }, `${fmtNum(before)} → ${fmtNum(after)} / ${fmtNum(target)}`)), bar(after / target, after >= target ? 'good' : ''));
  const tableRow = (r: ScoreRow): HTMLElement => h('tr', { class: r.id === myId ? 'me' : '' },
    h('td', { class: r.team === 0 ? 'sb-team0' : r.team === 1 ? 'sb-team1' : '' }, r.name, r.bot ? ' [BOT]' : ''), h('td', { class: 'num' }, r.kills), h('td', { class: 'num' }, r.deaths), h('td', { class: 'num' }, r.assists), h('td', { class: 'num' }, fmtNum(r.score)), h('td', { class: 'num' }, r.objectives));
  const updateVote = (v: VoteState | null): void => {
    voteHost.replaceChildren(...(v ? [h('h4', null, t('end.vote')), h('div', { class: 'vote' }, v.options.map((opt, i) => {
      const n = Object.values(v.ballots).filter((b) => b === i).length;
      return h('button', { class: `btn${v.ballots[myId] === i ? ' mine' : ''}`, onclick: () => o.onVote?.(i) }, `${o.mapNames?.[opt] ?? opt} (${n})`);
    }))] : []));
  };
  updateVote(o.vote ?? null);
  const setRematch = (ms: number): void => { rematch.textContent = ms > 0 ? t('end.rematchIn', { t: fmtTime(ms) }) : ''; };
  setRematch(o.rematchMs ?? 0);

  root.append(h('div', { class: 'overlay-box col' },
    h('div', { class: `winner-banner ${won ? 'win' : won === false ? 'loss' : ''}` }, o.spectator ? neutralBanner(result) : won === null ? t('end.draw') : won ? t('end.victory') : t('end.defeat')),
    h('div', { class: 'row', style: 'justify-content:center' }, teams ? h('span', { class: 'mono' }, `${t('lobby.teamA')} ${result.teamScores[0]} — ${result.teamScores[1]} ${t('lobby.teamB')}`) : null, h('span', { class: 'muted' }, ` · ${MODE_BY_ID[result.modeId]?.name ?? ''} · ${o.mapNames?.[result.mapId] ?? result.mapId} · ${fmtTime(result.durationMs)}`)),
    mvp ? h('div', { style: 'text-align:center' }, h('span', { class: 'badge amber' }, 'MVP'), ' ', mvp.name) : null,
    h('div', { class: 'podium' }, [top3[1], top3[0], top3[2]].map((r, i) => r ? h('div', { class: `p p${[2, 1, 3][i]}` }, h('div', { class: 'mono' }, `#${[2, 1, 3][i]}`), look(r), h('div', null, r.name), h('div', { class: 'mono muted' }, fmtNum(r.score))) : h('div'))),
    h('div', { class: 'grid cols-2' },
      h('section', { class: 'panel' }, h('h3', { class: 'panel-title' }, t('end.scoreboard')), h('table', { class: 'table sb-table' }, h('thead', null, h('tr', null, [t('name.label'), 'K', 'D', 'A', t('hud.score'), 'OBJ'].map((x, i) => h('th', { class: i ? 'num' : '' }, x)))), h('tbody', null, rows.map(tableRow)))),
      h('section', { class: 'panel' }, h('h3', { class: 'panel-title' }, report.training ? t(`end.${why}Title`) : t('end.xp')),
        report.training ? h('p', { class: 'muted' }, t(`end.${why}Note`)) : h('div', null,
          h('div', { class: 'row between' }, lvText, h('span', { class: 'mono', style: 'color:var(--amber)' }, `+${fmtNum(report.xpGained)} XP`)), xpBar,
          h('div', { style: 'margin-top:8px' }, report.breakdown.map((l) => h('div', { class: 'xp-line' }, h('span', null, t(`xp.${l.key}`)), h('span', null, `+${fmtNum(l.amount)}`)))),
          report.levelUps.length ? h('div', { class: 'notice' }, t('end.levelUp', { n: report.levelAfter })) : null,
          report.newUnlocks.length ? h('div', null, h('h4', null, t('end.unlocks')), h('div', { class: 'maplist' }, report.newUnlocks.map((u) => h('span', { class: 'badge green' }, `${t(`unlock.${u.kind}`)}: ${u.name}`)))) : null,
          report.weaponLevelUps.length ? h('div', null, report.weaponLevelUps.map((w) => h('div', { class: 'mono' }, `${WEAPON_BY_ID[w.weaponId]?.name ?? w.weaponId}: ${t('end.weaponLevel', { from: w.from, to: w.to })}${w.unlocks.length ? ' · ' + w.unlocks.map((u) => u.name).join(', ') : ''}`))) : null,
          report.challengesCompleted.length ? h('div', null, h('h4', null, t('end.challenges')), report.challengesCompleted.map((c) => h('div', { class: 'badge green' }, `✔ ${c.def.name} (+${c.def.rewardXp})`))) : null,
          report.event ? h('div', null, h('h4', null, t('events.challenge')), progressRow(report.event.def.name[getLanguage()], report.event.before, report.event.after, report.event.def.challenge.target)) : null,
          report.challengeDeltas.length ? h('div', { class: 'ch-progress' }, h('h4', null, t('end.challengeProgress', { n: report.challengeDeltas.length })),
            // Primero lo más cerca de completarse.
            [...report.challengeDeltas].sort((x, y) => y.after / y.def.target - x.after / x.def.target).map((d) => progressRow(d.def.name, d.before, d.after, d.def.target))) : null))),
    report.medals.length ? h('div', { class: 'panel' }, h('h3', { class: 'panel-title' }, t('end.medals')), h('div', { class: 'maplist' }, report.medals.map((m) => h('span', { class: 'badge amber', title: MEDAL_BY_ID[m]?.description ?? '' }, MEDAL_BY_ID[m]?.name ?? m)))) : null,
    voteHost, rematch,
    h('div', { class: 'row', style: 'justify-content:center' },
      o.onBestPlay ? h('button', { class: 'btn', onclick: () => o.onBestPlay?.() }, t('end.bestPlay')) : null,
      o.onRematch ? h('button', { class: 'btn', onclick: () => o.onRematch?.() }, t('end.rematch')) : null,
      h('button', { class: 'btn', onclick: async () => toast(t((await copyText(resultText(result, myId))) ? 'end.copied' : 'common.copyFailed')) }, t('end.copyResults')),
      h('button', { class: 'btn', onclick: async () => { const text = resultText(result, myId); if (navigator.share) { try { await navigator.share({ title: 'ZERO FRONT', text }); return; } catch { /* cancelado */ } } toast(t((await copyText(text)) ? 'end.copied' : 'common.copyFailed')); } }, t('end.share')),
      h('button', { class: 'btn primary', onclick: close }, t('end.continue')))));
  (document.getElementById('modal-root') ?? document.body).appendChild(root);
  services.audio.play(won ? 'ui_round_win' : 'ui_round_lose');
  // Barra de XP animada (por niveles).
  if (!report.training) {
    const steps: Array<[number, number]> = [];
    for (let l = report.levelBefore; l <= report.levelAfter; l++) steps.push([l === report.levelBefore ? report.fracBefore : 0, l === report.levelAfter ? report.fracAfter : 1]);
    let i = 0;
    const run = (): void => {
      const s = steps[i]; if (!s || !root.isConnected) return;
      const lvl = report.levelBefore + i; lvText.textContent = `${t('common.lvl')} ${lvl}`;
      const fill = xpBar.firstElementChild as HTMLElement; fill.style.transition = 'none'; fill.style.width = `${s[0] * 100}%`; void fill.offsetWidth; fill.style.transition = 'width .9s ease-out'; fill.style.width = `${s[1] * 100}%`;
      i++; if (i < steps.length) { setTimeout(() => { services.audio.play('ui_level_up'); run(); }, 950); } else if (report.levelUps.length) setTimeout(() => { lvText.textContent = `${t('common.lvl')} ${report.levelAfter}`; services.audio.play('ui_level_up'); }, 950);
    };
    requestAnimationFrame(run);
  }
  void levelFromXp;
  return { el: root, close, updateVote, setRematch };
}
