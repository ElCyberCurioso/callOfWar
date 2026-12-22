/**
 * Codificación delta de snapshots por cliente.
 *
 * - WebSocket es fiable y ordenado ⇒ la línea base de cada cliente es el ÚLTIMO snapshot ENVIADO
 *   (no hace falta ack de snapshots). Si el servidor omite un snapshot por contrapresión, el
 *   siguiente simplemente se codifica contra el último que sí se envió.
 * - Cuantización: posiciones 1 cm, velocidades 1 cm/s, ángulos 1e-3 rad, vida de jugador entera
 *   (redondeo hacia arriba para no mostrar 0 a un vivo), timeLeftMs a 100 ms, SelfState a 1e-4,
 *   objetivo a 1e-3.
 * - Jugadores/entidades: array posicional `[id, máscara, ...valores cambiados]` (solo campos
 *   cambiados respecto a la línea base); `pr`/`er` = ids eliminados.
 * - SelfState: diff por subobjeto (claves de primer nivel cambiadas en `sf`; si una clave es un
 *   objeto con las mismas subclaves, solo las subclaves cambiadas en `sp`).
 * - Objetivo y tiempo restante solo cuando cambian.
 *
 * El decodificador reconstruye un SnapshotData igual al original salvo la cuantización
 * (jugadores y entidades se devuelven ordenados por id).
 */
import type { EntityState, ObjectiveState, PlayerPublic, SelfState, SnapshotData } from '../types/game';

// ---------------------------------------------------------------- cuantización
const POS_SCALE = 100; // 1 cm
const VEL_SCALE = 100; // 1 cm/s
const ANG_SCALE = 1000; // 1e-3 rad
const TIME_STEP_MS = 100;
const SELF_SCALE = 1e4;
const OBJ_SCALE = 1e3;

const qPos = (v: number): number => Math.round(v * POS_SCALE) || 0;
const qVel = (v: number): number => Math.round(v * VEL_SCALE) || 0;
const qAng = (v: number): number => Math.round(v * ANG_SCALE) || 0;
const qHp = (v: number): number => (v > 0 ? Math.ceil(v - 1e-6) : Math.round(v)) || 0;
const qTime = (v: number): number => Math.round(v / TIME_STEP_MS) || 0;
const finite = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Redondea en profundidad los números no enteros a 1/scale. Devuelve una copia. */
export function roundDeep<T>(value: T, scale: number): T {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 0 as unknown as T;
    return (Number.isInteger(value) ? value : Math.round(value * scale) / scale || 0) as unknown as T;
  }
  if (Array.isArray(value)) return value.map((v) => roundDeep(v, scale)) as unknown as T;
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = roundDeep(v, scale);
    }
    return out as T;
  }
  return value;
}

// ---------------------------------------------------------------- formato
/** Valor en un array de campos: número, cadena o null (= campo opcional ausente). */
export type Field = number | string | null;
/** `[id, máscara, ...valores de los bits activos en orden ascendente]` */
export type DeltaRow = Field[];

export interface EncodedSnapshot {
  /** tick */
  k: number;
  /** time */
  tm: number;
  /** ack (último InputCmd.seq procesado) */
  a: number;
  /** 1 = snapshot completo (la línea base se reinicia). */
  f?: 1;
  /** Cambios de SelfState (claves de primer nivel) · null = self pasa a null · ausente = sin cambios. */
  sf?: Partial<SelfState> | null;
  /** Parches de subobjetos de SelfState: solo las subclaves cambiadas (p. ej. `{move:{pos,vel}}`). */
  sp?: Record<string, Record<string, unknown>>;
  /** Claves de SelfState eliminadas (raro: SelfState no tiene claves opcionales). */
  sx?: string[];
  p?: DeltaRow[];
  pr?: number[];
  e?: DeltaRow[];
  er?: number[];
  o?: ObjectiveState;
  /** timeLeftMs (múltiplo de 100 ms). */
  tl?: number;
}

// Campos de jugador (bit → valor cuantizado).
const P_TEAM = 0,
  P_X = 1,
  P_Y = 2,
  P_Z = 3,
  P_VX = 4,
  P_VY = 5,
  P_VZ = 6,
  P_YAW = 7,
  P_PITCH = 8,
  P_STANCE = 9,
  P_FLAGS = 10,
  P_WEAPON = 11,
  P_HP = 12;
const P_FIELDS = 13;

function quantizePlayer(p: PlayerPublic): Field[] {
  return [
    p.team,
    qPos(finite(p.pos.x)),
    qPos(finite(p.pos.y)),
    qPos(finite(p.pos.z)),
    qVel(finite(p.vel.x)),
    qVel(finite(p.vel.y)),
    qVel(finite(p.vel.z)),
    qAng(finite(p.yaw)),
    qAng(finite(p.pitch)),
    p.stance as unknown as Field,
    p.flags,
    p.weaponId,
    p.hp === undefined ? null : qHp(finite(p.hp)),
  ];
}

function dequantizePlayer(id: number, f: Field[]): PlayerPublic {
  const out: PlayerPublic = {
    id,
    team: f[P_TEAM] as number,
    pos: { x: (f[P_X] as number) / POS_SCALE, y: (f[P_Y] as number) / POS_SCALE, z: (f[P_Z] as number) / POS_SCALE },
    vel: { x: (f[P_VX] as number) / VEL_SCALE, y: (f[P_VY] as number) / VEL_SCALE, z: (f[P_VZ] as number) / VEL_SCALE },
    yaw: (f[P_YAW] as number) / ANG_SCALE,
    pitch: (f[P_PITCH] as number) / ANG_SCALE,
    stance: f[P_STANCE] as unknown as PlayerPublic['stance'],
    flags: f[P_FLAGS] as number,
    weaponId: f[P_WEAPON] as string,
  };
  const hp = f[P_HP];
  if (hp !== null && hp !== undefined) out.hp = hp as number;
  return out;
}

// Campos de entidad.
const E_KIND = 0,
  E_OWNER = 1,
  E_TEAM = 2,
  E_X = 3,
  E_Y = 4,
  E_Z = 5,
  E_YAW = 6,
  E_PITCH = 7,
  E_HP = 8,
  E_MAXHP = 9,
  E_STATE = 10,
  E_TIME = 11;
const E_FIELDS = 12;

const optQ = (v: number | undefined, q: (n: number) => number): Field => (v === undefined ? null : q(finite(v)));
const optRound = (v: number | undefined): Field => (v === undefined ? null : Math.round(finite(v)));

function quantizeEntity(e: EntityState): Field[] {
  return [
    e.kind,
    e.owner,
    e.team,
    qPos(finite(e.pos.x)),
    qPos(finite(e.pos.y)),
    qPos(finite(e.pos.z)),
    optQ(e.yaw, qAng),
    optQ(e.pitch, qAng),
    optRound(e.hp),
    optRound(e.maxHp),
    e.state === undefined ? null : finite(e.state),
    optQ(e.timeLeftMs, qTime),
  ];
}

function dequantizeEntity(id: number, f: Field[]): EntityState {
  const out: EntityState = {
    id,
    kind: f[E_KIND] as EntityState['kind'],
    owner: f[E_OWNER] as number,
    team: f[E_TEAM] as number,
    pos: { x: (f[E_X] as number) / POS_SCALE, y: (f[E_Y] as number) / POS_SCALE, z: (f[E_Z] as number) / POS_SCALE },
  };
  if (f[E_YAW] !== null && f[E_YAW] !== undefined) out.yaw = (f[E_YAW] as number) / ANG_SCALE;
  if (f[E_PITCH] !== null && f[E_PITCH] !== undefined) out.pitch = (f[E_PITCH] as number) / ANG_SCALE;
  if (f[E_HP] !== null && f[E_HP] !== undefined) out.hp = f[E_HP] as number;
  if (f[E_MAXHP] !== null && f[E_MAXHP] !== undefined) out.maxHp = f[E_MAXHP] as number;
  if (f[E_STATE] !== null && f[E_STATE] !== undefined) out.state = f[E_STATE] as number;
  if (f[E_TIME] !== null && f[E_TIME] !== undefined) out.timeLeftMs = (f[E_TIME] as number) * TIME_STEP_MS;
  return out;
}

/** Fila delta: solo los campos que difieren de `prev` (o todos si no hay prev). */
function deltaRow(id: number, cur: Field[], prev: Field[] | undefined): DeltaRow | null {
  let mask = 0;
  const row: DeltaRow = [id, 0];
  for (let i = 0; i < cur.length; i++) {
    const v = cur[i]!;
    if (prev === undefined) {
      if (v === null) continue; // ausente en alta nueva
    } else if (prev[i] === v) continue;
    mask |= 1 << i;
    row.push(v);
  }
  if (prev !== undefined && mask === 0) return null;
  row[1] = mask;
  return row;
}

function applyRow(row: DeltaRow, prev: Field[] | undefined, nFields: number): { id: number; fields: Field[]; complete: boolean } {
  const id = row[0] as number;
  const mask = row[1] as number;
  const fields: Field[] = prev ? [...prev] : new Array<Field>(nFields).fill(null);
  let j = 2;
  for (let i = 0; i < nFields; i++) {
    if (mask & (1 << i)) fields[i] = row[j++] ?? null;
  }
  return { id, fields, complete: prev !== undefined || mask !== 0 };
}

// ---------------------------------------------------------------- encoder
export interface EncoderStats {
  snapshots: number;
  fulls: number;
  bytes: number;
}

/** Un codificador por cliente (servidor). */
export class SnapshotEncoder {
  private players = new Map<number, Field[]>();
  private entities = new Map<number, Field[]>();
  /** Línea base de self: clave → (JSON del valor, y por subclave si es objeto). */
  private self: Map<string, { json: string; sub: Map<string, string> | null }> | null = null;
  private selfNull = true;
  private objective: string | null = null;
  private timeLeft: number | null = null;
  private needFull = true;
  readonly stats: EncoderStats = { snapshots: 0, fulls: 0, bytes: 0 };

  /** Fuerza un snapshot completo en el próximo encode (unión/reconexión/petición del cliente). */
  reset(): void {
    this.needFull = true;
  }

  /** Codifica y avanza la línea base (asume que el resultado SE ENVÍA). */
  encode(snap: SnapshotData): EncodedSnapshot {
    const full = this.needFull;
    this.needFull = false;
    if (full) {
      this.players.clear();
      this.entities.clear();
      this.self = null;
      this.selfNull = true;
      this.objective = null;
      this.timeLeft = null;
      this.stats.fulls++;
    }
    const out: EncodedSnapshot = { k: snap.tick, tm: Math.round(finite(snap.time) * 1000) / 1000, a: snap.ack };
    if (full) out.f = 1;

    // ---- self
    if (snap.self === null) {
      if (!this.selfNull || full) out.sf = null;
      this.self = null;
      this.selfNull = true;
    } else {
      const base = this.self;
      const next = new Map<string, { json: string; sub: Map<string, string> | null }>();
      const changes: Record<string, unknown> = {};
      const patches: Record<string, Record<string, unknown>> = {};
      let any = false;
      let anyPatch = false;
      for (const [key, raw] of Object.entries(snap.self as unknown as Record<string, unknown>)) {
        if (raw === undefined) continue;
        const v = roundDeep(raw, SELF_SCALE);
        const json = JSON.stringify(v);
        let sub: Map<string, string> | null = null;
        if (isPlainObject(v)) {
          sub = new Map();
          for (const [sk, sv] of Object.entries(v)) sub.set(sk, JSON.stringify(sv));
        }
        next.set(key, { json, sub });
        const prev = base?.get(key);
        if (!prev) {
          changes[key] = v;
          any = true;
        } else if (prev.json !== json) {
          // Subobjeto con las mismas claves → parche solo con las subclaves cambiadas.
          if (sub && prev.sub && prev.sub.size === sub.size && [...prev.sub.keys()].every((k) => sub!.has(k))) {
            const patch: Record<string, unknown> = {};
            for (const [sk, sj] of sub) if (prev.sub.get(sk) !== sj) patch[sk] = (v as Record<string, unknown>)[sk];
            patches[key] = patch;
            anyPatch = true;
          } else {
            changes[key] = v;
            any = true;
          }
        }
      }
      const removed: string[] = [];
      if (base !== null) {
        for (const key of base.keys()) if (!next.has(key)) removed.push(key);
      }
      if (any || this.selfNull) out.sf = changes as Partial<SelfState>;
      if (anyPatch) out.sp = patches;
      if (removed.length) out.sx = removed;
      this.self = next;
      this.selfNull = false;
    }

    // ---- players
    const seenP = new Set<number>();
    const pRows: DeltaRow[] = [];
    for (const p of snap.players) {
      seenP.add(p.id);
      const cur = quantizePlayer(p);
      const row = deltaRow(p.id, cur, this.players.get(p.id));
      if (row) pRows.push(row);
      this.players.set(p.id, cur);
    }
    const pr: number[] = [];
    for (const id of this.players.keys()) {
      if (!seenP.has(id)) pr.push(id);
    }
    for (const id of pr) this.players.delete(id);
    if (pRows.length) out.p = pRows;
    if (pr.length) out.pr = pr;

    // ---- entities
    const seenE = new Set<number>();
    const eRows: DeltaRow[] = [];
    for (const e of snap.entities) {
      seenE.add(e.id);
      const cur = quantizeEntity(e);
      const row = deltaRow(e.id, cur, this.entities.get(e.id));
      if (row) eRows.push(row);
      this.entities.set(e.id, cur);
    }
    const er: number[] = [];
    for (const id of this.entities.keys()) {
      if (!seenE.has(id)) er.push(id);
    }
    for (const id of er) this.entities.delete(id);
    if (eRows.length) out.e = eRows;
    if (er.length) out.er = er;

    // ---- objective / time
    const obj = roundDeep(snap.objective, OBJ_SCALE);
    const objStr = JSON.stringify(obj);
    if (objStr !== this.objective) {
      out.o = obj;
      this.objective = objStr;
    }
    const tl = qTime(finite(snap.timeLeftMs));
    if (tl !== this.timeLeft) {
      out.tl = tl * TIME_STEP_MS;
      this.timeLeft = tl;
    }
    this.stats.snapshots++;
    return out;
  }
}

// ---------------------------------------------------------------- decoder
/** Un decodificador por conexión (cliente). */
export class SnapshotDecoder {
  private players = new Map<number, Field[]>();
  private entities = new Map<number, Field[]>();
  private self: Record<string, unknown> | null = null;
  private objective: ObjectiveState | null = null;
  private timeLeftMs = 0;
  /** true si llegó un delta que no se pudo aplicar: el cliente debe enviar {t:'resync'}. */
  desynced = false;

  reset(): void {
    this.players.clear();
    this.entities.clear();
    this.self = null;
    this.objective = null;
    this.timeLeftMs = 0;
    this.desynced = false;
  }

  decode(msg: EncodedSnapshot): SnapshotData {
    // Si `desynced`, se sigue aplicando lo posible hasta recibir un completo (f).
    if (msg.f) this.reset();

    if (msg.sf === null) this.self = null;
    else if (msg.sf !== undefined) {
      if (this.self === null && !msg.f && !('id' in msg.sf)) this.desynced = true;
      const next: Record<string, unknown> = { ...(this.self ?? {}) };
      for (const [k, v] of Object.entries(msg.sf)) next[k] = v;
      this.self = next;
    }
    if (msg.sp) {
      if (this.self === null) this.desynced = true;
      else
        for (const [k, patch] of Object.entries(msg.sp)) {
          const prev = this.self[k];
          if (!isPlainObject(prev)) {
            this.desynced = true;
            continue;
          }
          this.self[k] = { ...prev, ...patch };
        }
    }
    if (msg.sx && this.self) for (const k of msg.sx) delete this.self[k];

    for (const row of msg.p ?? []) {
      const r = applyRow(row, this.players.get(row[0] as number), P_FIELDS);
      if (!this.players.has(r.id) && r.fields[P_X] === null) this.desynced = true;
      this.players.set(r.id, r.fields);
    }
    for (const id of msg.pr ?? []) this.players.delete(id);

    for (const row of msg.e ?? []) {
      const r = applyRow(row, this.entities.get(row[0] as number), E_FIELDS);
      if (!this.entities.has(r.id) && r.fields[E_X] === null) this.desynced = true;
      this.entities.set(r.id, r.fields);
    }
    for (const id of msg.er ?? []) this.entities.delete(id);

    if (msg.o !== undefined) this.objective = msg.o;
    if (msg.tl !== undefined) this.timeLeftMs = msg.tl;
    if (this.objective === null) this.desynced = true;

    const players = [...this.players.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([id, f]) => dequantizePlayer(id, f));
    const entities = [...this.entities.entries()].sort((a, b) => a[0] - b[0]).map(([id, f]) => dequantizeEntity(id, f));

    return {
      tick: msg.k,
      time: msg.tm,
      ack: msg.a,
      self: this.self ? (structuredCloneSafe(this.self) as unknown as SelfState) : null,
      players,
      entities,
      objective: this.objective ?? ({ mode: 'tdm', zones: [] } as ObjectiveState),
      timeLeftMs: this.timeLeftMs,
    };
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function structuredCloneSafe<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** Tamaño en bytes UTF-8 de un texto (para métricas). */
export function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}
