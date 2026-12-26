/**
 * Respuesta de combate:
 * - Predicha (eventos del paso local): disparo propio (viewmodel, fogonazo, trazadora, impacto por raycast
 *   local, casquillo, sonido, retroceso), recarga/cambio/inspección/cuerpo a cuerpo, pasos, saltos, caídas.
 *   El servidor NO envía `shot` al propio tirador.
 * - Autoritativa (eventos `ev` del servidor): disparos remotos, impactos confirmados, daño recibido, bajas,
 *   medallas, puntos, rachas, habilidades, explosiones, efectos de pantalla, objetivos, rondas, mensajes.
 */
import { ABILITY_BY_ID } from '@zf/shared/content/abilities';
import { EQUIPMENT_BY_ID } from '@zf/shared/content/equipment';
import { MEDAL_BY_ID } from '@zf/shared/content/scoring';
import { QUICK_MESSAGES } from '@zf/shared/content/social';
import { STREAK_BY_ID } from '@zf/shared/content/streaks';
import { WEAPON_BY_ID } from '@zf/shared/content/weapons';
import type { RayHit } from '@zf/shared/sim/collision';
import { HANDS } from '@zf/shared/sim/hands';
import { eyePos } from '@zf/shared/sim/movement';
import type { AbilityId, EquipmentId, StreakId } from '@zf/shared/types/content';
import type { GameEvent } from '@zf/shared/types/game';
import type { SurfaceType } from '@zf/shared/types/map';
import type { Vec3 } from '@zf/shared/types/math';
import type { ExplosionKind } from '../render/effects';
import { getLanguage, hasKey, t } from '../localization';
import { codeLabel } from '../settings/model';
import type { StepResult } from '../player/prediction';
import { angleDelta } from './interpolation';
import { landVolume } from './moveSounds';
import { isBigGun, weaponDef, weaponName } from '../weapons/weaponInfo';
import type { GameScreen } from './GameScreen';
import type { FpCue } from '../render/fpClips';
import { hasRoof } from '../audio/acoustics';
import { impactKey, type SoundKey } from '../audio/soundKeys';

const MAX_SHOT_DIST = 180;
const PLAYER_RADIUS_HIT = 0.38;

/** Nombre legible de una causa de baja (arma, equipo, racha…). */
export function causeName(cause: string): string {
  if (WEAPON_BY_ID[cause]) return weaponName(cause);
  const eq = EQUIPMENT_BY_ID[cause as EquipmentId];
  if (eq) return eq.name;
  const st = STREAK_BY_ID[cause as StreakId];
  if (st) return st.name;
  const ab = ABILITY_BY_ID[cause as AbilityId];
  if (ab) return ab.name;
  if (hasKey(`cause.${cause}`)) return t(`cause.${cause}`);
  return cause;
}

function explosionKind(kind: string): ExplosionKind {
  if (kind.endsWith('_destroyed')) return 'small';
  switch (kind) {
    case 'incendiary': return 'incendiary';
    case 'emp': case 'emp_storm': return 'emp';
    case 'flash': return 'flash';
    case 'stun': return 'stun';
    case 'precision_strike': case 'gunship': case 'strike_missile': return 'airstrike';
    default: return 'frag';
  }
}

/** Humo/fuego vivo: se vuelve a crear con su tiempo restante al terminar una repetición. */
interface LiveVolume { kind: 'smoke' | 'fire'; pos: Vec3; radius: number; until: number }

/** Crecimiento inicial de las nubes (render/effects): se adelanta al restaurarlas. */
const VOLUME_GROW_MS = 1500;
/** Más allá (m), el impacto de una bala se pierde bajo el disparo. */
const IMPACT_EARSHOT = 32;
const CASING_EVERY_MS = 110;
/** Rachas que disparan balas: sus eventos `shot` llevan el tipo de entidad como arma. */
const STREAK_GUNS: ReadonlySet<string> = new Set(['auto_turret', 'combat_drone', 'gunship']);
/** El cerrojo manual tarda en sacar la vaina (s). */
const BOLT_EJECT_S = 0.45;

const CUES: Partial<Record<FpCue, { key: SoundKey; volume: number; shake?: number }>> = {
  magOut: { key: 'reload_mag_out', volume: 0.9 },
  magIn: { key: 'reload_mag_in', volume: 0.9 },
  slap: { key: 'inspect_metal', volume: 0.7, shake: 0.2 },
  pull: { key: 'reload_bolt_pull', volume: 0.7 },
  bolt: { key: 'reload_bolt_release', volume: 0.85, shake: 0.32 },
};

export class Feedback {
  private readonly ray: RayHit = { dist: 0, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, boxIndex: -1, surface: 'concrete' };
  private readonly eye: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly tmpEnd: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly tmpDir: Vec3 = { x: 0, y: 0, z: 0 };
  private shotCounter = 0;
  /** Inicio (performance.now) y duración de animaciones locales para el viewmodel. */
  inspectTotal = 1;
  meleeTotal = 1;
  /** Qué se lanza (id de equipo): la mano enseña ese objeto. */
  throwKind = '';
  /** Racha que se está pidiendo. */
  castKind: StreakId | null = null;
  landedSpeed = 0;
  /** Se ha plantado un pie propio desde el último fotograma (vaivén del arma y de la cabeza). */
  stepped = false;
  private lastLowAmmoAt = 0;
  private lastAds = 0;
  private aiming = false;
  private lastCasingAt = 0;
  private readonly volumes: LiveVolume[] = [];

  constructor(private readonly g: GameScreen) {}

  private play2D(key: string, volume = 1): void {
    const a = this.g.audio();
    if (!a) return;
    try { a.play2D(key as SoundKey, { volume }); } catch { /* clave ausente */ }
  }
  private play3D(key: string, pos: Vec3, category: 'impact' | 'explosion' | 'ability' | 'misc' | 'voice' | 'footstep' | 'gunshot' = 'misc', volume = 1): void {
    const a = this.g.audio();
    if (!a || this.g.replaying) return; // durante una repetición, el mundo vivo no suena
    try { a.play3D(key as SoundKey, pos, { category, volume }); } catch { /* clave ausente */ }
  }

  /** Rótulo grande del anunciador, con su subtítulo. */
  private say(text: string, now: number): void {
    this.g.hud.banner(text);
    this.g.subs.announce(text, now);
  }

  private addVolume(kind: LiveVolume['kind'], pos: Vec3, radius: number, ms: number): void {
    const now = performance.now();
    for (let i = this.volumes.length - 1; i >= 0; i--) if ((this.volumes[i] as LiveVolume).until <= now) this.volumes.splice(i, 1);
    this.volumes.push({ kind, pos: { x: pos.x, y: pos.y, z: pos.z }, radius, until: now + ms });
    if (!this.g.replaying) this.g.effects[kind](pos, radius, ms);
  }

  /** Inicio de una repetición: retira del escenario los efectos vivos. */
  suspendWorld(): void { this.g.effects.clear(); }

  /** Fin de una repetición: humo y fuego vuelven con el tiempo que les queda, ya crecidos. */
  resumeWorld(): void {
    const fx = this.g.effects;
    const now = performance.now();
    fx.clear();
    let any = false;
    for (const v of this.volumes) {
      const left = v.until - now;
      if (left <= 0) continue;
      any = true;
      fx[v.kind](v.pos, v.radius, left + VOLUME_GROW_MS);
    }
    if (any) for (let t = 0; t < VOLUME_GROW_MS; t += 100) fx.update(100);
  }

  // ===================================================================== predicho (paso local)

  /** Marcas de los clips en primera persona: la palmada y el cierre al golpear también llegan a la cámara. */
  reloadCue(cue: FpCue): void {
    const c = CUES[cue];
    if (!c) return;
    this.play2D(c.key, c.volume);
    if (c.shake) this.g.camFx.shake.add(c.shake);
  }

  onLocalStep(res: StepResult): void {
    const g = this.g;
    const lo = g.lo;
    const w = res.weapon;
    const m = res.move;
    const move = g.predictor.move;
    if (w.shots.length > 0 && lo) {
      for (let i = 0; i < w.shots.length; i++) this.localShot(w.shots[i] as (typeof w.shots)[number]);
    }
    // rifles with reload clips sound when the hand does it (reloadCue)
    const cued = g.vm?.reloadCues === true;
    if (w.reloadStart && !cued) this.play2D('reload_mag_out', 0.9);
    if (w.reloadCommit && !cued) this.play2D(lo?.defs[g.predictor.weapon.active].class === 'shotgun' ? 'reload_shell_insert' : 'reload_mag_in', 0.9);
    if (w.reloadDone && !cued && g.predictor.weapon.reloadEmpty) this.play2D('reload_chamber', 0.8);
    if (w.switchStart) this.play2D('weapon_switch', 0.7);
    if (w.handsStart === HANDS.LETHAL || w.handsStart === HANDS.TACTICAL) {
      const self = g.self;
      this.throwKind = (w.handsStart === HANDS.LETHAL ? self?.lethal.id : self?.tactical.id) ?? '';
      this.play2D('grenade_pin', 0.8);
    } else if (w.handsStart) this.play2D('inspect_cloth', 0.6);
    if (w.handsRelease === HANDS.DETONATE) this.play2D('ui_click', 0.6);
    if (w.dryFire) this.play2D('dry_fire', 0.8);
    if (w.meleeSwing) { this.meleeTotal = Math.max(1, g.predictor.weapon.meleeLeftMs); this.play2D('melee_swoosh', 0.9); }
    if (w.inspectStart) { this.inspectTotal = Math.max(1, g.predictor.weapon.inspectLeftMs); this.play2D('inspect_cloth', 0.6); }
    if (w.lowAmmo) {
      const now = performance.now();
      if (now - this.lastLowAmmoAt > 1500) { this.lastLowAmmoAt = now; this.play2D('ui_low_ammo', 0.6); }
    }
    // Roce de tela y correa al empezar a encarar o a bajar el arma.
    const ads = g.predictor.weapon.adsT;
    if (ads !== this.lastAds) {
      const up = ads > this.lastAds;
      if (up !== this.aiming) { this.aiming = up; this.play2D(up ? 'ads_in' : 'ads_out'); }
      this.lastAds = ads;
    }
    const quiet = lo ? lo.perks.footstepVolumeMult : 1;
    if (m.jumped) this.play2D('jump', 0.6 * quiet);
    if (m.landed) {
      g.camFx.landing.land(m.fallSpeed);
      this.landedSpeed = m.fallSpeed;
      this.play2D(m.fallSpeed > 8 ? 'land_hard' : 'land_soft', landVolume(m.fallSpeed) * quiet);
    }
    if (m.footstep) {
      this.stepped = true;
      const a = g.audio();
      a?.playFootstep(m.footstep, move.pos, { self: true, gait: move.sprinting ? 'sprint' : move.stance === 0 ? 'walk' : 'stealth', volumeMult: quiet });
    }
    if (m.slideStart) g.audio()?.playSlide(move.lastSurface, move.pos, true, quiet);
    if (m.mantleStart) this.play2D('mantle_cloth', 0.7);
  }

  private localShot(shot: { slot: 0 | 1; pellets: Vec3[] }): void {
    const g = this.g;
    const lo = g.lo;
    if (!lo) return;
    const slot = shot.slot;
    const def = lo.defs[slot];
    const st = lo.stats[slot];
    const suppressed = lo.suppressed[slot];
    const big = isBigGun(def);
    const vs = g.vm.fire(big ? 1.3 : 1);
    g.effects.muzzleFlash(vs.pos, vs.dir, { suppressed, big });
    g.effects.shell(vs.ejectPos, vs.ejectDir, def.slot === 'secondary' ? 0.7 : 1);
    this.shotCounter++;
    const eye = eyePos(g.predictor.move, this.eye);
    const maxD = Math.min(MAX_SHOT_DIST, st.maxRange);
    const n = Math.min(shot.pellets.length, 6);
    // Campo de tiro: las dianas se resuelven aquí con todos los perdigones.
    const targetDist = g.onLocalShot?.(eye, shot.pellets, slot, g) ?? null;
    for (let i = 0; i < n; i++) {
      const d = shot.pellets[i] as Vec3;
      const hit = g.world.raycast(eye, d, maxD, 'bullet', this.ray);
      let dist = hit ? hit.dist : maxD;
      const pd = Math.min(targetDist?.[i] ?? Infinity, this.rayPlayers(eye, d, dist));
      const end = this.tmpEnd;
      if (pd < dist) {
        dist = pd;
        end.x = eye.x + d.x * dist; end.y = eye.y + d.y * dist; end.z = eye.z + d.z * dist;
        g.effects.playerHit(end, d);
        if (i === 0) this.impactSound('player', end);
      } else {
        end.x = eye.x + d.x * dist; end.y = eye.y + d.y * dist; end.z = eye.z + d.z * dist;
        if (hit) { g.effects.impact(hit.point, hit.normal, hit.surface); if (i === 0) this.impactSound(hit.surface, end); }
      }
      if (i === 0 && (this.shotCounter % 2 === 0 || def.class === 'sniper' || def.class === 'lmg')) g.effects.tracer(vs.pos, end);
    }
    const a = g.audio();
    if (a) {
      const bolt = def.fireMode === 'bolt';
      a.playWeaponShot(def.id, def.sound, eye, { self: true, suppressed, bolt });
      // El revólver guarda las vainas en el tambor. En automático no hace falta oír caer todas.
      const now = performance.now();
      if (def.sound.kind !== 'magnum' && now - this.lastCasingAt > CASING_EVERY_MS) {
        this.lastCasingAt = now;
        a.playCasing(g.predictor.move.lastSurface, def.class === 'shotgun', bolt ? BOLT_EJECT_S : 0);
      }
    }
    // retroceso (aim real = vista + subida; ver GameScreen.buildCmd)
    const adsT = g.predictor.weapon.adsT;
    const stance = g.predictor.move.stance;
    const mult = (1 - 0.3 * adsT) * (stance === 1 ? 0.85 : stance === 2 ? 0.7 : 1);
    g.camFx.recoil.kick(st, mult);
    g.camFx.shake.add(big ? 0.12 : 0.05);
  }

  /** Distancia del rayo a la primera cápsula vertical de un remoto visible (Infinity si ninguna). */
  private rayPlayers(o: Vec3, d: Vec3, maxD: number): number {
    let best = Infinity;
    const r = PLAYER_RADIUS_HIT;
    const a = d.x * d.x + d.z * d.z;
    if (a < 1e-8) return best;
    for (const rm of this.g.remotes.map.values()) {
      if (!rm.shown || !rm.alive) continue;
      const p = rm.pose.pos;
      const ox = o.x - p.x, oz = o.z - p.z;
      const b = 2 * (ox * d.x + oz * d.z);
      const c = ox * ox + oz * oz - r * r;
      const disc = b * b - 4 * a * c;
      if (disc < 0) continue;
      const tHit = (-b - Math.sqrt(disc)) / (2 * a);
      if (tHit < 0 || tHit > maxD || tHit > best) continue;
      const y = o.y + d.y * tHit;
      const h = rm.pose.stance === 0 ? 1.8 : rm.pose.stance === 1 ? 1.2 : 0.6;
      if (y >= p.y && y <= p.y + h) best = tHit;
    }
    return best;
  }

  // ===================================================================== servidor

  onEvents(evs: readonly GameEvent[]): void {
    for (const ev of evs) {
      try { this.onEvent(ev); } catch (e) { console.warn('[game] evento', ev.e, e); }
    }
  }

  private onEvent(ev: GameEvent): void {
    const g = this.g;
    const now = performance.now();
    const you = g.you;
    switch (ev.e) {
      case 'spawn':
        if (ev.id === you) g.onMySpawn(ev);
        break;
      case 'shot':
        this.remoteShot(ev, now);
        break;
      case 'hit': {
        const kind = ev.killed ? 'kill' : ev.headshot ? 'headshot' : 'normal';
        g.hud.hitmarker(kind);
        this.play2D(ev.armor ? 'ui_armor_hit' : ev.headshot ? 'ui_headshot_ding' : 'ui_hitmarker', 0.9);
        g.noteDamage(ev.target, ev.dmg, 0);
        break;
      }
      case 'damaged': {
        const rel = angleDelta(g.viewYaw, Math.atan2(ev.fromDir.x, ev.fromDir.z));
        if (Math.abs(ev.fromDir.x) + Math.abs(ev.fromDir.z) > 1e-3) g.hud.damageIndicator(rel);
        const amount = ev.amount / Math.max(1, g.self?.maxHp ?? 100);
        g.camFx.flinch.hit(rel, Math.min(1, amount * 2.2));
        g.screenFx.damage(amount);
        this.play2D('ui_damage_taken', Math.min(1, 0.5 + amount));
        if (ev.source !== null) g.noteDamage(ev.source, 0, ev.amount);
        break;
      }
      case 'kill': {
        const killerName = ev.killer !== null ? g.nameOf(ev.killer) : '';
        const victimName = g.nameOf(ev.victim);
        g.hud.killfeed({
          killer: killerName,
          victim: victimName,
          weapon: causeName(ev.cause),
          headshot: ev.headshot,
          killerSide: ev.killer !== null ? g.sideOf(ev.killer) : 'neutral',
          victimSide: g.sideOf(ev.victim),
          self: ev.killer === you || ev.victim === you,
        });
        if (ev.killer === you && ev.victim !== you) { g.hud.killConfirm(victimName); this.play2D('ui_kill_confirm', 0.9); }
        if (ev.victim === you) g.onMyDeath(ev);
        else {
          let dir: Vec3 | null = null;
          if (ev.killer !== null) {
            const k = g.remotes.map.get(ev.killer);
            const v = g.remotes.map.get(ev.victim);
            const kp = ev.killer === you ? g.predictor.move.pos : k?.pose.pos;
            if (kp && v) {
              const dx = v.pose.pos.x - kp.x, dz = v.pose.pos.z - kp.z;
              const l = Math.hypot(dx, dz) || 1;
              dir = this.tmpDir; dir.x = dx / l; dir.y = 0; dir.z = dz / l;
            }
          }
          g.remotes.onDeath(ev.victim, dir, now, g.session.serverNow());
        }
        break;
      }
      case 'medal':
        if (ev.id === you) { g.hud.medal(MEDAL_BY_ID[ev.medal]?.name ?? ev.medal); this.play2D('ui_medal', 0.8); }
        break;
      case 'score':
        if (ev.id === you) g.hud.scorePopup(ev.amount, hasKey(`reason.${ev.reason}`) ? t(`reason.${ev.reason}`) : ev.reason);
        break;
      case 'streak_ready': {
        const def = STREAK_BY_ID[ev.streak];
        const key = codeLabel(g.settings.controls.bindings[(`streak${ev.slot + 1}`) as 'streak1'] ?? '');
        const txt = t('game.streakReady', { name: def?.name ?? ev.streak, key });
        g.hud.notification(txt, 3500);
        g.subs.announce(txt, now);
        this.play2D('ui_streak_ready');
        break;
      }
      case 'streak_cast': {
        if (ev.id === you) { this.castKind = ev.streak; this.play2D('inspect_cloth', 0.7); break; }
        const r = g.remotes.map.get(ev.id);
        if (r?.shown) this.play3D('inspect_cloth', r.pose.pos, 'misc', 0.8);
        break;
      }
      case 'radar_ping':
        g.hudFeed.radarPing(ev.contacts, ev.ms, now);
        this.play2D('ui_radar_ping', 0.35);
        break;
      case 'streak_used': {
        const def = STREAK_BY_ID[ev.streak];
        if (ev.id === you) this.play2D('ui_streak_activate');
        else if (g.sideOf(ev.id) === 'enemy' || !g.teams) {
          const txt = t('game.streakUsed', { player: g.nameOf(ev.id), name: def?.name ?? ev.streak });
          g.hud.notification(txt, 2500);
          g.subs.announce(txt, now);
        }
        if (ev.target) this.play3D(`streak_${ev.streak}`, ev.target, 'ability');
        else this.play2D(`streak_${ev.streak}`, ev.id === you ? 0.8 : 0.5);
        break;
      }
      case 'ability':
        this.play3D(`ability_${ev.ability}`, ev.pos, 'ability');
        if (ev.ability === 'recon_pulse') g.effects.reconPulse(ev.pos, ABILITY_BY_ID.recon_pulse.params.radius ?? 30);
        break;
      case 'explosion':
        this.explosion(ev.pos, ev.kind, ev.radius);
        break;
      case 'effect':
        if (ev.kind === 'blind') {
          g.subs.announce(`[${t('sub.ringing')}]`, now, 1500);
          g.screenFx.blind(ev.ms); this.play2D('flashbang_ring', g.settings.accessibility.reduceFlashes ? 0.5 : 0.9); }
        else if (ev.kind === 'reveal') g.hud.notification(t('fx.revealed'), 1500);
        else if (ev.kind === 'heal' || ev.kind === 'resupply') { g.hud.notification(t(`fx.effect.${ev.kind}`), 1500); this.play2D('ui_notification', 0.6); }
        break;
      case 'objective': {
        const ally = ev.team === g.myTeam;
        let k: string = ev.kind;
        if (ev.kind === 'captured' && !ally && g.teams && !g.isSpectator) k = 'lost';
        this.say(t(`obj.${k}`, { id: ev.objId.toUpperCase() }), now);
        if (k === 'captured' || k === 'defused' || k === 'tag_confirmed') this.play2D('ui_obj_captured');
        else if (k === 'lost' || k === 'detonated' || k === 'tag_denied') this.play2D('ui_obj_lost');
        else if (k === 'contested') this.play2D('ui_obj_contested', 0.7);
        else this.play2D('ui_notification', 0.7);
        break;
      }
      case 'round':
        if (ev.kind === 'start') { this.say(t('round.start', { n: ev.round }), now); this.play2D('ui_match_start', 0.8); }
        else if (g.isSpectator) {
          this.say(ev.winnerTeam === 0 || ev.winnerTeam === 1 ? t('round.teamWin', { team: t(ev.winnerTeam === 0 ? 'lobby.teamA' : 'lobby.teamB') }) : t('round.draw'), now);
          this.play2D('ui_round_win');
        } else {
          const key = ev.winnerTeam === null || ev.winnerTeam < 0 ? 'round.draw' : ev.winnerTeam === g.myTeam ? 'round.win' : 'round.lose';
          this.say(t(key), now);
          this.play2D(key === 'round.win' ? 'ui_round_win' : 'ui_round_lose');
        }
        break;
      case 'gun_level':
        if (ev.id === you) {
          g.hud.notification(weaponName(ev.weaponId), 2000);
          this.play2D('weapon_switch', 0.7);
        }
        break;
      case 'killcam':
        g.onKillcamData(ev.data);
        break;
      case 'msg': {
        if (ev.key === 'match_end') break;
        if (!hasKey(`msg.${ev.key}`)) break;
        const p: Record<string, string | number> = { ...(ev.params ?? {}) };
        if (typeof p.ms === 'number') p.s = Math.ceil(p.ms / 1000);
        g.hud.notification(t(`msg.${ev.key}`, p), 2500);
        break;
      }
      case 'marker':
        g.addMarker(ev.pos, ev.kind, ev.from);
        if (ev.from !== you) this.play2D('ui_notification', 0.5);
        break;
      case 'quick': {
        const q = QUICK_MESSAGES[ev.msg];
        if (q) g.overlays.chat.add(g.nameOf(ev.from), getLanguage() === 'en' ? q.en : q.es, 'team');
        break;
      }
      case 'reload': {
        g.remotes.onReload(ev.id);
        const r = g.remotes.map.get(ev.id);
        if (r?.shown) this.play3D('reload_mag_out', r.pose.pos, 'misc', 0.8);
        break;
      }
      case 'melee': {
        const r = g.remotes.map.get(ev.id);
        if (r?.shown) this.play3D('melee_swoosh', r.pose.pos, 'misc', 0.9);
        break;
      }
      case 'throw': {
        const r = g.remotes.map.get(ev.id);
        if (r?.shown) { r.avatar.playGesture('throw'); this.play3D('grenade_pin', r.pose.pos, 'misc', 0.8); }
        break;
      }
    }
  }

  private remoteShot(ev: Extract<GameEvent, { e: 'shot' }>, now: number): void {
    const g = this.g;
    if (STREAK_GUNS.has(ev.weaponId)) {
      this.streakShot(ev);
      return;
    }
    if (ev.id === g.you) return;
    g.remotes.onFire(ev.id, now);
    if (g.replaying) return;
    const r = g.remotes.map.get(ev.id);
    let from: Vec3 = ev.origin;
    const watched = g.spectator.firstPersonId === ev.id;
    if (watched) {
      from = g.vm.fire(isBigGun(weaponDef(ev.weaponId)) ? 1.3 : 1).pos;
    } else if (r?.shown) {
      const m = r.avatar.fire();
      from = m.pos;
    }
    const def = weaponDef(ev.weaponId);
    const big = isBigGun(def);
    const dx = from.x - g.eye.x, dy = from.y - g.eye.y, dz = from.z - g.eye.z;
    const far = dx * dx + dy * dy + dz * dz > 60 * 60;
    if (r?.shown) {
      const fd = this.tmpDir;
      const e0 = ev.ends[0] ?? from;
      const l = Math.hypot(e0.x - from.x, e0.y - from.y, e0.z - from.z) || 1;
      fd.x = (e0.x - from.x) / l; fd.y = (e0.y - from.y) / l; fd.z = (e0.z - from.z) / l;
      g.effects.muzzleFlash(from, fd, { suppressed: ev.suppressed, big, noLight: far });
    }
    this.shotEnds(ev, from);
    const a = g.audio();
    if (a) a.playWeaponShot(def.id, def.sound, ev.origin, {
      self: watched, suppressed: ev.suppressed, shooter: ev.id, bolt: def.fireMode === 'bolt', indoor: hasRoof(g.world, ev.origin) ? 1 : 0,
    });
  }

  /**
   * Disparo de una racha (torreta, dron, cañonero). El evento lleva el id del dueño, pero quien dispara es la máquina:
   * ella retrocede y suena, no el soldado, y el dueño también tiene que verlo.
   */
  private streakShot(ev: Extract<GameEvent, { e: 'shot' }>): void {
    const g = this.g;
    if (g.replaying) return;
    g.entities.fired(ev.weaponId, ev.origin, ev.ends[0]);
    this.shotEnds(ev, ev.origin);
    this.play3D('streak_auto_turret_shot', ev.origin, 'gunshot', ev.weaponId === 'gunship' ? 1 : 0.8);
  }

  /** Trazadora e impactos de un disparo del servidor. */
  private shotEnds(ev: Extract<GameEvent, { e: 'shot' }>, from: Vec3): void {
    const g = this.g;
    const n = Math.min(ev.ends.length, 4);
    for (let i = 0; i < n; i++) {
      const end = ev.ends[i] as Vec3;
      const surf = ev.surfaces[i] ?? null;
      if (i === 0) g.effects.tracer(from, end);
      if (surf === 'player') {
        const d = this.tmpDir;
        const l = Math.hypot(end.x - ev.origin.x, end.y - ev.origin.y, end.z - ev.origin.z) || 1;
        d.x = (end.x - ev.origin.x) / l; d.y = (end.y - ev.origin.y) / l; d.z = (end.z - ev.origin.z) / l;
        g.effects.playerHit(end, d);
        if (i === 0) this.impactSound('player', end);
      } else if (surf) {
        // normal real de la cara impactada con un raycast local corto
        const d = this.tmpDir;
        const l = Math.hypot(end.x - ev.origin.x, end.y - ev.origin.y, end.z - ev.origin.z) || 1;
        d.x = (end.x - ev.origin.x) / l; d.y = (end.y - ev.origin.y) / l; d.z = (end.z - ev.origin.z) / l;
        const hit = g.world.raycast(ev.origin, d, l + 0.2, 'bullet', this.ray);
        if (hit) g.effects.impact(hit.point, hit.normal, hit.surface);
        else { this.ray.normal.x = -d.x; this.ray.normal.y = -d.y; this.ray.normal.z = -d.z; g.effects.impact(end, this.ray.normal, surf); }
        if (i === 0) this.impactSound(surf, end);
      }
    }
  }

  /** Bala que da en algo: rebote, astillas, polvo... o chaleco y carne. Solo si queda cerca del que escucha. */
  private impactSound(surface: SurfaceType | 'player', at: Vec3): void {
    const eye = this.g.eye;
    const dx = at.x - eye.x, dy = at.y - eye.y, dz = at.z - eye.z;
    if (dx * dx + dy * dy + dz * dz > IMPACT_EARSHOT * IMPACT_EARSHOT) return;
    if (surface === 'player') this.play3D('body_hit', at, 'impact', 0.8);
    else this.play3D(impactKey(surface, (Math.random() * 4) | 0), at, 'impact', 0.6);
  }

  private explosion(pos: Vec3, kind: string, radius: number): void {
    const g = this.g;
    g.onExplosion?.(pos, kind, radius, g);
    if (kind === 'smoke') {
      const def = EQUIPMENT_BY_ID.smoke;
      this.addVolume('smoke', pos, def.radius, def.effectMs);
      this.play3D('explosion_smoke', pos, 'explosion');
      return;
    }
    const k = explosionKind(kind);
    if (k === 'incendiary') this.addVolume('fire', pos, Math.max(1, radius), EQUIPMENT_BY_ID.incendiary.effectMs);
    if (g.replaying) return;
    g.effects.explosion(pos, Math.max(1, radius), k);
    if (k === 'emp') g.effects.empWave(pos, Math.max(1, radius));
    const key = k === 'airstrike' || k === 'small' ? 'explosion_frag' : `explosion_${k}`;
    this.play3D(key, pos, 'explosion', k === 'small' ? 0.5 : 1);
    const dx = pos.x - g.eye.x, dy = pos.y - g.eye.y, dz = pos.z - g.eye.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const sh = Math.max(0, 1 - d / (Math.max(3, radius) * 4));
    if (sh > 0) g.camFx.shake.add(k === 'small' ? sh * 0.3 : sh * 0.8);
  }
}
