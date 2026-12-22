# shared/src/game — authoritative match simulation

`createMatchSim(cfg: MatchConfig): IMatchSim` is the full match: players, combat, equipment, abilities,
scorestreaks, the 10 modes, medals, interest management, killcam and bots. The same code runs on the
server (`RoomCore` through `server/src/game/simFactory.ts`) and in the browser Web Worker for offline play.

It is deterministic and environment-agnostic: no `Math.random`, `Date`, DOM or Node APIs. Time comes only
from `step(nowMs)`, randomness from `createRng(cfg.seed)` plus per-player hashes. Two sims with the same
config, seed, joins and inputs produce byte-identical snapshots (see `match.test.ts`).

## Public API (`index.ts`)

| Export | Use |
|---|---|
| `createMatchSim(cfg)` / `MatchSim` | The `IMatchSim` implementation. `MatchSim.g` exposes the internal state (read-only, for tools and tests). `forceEnd(reason)` ends the match (host action). |
| `stepPlayerCore`, `buildPlayerStepContext`, `buildMoveParams`, `buildWeaponCtx`, `createPlayerStepScratch`, `PlayerStepInputs` | The per-input step shared by the server and client prediction. |
| `weaponSeedFor(matchSeed, playerId)` | Spread seed of a player. The client needs the match `seed` from the start message. |
| `resolveLoadout`, `mergePerks`, `sanitizeForMatch`, `equalLoadout` | How the server turns a `ClassLoadout` into stats, fire defs and perks. |
| `barrierBox(center, yaw, w, h, t)` | Collision box of a deployed barrier, so the client can add it to its `CollisionWorld`. |
| `ES` | Entity `state` values. |
| `SIM_DT_MS`, `GAME_TUNING`, `ENTITY_RADIUS` | Tuning knobs (balance hooks). |
| `getNavGraph`, `findPath`, `nearestNode`, `smoothPath`, `reachableFrom`, … | Bot navigation (also useful for map tooling). |
| `multiKillMedalId`, `streakMedalId` | Medal rules. |

`testkit.ts` holds helpers for headless tests (flat arena, `place`, `drive`, `idle`, `runFor`). The runtime never imports it.

## Tick model

- `step(nowMs)` advances in fixed substeps of `SIM_DT_MS` (16.67 ms). A single call runs at most
  `GAME_TUNING.maxSubstepsPerStep` substeps; past that, time skips ahead. The first `addPlayer` or `step`
  call sets `t0`. A substep runs in this order:
  1. respawns,
  2. **humans**: one queued input each. If a player has no input for more than 250 ms
     (`idleInputAfterMs`), an idle input runs: no movement, same view angles, CROUCH/PRONE kept.
     Disconnected players always get the idle input.
  3. **bots**: `BotBrain.update()` produces an `InputCmd`, which goes through the same `stepPlayerInput`
     path as a human's,
  4. world: player timers and regen, entities, radar, mode tick, time limit,
  5. pose history push (lag compensation), killcam frame (15 Hz), shot pruning.
- Input credit: every substep gives each human +1 credit (capped at `maxInputCredit` = 12). After the
  substeps, a step processes extra queued inputs while credit lasts, so bursty clients catch up but can
  never run faster than real time. `queueInput` drops stale or duplicate sequence numbers and keeps at
  most `MAX_QUEUED_INPUTS`.
- Lag compensation: a human's hitscan and melee rewind the other players to `rewindTime(now, cmd.rt)`,
  clamped to `MAX_LAG_COMP_MS`. Bots use the present (`rt = now`).

## Events (`drainEvents(): OutEvent[]`)

| Event | Target |
|---|---|
| `spawn`, `damaged`, `score`, `medal`, `streak_ready`, `killcam`, `effect`, `msg` (personal: `ability_cooldown`, `ability_blocked`, `streak_emp`) | `{player}` |
| `hit` (target < 0 = entity id, for equipment and streak hitmarkers) | `{player: attacker}` |
| `kill`, `objective`, `round`, `streak_used`, `gun_level`, `msg` (`match_end`, `hardpoint_moving`) | `'all'` |
| `marker`, `quick`, `msg` (`bomb_picked`, `bomb_dropped`) | `{team}` (in FFA, the player) |
| `shot` (not to the shooter, who predicts it), `throw`, `reload`, `melee` (25 m), `ability` (40 m), `explosion` (90 m), `msg mine_triggered` (20 m) | `{near, radius, except?}` |

Shot events go out to `max(45 m, weapon soundRange)`. With a suppressor that becomes `max(27 m, soundRange × 0.35)`.
Damage direction is `damaged.fromDir`, a unit vector from the victim's eye toward the source. The client
applies flinch from `amount × perk flinchMult`.

## Snapshots and interest management

`snapshotFor(viewer)` lists all teammates. An enemy appears only if one of these holds:
- (a) it is within 3 m;
- (b) the viewer, or the teammate a dead viewer spectates, has line of sight (sight mask, smoke blocks it);
- (c) it was seen in the last 1 s (grace);
- (d) it is legitimately revealed for the viewer's group: radar sweep, advanced radar, recon pulse, motion
  sensor, scout drone, or unsuppressed fire while `rules.radar`. Enemies with Espectro (`radarImmune`)
  ignore radar-type reveals. A viewer under EMP or jammed gets no reveals.

`hp` is only sent for friendly players.

Entities follow the same rules:
- Global entities (barrier, bomb when planted, dog tags, supply drop, strike marker, gunship) always appear.
- Projectiles appear within 45 m.
- Enemy stealth equipment (prox_mine, remote_charge, motion_sensor) appears only within 6 m with LOS, or
  within 40 m for players with Ingeniero.
- In S&D, the defenders' view hides the bomb carrier and the dropped bomb.

`snapshotSpectator()` shows everything.

### Quiet perk (`PF.QUIET`)

Loudness is decided here, not on the client. A client that received the enemy's perks would know their class from
the first contact. The flag is set per viewer, only on another player who has the perk, is making movement noise and
is within `earshotM`: exactly the moments at which the viewer hears that the steps are quiet. It is never set in
killcam frames or in the spectator snapshot.

`SelfState` fields:
- `respawnInMs` is −1 when the mode forbids respawn (rounds).
- `ability.ready` is false while the cooldown runs.
- `effects.jammed` is true inside an enemy jammer field or under a radar jammer.

## Entity `state` (`ES`)

| Value | Meaning |
|---|---|
| `IDLE` 0 | Thrown or falling, not yet active. Also a dropped bomb. |
| `ACTIVE` 1 | Working: smoke, fire, drones, turret, decoy, deployed abilities. |
| `ARMED` 2 | Mines and charges armed. Also a planted bomb. |
| `TRIGGERED` 3 | Mine triggered (about to explode). |
| `DISABLED` 4 | EMP'd, or inside an enemy jammer. |
| `FALLING` 5 | Supply drop or strike missile descending. |

`timeLeftMs` is the time remaining until expiry, fuse or detonation.

## Client prediction (mirroring the server step)

The server runs, for every input:
`stepPlayerCore(move, weaponRuntime, cmd, inputs, world, scratch)`.
This is `buildMoveParams` → `stepMove(SIM_DT)` → `buildWeaponCtx` (from the post-move state) →
`stepWeapon(SIM_DT·1000)`. To predict exactly, the client builds the same `PlayerStepInputs`:

```ts
const lo = resolveLoadout(myClassWithSpawnWeapons, rules, modeId, level, self.gunLevel); // rebuild when self.loadoutVersion changes
const inputs: PlayerStepInputs = {
  stats: lo.stats, defs: lo.defs, perks: lo.perks, rules,
  stunned: self.effects.stunMs > 0, boosted: self.effects.boostMs > 0,
  alive: self.hp > 0, frozen: objective.round?.phase === 'prematch' || matchEnded,
  seed: weaponSeedFor(matchSeed, myId),
};
stepPlayerCore(move, rt, cmd, inputs, world, scratch);
```

- Use the weapons from the `spawn` event (`primary`/`secondary`). In Gun Game both slots are
  `GUN_GAME_PROGRESSION[gunLevel]`.
- Add a barrier's box (`barrierBox`) to the client `CollisionWorld` when the barrier entity appears, and
  remove it when the entity goes away.
- Reconcile from `SelfState.move`/`weapon` at `ack`, then replay the unacknowledged inputs.
- Server-only effects (damage, equipment, abilities, interactions) arrive as events and in snapshots.

## Recoil and flinch are not enforced

The client adds the climb of the recoil and the flinch to the angles it sends, so the simulation only sees the final
aim. A modified client can leave both out. Assessed by reading the code (not prototyped):

- The server cannot tell the climb from the mouse: a player who compensates perfectly sends the same angles as a
  client without recoil. Any bound tight enough to catch the cheat would also reject good players.
- Adding the recoil again on the server would move shots away from the crosshair of honest clients.
- The sound fix is to make it part of the predicted state: the command carries the raw view, `stepWeapon` advances the
  recoil from the shot index and the seed, and the snapshot returns it for reconciliation. Flinch also needs the
  tick at which each hit applies. That changes the protocol, prediction and the feel of every weapon, so it is a
  change of its own, not a patch.

Still enforced by the server: fire rate, ammo, reloads, spread (seeded, not chosen by the client), range, damage and
line of fire.

## Scoring notes

- Recon assist: whoever revealed an enemy (`revealBy`, by ability, equipment or streak) gets it when a teammate kills
  that enemy while still revealed.
- `decisive_capture` in rounds: the defuser, or the planter if the bomb goes off.
- Best play: only kills whose clip can be replayed (`replayable.ts`) are candidates.

## Layout

| Files | Content |
|---|---|
| `match.ts` | `MatchSim` |
| `state.ts` | Game, SimPlayer and SimEntity types, groups |
| `tuning.ts` | Tuning values |
| `playerStep.ts`, `stepping.ts` | Per-input step |
| `combat.ts` | Hitscan, lag comp, damage, kills, explosions |
| `scoring.ts`, `medals.ts` | Score, streak points, medals |
| `players.ts` | Spawn, regen, flags |
| `spawns.ts` | Spawn selection |
| `equipment.ts` | Lethal and tactical equipment |
| `abilities.ts` | Abilities |
| `streaks.ts` | Scorestreaks |
| `entities.ts` | Entity lifecycle |
| `interest.ts` | Interest management |
| `killcam.ts` | Killcam |
| `loadout.ts` | Loadout resolution |
| `modes/` | `common`, `kills` (tdm/snipers/training/ffa), `zones` (dom/hardpoint), `rounds` (sd/duel), `kc`, `gun` |
| `bots/nav.ts`, `bots/brain.ts` | Bot navigation and AI |

Design notes are in `docs/GAMEPLAY_SIM.md`.
