/** Descarga y descodifica las grabaciones de `public/audio`. Lo que falte o falle queda fuera y el motor usa la síntesis. */
import { SAMPLES } from './samples.generated';

type Fetcher = (file: string) => Promise<Response>;
type Decoder = (data: ArrayBuffer) => Promise<AudioBuffer>;

const NONE: readonly AudioBuffer[] = [];

const fetchPublic: Fetcher = (file) => fetch(`${import.meta.env.BASE_URL}audio/${file}`);

let decoder: OfflineAudioContext | null = null;
/** Con un contexto sin salida se puede descodificar antes del primer gesto del usuario. */
const decodeOffline: Decoder = (data) => (decoder ??= new OfflineAudioContext(1, 1, 48000)).decodeAudioData(data);

export class SampleBank {
  private readonly ready = new Map<string, readonly AudioBuffer[]>();
  private readonly loads = new Map<string, Promise<boolean>>();

  constructor(
    private readonly manifest: Readonly<Record<string, number>> = SAMPLES,
    private readonly fetcher: Fetcher = fetchPublic,
    private readonly decode: Decoder = decodeOffline,
  ) {}

  /** Hay grabación declarada (puede no estar cargada todavía). */
  has(name: string): boolean {
    return Object.hasOwn(this.manifest, name);
  }

  /** Tomas listas para sonar; vacío si aún no han llegado o no existen. */
  get(name: string): readonly AudioBuffer[] {
    return this.ready.get(name) ?? NONE;
  }

  /** Carga todas las tomas, una sola vez. Devuelve false si no queda ninguna utilizable. */
  load(name: string): Promise<boolean> {
    if (!this.has(name)) return Promise.resolve(false);
    let p = this.loads.get(name);
    if (!p) {
      p = this.fetchAll(name);
      this.loads.set(name, p);
    }
    return p;
  }

  private async fetchAll(name: string): Promise<boolean> {
    const files = Array.from({ length: this.manifest[name] ?? 0 }, (_, i) => `${name}_${i + 1}.ogg`);
    const got = (await Promise.all(files.map((f) => this.one(f)))).filter((b) => b !== null);
    if (got.length < files.length) console.warn(`[audio] ${name}: ${files.length - got.length} de ${files.length} tomas no disponibles`);
    if (got.length === 0) return false;
    this.ready.set(name, got);
    return true;
  }

  private async one(file: string): Promise<AudioBuffer | null> {
    try {
      const r = await this.fetcher(file);
      return r.ok ? await this.decode(await r.arrayBuffer()) : null;
    } catch {
      return null;
    }
  }
}
