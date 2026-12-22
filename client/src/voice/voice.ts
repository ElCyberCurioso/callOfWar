/**
 * Chat de voz entre jugadores (WebRTC en malla; el servidor solo reenvía la señalización).
 *
 * - Apagado siempre al abrir el juego. El micrófono se pide solo al llamar a `enable()` desde un botón.
 * - Pulsar para hablar: la pista está desactivada mientras no se mantiene la tecla.
 * - A los bloqueados no se les contesta (ni oyen, ni se les oye, ni ven la IP). A los silenciados no se les oye.
 * - Nada del juego depende de esto: cualquier fallo deja la voz apagada y la partida sigue.
 */
import type { LobbyPlayer } from '@zf/shared/protocol/lobby';
import { config } from '../core/config';
import { Emitter } from '../core/emitter';
import type { RoomSession } from '../core/services';
import { getSettings, getSocial, isBlocked, isMuted, stateEvents } from '../core/state';
import { onActiveSession, onlineSession } from '../net/active';
import { decodeSignal, encodeSignal, sameChannel, type Signal } from './channel';

export type VoiceStatus = 'off' | 'starting' | 'on';
export type VoiceError = 'unsupported' | 'denied' | 'no_mic';
export interface VoicePeer { id: number; name: string; connected: boolean; speaking: boolean }

const GATHER_TIMEOUT_MS = 1500;
/** Nivel de audio recibido a partir del cual se marca «hablando». */
const SPEAKING_LEVEL = 0.02;
/** Las pausas entre palabras no apagan el indicador. */
const SPEAKING_HOLD_MS = 900;

interface Peer {
  id: number;
  pc: RTCPeerConnection;
  sender: RTCRtpSender | null;
  audio: HTMLAudioElement;
  speaking: boolean;
  heardAt: number;
  /** Energía y duración acumuladas del sonido recibido en la medida anterior. */
  heard: [number, number];
}

export class VoiceChat {
  status: VoiceStatus = 'off';
  talking = false;
  /** Cambia el estado, la lista de interlocutores o quién habla. */
  readonly events = new Emitter<{ change: void }>();
  private mic: MediaStreamTrack | null = null;
  private session: RoomSession | null = null;
  private readonly peers = new Map<number, Peer>();
  private offs: Array<() => void> = [];
  private sessionOffs: Array<() => void> = [];
  private poll: ReturnType<typeof setInterval> | null = null;

  get supported(): boolean { return typeof RTCPeerConnection !== 'undefined' && !!globalThis.navigator?.mediaDevices?.getUserMedia; }

  /** Pide el micrófono y se anuncia en la sala. Llamar solo desde una acción explícita del usuario. */
  async enable(): Promise<VoiceError | null> {
    if (this.status !== 'off') return null;
    if (!this.supported) return 'unsupported';
    this.setStatus('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      this.mic = stream.getAudioTracks()[0] ?? null;
    } catch (e) {
      this.setStatus('off');
      return (e as { name?: string }).name === 'NotFoundError' ? 'no_mic' : 'denied';
    }
    if (!this.mic) { this.setStatus('off'); return 'no_mic'; }
    // Mientras el navegador preguntaba, el jugador pudo apagarla.
    if ((this.status as VoiceStatus) === 'off') { this.mic.stop(); this.mic = null; return null; }
    this.mic.enabled = false;
    this.status = 'on';
    const down = (e: KeyboardEvent): void => { if (!e.repeat && this.isTalkKey(e)) this.setTalking(true); };
    const up = (e: KeyboardEvent): void => { if (e.code === getSocial().keys.talk) this.setTalking(false); };
    const blur = (): void => this.setTalking(false);
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', blur);
    this.offs = [
      () => window.removeEventListener('keydown', down, true),
      () => window.removeEventListener('keyup', up, true),
      () => window.removeEventListener('blur', blur),
      onActiveSession(() => this.attach(onlineSession())),
      stateEvents.on('blocks', () => { this.refresh(); this.announce(); }),
      stateEvents.on('social', () => this.refresh()),
    ];
    this.poll = setInterval(() => void this.updateSpeaking(), 250);
    this.attach(onlineSession());
    this.events.emit('change', undefined);
    return null;
  }

  /** Apaga la voz del todo: suelta el micrófono y cierra las conexiones. */
  disable(): void {
    this.attach(null);
    for (const off of this.offs) off();
    this.offs = [];
    if (this.poll) clearInterval(this.poll);
    this.poll = null;
    this.mic?.stop();
    this.mic = null;
    this.talking = false;
    this.setStatus('off');
  }

  list(): VoicePeer[] {
    return [...this.peers.values()].map((p) => ({ id: p.id, name: this.player(p.id)?.name ?? '?', connected: p.pc.connectionState === 'connected', speaking: p.speaking }));
  }

  setTalking(on: boolean): void {
    if (this.status !== 'on' || this.talking === on) return;
    this.talking = on;
    if (this.mic) this.mic.enabled = on;
    this.events.emit('change', undefined);
  }

  // ------------------------------------------------------------------ sala
  private attach(s: RoomSession | null): void {
    if (this.session === s) return;
    for (const id of [...this.peers.keys()]) { this.signal(id, { k: 'bye' }); this.drop(id); }
    for (const off of this.sessionOffs) off();
    this.sessionOffs = [];
    this.session = s;
    if (s?.sendRtc) {
      this.sessionOffs = [
        s.on('rtc', (m) => void this.onSignal(m.from, m.data).catch(() => this.drop(m.from))),
        s.on('lobby', () => this.refresh()),
      ];
      this.announce();
    }
    this.events.emit('change', undefined);
  }

  /** Avisa a quienes aún no están conectados conmigo (al entrar, o al quitar un bloqueo). */
  private announce(): void {
    for (const p of this.session?.lobby.players ?? []) if (this.reachable(p) && !this.peers.has(p.id)) this.signal(p.id, { k: 'hi', reply: false });
  }

  private player(id: number): LobbyPlayer | undefined { return this.session?.lobby.players.find((p) => p.id === id); }

  private reachable(p: LobbyPlayer | undefined): p is LobbyPlayer {
    return !!p && !p.bot && p.connected && p.id !== this.session?.you && !isBlocked(p.name, p.profileId);
  }

  private signal(to: number, s: Signal): void {
    const data = encodeSignal(s);
    if (data) this.session?.sendRtc?.(to, data);
  }

  private async onSignal(from: number, data: string): Promise<void> {
    const s = decodeSignal(data);
    if (!s || !this.session) return;
    if (s.k === 'bye') { this.drop(from); return; }
    if (!this.reachable(this.player(from))) return;
    if (s.k === 'hi') {
      if (!s.reply) this.signal(from, { k: 'hi', reply: true });
      // Ofrece siempre el de id menor: nunca se cruzan dos ofertas.
      if (this.session.you < from) await this.offer(from);
      return;
    }
    if (s.k === 'offer') {
      if (this.session.you < from) return;
      const p = this.open(from);
      await p.pc.setRemoteDescription({ type: 'offer', sdp: s.sdp });
      p.sender = p.pc.getSenders()[0] ?? null;
      const tr = p.pc.getTransceivers()[0];
      if (tr) { tr.direction = 'sendrecv'; p.sender = tr.sender; }
      await p.pc.setLocalDescription(await p.pc.createAnswer());
      await this.route(p);
      await this.sendLocal(p, 'answer');
      return;
    }
    const p = this.peers.get(from);
    if (p && p.pc.signalingState === 'have-local-offer') await p.pc.setRemoteDescription({ type: 'answer', sdp: s.sdp });
  }

  private async offer(id: number): Promise<void> {
    const p = this.open(id);
    p.sender = p.pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
    await p.pc.setLocalDescription(await p.pc.createOffer());
    await this.route(p);
    await this.sendLocal(p, 'offer');
  }

  /** Espera a los candidatos ICE y manda la descripción completa en un solo mensaje. */
  private async sendLocal(p: Peer, k: 'offer' | 'answer'): Promise<void> {
    if (p.pc.iceGatheringState !== 'complete') {
      await new Promise<void>((resolve) => {
        const done = (): void => { if (p.pc.iceGatheringState === 'complete') resolve(); };
        p.pc.addEventListener('icegatheringstatechange', done);
        setTimeout(resolve, GATHER_TIMEOUT_MS);
      });
    }
    const sdp = p.pc.localDescription?.sdp;
    if (sdp && this.peers.get(p.id) === p) this.signal(p.id, { k, sdp });
  }

  private open(id: number): Peer {
    this.drop(id);
    const pc = new RTCPeerConnection({ iceServers: config.iceServers });
    const audio = new Audio();
    audio.autoplay = true;
    const p: Peer = { id, pc, sender: null, audio, speaking: false, heardAt: -Infinity, heard: [0, 0] };
    pc.ontrack = (e) => { audio.srcObject = e.streams[0] ?? new MediaStream([e.track]); void audio.play().catch(() => undefined); };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') this.drop(id);
      else this.events.emit('change', undefined);
    };
    this.peers.set(id, p);
    return p;
  }

  private drop(id: number): void {
    const p = this.peers.get(id);
    if (!p) return;
    this.peers.delete(id);
    p.pc.close();
    p.audio.srcObject = null;
    this.events.emit('change', undefined);
  }

  /** Reaplica quién oye a quién: cambia con el equipo, la fase, los bloqueos y los volúmenes. */
  private refresh(): void {
    for (const p of [...this.peers.values()]) {
      if (!this.reachable(this.player(p.id))) { this.signal(p.id, { k: 'bye' }); this.drop(p.id); } else void this.route(p);
    }
    this.events.emit('change', undefined);
  }

  private async route(p: Peer): Promise<void> {
    const me = this.player(this.session?.you ?? -1);
    const other = this.player(p.id);
    const same = !!me && !!other && sameChannel(this.session!.lobby.phase, me, other);
    const s = getSocial();
    p.audio.muted = !same || isMuted(other!.name, other!.profileId);
    p.audio.volume = Math.min(1, s.voiceVolume * (s.playerVolume[other?.name ?? ''] ?? 1));
    // Al otro equipo ni siquiera se le envía el sonido.
    const track = same ? this.mic : null;
    if (p.sender && p.sender.track !== track) await p.sender.replaceTrack(track).catch(() => undefined);
  }

  /** Nivel medio entre dos medidas: el de un instante suelto se salta los sonidos cortos. */
  private async updateSpeaking(): Promise<void> {
    let changed = false;
    for (const p of [...this.peers.values()]) {
      const stats = await p.pc.getReceivers()[0]?.getStats().catch(() => undefined);
      if (this.peers.get(p.id) !== p) continue;
      let level = 0;
      stats?.forEach((s: { type: string; totalAudioEnergy?: number; totalSamplesDuration?: number }) => {
        if (s.type !== 'inbound-rtp') return;
        const e = s.totalAudioEnergy ?? 0, d = s.totalSamplesDuration ?? 0;
        if (d > p.heard[1]) level = Math.sqrt(Math.max(0, e - p.heard[0]) / (d - p.heard[1]));
        p.heard = [e, d];
      });
      const now = performance.now();
      if (level > SPEAKING_LEVEL) p.heardAt = now;
      const on = now - p.heardAt < SPEAKING_HOLD_MS && !p.audio.muted;
      if (on !== p.speaking) { p.speaking = on; changed = true; }
    }
    if (changed) this.events.emit('change', undefined);
  }

  private isTalkKey(e: KeyboardEvent): boolean {
    const el = e.target as HTMLElement | null;
    if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return false;
    // Si esa tecla se usa en el juego, manda el juego.
    return e.code === getSocial().keys.talk && !Object.values(getSettings().controls.bindings).includes(e.code);
  }

  private setStatus(s: VoiceStatus): void {
    this.status = s;
    this.events.emit('change', undefined);
  }
}

export const voice = new VoiceChat();
