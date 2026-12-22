/**
 * GameLauncher real: crea la sala (Worker local o WebSocket), espera al `start`, abre `GameScreen` y
 * decide adónde volver al salir.
 *
 *  - Entrenamiento: sala offline (RoomCore en un Web Worker) → ajustes → inicio automático.
 *  - Campo de tiro: sesión local de un jugador (`client/src/range`) sobre la misma pantalla de juego.
 *  - Online: la pantalla de sala entrega su sesión con `enterMatch` en cada `start` (incluida la revancha).
 *
 * El motor 3D y la sala local se importan bajo demanda para no penalizar la carga inicial del menú.
 */
import { DEFAULT_COSMETICS } from '@zf/shared/content/cosmetics';
import type { JoinRequest } from '@zf/shared/protocol/lobby';
import type { GameLauncher, RangeOptions, RoomSession, TrainingOptions } from '../core/services';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { getGameEngine } from '../core/adapters';
import { isDev } from '../core/config';
import { activeClass, getProfile, levelInfo, weaponLevels } from '../core/state';
import { t } from '../localization';
import { NetRoomSession, isNetSession } from '../net/roomService';
import { ensureName, router } from '../ui/app';
import { toast } from '../ui/components/kit';
import type { ExitReason, GameMode, GameScreen } from './GameScreen';

const START_TIMEOUT_MS = 20_000;

/** `?devinput=1` (solo desarrollo): jugar sin pointer lock, para pruebas automatizadas. */
export function devInputEnabled(): boolean {
  try { return isDev && new URLSearchParams(location.search).get('devinput') === '1'; } catch { return false; }
}

/** Datos de unión a partir del perfil local. `unlockAll`: la partida no aplica los desbloqueos del perfil. */
export function buildJoinRequest(unlockAll = false): JoinRequest {
  const p = getProfile();
  return {
    name: p.name, level: levelInfo().level, prestige: p.prestige, cosmetics: p.cosmetics ?? DEFAULT_COSMETICS,
    loadout: activeClass(unlockAll), weaponLevels: weaponLevels(),
  };
}

function busy(text: string): () => void {
  const el = document.createElement('div');
  el.className = 'zf-launch-busy';
  el.setAttribute('role', 'status');
  el.style.cssText = 'position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;background:rgba(8,10,13,.78);color:#fff;font:600 16px var(--font,sans-serif);letter-spacing:.05em;text-transform:uppercase;';
  el.textContent = text;
  document.body.appendChild(el);
  return () => el.remove();
}

/** Sala offline lista y con la partida iniciada (`startMsg` recibido). */
export async function createOfflineMatch(o: TrainingOptions, join: JoinRequest): Promise<NetRoomSession> {
  const [{ createLocalTransport }, { LOCAL_ROOM_CODE }] = await Promise.all([import('../offline/localTransport'), import('../offline/localRoom')]);
  const transport = await createLocalTransport();
  const s = new NetRoomSession(LOCAL_ROOM_CODE, transport, join, { offline: true });
  await s.open();
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => done(new Error('start timeout')), START_TIMEOUT_MS);
    const offs = [
      s.onGame('start', () => done()),
      s.on('error', (e) => done(new Error(`${e.code}: ${e.message ?? ''}`))),
      s.on('closed', (e) => done(new Error(e.reason))),
    ];
    const done = (err?: Error): void => {
      clearTimeout(timer);
      for (const f of offs) f();
      if (err) { s.leave(); reject(err); } else resolve();
    };
    s.hostAction({ a: 'settings', settings: { mapId: o.mapId, modeId: o.modeId, rules: { ...o.rules, botCount: o.botCount, botDifficulty: o.botDifficulty }, mutators: o.mutators } });
    // La sala recortó la clase al entrar (reglas por defecto): se repite con las reglas ya puestas.
    s.setLoadout(join.loadout);
    s.hostAction({ a: 'start' });
  });
  return s;
}

/**
 * Solo desarrollo: `window.__zfProbe` lee el estado (partida, campo de tiro y recursos vivos del motor compartido)
 * para las comprobaciones en navegador con entrada real. No inyecta entrada ni cambia nada.
 */
function exposeProbe(game: () => GameScreen | null, range: () => unknown): void {
  const resources = (): Record<string, number> | null => {
    const eng = (getGameEngine() as unknown as { engine?: AbstractEngine } | null)?.engine;
    if (!eng) return null;
    let meshes = 0, materials = 0, textures = 0, geometries = 0;
    for (const s of eng.scenes) { meshes += s.meshes.length; materials += s.materials.length; textures += s.textures.length; geometries += s.geometries.length; }
    return { scenes: eng.scenes.length, meshes, materials, textures, geometries, glTextures: eng.getLoadedTexturesCache().length };
  };
  (window as unknown as { __zfProbe?: unknown }).__zfProbe = { resources, game, range };
}

class Launcher implements GameLauncher {
  readonly real = true;
  private training: TrainingOptions | null = null;
  private launching = false;
  private routeName = '';
  private current: GameScreen | null = null;
  private range: unknown = null;

  constructor() {
    if (isDev) exposeProbe(() => this.current, () => this.range);
    // Salir de la ruta con una partida abierta (botón atrás) equivale a abandonarla.
    router.onChange((r) => {
      const key = `${r.name}/${r.params.code ?? ''}`;
      const g = this.current;
      if (g && this.routeName && key !== this.routeName) g.exit('leave');
      this.routeName = key;
    });
  }

  async startTraining(o: TrainingOptions): Promise<void> {
    if (this.launching || this.current) return;
    if (!(await ensureName())) return;
    this.launching = true;
    this.training = o;
    const off = busy(t('game.loading'));
    try {
      const s = await createOfflineMatch(o, buildJoinRequest(o.rules.unlockAll));
      await this.open(s, 'offline');
    } catch (e) {
      console.error('[game] entrenamiento', e);
      toast(t('game.loadFailed'), 'error');
    } finally {
      this.launching = false;
      off();
    }
  }

  /** Campo de tiro: sesión local de un jugador; funciona sin red y sin haber elegido nombre. */
  async startRange(o: RangeOptions): Promise<void> {
    if (this.launching || this.current) return;
    this.launching = true;
    const off = busy(t('range.loading'));
    try {
      const { RangeController, createRangeSession } = await import('../range/session');
      const join = buildJoinRequest(true); // en el campo de tiro no hay nada bloqueado
      const { session, transport, setup } = await createRangeSession(o, { ...join, name: join.name || t('range.shooter') });
      const screen = await this.open(session, 'range');
      if (screen.state === 'playing') {
        this.range = new RangeController(screen, transport, setup, o.compare ?? null);
        screen.addCleanup(() => { this.range = null; });
      }
    } catch (e) {
      console.error('[game] campo de tiro', e);
      toast(t('range.loadFailed'), 'error');
    } finally {
      this.launching = false;
      off();
    }
  }

  async enterMatch(session: RoomSession): Promise<void> {
    if (!isNetSession(session)) return;
    const m = session.startMsg;
    const cur = this.current;
    if (cur) {
      // Reconexión a la misma partida: la pantalla activa la retoma sola.
      if (cur.session === session && m && cur.start.matchNumber === m.matchNumber && cur.start.startedAt === m.startedAt) return;
      cur.exit('restart');
    }
    const off = busy(t('game.loading'));
    try { await this.open(session, 'online'); } catch (e) {
      console.error('[game] partida', e);
      toast(t('game.loadFailed'), 'error');
    } finally { off(); }
  }

  leaveGame(): void { this.current?.exit('leave'); }

  private async open(session: NetRoomSession, mode: GameMode): Promise<GameScreen> {
    const { GameScreen: Screen } = await import('./GameScreen');
    const screen = new Screen(session, { mode, devInput: devInputEnabled(), onExit: (reason) => this.onExit(reason, session, mode) });
    this.current = screen;
    try {
      await screen.begin();
    } catch (e) {
      screen.exit('error');
      throw e;
    }
    return screen;
  }

  private onExit(reason: ExitReason, session: NetRoomSession, mode: GameMode): void {
    this.current = null;
    if (mode !== 'online') {
      session.leave();
      if (mode === 'range') document.dispatchEvent(new Event('zf:range-exit')); // la pantalla del menú repinta los récords
      const again = this.training;
      if (mode === 'offline' && reason === 'rematch' && again) setTimeout(() => void this.startTraining(again), 0);
      return;
    }
    // Online: 'ended' vuelve al lobby (la pantalla de sala sigue montada debajo).
    if (reason === 'leave' || reason === 'error') {
      session.leave();
      router.navigate('/play');
    }
  }
}

export function createGameLauncher(): GameLauncher { return new Launcher(); }
