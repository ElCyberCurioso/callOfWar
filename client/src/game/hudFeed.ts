/**
 * Construye el `HudFrame` de cada frame a partir del estado predicho (arma/munición inmediatas), del
 * último snapshot (vida, efectos, rachas, objetivo), del marcador `sb` y de los remotos interpolados.
 * Reutiliza objetos y arrays (sin asignaciones salvo cadenas que el HUD ya cachea).
 */
import { ABILITY_BY_ID } from '@zf/shared/content/abilities';
import { EQUIPMENT_BY_ID } from '@zf/shared/content/equipment';
import { MODE_BY_ID } from '@zf/shared/content/modes';
import { STREAK_BY_ID } from '@zf/shared/content/streaks';
import { computeSpreadDeg } from '@zf/shared/sim/weapon';
import type { AbilityId, EquipmentId, StreakId } from '@zf/shared/types/content';
import type { HudFrame, HudStreakSlot, HudZone, MinimapMarker, MinimapObjective, MinimapPoint, Side } from '../ui/hud/hud';
import { sweepAlive, type RadarSweep } from '../ui/hud/radarSweep';
import type { RadarContact } from '@zf/shared/types/game';
import { getLanguage, t } from '../localization';
import { codeLabel } from '../settings/model';
import { weaponName } from '../weapons/weaponInfo';
import type { GameScreen } from './GameScreen';

const EFFECT_KEYS = ['fx.stunned', 'fx.blinded', 'fx.emp', 'fx.boost', 'fx.armor', 'fx.jammed'] as const;

const effectLabels = (): Record<(typeof EFFECT_KEYS)[number], string> => Object.fromEntries(EFFECT_KEYS.map((k) => [k, t(k)])) as Record<(typeof EFFECT_KEYS)[number], string>;

function pool<T>(arr: T[], i: number, make: () => T): T {
  let v = arr[i];
  if (!v) { v = make(); arr[i] = v; }
  return v;
}

export class HudFeed {
  readonly frame: HudFrame;
  private readonly effects: string[] = [];
  private effectLabels: Record<(typeof EFFECT_KEYS)[number], string>;
  private readonly allies: MinimapPoint[] = [];
  private readonly enemies: MinimapPoint[] = [];
  private readonly objectives: MinimapObjective[] = [];
  private readonly markers: MinimapMarker[] = [];
  private readonly zones: HudZone[] = [];
  private readonly streaks: HudFrame['streaks'] = [null, null, null];
  private readonly streakObjs: HudStreakSlot[] = [
    { id: null, name: '', icon: '', progress: 0, ready: false },
    { id: null, name: '', icon: '', progress: 0, ready: false },
    { id: null, name: '', icon: '', progress: 0, ready: false },
  ];
  private readonly ability = { label: '', cooldown: 0, ready: false };
  private readonly lethal = { label: '', count: 0 };
  private readonly tactical = { label: '', count: 0 };
  private readonly prompt: { key: string; text: string; progress?: number } = { key: '', text: '' };

  private lang = getLanguage();

  constructor(private readonly g: GameScreen) {
    this.effectLabels = effectLabels();
    this.frame = {
      mode: 'full',
      health: { hp: 100, max: 100, armor: 0, effects: this.effects },
      ability: null,
      weapon: { name: '', mag: 0, reserve: 0, magMax: 0, reloading: false, infinite: false },
      lethal: null,
      tactical: null,
      streaks: this.streaks,
      score: { ally: 0, enemy: 0, limit: 0, timeMs: -1, teams: g.teams, label: MODE_BY_ID[g.start.modeId]?.name ?? g.start.modeId },
      objective: { zones: this.zones, text: '', timerMs: undefined },
      crosshair: { spreadPx: 10, visible: true },
      yaw: 0,
      minimap: { self: { x: 0, z: 0 }, allies: this.allies, enemies: this.enemies, objectives: this.objectives, markers: this.markers, rotating: true, jammed: false },
      ping: null,
      prompt: null,
      spectator: null,
    };
  }

  /** Pulso del radar propio: los puntos se quedan en su sitio del mapa y se apagan en los pulsos siguientes. */
  radarPing(contacts: readonly RadarContact[], ms: number, now: number): void {
    const eye = this.g.viewFrom;
    this.sweeps.push({ at: now, ms, from: { x: eye.x, z: eye.z }, contacts });
    if (this.sweeps.length > 12) this.sweeps.shift(); // varios radares a la vez
  }

  private readonly sweeps: RadarSweep[] = [];

  private side(team: number): Side {
    const g = this.g;
    if (team < 0) return 'neutral';
    return team === g.myTeam ? 'ally' : 'enemy';
  }

  build(now: number, serverNow: number): HudFrame {
    const g = this.g;
    const f = this.frame;
    const self = g.self;
    const snap = g.snap;
    const rules = g.start.rules;
    const S = g.settings;
    f.mode = rules.limitedHud || rules.hardcore ? 'limited' : S.accessibility.reducedHud ? 'reduced' : 'full';
    f.yaw = g.viewFromYaw;
    if (this.lang !== getLanguage()) { // idioma cambiado desde la pausa
      this.lang = getLanguage();
      this.effectLabels = effectLabels();
      f.score.label = MODE_BY_ID[g.start.modeId]?.name ?? g.start.modeId;
    }
    f.ping = S.network.showPing && g.mode === 'online' ? g.session.rttMs : null;

    // ---- vida y efectos
    const fx = this.effects;
    fx.length = 0;
    if (self) {
      f.health.hp = self.hp;
      f.health.max = self.maxHp;
      f.health.armor = self.armor;
      const e = self.effects;
      if (e.stunMs > 0) fx.push(this.effectLabels['fx.stunned']);
      if (e.blindMs > 0) fx.push(this.effectLabels['fx.blinded']);
      if (e.empMs > 0) fx.push(this.effectLabels['fx.emp']);
      if (e.boostMs > 0) fx.push(this.effectLabels['fx.boost']);
      if (e.armorMs > 0) fx.push(this.effectLabels['fx.armor']);
      if (e.jammed) fx.push(this.effectLabels['fx.jammed']);
    }

    // ---- habilidad / equipo / rachas
    if (self?.ability.id) {
      const def = ABILITY_BY_ID[self.ability.id as AbilityId];
      this.ability.label = def?.name ?? self.ability.id;
      this.ability.cooldown = def && def.cooldownMs > 0 ? Math.min(1, self.ability.cooldownMs / def.cooldownMs) : 0;
      this.ability.ready = self.ability.ready;
      f.ability = this.ability;
    } else f.ability = null;
    if (self && g.lo?.lethal) {
      this.lethal.label = EQUIPMENT_BY_ID[self.lethal.id as EquipmentId]?.name ?? self.lethal.id;
      this.lethal.count = self.lethal.count;
      f.lethal = this.lethal;
    } else f.lethal = null;
    if (self && g.lo?.tactical) {
      this.tactical.label = EQUIPMENT_BY_ID[self.tactical.id as EquipmentId]?.name ?? self.tactical.id;
      this.tactical.count = self.tactical.count;
      f.tactical = this.tactical;
    } else f.tactical = null;
    for (let i = 0; i < 3; i++) {
      const id = self?.streakSlots[i] ?? null;
      if (!id || !rules.streaks) { this.streaks[i] = null; continue; }
      const def = STREAK_BY_ID[id as StreakId];
      const o = this.streakObjs[i] as HudStreakSlot;
      o.id = id;
      o.name = def?.name ?? id;
      o.icon = def?.icon ?? id;
      o.ready = self?.streakReady[i] ?? false;
      o.progress = def && def.cost > 0 ? Math.min(1, (self?.streakPoints ?? 0) / def.cost) : 0;
      this.streaks[i] = o;
    }

    // ---- arma (predicha)
    const w = g.predictor.weapon;
    const lo = g.lo;
    const slot = w.active;
    const wf = f.weapon;
    wf.name = lo ? weaponName(lo.weaponIds[slot]) : '';
    wf.mag = w.ammo[slot];
    wf.reserve = w.reserve[slot];
    wf.magMax = lo ? lo.stats[slot].magSize : 0;
    wf.reloading = w.reloadLeftMs > 0;
    wf.infinite = rules.infiniteAmmo;

    // ---- marcador y tiempo
    const sb = g.session.scoreboard;
    const sc = f.score;
    sc.teams = g.teams;
    sc.limit = rules.scoreLimit;
    if (sb) {
      if (g.teams && g.myTeam >= 0 && g.myTeam <= 1) {
        sc.ally = sb.teams[g.myTeam as 0 | 1];
        sc.enemy = sb.teams[(1 - g.myTeam) as 0 | 1];
      } else {
        let mine = 0, best = 0;
        for (const r of sb.rows) {
          const v = g.start.modeId === 'gun' ? r.gunLevel : r.kills;
          if (r.id === g.you) mine = v; else if (v > best) best = v;
        }
        sc.ally = mine;
        sc.enemy = best;
      }
    }
    if (snap) {
      const left = rules.timeLimitSec > 0 || snap.objective.round ? snap.timeLeftMs - Math.max(0, serverNow - snap.time) : -1;
      sc.timeMs = left < 0 && rules.timeLimitSec <= 0 && !snap.objective.round ? -1 : Math.max(0, left);
    }

    // ---- objetivo
    const ob = f.objective as NonNullable<HudFrame['objective']>;
    const zs = this.zones;
    zs.length = 0;
    let objText = '';
    if (snap) {
      const o = snap.objective;
      for (let i = 0; i < o.zones.length; i++) {
        const z = o.zones[i];
        if (!z) continue;
        const hz = pool(this.zonePool, i, () => ({ id: '', label: '', owner: 'neutral' as Side, progress: 0, contested: false, active: true }));
        hz.id = z.id; hz.label = z.id.toUpperCase(); hz.owner = this.side(z.owner);
        hz.progress = z.progress; hz.contested = z.contested; hz.active = z.active;
        zs.push(hz);
      }
      if (o.round) {
        const my = g.myTeam === 1 ? 1 : 0;
        this.rounds.ally = o.round.wins[my]; this.rounds.enemy = o.round.wins[1 - my as 0 | 1];
        ob.rounds = this.rounds;
        if (o.round.phase === 'prematch') objText = t('game.prematch', { s: Math.max(0, Math.ceil(o.round.timeLeftMs / 1000)) });
      } else ob.rounds = undefined;
      if (o.bomb?.planted) ob.timerMs = o.bomb.timerMs; else ob.timerMs = undefined;
    }
    ob.text = objText;

    // ---- mira
    const ctx = g.predictor.weaponCtx;
    const alive = !!self?.alive;
    if (lo && ctx) {
      const st = lo.stats[slot];
      const spreadDeg = computeSpreadDeg(st, w.adsT, ctx.moving, ctx.stance, ctx.airborne, ctx.sliding);
      const half = g.camera.fov / 2;
      const hPx = g.canvasHeight / 2;
      f.crosshair.spreadPx = Math.max(2, (Math.tan((spreadDeg * Math.PI) / 180) / Math.tan(half)) * hPx);
    }
    f.crosshair.visible = alive && w.adsT < 0.6 && !g.predictor.move.sprinting && g.state === 'playing';

    // ---- minimapa (solo información legítima)
    const mm = f.minimap as NonNullable<HudFrame['minimap']>;
    const eye = g.viewFrom;
    mm.self.x = eye.x; mm.self.z = eye.z;
    const sw = this.sweeps;
    while (sw.length > 0 && !sweepAlive(now - sw[0]!.at, sw[0]!.ms)) sw.shift();
    mm.sweeps = sw;
    mm.now = now;
    mm.jammed = !!self && (self.effects.jammed || self.effects.empMs > 0);
    let na = 0, ne = 0;
    for (const r of g.remotes.map.values()) {
      if (!g.remotes.onMinimap(r, now)) continue;
      if (r.relation === 'ally') { const p = pool(this.allies, na++, () => ({ x: 0, z: 0 })); p.x = r.pose.pos.x; p.z = r.pose.pos.z; }
      else if (rules.radar || r.los || g.isSpectator) { const p = pool(this.enemies, ne++, () => ({ x: 0, z: 0 })); p.x = r.pose.pos.x; p.z = r.pose.pos.z; }
    }
    this.allies.length = na;
    this.enemies.length = ne;
    let no = 0;
    if (snap) {
      for (const z of snap.objective.zones) {
        if (!z.active) continue;
        const p = pool(this.objectives, no++, () => ({ x: 0, z: 0, label: '', side: 'neutral' as Side }));
        p.x = z.pos.x; p.z = z.pos.z; p.label = z.id.toUpperCase(); p.side = this.side(z.owner);
      }
    }
    if (g.bombSites) {
      for (const s of g.bombSites) {
        const p = pool(this.objectives, no++, () => ({ x: 0, z: 0, label: '', side: 'neutral' as Side }));
        p.x = s.pos.x; p.z = s.pos.z; p.label = s.id.toUpperCase(); p.side = 'neutral';
      }
    }
    this.objectives.length = no;
    let nm = 0;
    for (const m of g.markers) {
      if (m.until < now) continue;
      const p = pool(this.markers, nm++, () => ({ x: 0, z: 0, kind: 'generic' as MinimapMarker['kind'] }));
      p.x = m.x; p.z = m.z; p.kind = m.kind;
    }
    this.markers.length = nm;

    // ---- avisos
    f.prompt = null;
    if (self && !self.alive && g.state === 'playing') {
      if (self.respawnInMs === 0 && !g.deathShown) { this.prompt.key = 'LMB'; this.prompt.text = t('game.respawnPress'); this.prompt.progress = undefined; f.prompt = this.prompt; }
    } else if (snap?.objective.bomb && alive) {
      const b = snap.objective.bomb;
      const key = codeLabel(S.controls.bindings.interact ?? 'KeyF');
      if (b.plantProgress > 0) { this.prompt.key = key; this.prompt.text = t('prompt.plant'); this.prompt.progress = b.plantProgress; f.prompt = this.prompt; }
      else if (b.defuseProgress > 0) { this.prompt.key = key; this.prompt.text = t('prompt.defuse'); this.prompt.progress = b.defuseProgress; f.prompt = this.prompt; }
    }
    if (!f.prompt && alive && g.nearSupply) {
      this.prompt.key = codeLabel(S.controls.bindings.interact ?? 'KeyF'); this.prompt.text = t('prompt.supply'); this.prompt.progress = undefined; f.prompt = this.prompt;
    }
    f.spectator = g.spectator.active && g.spectator.hud.name !== '' ? g.spectator.hud : null;
    return f;
  }

  private readonly zonePool: HudZone[] = [];
  private readonly rounds = { ally: 0, enemy: 0 };
}
