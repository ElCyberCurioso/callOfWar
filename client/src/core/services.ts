/**
 * Registro de servicios. La capa de integración (client/src/net, game, player, range) registra aquí
 * las implementaciones reales: registerRoomService / registerGameLauncher / registerAudioService /
 * registerSceneService. Mientras tanto hay valores por defecto (mock, overlay "en desarrollo", no-op).
 */
import type { HostAction, JoinRequest, LobbyState, ErrorCode, StartableVote } from '@zf/shared/protocol/lobby';
import type { RosterEntry } from '@zf/shared/protocol/messages';
import type { ClassLoadout, PlayerCosmetics, RulesConfig, BotDifficulty, ModeId, WeaponLoadout } from '@zf/shared/types/content';
import type { MatchResult } from '@zf/shared/types/game';
import type { GraphicsSettings } from '../engine/graphicsSettings';

// ------------------------------------------------------------------ Salas
export type ConnectionState = 'connecting' | 'open' | 'reconnecting' | 'closed';
export type ChatChannel = 'lobby' | 'team' | 'system';
export interface ChatMessage { from: number; name: string; text: string; channel: ChatChannel; at: number }

export interface RoomSessionEvents {
  lobby: LobbyState;
  chat: ChatMessage;
  error: { code: ErrorCode; message?: string };
  kicked: { reason?: string };
  closed: { reason?: string };
  /** La partida empieza: el integrador debe llamar a GameLauncher.enterMatch(session). */
  start: unknown;
  /** Fin de partida con el resultado (para la pantalla final). */
  end: { result: MatchResult | null };
  connection: ConnectionState;
  /** Señalización WebRTC de otro jugador (chat de voz). */
  rtc: { from: number; data: string };
}

export interface RoomSession {
  /** Mi id de jugador en la sala. */
  readonly you: number;
  readonly isAdmin: boolean;
  readonly lobby: LobbyState;
  on<K extends keyof RoomSessionEvents>(event: K, cb: (v: RoomSessionEvents[K]) => void): () => void;
  hostAction(a: HostAction): void;
  setReady(ready: boolean): void;
  setTeam(team: number): void;
  chat(text: string, channel: ChatChannel): void;
  vote(choice: number): void;
  /** Propone una votación (ausente en el mock). `option`: mapa o modo. */
  startVote?(kind: StartableVote, option?: string): void;
  sendRtc?(to: number, data: string): void;
  /** Sala local (Worker): sin nadie más. */
  readonly offline?: boolean;
  /** Plantilla de la partida en curso (cosméticos de cada jugador). */
  readonly roster?: ReadonlyMap<number, RosterEntry>;
  setLoadout(l: ClassLoadout): void;
  setCosmetics(c: PlayerCosmetics): void;
  leave(): void;
  /** Último ping medido (ms). */
  ping(): number;
  connectionState(): ConnectionState;
}

export interface RoomService {
  connect(code: string, join: JoinRequest): Promise<RoomSession>;
}

// ------------------------------------------------------------------ Lanzador de juego
export interface TrainingOptions {
  mapId: string; modeId: ModeId; rules: RulesConfig; botCount: number; botDifficulty: BotDifficulty; mutators: string[];
}
export interface RangeOptions { weaponId?: string; attachments?: string[]; camo?: string; /** Configuración B del comparador. */ compare?: WeaponLoadout }

export interface GameLauncher {
  startTraining(opts: TrainingOptions): Promise<void> | void;
  startRange(opts: RangeOptions): Promise<void> | void;
  enterMatch(session: RoomSession): Promise<void> | void;
  leaveGame(): Promise<void> | void;
  /** true si es la implementación real (no el placeholder). */
  readonly real?: boolean;
}

// ------------------------------------------------------------------ Audio
export type AudioBus = 'master' | 'sfx' | 'music' | 'ambient' | 'ui' | 'voice';
export interface AudioService {
  unlock(): void;
  play(key: string): void;
  playMusic(name: 'menu' | 'none'): void;
  setVolumes(v: Partial<Record<AudioBus, number>>): void;
  onSoundEvent(cb: (e: { key: string; pos?: unknown; category?: string; loudness: number }) => void): () => void;
}

// ------------------------------------------------------------------ Escena 3D
export type SceneMode = 'background' | 'operator' | 'weapon';
export interface SceneStats { fps: number; frameMs: number; drawCalls: number; activeMeshes: number; jsHeapMB?: number }
export interface SceneService {
  /** true si hay 3D real; false = fondo CSS. */
  readonly available: boolean;
  init(canvas: HTMLCanvasElement, gfx: GraphicsSettings): Promise<boolean>;
  setGraphics(gfx: GraphicsSettings): void;
  setMode(mode: SceneMode): void;
  setOperator(c: PlayerCosmetics): void;
  setWeapon(w: WeaponLoadout): void;
  highlightAttachmentSlot(slot: string | null): void;
  /** Rotación/zoom con ratón sobre `el`. Devuelve desuscripción. */
  attachInput(el: HTMLElement): () => void;
  /** Pausa el render (al entrar en partida). */
  setActive(active: boolean): void;
  stats(): SceneStats | null;
}

// ------------------------------------------------------------------ Registro
const NOOP_AUDIO: AudioService = {
  unlock() {}, play() {}, playMusic() {}, setVolumes() {}, onSoundEvent: () => () => {},
};
const NOOP_SCENE: SceneService = {
  available: false, init: async () => false, setGraphics() {}, setMode() {}, setOperator() {}, setWeapon() {},
  highlightAttachmentSlot() {}, attachInput: () => () => {}, setActive() {}, stats: () => null,
};

interface Registry {
  room: RoomService | null;
  launcher: GameLauncher | null;
  audio: AudioService;
  scene: SceneService;
}
const reg: Registry = { room: null, launcher: null, audio: NOOP_AUDIO, scene: NOOP_SCENE };
const regListeners = new Set<() => void>();

export const services = {
  get room(): RoomService | null { return reg.room; },
  get launcher(): GameLauncher | null { return reg.launcher; },
  get audio(): AudioService { return reg.audio; },
  get scene(): SceneService { return reg.scene; },
  onChange(cb: () => void): () => void { regListeners.add(cb); return () => regListeners.delete(cb); },
};

export function registerRoomService(impl: RoomService): void { reg.room = impl; for (const l of regListeners) l(); }
export function registerGameLauncher(impl: GameLauncher): void { reg.launcher = impl; for (const l of regListeners) l(); }
export function registerAudioService(impl: AudioService): void { reg.audio = impl; for (const l of regListeners) l(); }
export function registerSceneService(impl: SceneService): void { reg.scene = impl; for (const l of regListeners) l(); }
/** ¿Hay lanzador de juego real registrado? */
export function hasRealLauncher(): boolean { return reg.launcher?.real === true; }
