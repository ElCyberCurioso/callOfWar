import type { MapBox, MapDef, ObjectivePoint } from '../types/map';
import type { AABB, Vec3 } from '../types/math';

/**
 * Validación estática de un MapDef. Fuerza bruta sobre cajas (sin depender de shared/src/sim).
 * Devuelve la lista de problemas encontrados ([] = mapa válido).
 */

export const MAP_LIMITS = {
  maxBoxes: 600,
  maxLights: 12,
  minTeamSpawns: 8,
  minFfaSpawns: 12,
  minHardpoints: 4,
  /** Hull del jugador: 0.7 × 1.8 × 0.7. */
  playerHalfWidth: 0.35,
  playerHeight: 1.8,
  headroom: 2.0,
  /** Distancia mínima del centro del spawn a cualquier muro/obstáculo. */
  spawnWallClearance: 0.6,
  /** Distancia máxima de caída bajo un spawn hasta el suelo. */
  spawnMaxDrop: 0.6,
  objectiveMaxDrop: 1.0,
  /** Extensión máxima de los límites por tamaño de mapa (metros en X/Z). */
  maxExtent: { small: 64, medium: 96 } as Record<'small' | 'medium', number>,
} as const;

const EPS = 1e-4;

const isFiniteVec = (p: Vec3) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);

export const collides = (b: MapBox) => b.collide !== false;

/** Solape estricto (interiores) entre una caja y un AABB. */
export function overlaps(b: { min: Vec3; max: Vec3 }, a: AABB): boolean {
  return (
    b.min.x < a.max.x - EPS &&
    b.max.x > a.min.x + EPS &&
    b.min.y < a.max.y - EPS &&
    b.max.y > a.min.y + EPS &&
    b.min.z < a.max.z - EPS &&
    b.max.z > a.min.z + EPS
  );
}

export function insideBounds(p: Vec3, bounds: AABB, margin = 0): boolean {
  return (
    p.x >= bounds.min.x + margin &&
    p.x <= bounds.max.x - margin &&
    p.y >= bounds.min.y &&
    p.y <= bounds.max.y &&
    p.z >= bounds.min.z + margin &&
    p.z <= bounds.max.z - margin
  );
}

/** Caja colisionable con cara superior en [y - maxDrop, y + 0.05] bajo el punto (x,z). */
export function supportBelow(boxes: MapBox[], p: Vec3, maxDrop: number): MapBox | undefined {
  let best: MapBox | undefined;
  for (const b of boxes) {
    if (!collides(b)) continue;
    if (p.x < b.min.x || p.x > b.max.x || p.z < b.min.z || p.z > b.max.z) continue;
    if (b.max.y > p.y + 0.05 || b.max.y < p.y - maxDrop) continue;
    if (!best || b.max.y > best.max.y) best = b;
  }
  return best;
}

function firstOverlap(boxes: MapBox[], a: AABB): MapBox | undefined {
  for (const b of boxes) if (collides(b) && overlaps(b, a)) return b;
  return undefined;
}

const fmt = (p: Vec3) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const boxName = (b: MapBox) => `${b.tag ?? b.material} ${fmt(b.min)}-${fmt(b.max)}`;

function centroid(ps: Vec3[]): Vec3 {
  const n = Math.max(1, ps.length);
  return {
    x: ps.reduce((s, p) => s + p.x, 0) / n,
    y: ps.reduce((s, p) => s + p.y, 0) / n,
    z: ps.reduce((s, p) => s + p.z, 0) / n,
  };
}

const dist2 = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);

export interface ValidateOptions {
  /**
   * false = mapa no multijugador (campo de tiro): no exige cupos de spawns por equipo, objetivos
   * ni duelArea. La geometría, materiales y seguridad de los spawns se validan igual.
   */
  multiplayer?: boolean;
}

export function validateMap(map: MapDef, opts: ValidateOptions = {}): string[] {
  const mp = opts.multiplayer ?? true;
  const P: string[] = [];
  const { bounds } = map;
  const L = MAP_LIMITS;

  // ---- metadatos ----
  if (!map.id || !/^[a-z0-9_]+$/.test(map.id)) P.push(`id inválido: "${map.id}"`);
  if (!map.name) P.push('nombre vacío');
  if (!map.description) P.push('descripción vacía');
  if (!/^#[0-9a-fA-F]{6}$/.test(map.uiColor)) P.push(`uiColor inválido: ${map.uiColor}`);
  if (!isFiniteVec(bounds.min) || !isFiniteVec(bounds.max)) P.push('bounds no finitos');
  if (!(bounds.min.x < bounds.max.x && bounds.min.y < bounds.max.y && bounds.min.z < bounds.max.z)) P.push('bounds con min >= max');
  const ext = Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z);
  if (ext > L.maxExtent[map.size]) P.push(`extensión ${ext} m excesiva para un mapa ${map.size} (máx ${L.maxExtent[map.size]})`);

  // ---- materiales ----
  for (const [k, m] of Object.entries(map.materials)) {
    if (!/^#[0-9a-fA-F]{6}$/.test(m.albedo)) P.push(`material ${k}: albedo inválido ${m.albedo}`);
    if (m.emissive !== undefined && !/^#[0-9a-fA-F]{6}$/.test(m.emissive)) P.push(`material ${k}: emissive inválido`);
    if (m.roughness < 0 || m.roughness > 1 || m.metallic < 0 || m.metallic > 1) P.push(`material ${k}: roughness/metallic fuera de [0,1]`);
    if (m.alpha !== undefined && (m.alpha <= 0 || m.alpha > 1)) P.push(`material ${k}: alpha fuera de (0,1]`);
  }
  if (map.theme.groundMaterial && !map.materials[map.theme.groundMaterial]) {
    P.push(`theme.groundMaterial "${map.theme.groundMaterial}" no existe`);
  }

  // ---- cajas ----
  if (map.boxes.length > L.maxBoxes) P.push(`demasiadas cajas: ${map.boxes.length} > ${L.maxBoxes}`);
  map.boxes.forEach((b, i) => {
    if (!isFiniteVec(b.min) || !isFiniteVec(b.max)) P.push(`caja #${i} con coordenadas no finitas`);
    if (!(b.min.x < b.max.x && b.min.y < b.max.y && b.min.z < b.max.z)) P.push(`caja #${i} (${boxName(b)}) con min >= max`);
    if (!map.materials[b.material]) P.push(`caja #${i}: material "${b.material}" no existe`);
  });
  const solids = map.boxes.filter(collides);

  // ---- luces / props ----
  if (map.lights.length > L.maxLights) P.push(`demasiadas luces: ${map.lights.length} > ${L.maxLights}`);
  map.lights.forEach((l, i) => {
    if (!insideBounds(l.pos, bounds)) P.push(`luz #${i} fuera de límites ${fmt(l.pos)}`);
    if (!(l.range > 0) || !(l.intensity > 0)) P.push(`luz #${i} con rango/intensidad no positivos`);
  });
  map.props.forEach((p, i) => {
    if (!isFiniteVec(p.pos)) P.push(`prop #${i} (${p.kind}) con posición no finita`);
    else if (!insideBounds(p.pos, bounds)) P.push(`prop #${i} (${p.kind}) fuera de límites ${fmt(p.pos)}`);
    if (p.kind === 'sign' && !p.text) P.push(`cartel #${i} sin texto`);
  });

  // ---- tema ----
  const sd = map.theme.sunDir;
  if (!isFiniteVec(sd) || Math.hypot(sd.x, sd.y, sd.z) < 1e-3) P.push('theme.sunDir nulo');
  if (map.theme.fogDensity < 0) P.push('theme.fogDensity negativo');

  // ---- spawns ----
  const byTeam = { 0: [] as Vec3[], 1: [] as Vec3[], [-1]: [] as Vec3[] } as Record<number, Vec3[]>;
  map.spawns.forEach((s, i) => {
    const tag = `spawn #${i} (equipo ${s.team}) ${fmt(s.pos)}`;
    (byTeam[s.team] as Vec3[]).push(s.pos);
    if (!isFiniteVec(s.pos) || !Number.isFinite(s.yaw)) {
      P.push(`${tag}: valores no finitos`);
      return;
    }
    if (!insideBounds(s.pos, bounds, 1)) P.push(`${tag}: fuera de límites`);
    const hw = L.playerHalfWidth;
    const hull: AABB = {
      min: { x: s.pos.x - hw, y: s.pos.y + 0.01, z: s.pos.z - hw },
      max: { x: s.pos.x + hw, y: s.pos.y + L.playerHeight, z: s.pos.z + hw },
    };
    const inside = firstOverlap(solids, hull);
    if (inside) P.push(`${tag}: el jugador solapa ${boxName(inside)}`);
    const head: AABB = { min: { ...hull.min, y: s.pos.y + 0.01 }, max: { ...hull.max, y: s.pos.y + L.headroom } };
    const roof = !inside ? firstOverlap(solids, head) : undefined;
    if (roof) P.push(`${tag}: altura libre < ${L.headroom} m (${boxName(roof)})`);
    const c = L.spawnWallClearance;
    const near: AABB = {
      min: { x: s.pos.x - c, y: s.pos.y + 0.05, z: s.pos.z - c },
      max: { x: s.pos.x + c, y: s.pos.y + L.headroom, z: s.pos.z + c },
    };
    const wall = !inside && !roof ? firstOverlap(solids, near) : undefined;
    if (wall) P.push(`${tag}: a menos de ${c} m de ${boxName(wall)}`);
    if (!supportBelow(solids, s.pos, L.spawnMaxDrop)) P.push(`${tag}: sin suelo a menos de ${L.spawnMaxDrop} m`);
  });
  for (let i = 0; i < map.spawns.length; i++) {
    for (let j = i + 1; j < map.spawns.length; j++) {
      const a = map.spawns[i] as (typeof map.spawns)[number];
      const b = map.spawns[j] as (typeof map.spawns)[number];
      if (Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y, a.pos.z - b.pos.z) < 1.0) {
        P.push(`spawns #${i} y #${j} demasiado juntos`);
      }
    }
  }
  const t0 = byTeam[0] as Vec3[];
  const t1 = byTeam[1] as Vec3[];
  const ffa = byTeam[-1] as Vec3[];
  if (!mp) {
    if (map.spawns.length === 0) P.push('sin spawns');
    return P;
  }
  if (t0.length < L.minTeamSpawns) P.push(`spawns equipo 0: ${t0.length} < ${L.minTeamSpawns}`);
  if (t1.length < L.minTeamSpawns) P.push(`spawns equipo 1: ${t1.length} < ${L.minTeamSpawns}`);
  if (ffa.length < L.minFfaSpawns) P.push(`spawns FFA: ${ffa.length} < ${L.minFfaSpawns}`);
  const c0 = centroid(t0);
  const c1 = centroid(t1);
  if (t0.length && t1.length) {
    const sep = dist2(c0, c1);
    if (sep < ext * 0.45) P.push(`los spawns de equipo están poco separados (${sep.toFixed(1)} m)`);
    let minCross = Infinity;
    for (const a of t0) for (const b of t1) minCross = Math.min(minCross, dist2(a, b));
    if (minCross < 20) P.push(`un spawn del equipo 0 está a ${minCross.toFixed(1)} m de uno del equipo 1 (< 20 m)`);
  }
  if (ffa.length) {
    // Los FFA deben repartirse: no más de la mitad en un mismo cuadrante.
    const cx = (bounds.min.x + bounds.max.x) / 2;
    const cz = (bounds.min.z + bounds.max.z) / 2;
    const q = [0, 0, 0, 0];
    for (const p of ffa) {
      const k = (p.x >= cx ? 1 : 0) + (p.z >= cz ? 2 : 0);
      q[k] = (q[k] as number) + 1;
    }
    if (Math.max(...q) > ffa.length / 2) P.push(`spawns FFA mal repartidos por cuadrantes: ${q.join('/')}`);
  }

  // ---- objetivos ----
  const checkObj = (o: ObjectivePoint, kind: string) => {
    const tag = `${kind} ${o.id} ${fmt(o.pos)}`;
    if (!isFiniteVec(o.pos) || !(o.radius > 0)) {
      P.push(`${tag}: datos inválidos`);
      return;
    }
    if (!insideBounds(o.pos, bounds, 1)) P.push(`${tag}: fuera de límites`);
    if (!supportBelow(solids, o.pos, L.objectiveMaxDrop)) P.push(`${tag}: sin suelo debajo`);
    const probe: AABB = {
      min: { x: o.pos.x - 0.2, y: o.pos.y + 0.05, z: o.pos.z - 0.2 },
      max: { x: o.pos.x + 0.2, y: o.pos.y + 1.6, z: o.pos.z + 0.2 },
    };
    const inside = firstOverlap(solids, probe);
    if (inside) P.push(`${tag}: dentro de ${boxName(inside)}`);
  };
  const { domination, hardpoints, bombSites, duelArea } = map.objectives;
  if (domination.length !== 3) P.push(`dominio necesita exactamente 3 puntos (hay ${domination.length})`);
  else if (domination.map((d) => d.id).join() !== 'A,B,C') P.push('los puntos de dominio deben ser A, B, C en orden');
  if (hardpoints.length < L.minHardpoints) P.push(`punto móvil necesita ≥ ${L.minHardpoints} puntos (hay ${hardpoints.length})`);
  if (bombSites.length !== 2) P.push(`eliminación táctica necesita 2 sitios (hay ${bombSites.length})`);
  else if (bombSites.map((d) => d.id).join() !== 'A,B') P.push('los sitios de bomba deben ser A y B');
  domination.forEach((o) => checkObj(o, 'dominio'));
  hardpoints.forEach((o) => checkObj(o, 'punto móvil'));
  bombSites.forEach((o) => checkObj(o, 'sitio'));
  for (const list of [domination, hardpoints, bombSites]) {
    const ids = list.map((o) => o.id);
    if (new Set(ids).size !== ids.length) P.push(`ids de objetivo repetidos: ${ids.join(',')}`);
  }
  if (t0.length && t1.length && domination.length === 3) {
    const [a, , c] = domination as [ObjectivePoint, ObjectivePoint, ObjectivePoint];
    if (dist2(a.pos, c0) >= dist2(a.pos, c1)) P.push('dominio A debe estar en el lado del equipo 0');
    if (dist2(c.pos, c1) >= dist2(c.pos, c0)) P.push('dominio C debe estar en el lado del equipo 1');
  }
  if (t0.length && t1.length) {
    for (const s of bombSites) {
      if (dist2(s.pos, c1) >= dist2(s.pos, c0)) P.push(`sitio de bomba ${s.id} debe estar en la mitad del equipo 1 (defensor)`);
    }
  }
  if (!duelArea) P.push('falta duelArea');
  else {
    const dx = duelArea.max.x - duelArea.min.x;
    const dz = duelArea.max.z - duelArea.min.z;
    if (dx < 15 || dz < 15 || dx > 36 || dz > 36) P.push(`duelArea de ${dx}×${dz} m fuera de rango (15–36 m)`);
    if (
      duelArea.min.x < bounds.min.x ||
      duelArea.min.z < bounds.min.z ||
      duelArea.max.x > bounds.max.x ||
      duelArea.max.z > bounds.max.z
    ) {
      P.push('duelArea fuera de límites');
    }
    const inDuel = map.spawns.filter(
      (s) =>
        s.pos.x >= duelArea.min.x &&
        s.pos.x <= duelArea.max.x &&
        s.pos.z >= duelArea.min.z &&
        s.pos.z <= duelArea.max.z &&
        s.pos.y >= duelArea.min.y &&
        s.pos.y <= duelArea.max.y,
    );
    if (inDuel.length < 4) P.push(`duelArea contiene ${inDuel.length} spawns (< 4)`);
  }
  return P;
}
