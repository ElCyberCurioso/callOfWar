/**
 * Motor de audio (Web Audio). Toda la síntesis vive en ./synth (pura); aquí sólo hay nodos, buses,
 * espacialización, límite de voces y eventos de accesibilidad. Cada sonido usa su grabación si la hay (`SampleBank`) y, si no, la síntesis.
 */
import type { WeaponSoundSpec } from '@zf/shared/types/content';
import type { Vec3 } from '@zf/shared/types/math';
import type { SurfaceType } from '@zf/shared/types/map';
import { getRegistry, type SynthDef } from './synth/registry';
import { SHOT_LAYERS, layerGain } from './synth/gunshot';
import { SPACES, type Space } from './synth/impulse';
import { jobId, renderJob, type Rendered, type ShotPart, type SynthJob } from './synth/render';
import { SynthClient } from './synthClient';
import type { Gait } from './synth/gear';
import type { Acoustics } from './acoustics';
import { SampleBank } from './sampleBank';
import { SHOT_CUT_SEC, SHOT_PUNCH_UNDER, type ShotTake, sampleGain, sampleOfKey, samplePitch, shotSample, shotSampleGain, splitShot } from './samples';
import { AMBIENT_EVENTS, type AmbientId, type SoundCategory, type SoundKey, casingKey, resolveAmbient, slideFamilyOf, stepKey } from './soundKeys';
import {
  SPATIAL_PROFILES,
  distanceBetween,
  forwardFromYawPitch,
  isAudible,
  loudnessAt,
  lowpassCutoff,
  nearBlend,
  occlusionGain,
  reverbSend,
  toAudioSpace,
} from './spatial';
import { VoicePool } from './voicePool';

export type BusName = 'master' | 'sfx' | 'music' | 'ambient' | 'ui' | 'voice';
export type Volumes = Record<BusName, number>;

export interface SoundHandle {
  stop(): void;
  setPosition(pos: Vec3): void;
}

export interface Play2DOptions {
  volume?: number;
  pitch?: number;
  loop?: boolean;
  /** Bus de destino (por defecto según el sonido: ui/sfx/music/ambient). */
  bus?: Exclude<BusName, 'master'>;
  /** -1..1 */
  pan?: number;
  /** Retardo de inicio (s). */
  delay?: number;
  /** Paso bajo (Hz) para apagar el sonido. */
  muffle?: number;
}

export interface Play3DOptions {
  volume?: number;
  pitch?: number;
  category?: SoundCategory;
  /** 0..1; si se omite se consulta el proveedor de oclusión. */
  occlusion?: number;
  loop?: boolean;
  /** Retardo de inicio (s). */
  delay?: number;
}

export interface ShotOptions {
  /** Disparo del propio jugador (sin espacialización). */
  self?: boolean;
  suppressed?: boolean;
  /** Distancia en m (si se omite se calcula con el oyente). */
  distance?: number;
  /** Quién dispara: su cola anterior se apaga al volver a disparar. */
  shooter?: number | string;
  /** Cerrojo manual: se oye el ciclo completo tras el disparo. */
  bolt?: boolean;
  /** 0 al aire libre .. 1 bajo techo, donde está el que dispara (por defecto, donde está el oyente). */
  indoor?: number;
}

export interface FootstepOptions {
  self?: boolean;
  sprint?: boolean;
  /** Ritmo: decide el roce del equipo y cuánto se apaga el paso (por defecto según `sprint`). */
  gait?: Gait;
  /** Multiplicador (perk "Discreto" < 1). */
  volumeMult?: number;
}

export interface SoundEvent {
  key: string;
  pos: Vec3;
  category: SoundCategory;
  /** 0..1 */
  loudness: number;
}

export type OcclusionProvider = (from: Vec3, to: Vec3) => number;

const NOOP_HANDLE: SoundHandle & { fadeTail(): void } = { stop: () => undefined, setPosition: () => undefined, fadeTail: () => undefined };
/** Variantes por capa: las colas se parecen más entre sí y ocupan más. */
const NEAR_VARIANTS = 4;
const TAIL_VARIANTS = 3;
/** Más allá, el mecanismo del arma ajena y el roce del equipo no se oyen. */
const DETAIL_METERS = 14;
const SPEED_OF_SOUND = 343;
const MAX_SHOT_DELAY = 0.35;
/** Paso con sigilo: sin el chasquido de la suela; el propio, además, más bajo (el ajeno conserva el nivel que da ventaja al que escucha). */
const STEALTH_VOLUME = 0.5;
const STEALTH_MUFFLE = 1500;
const SPACE_LEVEL: Record<Space, number> = { room: 0.5, hall: 0.6, open: 0.4 };
const shotVariants = (p: ShotPart): number => (p === 'd' || isTail(p) ? TAIL_VARIANTS : NEAR_VARIANTS);
const isTail = (l: ShotPart): boolean => l === 'tail_in' || l === 'tail_out';
/** Valor al azar en ±1. */
const spread = (): number => Math.random() * 2 - 1;
const MAX_WEAPONS_CACHED = 24;
const HRTF_CATEGORIES: ReadonlySet<SoundCategory> = new Set(['gunshot', 'footstep', 'impact', 'voice']);

interface Slot {
  src: AudioBufferSourceNode;
  gain: GainNode;
  key: string;
}

/** Un buffer dentro de una voz: una voz puede sonar en varias capas a la vez. */
interface Part {
  buf: AudioBuffer;
  gain: number;
  rate: number;
  delay?: number;
  tail?: boolean;
}

interface VoiceHandle extends SoundHandle {
  /** Apaga solo la cola (el arma ha vuelto a disparar). */
  fadeTail(): void;
}

interface WeaponEntry {
  sig: string;
  keys: Set<string>;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private buses = {} as Record<BusName, GainNode>;
  private compressor: DynamicsCompressorNode | null = null;
  private volumes: Volumes = { master: 0.9, sfx: 1, music: 0.6, ambient: 0.7, ui: 0.8, voice: 1 };
  private readonly registry = getRegistry();
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly weapons = new Map<string, WeaponEntry>();
  private readonly synth = new SynthClient();
  private readonly bank = new SampleBank();
  /** Disparos grabados, partidos en golpe y cola. */
  private readonly splits = new WeakMap<AudioBuffer, { body: AudioBuffer; tail: AudioBuffer | null }>();
  /** Encargos en marcha, para no pedir dos veces lo mismo. */
  private readonly pending = new Map<string, Promise<void>>();
  private readonly pool = new VoicePool<{ stop: () => void }>(32);
  private readonly listeners = new Set<(e: SoundEvent) => void>();
  private readonly lastVariant = new Map<string, number>();
  private listenerPos: Vec3 = { x: 0, y: 0, z: 0 };
  private listenerYaw = 0;
  private listenerPitch = 0;
  private occlusionProvider: OcclusionProvider | null = null;
  private ambientSlot: Slot | null = null;
  private ambientId: string | null = null;
  private humSlot: Slot | null = null;
  private thunderTimer: ReturnType<typeof setTimeout> | null = null;
  private detailTimer: ReturnType<typeof setTimeout> | null = null;
  /** Ambiente exterior: dentro de un edificio se oye bajo y apagado. */
  private outdoor: { input: AudioNode; lp: BiquadFilterNode; gain: GainNode } | null = null;
  private humGain: GainNode | null = null;
  private reverbIn: GainNode | null = null;
  private readonly spaces = new Map<Space, GainNode>();
  private env: Acoustics | null = null;
  private readonly lastShot = new Map<string, VoiceHandle>();
  private musicSlot: Slot | null = null;
  private musicId: string | null = null;
  private visibilityHandler: (() => void) | null = null;
  private gestureHandler: (() => void) | null = null;
  private disposed = false;
  /** Semilla global de la síntesis (cambiarla produce otra "paleta" de variantes). */
  seed = 0;

  // ------------------------------------------------------------ ciclo de vida

  get isReady(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  get context(): AudioContext | null {
    return this.ctx;
  }

  /** Crea el AudioContext y el grafo de buses. Seguro de llamar varias veces. Devuelve false si no hay Web Audio. */
  init(autoSuspendOnHidden = true): boolean {
    if (this.ctx) return true;
    if (typeof AudioContext === 'undefined') return false;
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    this.disposed = false;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    comp.connect(ctx.destination);
    this.compressor = comp;
    const master = ctx.createGain();
    master.connect(comp);
    this.buses.master = master;
    for (const name of ['sfx', 'music', 'ambient', 'ui', 'voice'] as const) {
      const g = ctx.createGain();
      g.connect(master);
      this.buses[name] = g;
    }
    // El retumbo del viento apenas se oye, pero gastaba el margen del compresor: fuera.
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 95;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 18000;
    const out = ctx.createGain();
    hp.connect(lp).connect(out).connect(this.buses.ambient);
    this.outdoor = { input: hp, lp, gain: out };
    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0;
    this.humGain.connect(this.buses.ambient);
    this.applyVolumes();
    this.applyListener(true);
    if (autoSuspendOnHidden && typeof document !== 'undefined') {
      this.visibilityHandler = () => {
        if (document.hidden) void this.suspend();
        else void this.resume();
      };
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }
    return true;
  }

  /** Llamar desde un gesto de usuario (click/tecla). Crea el contexto si hace falta y lo reanuda. */
  async unlock(): Promise<boolean> {
    if (!this.init()) return false;
    const ctx = this.ctx;
    if (!ctx) return false;
    try {
      if (ctx.state !== 'running') await ctx.resume();
    } catch {
      return false;
    }
    return ctx.state === 'running';
  }

  /** Instala listeners de un solo uso (pointerdown/keydown/touchend) que llaman a unlock(). */
  unlockOnFirstGesture(target: EventTarget = window): void {
    if (this.gestureHandler) return;
    const events = ['pointerdown', 'keydown', 'touchend'];
    const handler = (): void => {
      void this.unlock().then((ok) => {
        if (ok && this.gestureHandler) {
          for (const e of events) target.removeEventListener(e, this.gestureHandler);
          this.gestureHandler = null;
        }
      });
    };
    this.gestureHandler = handler;
    for (const e of events) target.addEventListener(e, handler, { passive: true });
  }

  async suspend(): Promise<void> {
    if (this.ctx && this.ctx.state === 'running') await this.ctx.suspend().catch(() => undefined);
  }

  async resume(): Promise<void> {
    if (this.ctx && this.ctx.state === 'suspended') await this.ctx.resume().catch(() => undefined);
  }

  dispose(): void {
    this.disposed = true;
    if (this.thunderTimer) clearTimeout(this.thunderTimer);
    this.thunderTimer = null;
    if (this.detailTimer) clearTimeout(this.detailTimer);
    this.detailTimer = null;
    if (this.visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
    }
    this.visibilityHandler = null;
    this.synth.dispose();
    this.pending.clear();
    for (const v of [...this.pool.values()]) v.handle.stop();
    this.pool.clear();
    this.listeners.clear();
    this.buffers.clear();
    this.weapons.clear();
    this.lastShot.clear();
    this.spaces.clear();
    this.reverbIn = null;
    this.outdoor = null;
    this.humGain = null;
    this.env = null;
    this.ambientSlot = null;
    this.humSlot = null;
    this.musicSlot = null;
    this.ambientId = null;
    this.musicId = null;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) void ctx.close().catch(() => undefined);
  }

  // ------------------------------------------------------------ volúmenes

  setVolumes(v: Partial<Volumes>): void {
    for (const k of Object.keys(v) as BusName[]) {
      const x = v[k];
      if (typeof x === 'number' && Number.isFinite(x)) this.volumes[k] = Math.max(0, Math.min(1, x));
    }
    this.applyVolumes();
  }

  getVolumes(): Volumes {
    return { ...this.volumes };
  }

  private applyVolumes(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    for (const name of Object.keys(this.volumes) as BusName[]) {
      const g = this.buses[name];
      g.gain.setTargetAtTime(this.volumes[name], ctx.currentTime, 0.02);
    }
  }

  // ------------------------------------------------------------ oyente / oclusión

  setListener(pos: Vec3, yaw: number, pitch = 0): void {
    this.listenerPos = pos;
    this.listenerYaw = yaw;
    this.listenerPitch = pitch;
    this.applyListener(false);
  }

  setOcclusionProvider(fn: OcclusionProvider | null): void {
    this.occlusionProvider = fn;
  }

  /** Dónde está el oyente: reparte la reverberación y el ambiente. `null` = sin reverberación (menús). */
  setAcoustics(env: Acoustics | null): void {
    this.env = env;
    const ctx = this.ctx;
    if (!ctx) return;
    if (env && !this.reverbIn) this.buildReverb(ctx);
    const indoor = env?.indoor ?? 0;
    const size = env?.size ?? 0;
    const glide = (p: AudioParam, v: number): void => { p.setTargetAtTime(v, ctx.currentTime, 0.25); };
    const weight: Record<Space, number> = { room: indoor * (1 - size), hall: indoor * size, open: 1 - indoor };
    for (const [space, node] of this.spaces) glide(node.gain, env ? weight[space] * SPACE_LEVEL[space] : 0);
    if (this.outdoor) {
      glide(this.outdoor.lp.frequency, 18000 * Math.pow(700 / 18000, indoor));
      glide(this.outdoor.gain.gain, 1 - 0.55 * indoor);
    }
    if (this.humGain) glide(this.humGain.gain, indoor);
  }

  /** Tres convoluciones fijas (sala, nave, campo abierto); el entorno solo cambia cuánto entra en cada una. */
  private buildReverb(ctx: AudioContext): void {
    const input = ctx.createGain();
    for (const space of SPACES) {
      const w = ctx.createGain();
      w.gain.value = 0;
      const conv = ctx.createConvolver();
      const job: SynthJob = { kind: 'impulse', space, rate: ctx.sampleRate, seed: this.seed };
      void this.renderAhead(job).then(() => { if (this.ctx === ctx) conv.buffer = this.buffers.get(jobId(job)) ?? null; });
      input.connect(w).connect(conv).connect(this.buses.sfx);
      this.spaces.set(space, w);
    }
    this.reverbIn = input;
  }

  private applyListener(force: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const l = ctx.listener;
    const p = toAudioSpace(this.listenerPos);
    const f = toAudioSpace(forwardFromYawPitch(this.listenerYaw, this.listenerPitch));
    void force;
    if (l.positionX !== undefined) {
      l.positionX.value = p.x;
      l.positionY.value = p.y;
      l.positionZ.value = p.z;
      l.forwardX.value = f.x;
      l.forwardY.value = f.y;
      l.forwardZ.value = f.z;
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(f.x, f.y, f.z, 0, 1, 0);
    }
  }

  // ------------------------------------------------------------ buffers

  has(key: SoundKey): boolean {
    return this.registry.has(key);
  }

  private store(id: string, out: Rendered): AudioBuffer {
    const buf = new AudioBuffer({ length: out.chs[0]?.length ?? 1, sampleRate: out.rate, numberOfChannels: Math.max(1, out.chs.length) });
    out.chs.forEach((c, i) => buf.copyToChannel(c, i));
    this.buffers.set(id, buf);
    return buf;
  }

  /** Lo que hace falta ya: de la caché o, si aún no está, generado en el momento. */
  private renderNow(job: SynthJob): AudioBuffer | null {
    const id = jobId(job);
    const hit = this.buffers.get(id);
    if (hit) return hit;
    const out = renderJob(job);
    return out && this.store(id, out);
  }

  /** Lo que hará falta: se genera en otro hilo. */
  private renderAhead(job: SynthJob): Promise<void> {
    const id = jobId(job);
    if (this.buffers.has(id)) return Promise.resolve();
    const busy = this.pending.get(id);
    if (busy) return busy;
    const p = this.synth.render(job).then((out) => {
      this.pending.delete(id);
      if (out && !this.disposed && !this.buffers.has(id)) this.store(id, out);
    });
    this.pending.set(id, p);
    return p;
  }

  /** Una toma grabada, distinta de la última. Si aún no está cargada se pide para la próxima vez y devuelve null. */
  private take(name: string): AudioBuffer | null {
    const takes = this.bank.get(name);
    if (takes.length === 0) {
      void this.bank.load(name);
      return null;
    }
    return takes[this.pickVariant(`rec:${name}`, takes.length)] ?? null;
  }

  /** La grabación si está lista; si no, la síntesis. `gain` iguala el volumen de las dos. */
  private bufferFor(def: SynthDef): { buf: AudioBuffer; gain: number } | null {
    const name = sampleOfKey(def.key);
    const take = this.take(name);
    if (take) return { buf: take, gain: sampleGain(name) };
    const buf = this.renderNow({ kind: 'key', key: def.key, variant: def.variants > 1 ? this.pickVariant(def.key, def.variants) : 0, seed: this.seed });
    return buf && { buf, gain: 1 };
  }

  private splitTake(buf: AudioBuffer): { body: AudioBuffer; tail: AudioBuffer | null } {
    let s = this.splits.get(buf);
    if (!s) {
      const { body, tail } = splitShot(buf.getChannelData(0), buf.sampleRate);
      const wrap = (ch: Float32Array): AudioBuffer => {
        const b = new AudioBuffer({ length: ch.length, sampleRate: buf.sampleRate, numberOfChannels: 1 });
        b.getChannelData(0).set(ch);
        return b;
      };
      s = { body: wrap(body), tail: tail && wrap(tail) };
      this.splits.set(buf, s);
    }
    return s;
  }

  /** Una reproducción concreta: variante distinta de la última, y tono y volumen al azar dentro del margen del sonido. */
  private part(def: SynthDef, pitch = 1, volume = 1): Part | null {
    const src = this.bufferFor(def);
    return src && { buf: src.buf, gain: src.gain * volume * (1 + spread() * def.vary * 2), rate: pitch * (1 + spread() * def.vary) };
  }

  /** Genera por adelantado los sonidos comunes, en otro hilo. Puede llamarse antes de init()/unlock(). */
  async preloadCommon(onProgress?: (done: number, total: number) => void): Promise<void> {
    await this.preloadKeys([...this.registry.values()].filter((d) => d.tier === 'common').map((d) => d.key), onProgress);
  }

  /** Habilidades y rachas: al sonar por primera vez no hay tiempo de generarlas sin parar la partida. */
  async preloadMatch(): Promise<void> {
    await this.preloadCommon();
    await this.preloadKeys([...this.registry.values()].filter((d) => d.tier === 'lazy' && d.category === 'ability').map((d) => d.key));
  }

  /** Prepara claves concretas: carga sus grabaciones o, si no las hay, genera todas las variantes. */
  async preloadKeys(keys: readonly SoundKey[], onProgress?: (done: number, total: number) => void): Promise<void> {
    const jobs: Promise<void>[] = [];
    let done = 0;
    for (const key of keys) {
      const n = this.registry.get(key)?.variants ?? 0;
      const loaded = this.bank.load(sampleOfKey(key));
      for (let variant = 0; variant < n; variant++) jobs.push(loaded.then((ok) => (ok ? undefined : this.renderAhead({ kind: 'key', key, variant, seed: this.seed }))));
    }
    await Promise.all(jobs.map((j) => j.then(() => onProgress?.(++done, jobs.length))));
  }

  // ------------------------------------------------------------ armas

  private static weaponSig(spec: WeaponSoundSpec): string {
    return `${spec.kind}|${spec.pitch}|${spec.punch}|${spec.tail}`;
  }

  private weaponEntry(weaponId: string, spec: WeaponSoundSpec): WeaponEntry {
    const sig = AudioEngine.weaponSig(spec);
    let e = this.weapons.get(weaponId);
    if (e && e.sig !== sig) {
      for (const k of e.keys) this.buffers.delete(k);
      e = undefined;
      this.weapons.delete(weaponId);
    }
    if (!e) {
      e = { sig, keys: new Set() };
      this.weapons.set(weaponId, e);
      if (this.weapons.size > MAX_WEAPONS_CACHED) {
        const oldest = this.weapons.keys().next().value;
        if (oldest !== undefined && oldest !== weaponId) {
          const old = this.weapons.get(oldest);
          if (old) for (const k of old.keys) this.buffers.delete(k);
          this.weapons.delete(oldest);
        }
      }
    }
    return e;
  }

  private shotJob(weaponId: string, spec: WeaponSoundSpec, what: ShotPart, variant: number, bolt: boolean): SynthJob {
    const job: SynthJob = { kind: 'shot', weaponId, spec, what, variant, seed: this.seed, bolt };
    const entry = this.weaponEntry(weaponId, spec);
    entry.keys.add(jobId(job));
    return job;
  }

  /** Prepara los disparos de un arma (llamar al fijar el equipamiento): grabaciones y, de lo que no tenga, la síntesis. */
  async prepareWeapon(weaponId: string, spec: WeaponSoundSpec, opts: { suppressed?: boolean; distant?: boolean; bolt?: boolean } = {}): Promise<void> {
    const bolt = !!opts.bolt;
    const load = (take: ShotTake): Promise<boolean> => this.bank.load(shotSample(spec.kind, take, bolt));
    const [out, inside, cycle, suppressed, distant] = await Promise.all([
      !opts.suppressed && load('out'), !opts.suppressed && load('in'), !opts.suppressed && load('cycle'), opts.suppressed && load('suppressed'), opts.distant && load('distant'),
    ]);
    const covered: Record<ShotPart, boolean | undefined> = { punch: false, crack: out, tail_out: false, tail_in: out && inside, mech: cycle, s: suppressed, d: distant };
    const parts: ShotPart[] = opts.suppressed ? ['s'] : [...SHOT_LAYERS];
    if (opts.distant) parts.push('d');
    const jobs: Promise<void>[] = [];
    for (const what of parts) {
      if (covered[what]) continue;
      for (let v = 0; v < shotVariants(what); v++) jobs.push(this.renderAhead(this.shotJob(weaponId, spec, what, v, what === 'mech' && bolt)));
    }
    await Promise.all(jobs);
  }

  private pickVariant(tag: string, count: number): number {
    const last = this.lastVariant.get(tag) ?? -1;
    let v = Math.floor(Math.random() * count);
    if (v === last && count > 1) v = (v + 1 + Math.floor(Math.random() * (count - 1))) % count;
    this.lastVariant.set(tag, v);
    return v;
  }

  playWeaponShot(weaponId: string, spec: WeaponSoundSpec, pos: Vec3, opts: ShotOptions = {}): SoundHandle {
    const self = opts.self ?? false;
    const suppressed = opts.suppressed ?? false;
    const dist = self ? 0 : opts.distance ?? distanceBetween(pos, this.listenerPos);
    if (!isAudible('gunshot', dist)) return NOOP_HANDLE;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return NOOP_HANDLE;

    // Todo el disparo sube o baja junto; cada capa se desvía un poco más por su cuenta.
    const pitch = 1 + spread() * 0.05;
    const parts: Part[] = [];
    const push = (what: ShotPart, gain: number, bolt = false): void => {
      if (gain < 0.01) return;
      const v = this.pickVariant(`${weaponId}:${what}`, shotVariants(what));
      const buf = this.renderNow(this.shotJob(weaponId, spec, what, v, bolt));
      if (buf) parts.push({ buf, gain: gain * (1 + spread() * 0.1), rate: pitch * (1 + spread() * 0.015), tail: isTail(what) });
    };
    // Las tomas de un disparo ya traen su golpe, su chasquido y su cola: se tocan al tono del arma y sin desviar las partes entre sí.
    const rate = pitch * samplePitch(spec);
    const recorded = (take: ShotTake, gain: number, bolt = false): boolean => {
      const buf = this.take(shotSample(spec.kind, take, bolt));
      if (!buf) return false;
      const g = gain * shotSampleGain(spec.kind, take, bolt) * (1 + spread() * 0.1);
      if (g < 0.01) return true;
      if (take === 'out' || take === 'in') {
        const { body, tail } = this.splitTake(buf);
        parts.push({ buf: body, gain: g, rate });
        if (tail) parts.push({ buf: tail, gain: g, rate, delay: SHOT_CUT_SEC / rate, tail: true });
      } else parts.push({ buf, gain: g, rate: take === 'cycle' ? pitch : rate });
      return true;
    };
    if (suppressed) {
      if (!recorded('suppressed', 1)) push('s', 0.8);
    } else {
      const near = nearBlend(dist);
      const n = Math.sin((near * Math.PI) / 2);
      const indoor = Math.max(0, Math.min(1, opts.indoor ?? this.env?.indoor ?? 0));
      const inside = n * Math.sin((indoor * Math.PI) / 2);
      const outside = n * Math.cos((indoor * Math.PI) / 2);
      if (this.bank.get(shotSample(spec.kind, 'out')).length > 0) {
        // Sin toma de interior, el golpe es siempre el de la calle y solo cambia la cola.
        const indoors = recorded('in', inside);
        recorded('out', indoors ? outside : n);
        if (!indoors) push('tail_in', layerGain(spec, 'tail_in') * inside);
        push('punch', layerGain(spec, 'punch') * SHOT_PUNCH_UNDER * (indoors ? outside : n));
        push('tail_out', layerGain(spec, 'tail_out') * outside);
      } else {
        void this.bank.load(shotSample(spec.kind, 'out'));
        push('punch', layerGain(spec, 'punch') * n);
        push('crack', layerGain(spec, 'crack') * n);
        push('tail_in', layerGain(spec, 'tail_in') * inside);
        push('tail_out', layerGain(spec, 'tail_out') * outside);
      }
      const detail = n * (1 - dist / DETAIL_METERS);
      if (detail > 0 && !recorded('cycle', detail, opts.bolt)) push('mech', layerGain(spec, 'mech') * detail, opts.bolt);
      const far = Math.cos((near * Math.PI) / 2);
      if (!recorded('distant', far)) push('d', far);
    }

    // En automático las colas se amontonarían: solo se oye entera la del último disparo.
    const owner = `${self ? 'self' : opts.shooter ?? '?'}:${weaponId}`;
    this.lastShot.get(owner)?.fadeTail();
    const volume = 0.95 + spread() * 0.05;
    // De lejos se ve el fogonazo antes de oír el disparo.
    const delay = dist > 30 ? Math.min(MAX_SHOT_DELAY, dist / SPEED_OF_SOUND) : 0;
    const handle = self
      ? this.start2D(parts, 'sfx', 'gunshot', volume * 0.9, false, 0, 0)
      : this.start3D(parts, `shot:${weaponId}`, 'sfx', 1, pos, { category: 'gunshot', volume, delay });
    this.lastShot.set(owner, handle);
    return handle;
  }

  /** Vaina que cae junto al jugador: cae después de verse salir y suena según el suelo. */
  playCasing(surface: SurfaceType, hull = false, delay = 0): SoundHandle {
    return this.play2D(casingKey(surface, hull), { delay: delay + 0.38 + Math.random() * 0.16, pan: 0.25 + Math.random() * 0.35 });
  }

  // ------------------------------------------------------------ reproducción

  play2D(key: SoundKey, opts: Play2DOptions = {}): SoundHandle {
    const def = this.registry.get(key);
    if (!def) return NOOP_HANDLE;
    if (!this.ctx) return NOOP_HANDLE;
    if (this.ctx.state !== 'running' && !(opts.loop ?? def.loop)) return NOOP_HANDLE;
    const part = this.part(def, opts.pitch);
    if (!part) return NOOP_HANDLE;
    const volume = (opts.volume ?? 1) * def.gain;
    return this.start2D([part], opts.bus ?? def.group, def.category, volume, opts.loop ?? def.loop, opts.pan ?? 0, opts.delay ?? 0, opts.muffle);
  }

  play3D(key: SoundKey, pos: Vec3, opts: Play3DOptions = {}): SoundHandle {
    const def = this.registry.get(key);
    if (!def || !this.ctx) return NOOP_HANDLE;
    if (this.ctx.state !== 'running' && !(opts.loop ?? def.loop)) return NOOP_HANDLE;
    const part = this.part(def, opts.pitch);
    if (!part) return NOOP_HANDLE;
    const category = opts.category ?? def.category;
    const bus = def.group === 'ui' || def.group === 'music' ? 'sfx' : def.group;
    return this.start3D([part], key, bus, def.gain, pos, { ...opts, category, loop: opts.loop ?? def.loop });
  }

  /** Un paso: la pisada según el suelo y, encima, el roce del equipo según el ritmo. */
  playFootstep(surface: SurfaceType, pos: Vec3, opts: FootstepOptions = {}): SoundHandle {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return NOOP_HANDLE;
    const gait = opts.gait ?? (opts.sprint ? 'sprint' : 'walk');
    const sprint = gait === 'sprint';
    const stealth = gait === 'stealth';
    const dist = opts.self ? 0 : distanceBetween(pos, this.listenerPos);
    const key = stepKey(surface, this.pickVariant(`step:${surface}:${sprint ? 1 : 0}`, 4), sprint);
    const parts: Part[] = [];
    const add = (def: SynthDef | undefined, gain: number): void => {
      const p = def && this.part(def, 1, def.gain * gain);
      if (p) parts.push(p);
    };
    add(this.registry.get(key), stealth && opts.self ? STEALTH_VOLUME : 1);
    if (dist < DETAIL_METERS) add(this.registry.get(`gear_${gait}`), 1 - dist / DETAIL_METERS);
    if (parts.length === 0) return NOOP_HANDLE;
    const mult = opts.volumeMult ?? 1;
    const muffle = stealth ? STEALTH_MUFFLE : undefined;
    if (opts.self) return this.start2D(parts, 'sfx', 'footstep', 0.7 * mult, false, 0, 0, muffle);
    return this.start3D(parts, key, 'sfx', 1, pos, { category: 'footstep', volume: mult, muffle });
  }

  /** Atajo: deslizamiento (one-shot por familia de superficie). */
  playSlide(surface: SurfaceType, pos: Vec3, self = false, volume = 1): SoundHandle {
    const key = `slide_${slideFamilyOf(surface)}` as SoundKey;
    return self ? this.play2D(key, { bus: 'sfx', volume: 0.8 * volume }) : this.play3D(key, pos, { category: 'footstep', volume });
  }

  /** Crea las fuentes de una voz y las lleva a `dest`. */
  private sources(ctx: AudioContext, parts: readonly Part[], loop: boolean, dest: AudioNode): { srcs: AudioBufferSourceNode[]; gains: GainNode[] } {
    const srcs: AudioBufferSourceNode[] = [];
    const gains: GainNode[] = [];
    for (const p of parts) {
      const src = ctx.createBufferSource();
      src.buffer = p.buf;
      src.loop = loop;
      src.playbackRate.value = p.rate;
      const g = ctx.createGain();
      g.gain.value = Math.max(0, p.gain);
      src.connect(g).connect(dest);
      srcs.push(src);
      gains.push(g);
    }
    return { srcs, gains };
  }

  /** Copia de la voz hacia la reverberación. */
  private send(ctx: AudioContext, from: AudioNode, level: number): GainNode | null {
    if (!this.reverbIn || level < 0.004) return null;
    const g = ctx.createGain();
    g.gain.value = level;
    from.connect(g).connect(this.reverbIn);
    return g;
  }

  private start2D(
    parts: readonly Part[],
    bus: Exclude<BusName, 'master'>,
    category: SoundCategory,
    volume: number,
    loop: boolean,
    pan: number,
    delay: number,
    muffle?: number,
  ): VoiceHandle {
    const ctx = this.ctx;
    if (!ctx) return NOOP_HANDLE;
    const info = { category, distance: 0, self: true, loop };
    const verdict = this.pool.evaluate(info);
    if (!verdict.admit) return NOOP_HANDLE;
    verdict.steal?.handle.stop();
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, volume);
    const nodes: AudioNode[] = [gain];
    let tail: AudioNode = gain;
    if (muffle) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = muffle;
      tail = tail.connect(lp);
      nodes.push(lp);
    }
    if (pan !== 0) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      tail = tail.connect(panner);
      nodes.push(panner);
    }
    tail.connect(this.buses[bus]);
    const wet = bus === 'sfx' && !loop ? this.send(ctx, tail, reverbSend(category, 0)) : null;
    if (wet) nodes.push(wet);
    const { srcs, gains } = this.sources(ctx, parts, loop, gain);
    return this.finishVoice(srcs, gains, gain, nodes, parts, info, delay, undefined);
  }

  private start3D(
    parts: readonly Part[],
    key: string,
    bus: Exclude<BusName, 'master'>,
    baseGain: number,
    pos: Vec3,
    o: Omit<Play3DOptions, 'pitch'> & { category: SoundCategory; muffle?: number },
  ): VoiceHandle {
    const ctx = this.ctx;
    if (!ctx) return NOOP_HANDLE;
    const category = o.category;
    const dist = distanceBetween(pos, this.listenerPos);
    if (!isAudible(category, dist)) return NOOP_HANDLE;
    const loop = o.loop ?? false;
    const info = { category, distance: dist, self: false, loop };
    const verdict = this.pool.evaluate(info);
    if (!verdict.admit) return NOOP_HANDLE;
    verdict.steal?.handle.stop();

    const volume = o.volume ?? 1;
    const occlusion = o.occlusion ?? this.queryOcclusion(pos);
    const profile = SPATIAL_PROFILES[category];
    const cutoff = (occ: number, d: number): number => Math.min(o.muffle ?? Infinity, lowpassCutoff(occ, d));

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.5;
    lp.frequency.value = cutoff(occlusion, dist);
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, volume * baseGain * occlusionGain(occlusion));
    const panner = ctx.createPanner();
    panner.panningModel = HRTF_CATEGORIES.has(category) ? 'HRTF' : 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = profile.refDistance;
    panner.maxDistance = profile.maxDistance;
    panner.rolloffFactor = profile.rolloff;
    this.setPannerPos(panner, pos);
    lp.connect(gain);
    gain.connect(panner);
    panner.connect(this.buses[bus]);
    const nodes: AudioNode[] = [lp, gain, panner];
    // El eco sale antes del panner: rodea al oyente en vez de venir del punto.
    const wet = this.send(ctx, gain, reverbSend(category, dist, occlusion));
    if (wet) nodes.push(wet);
    const { srcs, gains } = this.sources(ctx, parts, loop, lp);

    const update = (p: Vec3): void => {
      this.setPannerPos(panner, p);
      const d = distanceBetween(p, this.listenerPos);
      const occ = o.occlusion ?? this.queryOcclusion(p);
      lp.frequency.setTargetAtTime(cutoff(occ, d), ctx.currentTime, 0.05);
      gain.gain.setTargetAtTime(Math.max(0, volume * baseGain * occlusionGain(occ)), ctx.currentTime, 0.05);
      wet?.gain.setTargetAtTime(reverbSend(category, d, occ), ctx.currentTime, 0.05);
    };

    const handle = this.finishVoice(srcs, gains, gain, nodes, parts, info, o.delay ?? 0, update);
    this.emit({ key, pos, category, loudness: loudnessAt(category, dist, volume, occlusion) });
    return handle;
  }

  private queryOcclusion(to: Vec3): number {
    if (!this.occlusionProvider) return 0;
    const v = this.occlusionProvider(this.listenerPos, to);
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
  }

  private setPannerPos(p: PannerNode, pos: Vec3): void {
    const a = toAudioSpace(pos);
    if (p.positionX !== undefined) {
      p.positionX.value = a.x;
      p.positionY.value = a.y;
      p.positionZ.value = a.z;
    } else {
      p.setPosition(a.x, a.y, a.z);
    }
  }

  /** Arranca las fuentes y registra la voz. Una voz ocupa un solo hueco aunque tenga varias capas. */
  private finishVoice(
    srcs: readonly AudioBufferSourceNode[],
    gains: readonly GainNode[],
    out: GainNode,
    nodes: readonly AudioNode[],
    parts: readonly Part[],
    info: { category: SoundCategory; distance: number; self: boolean; loop: boolean },
    delay: number,
    update: ((p: Vec3) => void) | undefined,
  ): VoiceHandle {
    const ctx = this.ctx;
    if (!ctx) return NOOP_HANDLE;
    let done = false;
    let left = srcs.length;
    const end = (): void => {
      if (done) return;
      done = true;
      this.pool.remove(entryId);
      for (const n of srcs) n.disconnect();
      for (const n of gains) n.disconnect();
      for (const n of nodes) n.disconnect();
    };
    const stop = (): void => {
      if (done) return;
      for (const s of srcs) s.stop();
      end();
    };
    const entryId = this.pool.add(info, { stop }).id;
    const at = ctx.currentTime + Math.max(0, delay);
    srcs.forEach((s, i) => {
      s.onended = () => { if (--left === 0) end(); };
      s.start(at + (parts[i]?.delay ?? 0));
    });
    return {
      stop: () => {
        if (done) return;
        if (!info.loop) { stop(); return; }
        // Bucles: fundido corto para evitar chasquidos.
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
        for (const s of srcs) s.stop(ctx.currentTime + 0.12);
      },
      setPosition: (p) => {
        if (!done) update?.(p);
      },
      fadeTail: () => {
        if (done) return;
        const from = Math.max(ctx.currentTime, at);
        parts.forEach((p, i) => {
          if (!p.tail) return;
          gains[i]?.gain.setTargetAtTime(0, from, 0.06);
          srcs[i]?.stop(from + 0.35);
        });
      },
    };
  }

  // ------------------------------------------------------------ eventos de accesibilidad

  onSoundEvent(cb: (e: SoundEvent) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(e: SoundEvent): void {
    for (const cb of this.listeners) {
      try {
        cb(e);
      } catch {
        /* un listener roto no debe romper el audio */
      }
    }
  }

  // ------------------------------------------------------------ ambiente y música

  /** theme: AmbientId, id de mapa (p. ej. 'foundry') o clima ('snow' | 'rain' | 'dust' | 'embers' | 'none'). */
  setAmbient(theme: string | null, fadeSec = 1.5): void {
    const id = resolveAmbient(theme);
    if (id === this.ambientId) return;
    this.ambientId = id;
    if (this.thunderTimer) clearTimeout(this.thunderTimer);
    this.thunderTimer = null;
    if (this.detailTimer) clearTimeout(this.detailTimer);
    this.detailTimer = null;
    this.ambientSlot = this.crossfade(this.ambientSlot, null, null, fadeSec);
    this.humSlot = this.crossfade(this.humSlot, null, null, fadeSec);
    if (id) {
      void this.preloadKeys([`ambient_${id}`, 'amb_hum_loop']).then(() => {
        if (this.ambientId !== id || this.disposed || this.ambientSlot) return;
        this.ambientSlot = this.crossfade(null, `ambient_${id}`, this.outdoor?.input, fadeSec);
        this.humSlot = this.crossfade(null, 'amb_hum_loop', this.humGain, fadeSec);
      });
      void this.preloadKeys([...AMBIENT_EVENTS[id].out, ...AMBIENT_EVENTS[id].in]);
    }
    if (id === 'blackcurrent') this.scheduleThunder();
    if (id) this.scheduleDetail(id);
  }

  /** Sucesos sueltos (un pájaro, una ráfaga, un crujido): el bucle de fondo solo se nota repetido. */
  private scheduleDetail(id: AmbientId): void {
    this.detailTimer = setTimeout(() => {
      if (this.ambientId !== id || this.disposed) return;
      const list = AMBIENT_EVENTS[id][(this.env?.indoor ?? 0) > 0.5 ? 'in' : 'out'];
      const key = list[Math.floor(Math.random() * list.length)];
      if (key) this.play2D(key, { volume: 0.5 + Math.random() * 0.5, pan: spread() * 0.8 });
      this.scheduleDetail(id);
    }, 5000 + Math.random() * 11000);
  }

  private scheduleThunder(): void {
    if (this.thunderTimer) clearTimeout(this.thunderTimer);
    this.thunderTimer = setTimeout(() => {
      if (this.ambientId !== 'blackcurrent' || this.disposed) return;
      this.play2D(Math.random() < 0.5 ? 'thunder_1' : 'thunder_2', {
        bus: 'ambient',
        volume: 0.5 + Math.random() * 0.5,
        pitch: 0.9 + Math.random() * 0.2,
        pan: (Math.random() - 0.5) * 1.2,
      });
      this.scheduleThunder();
    }, 14000 + Math.random() * 20000);
  }

  playMusic(track: 'menu' | 'none', fadeSec = 1.5): void {
    const id = track === 'none' ? null : track;
    if (id === this.musicId) return;
    this.musicId = id;
    this.musicSlot = this.crossfade(this.musicSlot, null, null, fadeSec);
    if (!id) return;
    void this.preloadKeys([`music_${id}`]).then(() => {
      if (this.musicId === id && !this.disposed && !this.musicSlot) this.musicSlot = this.crossfade(null, `music_${id}`, this.buses.music, fadeSec);
    });
  }

  private crossfade(old: Slot | null, key: string | null, dest: AudioNode | null | undefined, fade: number): Slot | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const now = ctx.currentTime;
    if (old) {
      old.gain.gain.cancelScheduledValues(now);
      old.gain.gain.setValueAtTime(old.gain.gain.value, now);
      old.gain.gain.linearRampToValueAtTime(0, now + fade);
      try {
        old.src.stop(now + fade + 0.05);
      } catch {
        /* ignore */
      }
      const o = old;
      o.src.onended = () => {
        o.src.disconnect();
        o.gain.disconnect();
      };
    }
    if (!key || !dest) return null;
    const def = this.registry.get(key as SoundKey);
    const buf = def && this.bufferFor(def)?.buf;
    if (!buf || !def) return null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(def.gain, now + fade);
    src.connect(gain);
    gain.connect(dest);
    src.start(now);
    return { src, gain, key };
  }

  // ------------------------------------------------------------ utilidades

  getStats(): { voices: number; buffers: number; state: string } {
    return { voices: this.pool.size, buffers: this.buffers.size, state: this.ctx?.state ?? 'none' };
  }
}
