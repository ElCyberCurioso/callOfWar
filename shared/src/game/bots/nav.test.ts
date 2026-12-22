import { describe, it, expect } from 'vitest';
import type { MapDef } from '../../types/map';
import { MAP as foundry } from '../../maps/foundry';
import { MAP as skyline } from '../../maps/skyline';
import { MAP as whiteout } from '../../maps/whiteout';
import { MAP as terminal09 } from '../../maps/terminal09';
import { MAP as mirage } from '../../maps/mirage';
import { MAP as blackcurrent } from '../../maps/blackcurrent';
import { EDGE_DROP, EDGE_WALK, findPath, getNavGraph, nearestNode, reachableFrom, smoothPath } from './nav';

const MAPS: MapDef[] = [foundry, skyline, whiteout, terminal09, mirage, blackcurrent];

describe('bot navigation graph', () => {
  for (const map of MAPS) {
    describe(map.id, () => {
      const g = getNavGraph(map);

      it('builds a graph with cover nodes (cached)', () => {
        expect(g.count).toBeGreaterThan(200);
        expect(g.coverNodes.length).toBeGreaterThan(20);
        expect(getNavGraph(map)).toBe(g);
      });

      it('every spawn maps to a nav node', () => {
        const missing = map.spawns.filter((s) => nearestNode(g, s.pos) < 0).map((s) => s.pos);
        expect(missing).toEqual([]);
      });

      it('team spawns reach all objectives and the other team spawns (and back)', () => {
        const objectives = [...map.objectives.domination, ...map.objectives.hardpoints, ...map.objectives.bombSites];
        const problems: string[] = [];
        for (const team of [0, 1] as const) {
          const own = map.spawns.filter((s) => s.team === team);
          const other = map.spawns.filter((s) => s.team === (team === 0 ? 1 : 0));
          for (const s of own) {
            const from = nearestNode(g, s.pos);
            const seen = reachableFrom(g, from);
            for (const o of objectives) {
              const n = nearestNode(g, o.pos, 4);
              if (n < 0 || !seen[n]) problems.push(`team${team} spawn ${JSON.stringify(s.pos)} -> objective ${o.id}`);
            }
            for (const t of other) {
              const n = nearestNode(g, t.pos);
              if (n < 0 || !seen[n]) problems.push(`team${team} spawn ${JSON.stringify(s.pos)} -> spawn ${JSON.stringify(t.pos)}`);
            }
          }
        }
        // Dynamic (-1) spawns must be able to reach the map objectives too.
        for (const s of map.spawns.filter((x) => x.team === -1)) {
          const seen = reachableFrom(g, nearestNode(g, s.pos));
          const n = nearestNode(g, (map.objectives.domination[1] ?? map.objectives.domination[0])!.pos, 4);
          if (n < 0 || !seen[n]) problems.push(`dynamic spawn ${JSON.stringify(s.pos)} -> dom B`);
        }
        expect(problems).toEqual([]);
      });

      it('A* finds a smoothed path between the team spawns', () => {
        const a = map.spawns.find((s) => s.team === 0)!;
        const b = map.spawns.find((s) => s.team === 1)!;
        const path = findPath(g, nearestNode(g, a.pos), nearestNode(g, b.pos));
        expect(path).not.toBeNull();
        const sm = smoothPath(g, path!);
        expect(sm.length).toBeLessThanOrEqual(path!.length);
        expect(sm[0]).toBe(path![0]);
        expect(sm[sm.length - 1]).toBe(path![path!.length - 1]);
      });

      it('drop-downs are one-way (no walk edge back up)', () => {
        let drops = 0;
        for (let i = 0; i < g.count; i++) {
          for (let k = g.edgeStart[i]!; k < g.edgeStart[i + 1]!; k++) {
            if (g.edgeKind[k] !== EDGE_DROP) continue;
            drops++;
            const j = g.edgeTo[k]!;
            for (let q = g.edgeStart[j]!; q < g.edgeStart[j + 1]!; q++) {
              if (g.edgeTo[q] === i) expect(g.edgeKind[q]).not.toBe(EDGE_WALK);
            }
          }
        }
        expect(drops).toBeGreaterThanOrEqual(0);
      });
    });
  }
});
