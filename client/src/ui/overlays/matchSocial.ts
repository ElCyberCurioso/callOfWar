/** Votación en curso y quién habla, sobre el HUD. Con el puntero capturado se vota con las teclas. */
import { h } from '../dom';
import { t } from '../../localization';
import { onlineSession } from '../../net/active';
import type { RoomSession } from '../../core/services';
import { getSettings, getSocial, stateEvents } from '../../core/state';
import { codeLabel } from '../../settings/model';
import { voice } from '../../voice/voice';
import { pollCounts, voteLabel } from '../components/social';

export class MatchSocial {
  private readonly poll = h('div', { class: 'poll-box hidden' });
  private readonly talk = h('div', { class: 'talk-box' });
  private readonly offs: Array<() => void> = [];
  private readonly s: RoomSession | null = onlineSession();

  constructor(parent: HTMLElement) {
    if (!this.s) return;
    parent.append(this.poll, this.talk);
    const onKey = (e: KeyboardEvent): void => {
      const el = e.target as HTMLElement | null;
      if (e.repeat || (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      const { voteYes, voteNo } = getSocial().keys;
      if (e.code !== voteYes && e.code !== voteNo) return;
      // Si la tecla está asignada a una acción de juego, manda el juego.
      if (!this.polling() || Object.values(getSettings().controls.bindings).includes(e.code)) return;
      this.s?.vote(e.code === voteYes ? 0 : 1);
    };
    window.addEventListener('keydown', onKey);
    const tick = setInterval(() => this.drawPoll(), 1000);
    this.offs.push(
      () => window.removeEventListener('keydown', onKey), () => clearInterval(tick), this.s.on('lobby', () => this.drawPoll()),
      voice.events.on('change', () => this.drawTalk()), stateEvents.on('social', () => { this.drawPoll(); this.drawTalk(); }),
    );
    this.drawPoll();
    this.drawTalk();
  }

  private polling(): boolean {
    const l = this.s?.lobby;
    return !!l?.vote && l.vote.kind !== 'next_map' && l.phase === 'playing';
  }

  private drawPoll(): void {
    const on = this.polling();
    this.poll.classList.toggle('hidden', !on);
    if (!on || !this.s) return;
    const l = this.s.lobby;
    const v = l.vote!;
    const c = pollCounts(l);
    const mine = v.ballots[this.s.you];
    const keys = getSocial().keys;
    const opt = (i: 0 | 1, label: string, key: string, n: number): HTMLElement => h('span', { class: mine === i ? 'mine' : '' }, h('kbd', null, codeLabel(key)), ` ${label} (${n})`);
    this.poll.replaceChildren(
      h('b', null, voteLabel(v)), h('div', { class: 'row' }, opt(0, t('common.yes'), keys.voteYes, c.yes), opt(1, t('common.no'), keys.voteNo, c.no)),
      h('div', { class: 'muted' }, t('vote.need', { n: c.need, by: l.players.find((p) => p.id === v.by)?.name ?? '?' })));
  }

  private drawTalk(): void {
    const who = voice.list().filter((p) => p.speaking).map((p) => p.name);
    if (voice.talking) who.unshift(t('voice.you'));
    this.talk.replaceChildren(...who.map((n) => h('div', null, `◉ ${n}`)));
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.poll.remove();
    this.talk.remove();
  }
}
