import type { MapBox, MapDef } from '../types/map';
import type { Vec3 } from '../types/math';

/**
 * Análisis de conectividad por rejilla multinivel (solo para diseño y tests; NO es la navegación
 * de bots). Cada celda XZ puede tener varios "nodos" de pie (uno por superficie transitable con
 * altura libre). Se conectan con los 4 vecinos si el desnivel de subida ≤ step (o ≤ mantle si se
 * permite encaramarse); las bajadas (caídas) siempre se permiten si la columna está libre.
 */

export interface ConnectivityOptions {
  /** Tamaño de celda (m). */
  cell?: number;
  /** Radio del jugador usado para la holgura (algo menor que 0.35 para tolerar redondeos). */
  radius?: number;
  height?: number;
  step?: number;
  /** Subida máxima por encaramado (0 = sin encaramarse). */
  mantle?: number;
}

export interface Region {
  size: number;
  /** Área aproximada (m²). */
  area: number;
  minY: number;
  maxY: number;
  min: { x: number; z: number };
  max: { x: number; z: number };
}

export interface Connectivity {
  cell: number;
  nx: number;
  nz: number;
  ox: number;
  oz: number;
  /** Alturas de los nodos por celda. */
  floors: number[][];
  /** Índice de nodo global por celda/nivel. */
  nodeIds: number[][];
  nodeCount: number;
  /** Componente fuertemente conexa a la que pertenece cada nodo (-1 si no está en la del root). */
  mainComponent: Uint8Array;
  /** Nodos alcanzables desde el root (dirigido, incluye caídas sin retorno). */
  reachable: Uint8Array;
  /** Nodo de pie más cercano a un punto (o -1). */
  locate(p: Vec3, tolDown?: number, tolUp?: number): number;
  /** Regiones transitables desconectadas de la componente principal (ordenadas por tamaño). */
  isolated: Region[];
  nodeY: Float32Array;
  nodeCell: Int32Array;
}

const collides = (b: MapBox) => b.collide !== false;

export function analyzeConnectivity(map: MapDef, root: Vec3, o: ConnectivityOptions = {}): Connectivity {
  const cell = o.cell ?? 0.25;
  const r = o.radius ?? 0.32;
  const H = o.height ?? 1.8;
  const step = o.step ?? 0.45;
  const mantle = o.mantle ?? 0;
  const { bounds } = map;
  const ox = bounds.min.x;
  const oz = bounds.min.z;
  const nx = Math.ceil((bounds.max.x - bounds.min.x) / cell);
  const nz = Math.ceil((bounds.max.z - bounds.min.z) / cell);
  const solids = map.boxes.filter(collides);
  // Índice: cajas cuyo rectángulo XZ toca el cuadrado [c-r, c+r] de cada celda.
  const lists: number[][] = Array.from({ length: nx * nz }, () => []);
  solids.forEach((b, bi) => {
    const i0 = Math.max(0, Math.floor((b.min.x - r - ox) / cell - 0.5) - 1);
    const i1 = Math.min(nx - 1, Math.ceil((b.max.x + r - ox) / cell - 0.5) + 1);
    const k0 = Math.max(0, Math.floor((b.min.z - r - oz) / cell - 0.5) - 1);
    const k1 = Math.min(nz - 1, Math.ceil((b.max.z + r - oz) / cell - 0.5) + 1);
    for (let i = i0; i <= i1; i++) {
      const cx = ox + (i + 0.5) * cell;
      if (b.max.x <= cx - r || b.min.x >= cx + r) continue;
      for (let k = k0; k <= k1; k++) {
        const cz = oz + (k + 0.5) * cell;
        if (b.max.z <= cz - r || b.min.z >= cz + r) continue;
        (lists[i * nz + k] as number[]).push(bi);
      }
    }
  });
  const blockedIn = (ci: number, y0: number, y1: number): boolean => {
    for (const bi of lists[ci] as number[]) {
      const b = solids[bi] as MapBox;
      if (b.min.y < y1 - 1e-4 && b.max.y > y0 + 1e-4) return true;
    }
    return false;
  };
  const floors: number[][] = [];
  const nodeIds: number[][] = [];
  const ys: number[] = [];
  const cellsOf: number[] = [];
  for (let i = 0; i < nx; i++) {
    const cx = ox + (i + 0.5) * cell;
    for (let k = 0; k < nz; k++) {
      const cz = oz + (k + 0.5) * cell;
      const ci = i * nz + k;
      const cand: number[] = [];
      for (const bi of lists[ci] as number[]) {
        const b = solids[bi] as MapBox;
        if (cx < b.min.x || cx > b.max.x || cz < b.min.z || cz > b.max.z) continue;
        const y = b.max.y;
        if (y < bounds.min.y || y > bounds.max.y - H) continue;
        if (!cand.some((c) => Math.abs(c - y) < 0.01)) cand.push(y);
      }
      cand.sort((a, b) => a - b);
      const fl: number[] = [];
      const ids: number[] = [];
      for (const y of cand) {
        if (blockedIn(ci, y + step, y + H)) continue;
        // también: ninguna caja que contenga el centro justo por encima del suelo (suelo enterrado)
        let buried = false;
        for (const bi of lists[ci] as number[]) {
          const b = solids[bi] as MapBox;
          if (cx < b.min.x || cx > b.max.x || cz < b.min.z || cz > b.max.z) continue;
          if (b.min.y < y + 0.02 && b.max.y > y + 0.02) {
            buried = true;
            break;
          }
        }
        if (buried) continue;
        fl.push(y);
        ids.push(ys.length);
        ys.push(y);
        cellsOf.push(ci);
      }
      floors[ci] = fl;
      nodeIds[ci] = ids;
    }
  }
  const N = ys.length;
  const nodeY = Float32Array.from(ys);
  const nodeCell = Int32Array.from(cellsOf);

  /** Celdas a distancia 1..reach en cada una de las 4 direcciones (en orden de distancia). */
  const reach = Math.max(1, Math.ceil((r + cell) / cell) + 1);
  const DIRS: Array<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  const cellAt = (ci: number, di: number, dk: number, d: number): number => {
    const i = Math.floor(ci / nz) + di * d;
    const k = (ci % nz) + dk * d;
    if (i < 0 || k < 0 || i >= nx || k >= nz) return -1;
    return i * nz + k;
  };

  /**
   * ¿Existe movimiento de (ca, ya) a (cb, yb), con cb a distancia d en la dirección (di,dk)?
   *  - |dy| ≤ step: solo vecinos inmediatos (caminar / subir escalón).
   *  - dy > step: encaramarse (si mantle ≥ dy): columnas de origen, intermedias y destino libres
   *    por encima del borde.
   *  - dy < -step: caída: columnas intermedias libres a la altura de origen y la de destino libre
   *    desde su suelo hasta la altura de origen.
   */
  const edge = (ca: number, ya: number, cb: number, yb: number, di: number, dk: number, d: number): boolean => {
    const dy = yb - ya;
    if (Math.abs(dy) <= step + 1e-4) return d === 1;
    if (dy > 0) {
      if (!(mantle > 0 && dy <= mantle + 1e-4)) return false;
      for (let t = 0; t < d; t++) {
        const c = t === 0 ? ca : cellAt(ca, di, dk, t);
        if (c < 0 || blockedIn(c, yb + 0.02, yb + H)) return false;
      }
      return true;
    }
    for (let t = 1; t < d; t++) {
      const c = cellAt(ca, di, dk, t);
      if (c < 0 || blockedIn(c, ya + step, ya + H)) return false;
    }
    return !blockedIn(cb, yb + step, ya + H);
  };

  const locate = (p: Vec3, tolDown = 0.7, tolUp = 0.15): number => {
    const i = Math.floor((p.x - ox) / cell);
    const k = Math.floor((p.z - oz) / cell);
    let best = -1;
    let bestD = Infinity;
    for (let di = -1; di <= 1; di++) {
      for (let dk = -1; dk <= 1; dk++) {
        const ii = i + di;
        const kk = k + dk;
        if (ii < 0 || kk < 0 || ii >= nx || kk >= nz) continue;
        const ci = ii * nz + kk;
        const fl = floors[ci] as number[];
        const ids = nodeIds[ci] as number[];
        fl.forEach((y, j) => {
          if (y > p.y + tolUp || y < p.y - tolDown) return;
          const d = Math.abs(y - p.y) + (Math.abs(di) + Math.abs(dk)) * 0.01;
          if (d < bestD) {
            bestD = d;
            best = ids[j] as number;
          }
        });
      }
    }
    return best;
  };

  const bfs = (start: number, reverse: boolean): Uint8Array => {
    const seen = new Uint8Array(N);
    if (start < 0) return seen;
    const queue = new Int32Array(N);
    let qh = 0;
    let qt = 0;
    queue[qt++] = start;
    seen[start] = 1;
    while (qh < qt) {
      const n = queue[qh++] as number;
      const c = nodeCell[n] as number;
      const y = nodeY[n] as number;
      for (const [di, dk] of DIRS) {
        for (let d = 1; d <= reach; d++) {
          const nc = cellAt(c, di, dk, d);
          if (nc < 0) break;
          const ids = nodeIds[nc] as number[];
          const fl = floors[nc] as number[];
          for (let j = 0; j < ids.length; j++) {
            const m = ids[j] as number;
            if (seen[m]) continue;
            const my = fl[j] as number;
            // en inverso, el movimiento va de m (en nc) a n (en c): dirección opuesta.
            const ok = reverse ? edge(nc, my, c, y, -di, -dk, d) : edge(c, y, nc, my, di, dk, d);
            if (ok) {
              seen[m] = 1;
              queue[qt++] = m;
            }
          }
        }
      }
    }
    return seen;
  };

  const rootNode = locate(root);
  const fw = bfs(rootNode, false);
  const bw = bfs(rootNode, true);
  const main = new Uint8Array(N);
  for (let n = 0; n < N; n++) main[n] = fw[n] && bw[n] ? 1 : 0;

  // Regiones aisladas (conectividad no dirigida entre nodos fuera de la principal).
  const isolated: Region[] = [];
  const mark = new Uint8Array(N);
  for (let s = 0; s < N; s++) {
    if (main[s] || mark[s]) continue;
    const stack = [s];
    mark[s] = 1;
    const reg: Region = { size: 0, area: 0, minY: Infinity, maxY: -Infinity, min: { x: Infinity, z: Infinity }, max: { x: -Infinity, z: -Infinity } };
    while (stack.length) {
      const n = stack.pop() as number;
      const c = nodeCell[n] as number;
      const y = nodeY[n] as number;
      reg.size++;
      reg.minY = Math.min(reg.minY, y);
      reg.maxY = Math.max(reg.maxY, y);
      const x = ox + (Math.floor(c / nz) + 0.5) * cell;
      const z = oz + ((c % nz) + 0.5) * cell;
      reg.min.x = Math.min(reg.min.x, x);
      reg.min.z = Math.min(reg.min.z, z);
      reg.max.x = Math.max(reg.max.x, x);
      reg.max.z = Math.max(reg.max.z, z);
      for (const [di, dk] of DIRS) {
        const nc = cellAt(c, di, dk, 1);
        if (nc < 0) continue;
        const ids = nodeIds[nc] as number[];
        const fl = floors[nc] as number[];
        for (let j = 0; j < ids.length; j++) {
          const m = ids[j] as number;
          if (main[m] || mark[m]) continue;
          if (Math.abs((fl[j] as number) - y) <= step + 1e-4) {
            mark[m] = 1;
            stack.push(m);
          }
        }
      }
    }
    reg.area = reg.size * cell * cell;
    isolated.push(reg);
  }
  isolated.sort((a, b) => b.size - a.size);

  return { cell, nx, nz, ox, oz, floors, nodeIds, nodeCount: N, mainComponent: main, reachable: fw, locate, isolated, nodeY, nodeCell };
}

/**
 * Comprueba que todos los spawns y objetivos están en la misma componente fuertemente conexa
 * caminando (sin encaramarse) que el primer spawn del equipo 0. Devuelve problemas.
 */
export function checkReachability(map: MapDef, o: ConnectivityOptions = {}): string[] {
  const root = map.spawns.find((s) => s.team === 0) ?? map.spawns[0];
  if (!root) return ['sin spawns'];
  const con = analyzeConnectivity(map, root.pos, o);
  const P: string[] = [];
  const check = (p: Vec3, what: string) => {
    const n = con.locate(p);
    if (n < 0) P.push(`${what} ${JSON.stringify(p)}: sin nodo transitable`);
    else if (!con.mainComponent[n]) P.push(`${what} ${JSON.stringify(p)}: inalcanzable desde/hacia el spawn raíz`);
  };
  map.spawns.forEach((s, i) => check(s.pos, `spawn #${i} (equipo ${s.team})`));
  const ob = map.objectives;
  for (const d of ob.domination) check(d.pos, `dominio ${d.id}`);
  for (const d of ob.hardpoints) check(d.pos, `punto móvil ${d.id}`);
  for (const d of ob.bombSites) check(d.pos, `sitio ${d.id}`);
  return P;
}

/**
 * Plano ASCII cenital. Leyenda:
 *  ' ' vacío/caída · '.' suelo transitable al nivel base · ',' escalón (< 0.5 m)
 *  'o' cobertura baja (0.5–1.3 m) · 'O' cobertura media (1.3–2.0 m) · '#' muro/obstáculo alto
 *  '1'..'9' superficie transitable elevada (altura redondeada, m) · 'u' superficie bajo el nivel base
 *  '~' cristal/barandilla · 'S'/'N' spawns equipo 0/1 · '+' spawn FFA · 'A','B','C' dominio
 */
export function asciiMap(map: MapDef, cell = 1, baseY = 0): string {
  const { bounds } = map;
  const nx = Math.ceil((bounds.max.x - bounds.min.x) / cell);
  const nz = Math.ceil((bounds.max.z - bounds.min.z) / cell);
  const solids = map.boxes.filter((b) => collides(b) && b.tag !== 'boundary' && b.tag !== 'roof');
  const rows: string[][] = [];
  for (let k = 0; k < nz; k++) rows.push(new Array<string>(nx).fill(' '));
  const con = analyzeConnectivity(map, map.spawns[0]?.pos ?? { x: 0, y: 0, z: 0 }, { cell: cell / 2 });
  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nz; k++) {
      const cx = bounds.min.x + (i + 0.5) * cell;
      const cz = bounds.min.z + (k + 0.5) * cell;
      let top = -Infinity;
      let topBox: MapBox | undefined;
      for (const b of solids) {
        if (cx < b.min.x || cx > b.max.x || cz < b.min.z || cz > b.max.z) continue;
        if (b.max.y > top) {
          top = b.max.y;
          topBox = b;
        }
      }
      let ch = ' ';
      if (topBox) {
        const h = top - baseY;
        // ¿existe un nodo transitable a la altura del tope?
        const n = con.locate({ x: cx, y: top, z: cz }, 0.05, 0.05);
        const walk = n >= 0;
        if (topBox.blocksBullets === false && topBox.tag !== 'platform') ch = '~';
        else if (walk && Math.abs(h) < 0.05) ch = '.';
        else if (walk && h < -0.05) ch = 'u';
        else if (walk && h < 0.5) ch = ',';
        else if (walk && h >= 1.3) ch = String(Math.min(9, Math.max(1, Math.round(h))));
        else if (Math.abs(h) < 0.05) ch = '.';
        else if (h < -0.05) ch = 'u';
        else if (h < 0.5) ch = ',';
        else if (h < 1.3) ch = 'o';
        else if (h < 2.0) ch = 'O';
        else ch = '#';
      }
      (rows[nz - 1 - k] as string[])[i] = ch;
    }
  }
  const put = (p: Vec3, c: string) => {
    const i = Math.floor((p.x - bounds.min.x) / cell);
    const k = Math.floor((p.z - bounds.min.z) / cell);
    if (i < 0 || k < 0 || i >= nx || k >= nz) return;
    (rows[nz - 1 - k] as string[])[i] = c;
  };
  for (const s of map.spawns) put(s.pos, s.team === 0 ? 'S' : s.team === 1 ? 'N' : '+');
  for (const d of map.objectives.domination) put(d.pos, d.id);
  return rows.map((r) => r.join('')).join('\n');
}

export interface Sightline {
  length: number;
  from: Vec3;
  to: Vec3;
}

/** Intersección rayo-AABB (método de slabs). Devuelve t de entrada o Infinity. */
function rayBox(o: Vec3, d: Vec3, b: MapBox, tMax: number): number {
  let t0 = 0;
  let t1 = tMax;
  for (const ax of ['x', 'y', 'z'] as const) {
    const od = d[ax];
    const oo = o[ax];
    if (Math.abs(od) < 1e-9) {
      if (oo < b.min[ax] || oo > b.max[ax]) return Infinity;
      continue;
    }
    let ta = (b.min[ax] - oo) / od;
    let tb = (b.max[ax] - oo) / od;
    if (ta > tb) [ta, tb] = [tb, ta];
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return Infinity;
  }
  return t0;
}

/**
 * Líneas de visión horizontales más largas a altura de ojos (1.6 m) desde puntos transitables de la
 * componente principal (rejilla de `step` m, `dirs` direcciones). Bloquean la vista las cajas con
 * colisión y blocksSight !== false (cristal y barandillas no bloquean). Ordenadas de mayor a menor.
 */
export function longestSightlines(map: MapDef, o: { step?: number; dirs?: number; top?: number } = {}): Sightline[] {
  const step = o.step ?? 2;
  const dirs = o.dirs ?? 16;
  const blockers = map.boxes.filter((b) => collides(b) && (b.blocksSight ?? b.blocksBullets ?? true) !== false);
  const root = map.spawns.find((s) => s.team === 0)?.pos ?? map.spawns[0]?.pos;
  if (!root) return [];
  const con = analyzeConnectivity(map, root, { cell: 0.5 });
  const lines: Sightline[] = [];
  const { bounds } = map;
  const maxLen = Math.hypot(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z);
  for (let x = bounds.min.x + step / 2; x < bounds.max.x; x += step) {
    for (let z = bounds.min.z + step / 2; z < bounds.max.z; z += step) {
      const i = Math.floor((x - con.ox) / con.cell);
      const k = Math.floor((z - con.oz) / con.cell);
      if (i < 0 || k < 0 || i >= con.nx || k >= con.nz) continue;
      const ci = i * con.nz + k;
      const fl = con.floors[ci] as number[];
      const ids = con.nodeIds[ci] as number[];
      fl.forEach((y, j) => {
        if (!con.mainComponent[ids[j] as number]) return;
        const org = { x, y: y + 1.6, z };
        for (let a = 0; a < dirs; a++) {
          const ang = (a / dirs) * Math.PI * 2;
          const d = { x: Math.sin(ang), y: 0, z: Math.cos(ang) };
          let t = maxLen;
          for (const b of blockers) {
            const tt = rayBox(org, d, b, t);
            if (tt < t) t = tt;
          }
          lines.push({ length: t, from: org, to: { x: org.x + d.x * t, y: org.y, z: org.z + d.z * t } });
        }
      });
    }
  }
  lines.sort((p, q) => q.length - p.length);
  return lines.slice(0, o.top ?? 10);
}
