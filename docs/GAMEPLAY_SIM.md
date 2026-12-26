# Gameplay simulation: rules, spawns, bot AI and balance hooks

Implementation: `shared/src/game/` (API and integration notes are in `shared/src/game/README.md`).
Content values (weapons, perks, streak costs, mode parameters) live in `shared/src/content/`. Sim-only
tuning lives in `shared/src/game/tuning.ts` (`GAME_TUNING`).

## Combat

- **Hitscan**:
  - one trace per pellet;
  - deterministic spread: `spreadDirection(seed = hash(matchSeed, playerId), shotIndex, pellet)`;
  - damage from `computeHitDamage`, using the zone multiplier, range falloff, `headshotsOnly`,
    `oneShotKill` and the hardcore multiplier;
  - per target, all pellets of one shot become a single damage event.
- **Lag compensation**: the victim's pose comes from the 64-entry history at
  `rewindTime(now, cmd.rt)`, which is clamped to 250 ms.
- **Walls and cover**: bullets stop at bullet-blocking boxes and dynamic barriers. Shootable entities
  (equipment, turrets, drones) can be hit, and destroying an enemy one scores `destroyEquipment` or
  `destroyStreak`.
- **Armour**:
  - armor plate and supply-drop armour absorb damage;
  - a headshot bypasses 50 % of the armour;
  - EMP and jammers do not touch armour.
- **Spawn protection**:
  - lasts `rules.spawnProtectionMs`;
  - firing, throwing a lethal or meleeing cancels it;
  - world damage (bounds, falls) ignores it.
- **Friendly fire** follows `rules.friendlyFire` (on in hardcore). A teamkill subtracts one kill's score (`SCORE_VALUES.kill`).
- **Melee**:
  - 100 damage within 1.8 m and a 40° front cone;
  - uses rewound poses and needs LOS;
  - shares the weapon's melee cooldown.
- **Regeneration**:
  - after `rules.regenDelayMs` without damage, at `regenPerSec`;
  - none in hardcore (`maxHealth 30`);
  - incendiary fire keeps damaging (burn DoT).
- **Assists**: at least 20 damage dealt to the victim within the last 5 s. The top contributor is the
  `assister` in the kill event.
- **Deaths**:
  - falling out of bounds kills (`cause 'bounds'`);
  - fall damage starts above 13 m/s impact speed;
  - a suicide gives no score and, in Gun Game, demotes one level.

## Busy hands

`shared/src/sim/hands.ts` and `WeaponRuntime` (`busy`, `busyLeftMs`, `busyTotalMs`); the clock is the same in the server and in
the client's prediction.

- Throwing, using an ability, detonating a charge and calling a streak take time. Meanwhile there is no firing, aiming,
  reloading or switching.
- The effect comes when the hand does it: at 42 % of a throw (650–800 ms), at 62 % of the rest (abilities 650–950 ms,
  detonator 620 ms, streaks 1350–1800 ms). Dying before that loses the gesture, not the streak or the grenade.
- Others see it: flags `PF.DEVICE` and `PF.CALLING`, and the event `streak_cast` for whoever is near.
- A switch puts the old weapon away and then draws the new one. A weapon that was never in these hands (Gun Game) is also
  chambered; the kill leaves a short beat before the change.

## Medals and score

All score goes through `awardScore`, which feeds streak points (`scoring.ts`).

- **Kill medals**: first_blood, headshot, longshot (> 40 m), revenge, rescue (killing someone who hurt a
  living ally in the last 3 s), objective_defense, double/triple/multi (kills ≤ 4 s apart),
  streak_5/10/15/20, last_bullet.
- **Mode medals**: decisive_capture is a dom capture that gives the majority, or a hardpoint capture while
  tied or behind.
- **Best play** (shown on the results screen): kill chain, life streak, headshot, objective kill, distance
  and melee feed a heuristic score. The killcam of the top play is kept.

## Scorestreaks

- Points per life come from score. Points earned by streak kills are scaled by 0.25 and capped at 200 per
  life (`STREAK_POINTS_FROM_STREAKS_CAP`).
- On death, points reset. Streaks already earned but unused are kept.
- Each streak can be earned once per life.
- Activating is refused under EMP. Target streaks (precision strike, gunship) take the map target or the
  crosshair hit point.
- Effects:
  - **recon_radar**: a pulse every 2.6 s. Each pulse sends the team one `radar_ping` event with where every enemy is at that
    instant; nothing is sent in between, so the minimap dot fades until the next pulse and then jumps to the new place.
  - **advanced_radar**: the same every 1.3 s, with the direction each enemy faces.
  - **radar_jammer**: enemy groups get no reveals or minimap.
  - **supply_drop**: falls, then refills ammo and equipment and gives armour.
  - **scout_drone**: patrols and reveals.
  - **combat_drone**: follows the owner and fires.
  - **auto_turret**: placed; acquires a target, turns at a limited speed, fires, can be shot.
  - **precision_strike**: marker, then missiles.
  - **gunship**: orbits and fires.
  - **emp_storm**: EMPs every enemy and disables their entities.
- Radar immunity (Espectro) blocks radar, pulse, sensor and drone reveals. Firing unsuppressed while
  `rules.radar` is on still reveals the shooter for 1.5 s.

## Modes

| Mode | Rules in the sim |
|---|---|
| tdm, snipers, training | +1 team point per enemy kill. The score limit wins. At time up the leader wins (draw → null). Snipers restricts weapons through `allowedWeaponClasses`. |
| ffa | The first player to the kill limit wins (`winnerId`). At time up the top killer wins. Groups are per player (1000+id). |
| dom | 3 zones. Capture by presence: 8 s, faster with more players (up to ×2). Enemies present means contested, so no progress. An empty zone decays partial progress at 0.1/s. A capturer must first undo the other team's partial progress. Every 4 s each owned zone gives +1, and occupants get `objectiveTick` score. |
| hardpoint | The first hill appears after 10 s. The hill rotates along `objectives.hardpoints` every 60 s, with a warning 5 s before. Capture takes 3 s. Then the sole occupying team scores every tick; contested gives nothing. |
| sd | No respawn. 5 s freeze, round time `roundTimeSec`. One attacker carries the bomb; when the carrier dies it drops, and attackers pick it up within 1.6 m. Plant takes 4 s inside a site while holding INTERACT. Defuse takes 6 s within 2.2 m. The bomb explodes after 40 s (10 m radius, 300 damage) and attackers win. Eliminating all defenders wins for attackers; eliminating all attackers before a plant wins for defenders; time up without a plant wins for defenders. Sides swap after `roundsToWin − 1` rounds. Defenders' snapshots hide the carrier and the dropped bomb. |
| duel | Rounds 1v1 in `duelArea`, spawned at far-apart points that alternate. 3 s prep. Elimination wins the round; at time up the higher HP wins. |
| kc | Each death drops a dog tag (20 s). An enemy pickup confirms (+1 team point, score, 50 streak points). A teammate pickup denies it. |
| gun | FFA. Each weapon kill advances one step of `GUN_GAME_PROGRESSION`. A kill with the last weapon wins. Melee demotes the victim; suicide demotes oneself. Both slots hold the current weapon, with no equipment. |

- `getResult()` is non-null once the match has ended. It holds: winner team or id, team scores, sorted
  rows, MVP (top score), duration, reason, per-player stats (departed players included), best play, ranked.
- Players can join mid-match (`addPlayer`).
- `replaceBot` hands the bot's slot to a human, keeping team, score and stats, and taking over the body
  if it is alive.
- `changeTeam` causes a silent death; the player respawns on the new side.

## Spawn selection (`spawns.ts`)

- **Pool**:
  - S&D: the attackers' and defenders' side spawns.
  - Duel: duel-area points.
  - Otherwise, for the first 10 s, the team's own spawns (FFA uses the `-1` spawns). After that, every
    spawn point.
- **Scoring**: for each candidate where the hull fits, the score adds:
  - **Enemy line of sight**: sight raycasts from enemy eyes to the spawn's head and chest within 60 m
    (smoke ignored). Penalty −120, scaled toward −60 with distance.
  - **Enemy facing** the point without LOS: −15.
  - **Nearest enemy**: +60 × min(1, d/15) + 0.6·min(d, 45). Enemies closer than 8 m: −80.
  - **Allies** within 18 m: +8 each, up to 3.
  - **Recent deaths** within 9 m in the last 12 s: up to −30 each, decaying.
  - **Hot objective zones** (dom zones being captured or contested, the active hill, S&D bomb sites): −35.
  - **Crowding**: −400 if a player is closer than 1.2 m, −15 within 4 m.
  - **Reuse** of the same point within 6 s: −40.
  - **Tie-break**: up to +3 from the match RNG (deterministic).

## Bot AI (`bots/`)

Bots are **input generators**. `BotBrain.update()` returns an `InputCmd` (move axes, view angles,
buttons) that goes through the same `stepPlayerInput` path as a human's: same weapon rules, spread, ADS,
reload, equipment and abilities. Bots never read hidden state.

**Navigation (`nav.ts`)**, built once per `MapDef` object (cached in a WeakMap). Build time is
80–140 ms; graphs have about 2–3.2k nodes.
- **Nodes**: 1.5 m grid with 9 sub-samples per cell. Every walkable level is kept (floors, catwalks,
  tunnels), as long as the standing hull has 1.75 m headroom. Obstacles under STEP_HEIGHT are stepped
  over, like the movement code does.
- **Edges**:
  - *walk*: sampled every 0.3 m; every rise ≤ STEP_HEIGHT, short step-downs ≤ 1 m, hull clear.
    Covers stairs and ramps.
  - *mantle*: a rise ≤ MANTLE_MAX_HEIGHT; the bot jumps.
  - *drop*: one-way, ≤ 3 m.
- **Cover nodes**: an obstacle at least 1 m high next to the node. Stored as a side bitmask.
- **Search**: A* on typed arrays with a binary heap. Optional avoidance areas add cost and are used for
  flanking. Paths are string-pulled (smoothing over walk edges).
- **Connectivity**: tests check it on all six maps, from team spawns to every objective and to the other
  team's spawns. No map fixes were needed.

**Perception** (10 Hz, staggered per bot):
- **Vision**:
  - FOV cone and range from `BOT_DIFFICULTY_PARAMS`;
  - range ×0.85 for crouched targets, ×0.55 for prone;
  - LOS uses the sight mask and smoke;
  - 3.5 m all-around awareness;
  - blind bots see nothing.
- **Hearing**:
  - unsuppressed shots (suppressor ×0.35), up to 3× the hearing range;
  - footsteps (Discreto ×0.3), crouched or prone quieter, within the hearing range;
  - decoy grenades;
  - a position error that grows with distance.
- **Team reveals**: radar, pulse and sensor reveals for the bot's group, exactly what a human sees on the
  minimap (none when EMP'd or jammed).
- **Damage**: gives a direction and a rough distance.
- **Memory**: forgotten after 12 s.

**Aim**:
- **Reaction time** after first sight, ×0.8–1.2 random.
- **Initial error** ~ `aimErrorDeg` × (1 + falloff·d/10). It settles exponentially with `aimSettleMs`.
  A residual jitter is re-sampled every 250–500 ms.
- **Turning** is limited to `turnSpeedDegPerSec` (×0.35 when stunned). Flinch adds error, reduced by
  Concentración.
- **Firing** only when the aim error is inside a tolerance (target angular size plus half the current
  spread). Snipers wait for full ADS.
- **Bursts**: automatic weapons fire bursts whose length and pause scale with distance and
  `burstControl`. Semi-auto, burst and bolt weapons pulse the trigger at a human cadence.

**Behaviour** (decisions at about 7 Hz). States: roam, objective, engage, cover, investigate.
- **Engage**:
  - strafe with `strafeSkill`, changing direction at random;
  - keep the preferred range (profile, adjusted by weapon class);
  - chase along the nav path when far;
  - crouch sometimes;
  - probe for ledges before strafing.
- **Low HP** (< 35 %): seek a cover node that hides the bot from the threat (`coverSeeking`), crouch and
  reload.
- **Upkeep**:
  - reload when out of combat and under half a magazine;
  - switch to the secondary when the primary is empty, and switch back later.
- **Objectives** come from `modeCtl.botObjectives`:
  - kinds: capture, defend, hold, plant, defuse, pickup, collect (dog tags), escort;
  - priority is weighted by `objectiveFocus`;
  - plant and defuse always win over hunting;
  - interact objectives hold INTERACT; zone objectives move around inside the zone.
- **Investigate** recent contacts, flanking with `flankChance` (A* avoidance around the direct line).
- **Equipment**:
  - frag, sticky and incendiary go at hidden enemies or clusters, using ballistic launch angles;
  - flash and stun go at visible enemies within 20 m, EMP at clusters;
  - mines and sensors are placed on held objectives;
  - remote charges are detonated when an enemy is near;
  - all scaled by `grenadeChance`.
- **Abilities** are used when the context fits (boost on long paths, armour or decoy in fights, pulse
  when idle, med station when hurt, barrier in long-range fights, supply when low on ammo, jammer when
  enemies are near), with probability `useAbilityChance`.
- **Streaks** are activated when ready. Target streaks aim at the largest known enemy cluster. Placed
  streaks wait until the bot is out of combat.
- **Unstick**: little progress for 1.6 s → jump and sidestep; 2.4 s → repath; 4 s → drop the goal.

**Cost**: with 12 bots, the average is about 0.19–0.22 ms per 30 Hz server tick and the peak about
1.3–3.3 ms (`bots/bots.test.ts` prints a benchmark).

## Balance hooks

- `GAME_TUNING` (tuning.ts):
  - idle input and credit;
  - assist window and minimum;
  - melee range, damage and cone;
  - headshot armour bypass;
  - fall damage;
  - fire reveal time;
  - shot and explosion event radii;
  - multikill window, longshot distance, rescue window;
  - interest ranges and grace;
  - killcam rate and window;
  - spawn weights (safe distance, death memory and radius, reuse, sight range);
  - interaction and pickup radii.
- **Content**: weapon stats and attachments, `PERK_BY_ID` effects, `ABILITY_BY_ID.params` and cooldowns,
  `STREAK_BY_ID` costs and params, `EQUIPMENT_BY_ID` (fuse, radius, damage, effect time),
  `MODE_PARAMS`, `SCORE_VALUES`, `BOT_DIFFICULTY_PARAMS`, `BOT_PROFILES`.
- **Rules (`RulesConfig`)**: health, regen, respawn delay, spawn protection, friendly fire, radar,
  streaks, abilities, allowed weapons, infinite ammo, headshots only, one-shot kill, gravity and speed
  multipliers, killcam, equal loadouts.
