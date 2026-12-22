/** MockRoomSession: lobby falso con bots para desarrollo de UI. SOLO DEV con `?mock=1`. */
import type { HostAction, JoinRequest, LobbyPlayer, LobbyState, RoomSettings } from '@zf/shared/protocol/lobby';
import type { ClassLoadout, PlayerCosmetics, BotDifficulty } from '@zf/shared/types/content';
import { DEFAULT_COSMETICS, MODE_BY_ID, resolveRules, BOT_NAMES } from '@zf/shared/content/index';
import { Emitter } from './emitter';
import type { ChatChannel, ConnectionState, RoomSession, RoomSessionEvents, RoomService } from './services';

export const MOCK_LABEL = 'DEV MOCK';

export class MockRoomSession implements RoomSession {
  readonly you = 1;
  readonly isAdmin = true;
  lobby: LobbyState;
  private em = new Emitter<RoomSessionEvents>();
  private nextId = 2;
  private conn: ConnectionState = 'open';
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(code: string, join: JoinRequest) {
    const settings: RoomSettings = {
      mapId: 'foundry', modeId: 'tdm', rules: resolveRules('tdm'), mutators: [], maxPlayers: 12, isPublic: false, name: `${MOCK_LABEL} ${code}`,
    };
    this.lobby = {
      code, phase: 'lobby', hostId: 1, settings, players: [], teamsLocked: false, hasPassword: false,
      countdownEndsAt: null, countdownPaused: false, vote: null, matchNumber: 1,
    };
    this.lobby.players.push(this.mk(1, join.name, 0, false, join.cosmetics, true));
    for (let i = 0; i < 3; i++) this.addBot(i % 2, 'normal');
    setTimeout(() => this.push(), 0);
  }

  private mk(id: number, name: string, team: number, bot: boolean, cosmetics: PlayerCosmetics, host = false, d?: BotDifficulty): LobbyPlayer {
    const p: LobbyPlayer = {
      id, name, team, level: bot ? 5 + (id * 7) % 40 : 12, prestige: 0, ready: bot, ping: bot ? 0 : 24, bot, connected: true, host, cosmetics,
    };
    if (d) p.botDifficulty = d;
    return p;
  }
  private addBot(team: number, d: BotDifficulty): void {
    const id = this.nextId++;
    this.lobby.players.push(this.mk(id, BOT_NAMES[id % BOT_NAMES.length] ?? `Bot ${id}`, this.teamed() ? team : -1, true, DEFAULT_COSMETICS, false, d));
  }
  private teamed(): boolean { return MODE_BY_ID[this.lobby.settings.modeId]?.teams ?? true; }
  private push(): void {
    this.lobby = { ...this.lobby, players: this.lobby.players.map((p) => ({ ...p })) };
    this.em.emit('lobby', this.lobby);
  }
  on<K extends keyof RoomSessionEvents>(event: K, cb: (v: RoomSessionEvents[K]) => void): () => void { return this.em.on(event, cb); }

  hostAction(a: HostAction): void {
    const L = this.lobby;
    switch (a.a) {
      case 'start': {
        L.phase = 'countdown'; L.countdownEndsAt = Date.now() + 5000; L.countdownPaused = false;
        this.timer = setTimeout(() => { L.phase = 'playing'; L.countdownEndsAt = null; this.push(); this.em.emit('start', { mock: true }); }, 5000);
        break;
      }
      case 'pause_countdown': L.countdownPaused = a.paused; if (a.paused && this.timer) { clearTimeout(this.timer); L.phase = 'lobby'; L.countdownEndsAt = null; } break;
      case 'kick': case 'remove_bot': L.players = L.players.filter((p) => p.id !== a.id); break;
      case 'transfer': for (const p of L.players) p.host = p.id === a.id; L.hostId = a.id; break;
      case 'add_bot': this.addBot(a.team ?? L.players.length % 2, a.difficulty ?? 'normal'); break;
      case 'bot_difficulty': for (const p of L.players) if (p.bot && (a.id === 'all' || a.id === p.id)) p.botDifficulty = a.difficulty; break;
      case 'balance': { let i = 0; for (const p of L.players) if (p.team !== 9) p.team = i++ % 2; break; }
      case 'lock_teams': L.teamsLocked = a.locked; break;
      case 'move_team': { const p = L.players.find((x) => x.id === a.id); if (p) p.team = a.team; break; }
      case 'password': L.hasPassword = a.password !== null; break;
      case 'visibility': L.settings = { ...L.settings, isPublic: a.isPublic }; break;
      case 'settings': {
        const { rules, ...rest } = a.settings;
        L.settings = { ...L.settings, ...rest, rules: { ...L.settings.rules, ...(rules ?? {}) } };
        if (rest.modeId) {
          const teams = MODE_BY_ID[rest.modeId]?.teams ?? true;
          L.players.forEach((p, i) => { if (p.team !== 9) p.team = teams ? (p.team < 0 ? i % 2 : p.team) : -1; });
        }
        break;
      }
      case 'restart': case 'end_match': L.phase = 'lobby'; L.countdownEndsAt = null; this.em.emit('end', { result: null }); break;
      case 'close': this.em.emit('closed', { reason: 'host' }); this.conn = 'closed'; break;
    }
    this.push();
  }
  setReady(ready: boolean): void { const p = this.lobby.players.find((x) => x.id === 1); if (p) p.ready = ready; this.push(); }
  setTeam(team: number): void { const p = this.lobby.players.find((x) => x.id === 1); if (p) p.team = team; this.push(); }
  chat(text: string, channel: ChatChannel): void {
    const me = this.lobby.players.find((p) => p.id === 1);
    this.em.emit('chat', { from: 1, name: me?.name ?? '?', text, channel, at: Date.now() });
    const bot = this.lobby.players.find((p) => p.bot);
    if (bot) setTimeout(() => this.em.emit('chat', { from: bot.id, name: bot.name, text: '👍', channel, at: Date.now() }), 700);
  }
  vote(): void {}
  setLoadout(_l: ClassLoadout): void {}
  setCosmetics(c: PlayerCosmetics): void { const p = this.lobby.players.find((x) => x.id === 1); if (p) p.cosmetics = c; this.push(); }
  leave(): void { this.conn = 'closed'; if (this.timer) clearTimeout(this.timer); this.em.clear(); }
  ping(): number { return 24 + Math.round(Math.random() * 6); }
  connectionState(): ConnectionState { return this.conn; }
}

export const mockRoomService: RoomService = {
  async connect(code, join) { await new Promise((r) => setTimeout(r, 300)); return new MockRoomSession(code, join); },
};
