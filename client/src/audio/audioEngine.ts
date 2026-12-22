/**
 * Motor de audio (Web Audio). Toda la síntesis vive en ./synth (pura); aquí sólo hay nodos, buses,
 * espacialización, límite de voces y eventos de accesibilidad.
 */
import type { WeaponSoundSpec } from '@zf/shared/types/content';
import type { Vec3 } from '@zf/shared/types/math';
import type { SurfaceType } from '@zf/shared/types/map';
import { SFX_RATE, asChannels, getRegistry, type SynthDef } from './synth/registry';
import { synthGunshot } from './synth/gunshot';
import { hashSeed } from './synth/dsp';
import { type SoundCategory, type SoundKey, resolveAmbient, slideFamilyOf, stepKey } from './soundKeys';
import {
  SPATIAL_PROFILES,
  distanceBetween,
  forwardFromYawPitch,
  isAudible,
  loudnessAt,
  lowpassCutoff,
  occlusionGain,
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
}

export interface FootstepOptions {
  self?: boolean;
  sprint?: boolean;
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

const NOOP_HANDLE: SoundHandle = { stop: () => undefined, setPosition: () => undefined };
const DISTANT_SHOT_METERS = 70;
const SHOT_VARIANTS = 3;
const MAX_WEAPONS_CACHED = 24;
const HRTF_CATEGORIES: ReadonlySet<SoundCategory> = new Set(['gunshot', 'footstep', 'impact', 'voice']);

interface Slot {
  src: AudioBufferSourceNode;
  gain: GainNode;
  key: string;
}

interface WeaponEntry {
  sig: string;
  keys: string[];
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private buses = {} as Record<BusName, GainNode>;
  private compressor: DynamicsCompressorNode | null = null;
  private volumes: Volumes = { master: 0.9, sfx: 1, music: 0.6, ambient: 0.7, ui: 0.8, voice: 1 };
  private readonly registry = getRegistry();
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly weapons = new Map<string, WeaponEntry>();
  private readonly pool = new VoicePool<{ stop: () => void }>(32);
  private readonly listeners = new Set<(e: SoundEvent) => void>();
  private readonly lastVariant = new Map<string, number>();
  private listenerPos: Vec3 = { x: 0, y: 0, z: 0 };
  private listenerYaw = 0;
  private listenerPitch = 0;
  private occlusionProvider: OcclusionProvider | null = null;
  private ambientSlot: Slot | null = null;
  private ambientId: string | null = null;
  private thunderTimer: ReturnType<typeof setTimeout> | null = null;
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
    if (this.visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
    }
    this.visibilityHandler = null;
    for (const v of [...this.pool.values()]) v.handle.stop();
    this.pool.clear();
    this.listeners.clear();
    this.buffers.clear();
    this.weapons.clear();
    this.ambientSlot = null;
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

  private toAudioBuffer(chs: Float32Array<ArrayBuffer>[], rate: number): AudioBuffer {
    const first = chs[0] ?? new Float32Array(1);
    const buf = new AudioBuffer({ length: first.length, sampleRate: rate, numberOfChannels: chs.length });
    chs.forEach((c, i) => buf.copyToChannel(c, i));
    return buf;
  }

  /** Genera (si hace falta) y devuelve el buffer de una clave. */
  getBuffer(key: string): AudioBuffer | null {
    const hit = this.buffers.get(key);
    if (hit) return hit;
    const def = this.registry.get(key as SoundKey);
    if (!def) return null;
    const out = def.generate(def.rate, hashSeed(key, this.seed));
    const buf = this.toAudioBuffer(asChannels(out), def.rate);
    this.buffers.set(key, buf);
    return buf;
  }

  /**
   * Pre-genera los sonidos comunes en trozos para no bloquear el hilo principal.
   * Puede llamarse antes de init()/unlock().
   */
  async preloadCommon(onProgress?: (done: number, total: number) => void, budgetMs = 10): Promise<void> {
    const defs = [...this.registry.values()].filter((d) => d.tier === 'common');
    await this.preloadDefs(defs, onProgress, budgetMs);
  }

  /** Pre-genera claves concretas (p. ej. ambiente del mapa y música antes de entrar). */
  async preloadKeys(keys: readonly SoundKey[], onProgress?: (done: number, total: number) => void, budgetMs = 10): Promise<void> {
    const defs = keys.map((k) => this.registry.get(k)).filter((d): d is SynthDef => !!d);
    await this.preloadDefs(defs, onProgress, budgetMs);
  }

  private async preloadDefs(defs: SynthDef[], onProgress: ((d: number, t: number) => void) | undefined, budgetMs: number): Promise<void> {
    let sliceStart = performance.now();
    for (let i = 0; i < defs.length; i++) {
      const d = defs[i];
      if (!d) continue;
      this.getBuffer(d.key);
      onProgress?.(i + 1, defs.length);
      if (performance.now() - sliceStart > budgetMs) {
        await new Promise<void>((r) => setTimeout(r, 0));
        sliceStart = performance.now();
        if (this.disposed) return;
      }
    }
  }

  // ------------------------------------------------------------ armas

  private static weaponSig(spec: WeaponSoundSpec): string {
    return `${spec.kind}|${spec.pitch}|${spec.punch}|${spec.tail}`;
  }

  private shotKey(weaponId: string, mode: 'n' | 's' | 'd', v: number): string {
    return `shot:${weaponId}:${mode}:${v}`;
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
      e = { sig, keys: [] };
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

  private shotBuffer(weaponId: string, spec: WeaponSoundSpec, mode: 'n' | 's' | 'd', variant: number): AudioBuffer {
    const key = this.shotKey(weaponId, mode, variant);
    const hit = this.buffers.get(key);
    if (hit) return hit;
    const entry = this.weaponEntry(weaponId, spec);
    const data = synthGunshot(SFX_RATE, spec, {
      variant,
      suppressed: mode === 's',
      distant: mode === 'd',
      seed: hashSeed(weaponId, this.seed),
    });
    const buf = this.toAudioBuffer([data], SFX_RATE);
    this.buffers.set(key, buf);
    entry.keys.push(key);
    return buf;
  }

  /** Genera de forma diferida las variantes cercanas de un arma (llamar al fijar el equipamiento). */
  async prepareWeapon(weaponId: string, spec: WeaponSoundSpec, opts: { suppressed?: boolean; distant?: boolean } = {}): Promise<void> {
    const modes: ('n' | 's' | 'd')[] = [opts.suppressed ? 's' : 'n'];
    if (opts.distant) modes.push('d');
    for (const mode of modes) {
      for (let v = 0; v < SHOT_VARIANTS; v++) {
        this.shotBuffer(weaponId, spec, mode, v);
        await new Promise<void>((r) => setTimeout(r, 0));
        if (this.disposed) return;
      }
    }
  }

  private pickVariant(tag: string, count: number): number {
    const last = this.lastVariant.get(tag) ?? -1;
    let v = Math.floor(Math.random() * count);
    if (v === last && count > 1) v = (v + 1 + Math.floor(Math.random() * (count - 1))) % count;
    this.lastVariant.set(tag, v);
    return v;
  }

  playWeaponShot(weaponId: string, spec: WeaponSoundSpec, pos: Vec3, opts: ShotOptions = {}): SoundHandle {
    const suppressed = opts.suppressed ?? false;
    const dist = opts.distance ?? distanceBetween(pos, this.listenerPos);
    const self = opts.self ?? false;
    const distant = !self && !suppressed && dist > DISTANT_SHOT_METERS;
    const mode: 'n' | 's' | 'd' = suppressed ? 's' : distant ? 'd' : 'n';
    const v = this.pickVariant(`${weaponId}:${mode}`, SHOT_VARIANTS);
    const pitch = 1 + (Math.random() - 0.5) * 0.04;
    const volume = 0.9 + Math.random() * 0.1;
    if (self) {
      const buf = this.shotBuffer(weaponId, spec, mode, v);
      return this.start2D(buf, 'sfx', 1, 'gunshot', volume * 0.9, pitch, false, 0, 0);
    }
    if (!isAudible('gunshot', dist)) return NOOP_HANDLE;
    const buf = this.shotBuffer(weaponId, spec, mode, v);
    // El sonido tarda en llegar: retardo reducido (juego), máx. 0.3 s.
    const delay = distant ? Math.min(0.3, dist / 700) : 0;
    return this.start3D(buf, `shot:${weaponId}`, 'sfx', 1, pos, { category: 'gunshot', volume: suppressed ? volume * 0.8 : volume, pitch, delay });
  }

  // ------------------------------------------------------------ reproducción

  play2D(key: SoundKey, opts: Play2DOptions = {}): SoundHandle {
    const def = this.registry.get(key);
    if (!def) return NOOP_HANDLE;
    if (!this.ctx) return NOOP_HANDLE;
    if (this.ctx.state !== 'running' && !(opts.loop ?? def.loop)) return NOOP_HANDLE;
    const buf = this.getBuffer(key);
    if (!buf) return NOOP_HANDLE;
    const bus = opts.bus ?? def.group;
    return this.start2D(buf, bus, def.gain, def.category, opts.volume ?? 1, opts.pitch ?? 1, opts.loop ?? def.loop, opts.pan ?? 0, opts.delay ?? 0);
  }

  play3D(key: SoundKey, pos: Vec3, opts: Play3DOptions = {}): SoundHandle {
    const def = this.registry.get(key);
    if (!def || !this.ctx) return NOOP_HANDLE;
    if (this.ctx.state !== 'running' && !(opts.loop ?? def.loop)) return NOOP_HANDLE;
    const buf = this.getBuffer(key);
    if (!buf) return NOOP_HANDLE;
    const category = opts.category ?? def.category;
    const bus = def.group === 'ui' || def.group === 'music' ? 'sfx' : def.group;
    return this.start3D(buf, key, bus, def.gain, pos, { ...opts, category, loop: opts.loop ?? def.loop });
  }

  playFootstep(surface: SurfaceType, pos: Vec3, opts: FootstepOptions = {}): SoundHandle {
    const sprint = opts.sprint ?? false;
    const mult = opts.volumeMult ?? 1;
    const v = this.pickVariant(`step:${surface}:${sprint ? 1 : 0}`, 4);
    const key = stepKey(surface, v, sprint);
    if (opts.self) return this.play2D(key, { volume: 0.7 * mult, pitch: 1 + (Math.random() - 0.5) * 0.06, bus: 'sfx' });
    return this.play3D(key, pos, { category: 'footstep', volume: mult, pitch: 1 + (Math.random() - 0.5) * 0.06 });
  }

  /** Atajo: deslizamiento (one-shot por familia de superficie). */
  playSlide(surface: SurfaceType, pos: Vec3, self = false, volume = 1): SoundHandle {
    const key = `slide_${slideFamilyOf(surface)}` as SoundKey;
    return self ? this.play2D(key, { bus: 'sfx', volume: 0.8 * volume }) : this.play3D(key, pos, { category: 'footstep', volume });
  }

  private start2D(
    buf: AudioBuffer,
    bus: Exclude<BusName, 'master'>,
    baseGain: number,
    category: SoundCategory,
    volume: number,
    pitch: number,
    loop: boolean,
    pan: number,
    delay: number,
  ): SoundHandle {
    const ctx = this.ctx;
    if (!ctx) return NOOP_HANDLE;
    const info = { category, distance: 0, self: true, loop };
    const verdict = this.pool.evaluate(info);
    if (!verdict.admit) return NOOP_HANDLE;
    verdict.steal?.handle.stop();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = loop;
    src.playbackRate.value = pitch;
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, volume * baseGain);
    let tail: AudioNode = gain;
    src.connect(gain);
    let panner: StereoPannerNode | null = null;
    if (pan !== 0) {
      panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      gain.connect(panner);
      tail = panner;
    }
    tail.connect(this.buses[bus]);
    const nodes: AudioNode[] = [src, gain];
    if (panner) nodes.push(panner);
    return this.finishVoice(src, nodes, info, delay, undefined);
  }

  private start3D(
    buf: AudioBuffer,
    key: string,
    bus: Exclude<BusName, 'master'>,
    baseGain: number,
    pos: Vec3,
    o: Play3DOptions & { category: SoundCategory },
  ): SoundHandle {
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

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = loop;
    src.playbackRate.value = o.pitch ?? 1;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.5;
    lp.frequency.value = lowpassCutoff(occlusion, dist);
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, volume * baseGain * occlusionGain(occlusion));
    const panner = ctx.createPanner();
    panner.panningModel = HRTF_CATEGORIES.has(category) ? 'HRTF' : 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = profile.refDistance;
    panner.maxDistance = profile.maxDistance;
    panner.rolloffFactor = profile.rolloff;
    this.setPannerPos(panner, pos);
    src.connect(lp);
    lp.connect(gain);
    gain.connect(panner);
    panner.connect(this.buses[bus]);

    const update = (p: Vec3): void => {
      this.setPannerPos(panner, p);
      const d = distanceBetween(p, this.listenerPos);
      const occ = o.occlusion ?? this.queryOcclusion(p);
      lp.frequency.setTargetAtTime(lowpassCutoff(occ, d), ctx.currentTime, 0.05);
      gain.gain.setTargetAtTime(Math.max(0, volume * baseGain * occlusionGain(occ)), ctx.currentTime, 0.05);
    };

    const handle = this.finishVoice(src, [src, lp, gain, panner], info, o.delay ?? 0, update);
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

  private finishVoice(
    src: AudioBufferSourceNode,
    nodes: AudioNode[],
    info: { category: SoundCategory; distance: number; self: boolean; loop: boolean },
    delay: number,
    update: ((p: Vec3) => void) | undefined,
  ): SoundHandle {
    const ctx = this.ctx;
    if (!ctx) return NOOP_HANDLE;
    let stopped = false;
    let entryId = -1;
    const cleanup = (): void => {
      if (entryId >= 0) this.pool.remove(entryId);
      for (const n of nodes) {
        try {
          n.disconnect();
        } catch {
          /* ya desconectado */
        }
      }
    };
    const stop = (): void => {
      if (stopped) return;
      stopped = true;
      try {
        src.stop();
      } catch {
        /* no iniciado */
      }
      cleanup();
    };
    src.onended = () => {
      stopped = true;
      cleanup();
    };
    entryId = this.pool.add(info, { stop }).id;
    src.start(ctx.currentTime + Math.max(0, delay));
    return {
      stop: () => {
        if (stopped) return;
        // Bucles: fundido corto para evitar chasquidos.
        if (info.loop) {
          const g = nodes.find((n): n is GainNode => n instanceof GainNode);
          if (g) {
            g.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
            try {
              src.stop(ctx.currentTime + 0.12);
            } catch {
              /* ignore */
            }
            return;
          }
        }
        stop();
      },
      setPosition: (p) => {
        if (!stopped) update?.(p);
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
    this.ambientSlot = this.crossfade(this.ambientSlot, id ? `ambient_${id}` : null, 'ambient', fadeSec);
    if (id === 'blackcurrent') this.scheduleThunder();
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
    this.musicSlot = this.crossfade(this.musicSlot, id ? `music_${id}` : null, 'music', fadeSec);
  }

  private crossfade(old: Slot | null, key: string | null, bus: 'ambient' | 'music', fade: number): Slot | null {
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
    if (!key) return null;
    const buf = this.getBuffer(key);
    const def = this.registry.get(key as SoundKey);
    if (!buf || !def) return null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(def.gain, now + fade);
    src.connect(gain);
    gain.connect(this.buses[bus]);
    src.start(now);
    return { src, gain, key };
  }

  // ------------------------------------------------------------ utilidades

  getStats(): { voices: number; buffers: number; state: string } {
    return { voices: this.pool.size, buffers: this.buffers.size, state: this.ctx?.state ?? 'none' };
  }
}
