/**
 * Dev-page extras: effect test keys, entity + zone showcase, optional avatar / weapon showcase
 * (dynamic imports of the models agent's modules, guarded with try/catch).
 *
 *   F  burst: muzzle flash + tracer + impact (surface from the hit box) + casing
 *   G  explosion at the crosshair (cycles frag / airstrike / incendiary / emp / flash / stun / small)
 *   H  smoke grenade cloud      K  fire area      L  EMP wave / recon pulse (alternating)
 *   J  entity + zone showcase toggle (R flips ally/enemy)
 *   N  avatar showcase (if render/avatar.ts exists)      M  weapon rack (if render/weaponModel.ts exists)
 * Side-effect free on import (core/adapters globs render/**).
 */
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { Scene } from '@babylonjs/core/scene';
import type { EntityKind, EntityState, ZoneState } from '@zf/shared/types/game';
import type { MapBox, MapDef, SurfaceType } from '@zf/shared/types/map';
import type { AssetManager } from '../../engine/assets';
import type { GraphicsSettings } from '../../engine/graphicsSettings';
import { EffectsManager, type ExplosionKind } from '../effects';
import { EntityVisuals, ZoneVisuals, type Relation } from '../entities';
import type { MapVisual } from '../mapRenderer';
import { sampleGround } from '../sceneRegistry';

const EXPLOSIONS: ExplosionKind[] = ['frag', 'airstrike', 'incendiary', 'emp', 'flash', 'stun', 'small'];

interface Hit {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  surface: SurfaceType;
  dist: number;
}

interface ShowItem {
  id: number;
  kind: EntityKind;
  x: number;
  y: number;
  z: number;
  rel: Relation;
  state: number;
}

interface AvatarLike {
  update(dtMs: number, st: unknown): void;
  dispose(): void;
  setWeapon?(def: unknown): void;
}

export class DemoExtras {
  weatherOn = true;
  readonly effects: EffectsManager;
  readonly entities: EntityVisuals;
  readonly zones: ZoneVisuals;
  private map: MapDef | null = null;
  private boxes: MapBox[] = [];
  private expIdx = 0;
  private waveToggle = false;
  private lastAction = '';
  private burst = 0;
  private burstT = 0;
  private time = 0;
  // showcase
  private showOn = false;
  private flip = false;
  private items: ShowItem[] = [];
  private center = new Vector3();
  private right = new Vector3(1, 0, 0);
  private fwd = new Vector3(0, 0, 1);
  private snapAcc = 0;
  private readonly st: EntityState = { id: 0, kind: 'frag', owner: 0, team: 0, pos: { x: 0, y: 0, z: 0 } };
  private zoneStates: ZoneState[] = [];
  // avatars / weapons (other agent's modules)
  private avatars: Array<{ a: AvatarLike; x: number; z: number; r: number; ph: number }> = [];
  private weaponRoot: TransformNode | null = null;
  private weaponDisposers: Array<() => void> = [];

  constructor(
    readonly scene: Scene,
    readonly assets: AssetManager,
    private gfx: GraphicsSettings,
    readonly camera: Camera,
  ) {
    this.effects = new EffectsManager(scene, assets, gfx);
    this.entities = new EntityVisuals(scene, assets, gfx);
    this.zones = new ZoneVisuals(scene, gfx);
  }

  setMap(map: MapDef, _visual: MapVisual): void {
    this.map = map;
    this.boxes = map.boxes.filter((b) => (b.blocksBullets ?? b.collide ?? true) || b.visible !== false);
    this.effects.clear();
    this.entities.prewarm();
    this.effects.prewarm();
    if (this.showOn) this.toggleShowcase();
  }

  setGraphics(gfx: GraphicsSettings): void {
    this.gfx = gfx;
    this.effects.setGraphics(gfx);
    this.entities.setGraphics(gfx);
    this.zones.setGraphics(gfx);
  }

  // ------------------------------------------------------------------ raycast vs map boxes

  private ray(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxD = 200): Hit | null {
    let best: Hit | null = null;
    let bestT = maxD;
    for (const b of this.boxes) {
      let t0 = 0,
        t1 = bestT,
        axis = -1,
        sign = 0;
      const o = [ox, oy, oz],
        d = [dx, dy, dz],
        mn = [b.min.x, b.min.y, b.min.z],
        mx = [b.max.x, b.max.y, b.max.z];
      let ok = true;
      for (let i = 0; i < 3; i++) {
        const di = d[i] as number;
        const oi = o[i] as number;
        if (Math.abs(di) < 1e-9) {
          if (oi < (mn[i] as number) || oi > (mx[i] as number)) {
            ok = false;
            break;
          }
          continue;
        }
        let ta = ((mn[i] as number) - oi) / di;
        let tb = ((mx[i] as number) - oi) / di;
        let s = -1;
        if (ta > tb) {
          const tmp = ta;
          ta = tb;
          tb = tmp;
          s = 1;
        }
        if (ta > t0) {
          t0 = ta;
          axis = i;
          sign = s;
        }
        if (tb < t1) t1 = tb;
        if (t0 > t1) {
          ok = false;
          break;
        }
      }
      if (!ok || axis < 0 || t0 >= bestT) continue;
      bestT = t0;
      best = {
        x: ox + dx * t0,
        y: oy + dy * t0,
        z: oz + dz * t0,
        nx: axis === 0 ? sign : 0,
        ny: axis === 1 ? sign : 0,
        nz: axis === 2 ? sign : 0,
        surface: b.surface,
        dist: t0,
      };
    }
    return best;
  }

  private aim(spread = 0): { o: Vector3; d: Vector3; hit: Hit | null } {
    const o = this.camera.globalPosition.clone();
    const d = this.camera.getDirection(Vector3.Forward());
    if (spread > 0) {
      d.x += (Math.random() - 0.5) * spread;
      d.y += (Math.random() - 0.5) * spread;
      d.z += (Math.random() - 0.5) * spread;
      d.normalize();
    }
    return { o, d, hit: this.ray(o.x, o.y, o.z, d.x, d.y, d.z) };
  }

  private target(): Vector3 {
    const { o, d, hit } = this.aim();
    if (hit) return new Vector3(hit.x + hit.nx * 0.2, hit.y + hit.ny * 0.2, hit.z + hit.nz * 0.2);
    const p = o.add(d.scale(15));
    const g = sampleGround(this.scene, p.x, p.z, p.y + 2);
    if (Number.isFinite(g)) p.y = g;
    return p;
  }

  /** Crosshair target dropped to the ground below it (grenades land on the floor). */
  private groundTarget(): Vector3 {
    const p = this.target();
    const g = sampleGround(this.scene, p.x, p.z, p.y + 0.3);
    if (Number.isFinite(g) && p.y - g < 30) p.y = g;
    return p;
  }

  private fireOne(): void {
    const { o, d, hit } = this.aim(this.burst > 0 ? 0.025 : 0.004);
    const r = this.camera.getDirection(Vector3.Right());
    const muzzle = o.add(d.scale(0.7)).add(r.scale(0.16)).add(new Vector3(0, -0.12, 0));
    this.effects.muzzleFlash(muzzle, d, { big: false });
    const end = hit ? new Vector3(hit.x, hit.y, hit.z) : o.add(d.scale(120));
    this.effects.tracer(muzzle, end);
    if (hit) this.effects.impact(end, { x: hit.nx, y: hit.ny, z: hit.nz }, hit.surface);
    this.effects.shell(o.add(d.scale(0.4)).add(r.scale(0.2)).add(new Vector3(0, -0.15, 0)), r.add(new Vector3(0, 0.3, 0)).normalize());
    this.lastAction = hit ? `impact ${hit.surface} @ ${hit.dist.toFixed(1)} m` : 'miss';
  }

  onKey(code: string): void {
    switch (code) {
      case 'KeyF':
        this.burst = 6;
        this.burstT = 0;
        break;
      case 'KeyG': {
        const kind = EXPLOSIONS[this.expIdx++ % EXPLOSIONS.length] as ExplosionKind;
        const p = this.target();
        const radius = kind === 'airstrike' ? 6 : kind === 'small' ? 2 : kind === 'emp' ? 8 : 5;
        this.effects.explosion(p, radius, kind, 7000);
        this.lastAction = `explosion ${kind}`;
        break;
      }
      case 'KeyH':
        this.effects.smoke(this.groundTarget(), 6, 12000);
        this.lastAction = 'smoke 6 m / 12 s';
        break;
      case 'KeyK':
        this.effects.fire(this.groundTarget(), 3, 8000);
        this.lastAction = 'fire 3 m / 8 s';
        break;
      case 'KeyL': {
        const p = this.target();
        this.waveToggle = !this.waveToggle;
        if (this.waveToggle) this.effects.empWave(p, 8);
        else this.effects.reconPulse(p, 25);
        this.lastAction = this.waveToggle ? 'emp wave' : 'recon pulse';
        break;
      }
      case 'KeyJ':
        this.toggleShowcase();
        break;
      case 'KeyR':
        this.flip = !this.flip;
        break;
      case 'KeyN':
        void this.toggleAvatars();
        break;
      case 'KeyM':
        void this.toggleWeapons();
        break;
    }
  }

  // ------------------------------------------------------------------ entity showcase

  private toggleShowcase(): void {
    this.showOn = !this.showOn;
    this.items = [];
    this.entities.clear();
    this.zones.clear();
    this.zones.setBombSites(null);
    this.zoneStates = [];
    if (!this.showOn) return;
    const cam = this.camera;
    const f = cam.getDirection(Vector3.Forward());
    f.y = 0;
    if (f.lengthSquared() < 1e-6) f.set(0, 0, 1);
    f.normalize();
    this.fwd.copyFrom(f);
    this.right.set(f.z, 0, -f.x);
    const p = cam.globalPosition.add(f.scale(9));
    const g = sampleGround(this.scene, p.x, p.z, cam.globalPosition.y + 1);
    p.y = Number.isFinite(g) ? g : cam.globalPosition.y - 1.7;
    this.center.copyFrom(p);
    const rows: EntityKind[][] = [
      ['frag', 'sticky', 'prox_mine', 'remote_charge', 'incendiary', 'smoke', 'flash', 'stun', 'emp', 'motion_sensor', 'decoy'],
      ['barrier', 'med_station', 'supply_box', 'holo_decoy', 'ping_marker', 'dog_tag', 'bomb', 'auto_turret'],
      ['jammer_field', 'scout_drone', 'combat_drone', 'strike_marker', 'supply_drop', 'gunship'],
    ];
    const spacing = [1.2, 3.2, 7];
    let id = 1000;
    rows.forEach((row, ri) => {
      const sp = spacing[ri] as number;
      const dz = ri === 0 ? -2 : ri === 1 ? 2 : 9;
      row.forEach((kind, i) => {
        const off = (i - (row.length - 1) / 2) * sp;
        const x = p.x + this.right.x * off + f.x * dz;
        const z = p.z + this.right.z * off + f.z * dz;
        const gy = sampleGround(this.scene, x, z, p.y + 3);
        const y = Number.isFinite(gy) ? gy : p.y;
        this.items.push({ id: id++, kind, x, y, z, rel: i % 2 ? 'enemy' : 'ally', state: 0 });
      });
    });
    // a thrown grenade arc
    this.items.push({ id: id++, kind: 'frag', x: p.x, y: p.y, z: p.z, rel: 'enemy', state: -1 });
    // zones around the showcase + map bomb sites
    const zr = 4.5;
    const mk = (zid: string, ox: number, oz: number): ZoneState => {
      const x = p.x + this.right.x * ox + f.x * oz;
      const z = p.z + this.right.z * ox + f.z * oz;
      const gy = sampleGround(this.scene, x, z, p.y + 3);
      return { id: zid, pos: { x, y: Number.isFinite(gy) ? gy : p.y, z }, radius: zr, owner: -1, capturingTeam: -1, progress: 0, contested: false, active: true };
    };
    this.zoneStates = [mk('A', -14, 4), mk('B', 0, 18), mk('C', 14, 4)];
    if (this.map) this.zones.setBombSites(this.map.objectives.bombSites);
    this.snapAcc = 1;
  }

  private snapshot(dtMs: number): void {
    const t = this.time;
    const st = this.st;
    for (const it of this.items) {
      st.id = it.id;
      st.kind = it.kind;
      st.team = 0;
      st.pos.x = it.x;
      st.pos.y = it.y;
      st.pos.z = it.z;
      st.yaw = Math.atan2(-this.fwd.x, -this.fwd.z);
      st.pitch = 0;
      st.state = 1;
      st.hp = undefined;
      st.maxHp = undefined;
      st.timeLeftMs = undefined;
      const rel: Relation = this.flip ? (it.rel === 'ally' ? 'enemy' : 'ally') : it.rel;
      switch (it.kind) {
        case 'frag':
        case 'sticky':
        case 'stun':
        case 'incendiary':
        case 'smoke':
        case 'flash':
        case 'emp':
        case 'decoy':
          st.pos.y = it.y + 0.05;
          st.state = it.kind === 'decoy' ? 1 : 0;
          if (it.state === -1) {
            // throw arc every 2.4 s
            const k = (t % 2.4) / 1.4;
            const kk = Math.min(1, k);
            const L = 12;
            st.pos.x = it.x - this.fwd.x * 6 + this.fwd.x * L * kk + this.right.x * 6;
            st.pos.z = it.z - this.fwd.z * 6 + this.fwd.z * L * kk + this.right.z * 6;
            st.pos.y = it.y + 1.6 + 6 * kk - 7.5 * kk * kk + 0.05;
            if (k >= 1) st.pos.y = it.y + 0.05;
          }
          break;
        case 'prox_mine':
          st.state = Math.floor(t / 3) % 3 === 2 ? 3 : 2;
          break;
        case 'remote_charge':
        case 'motion_sensor':
          st.state = 2;
          st.pos.y = it.y + (it.kind === 'remote_charge' ? 0.03 : 0);
          break;
        case 'barrier':
          st.maxHp = 300;
          st.hp = 300 * (1 - ((t / 9) % 1));
          break;
        case 'holo_decoy':
          st.yaw = t * 0.5;
          break;
        case 'dog_tag':
          st.pos.y = it.y + 0.9;
          break;
        case 'bomb':
          st.state = 2;
          st.timeLeftMs = 40000 - ((t * 1000 * 4) % 40000);
          break;
        case 'auto_turret':
          st.yaw = Math.sin(t * 0.8) * 1.2;
          st.pitch = Math.sin(t * 1.3) * 0.35;
          break;
        case 'scout_drone':
        case 'combat_drone': {
          const r = it.kind === 'scout_drone' ? 3 : 4;
          const a = t * 0.6 + (it.kind === 'scout_drone' ? 0 : PI_HALF);
          st.pos.x = it.x + Math.cos(a) * r;
          st.pos.z = it.z + Math.sin(a) * r;
          st.pos.y = it.y + (it.kind === 'scout_drone' ? 5 : 4);
          st.yaw = Math.atan2(-Math.sin(a), Math.cos(a));
          break;
        }
        case 'strike_marker':
          break;
        case 'supply_drop': {
          const k = (t % 9) / 3;
          st.state = k < 1 ? 5 : 1;
          st.pos.y = k < 1 ? it.y + 25 * (1 - k * k) : it.y;
          break;
        }
        case 'gunship': {
          const a = t * ((Math.PI * 2) / 24);
          st.pos.x = this.center.x + Math.cos(a) * 30;
          st.pos.z = this.center.z + Math.sin(a) * 30;
          st.pos.y = this.center.y + 32;
          st.yaw = a + Math.PI;
          break;
        }
        case 'jammer_field':
          st.pos.x = it.x + this.fwd.x * 10;
          st.pos.z = it.z + this.fwd.z * 10;
          break;
      }
      this.entities.upsert(st, rel, dtMs);
    }
    // missile falling on the strike marker every 2 s
    const mk = this.items.find((i) => i.kind === 'strike_marker');
    if (mk) {
      const k = (t % 2) / 0.9;
      if (k < 1) {
        st.id = 99999;
        st.kind = 'strike_missile';
        st.pos.x = mk.x + 1.5;
        st.pos.y = mk.y + 60 * (1 - k) + 0.5;
        st.pos.z = mk.z;
        st.state = 5;
        this.entities.upsert(st, this.flip ? 'ally' : 'enemy', dtMs);
      } else this.entities.remove(99999);
    }
    // zones: A neutral, B ally capturing (cycling), C enemy contested
    const zs = this.zoneStates;
    if (zs.length === 3) {
      const b = zs[1] as ZoneState;
      const prog = (t / 6) % 1.3;
      b.capturingTeam = prog < 1 ? 0 : -1;
      b.progress = Math.min(1, prog);
      b.owner = prog >= 1 ? 0 : -1;
      const c = zs[2] as ZoneState;
      c.owner = 1;
      c.contested = Math.floor(t / 4) % 2 === 0;
      c.capturingTeam = c.contested ? 0 : -1;
      c.progress = c.contested ? (t % 4) / 4 : 0;
    }
  }

  // ------------------------------------------------------------------ avatars / weapons (optional)

  private async toggleAvatars(): Promise<void> {
    if (this.avatars.length) {
      for (const a of this.avatars) a.a.dispose();
      this.avatars = [];
      return;
    }
    try {
      const [av, cos, wp] = await Promise.all([import('../avatar'), import('@zf/shared/content/cosmetics'), import('@zf/shared/content/weapons')]);
      const op = cos.OPERATORS[0];
      if (!op) return;
      const f = this.camera.getDirection(Vector3.Forward());
      const p = this.camera.globalPosition.add(new Vector3(f.x, 0, f.z).normalize().scale(6));
      const rels: Relation[] = ['ally', 'enemy', 'self'];
      rels.forEach((rel, i) => {
        const operator = cos.OPERATORS[i % cos.OPERATORS.length] ?? op;
        const a = new av.PlayerAvatar(this.scene, this.assets, { ...cos.DEFAULT_COSMETICS, operator: operator.id }, operator, rel) as unknown as AvatarLike;
        const w = wp.WEAPONS[i * 3 % wp.WEAPONS.length];
        if (w && a.setWeapon) a.setWeapon(w);
        this.avatars.push({ a, x: p.x + (i - 1) * 2.5, z: p.z, r: 1.6 + i * 0.6, ph: i * 2 });
      });
      this.lastAction = 'avatars: walking circles';
    } catch (e) {
      console.warn('[renderDemo] avatar showcase unavailable', e);
      this.lastAction = 'avatar module unavailable';
    }
  }

  private updateAvatars(dtMs: number): void {
    if (!this.avatars.length) return;
    const t = this.time;
    for (const v of this.avatars) {
      const a = t * 0.5 + v.ph;
      const x = v.x + Math.cos(a) * v.r;
      const z = v.z + Math.sin(a) * v.r;
      const gy = sampleGround(this.scene, x, z, this.camera.globalPosition.y + 2);
      const speed = v.r * 0.5;
      v.a.update(dtMs, {
        pos: { x, y: Number.isFinite(gy) ? gy : this.center.y, z },
        yaw: Math.atan2(-Math.sin(a), Math.cos(a)),
        pitch: Math.sin(t * 0.7) * 0.2,
        stance: 0,
        speed,
        localVel: { fwd: speed, right: 0 },
        sprinting: false,
        sliding: false,
        airborne: false,
        ads: false,
        reloading: false,
        alive: true,
        visible: true,
      });
    }
  }

  private async toggleWeapons(): Promise<void> {
    if (this.weaponRoot) {
      for (const d of this.weaponDisposers) d();
      this.weaponDisposers = [];
      this.weaponRoot.dispose();
      this.weaponRoot = null;
      return;
    }
    try {
      const [wm, wp] = await Promise.all([import('../weaponModel'), import('@zf/shared/content/weapons')]);
      const root = new TransformNode('demo:weapons', this.scene);
      const f = this.camera.getDirection(Vector3.Forward());
      const h = new Vector3(f.x, 0, f.z).normalize();
      const r = new Vector3(h.z, 0, -h.x);
      const base = this.camera.globalPosition.add(h.scale(2.2));
      const list = wp.WEAPONS.slice(0, 12);
      list.forEach((def, i) => {
        const m = wm.buildWeaponMesh(this.scene, def, [], null, this.assets, { lod: 0 });
        const col = i % 6;
        const row = Math.floor(i / 6);
        m.root.parent = root;
        m.root.position.copyFrom(base.add(r.scale((col - 2.5) * 0.75)).add(new Vector3(0, -0.15 - row * 0.45, 0)));
        m.root.rotation.y = Math.atan2(r.x, r.z);
        const disp = (m as unknown as { dispose?: () => void }).dispose;
        if (disp) this.weaponDisposers.push(() => disp.call(m));
      });
      this.weaponRoot = root;
      this.lastAction = `weapon rack: ${list.length}`;
    } catch (e) {
      console.warn('[renderDemo] weapon showcase unavailable', e);
      this.lastAction = 'weapon module unavailable';
    }
  }

  // ------------------------------------------------------------------ frame

  update(dtMs: number): void {
    this.time += dtMs / 1000;
    if (this.burst > 0) {
      this.burstT -= dtMs;
      if (this.burstT <= 0) {
        this.fireOne();
        this.burst--;
        this.burstT = 95;
      }
    }
    if (this.showOn) {
      this.snapAcc += dtMs;
      if (this.snapAcc >= 50) {
        this.snapshot(this.snapAcc);
        this.snapAcc = 0;
      }
      this.zones.update(this.zoneStates, 0, dtMs);
    }
    this.entities.update(dtMs);
    this.effects.update(dtMs);
    this.updateAvatars(dtMs);
  }

  particleCount(): number {
    return this.effects.particleCount();
  }

  statusLine(): string {
    const ent = this.entities.count;
    return `fx ${this.lastAction || '-'}  entities ${ent} (${this.entities.drawCalls()} dc)  smoke@cam ${this.effects
      .smokeDensityAt(this.camera.globalPosition.x, this.camera.globalPosition.y, this.camera.globalPosition.z)
      .toFixed(2)}${this.flip ? '  [flipped]' : ''}`;
  }

  dispose(): void {
    this.effects.dispose();
    this.entities.dispose();
    this.zones.dispose();
    for (const a of this.avatars) a.a.dispose();
    this.avatars = [];
    for (const d of this.weaponDisposers) d();
    this.weaponRoot?.dispose();
    void this.gfx;
  }
}

const PI_HALF = Math.PI / 2;
