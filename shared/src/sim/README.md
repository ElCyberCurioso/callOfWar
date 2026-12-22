# shared/src/sim — deterministic simulation core

Used by the server (Durable Object / Node), client prediction (main thread / Web Worker) and bots.
Pure TypeScript, no DOM/Node APIs, no `Math.random`/`Date`. All state objects are plain JSON-serializable
objects; only `CollisionWorld` and `PoseHistory` are classes (helpers, not state).

Import: `import { stepMove, CollisionWorld, vec } from '@zf/shared/sim/index'` (inside `shared/`, use relative paths).

## Conventions

- Units: metres, seconds (movement/projectiles), **milliseconds** (weapons, lag-comp, `InputCmd.rt`).
- Axes (see `types/math.ts`): +X right/east, +Y up, +Z forward/north. `yaw=0` looks +Z, positive yaw turns toward +X.
  `forward=(sin yaw,0,cos yaw)`, `right=(cos yaw,0,−sin yaw)`, `dir=(sin yaw·cos pitch, sin pitch, cos yaw·cos pitch)`, pitch>0 = up, clamped ±89°.
- Player position = **feet**, centre of the hull in XZ. Hull = AABB half-width `PLAYER_RADIUS`, height `state.height`.
- `out` parameters are optional and always last; pass them in hot paths to avoid allocation.
- Fixed step: call `stepMove`/`stepWeapon` once per `SIM_DT` (1/60 s) per input command.
- Collision contact convention: AABBs that only touch (gap ≤ `COLLISION_EPS` = 1e-5 m) do not overlap.

## vec.ts — exported as namespace `vec` (plus a few named exports)

`vec3(x,y,z)`, `set(out,x,y,z)`, `copy(a,out?)`, `clone`, `add(a,b,out?)`, `sub`, `scale(a,s,out?)`, `addScaled(a,b,s,out?)` (a+b·s),
`negate`, `dot`, `cross`, `len`, `lenSq`, `lenXZ`, `dist`, `distSq`, `distXZ`, `normalize` (zero → zero), `lerp(a,b,t,out?)`, `equals`, `isFiniteVec`.
Named too: `dirFromYawPitch(yaw,pitch,out?)`, `forwardFromYaw`, `rightFromYaw`, `yawFromDir(d)`, `pitchFromDir(d)`,
`wrapAngle(a)` → (−π,π], `angleDiff(from,to)`, `lerpAngle(a,b,t)`, `DEG2RAD`, `RAD2DEG`.
Scalars (namespace only): `clamp`, `clamp01`, `lerpScalar`, `approach(cur,target,maxDelta)`, `smoothstep01`.

## rng.ts

- `createRng(seed) → RngState {s}` (serializable), `rngNext(r)` ∈ [0,1) (mulberry32), `rngNextU32`, `rngRange(r,min,max)`,
  `rngInt(r,min,maxInclusive)`, `rngBool(r,p)`, `rngPick(r,arr)`, `rngShuffle(r,arr)`, `mulberry32(seed) → () => number`.
- Stateless: `hash32(...ints) → u32`, allocation-free `hash2/hash3/hash4` (same values as `hash32`), `hashToUnit(h)` ∈ [0,1), `hashString(str)` (FNV-1a).

## input.ts

```ts
interface InputCmd { seq; fwd; str; yaw; pitch; btn; rt }
```
`fwd/str` ∈ [−1,1] (str>0 = right, |(fwd,str)| ≤ 1); `yaw/pitch` rad; `btn` = `Btn` bitmask of **held** state
(toggle/hold and auto-sprint are resolved on the client; edges are derived from the previous command);
`rt` = server time (ms) the client was rendering remote entities at.

- `sanitizeInput(raw, out?) → InputCmd`: accepts untrusted partial data. NaN/non-number → 0; `seq` floored to [0, 2³²−1];
  fwd/str clamped and normalized to length ≤ 1; yaw wrapped to (−π,π]; pitch clamped ±`MAX_PITCH_RAD` (89°);
  btn masked to `BTN_ALL_MASK`; rt ≥ 0. `out` may be the input object.
- `createInputCmd(partial?)`, `isDown(btn,mask)`, `pressed(btn,prev,mask)`, `released(btn,prev,mask)`.

## collision.ts — `CollisionWorld`

`new CollisionWorld(boxes: MapBox[], { cellSize?=4, maxCellsPerBox?=64 })`. Per box flags: `collide` (default true),
`blocksBullets` (default = collide), `blocksSight` (default = blocksBullets). Masks: `'move'` → collide, `'bullet'`, `'sight'`.
Box indices `0..staticCount-1` are `MapDef.boxes` indices; dynamic boxes get ids ≥ `staticCount`.
Broadphase: uniform XZ grid; huge boxes (floors) and dynamic boxes outside the grid are in an always-tested list.

| Method | Description |
|---|---|
| `raycast(origin, dir, maxDist, mask, out?) → RayHit \| null` | `dir` unit. Nearest hit in [0,maxDist]. `RayHit {dist, point, normal, boxIndex, surface}`; normal is the axis face normal; origin inside a box → `dist 0`, normal `−dir`. Grid DDA + slab test. |
| `segmentClear(a, b, mask) → boolean` | true if nothing blocks a→b (touching exactly at b does not count). Any-hit early out. |
| `overlapsAABB(min, max, mask='move') → boolean` | strict overlap. |
| `queryAABB(min, max, mask='move', out=[]) → number[]` | indices of strictly overlapping boxes. |
| `sweepAxis(min, max, axis 0\|1\|2, delta, mask='move') → number` | allowed displacement of the AABB along one axis without penetrating (boxes already overlapping are ignored → can escape). Sets `world.sweepHit` (box index or −1). Covers the whole swept volume (no tunnelling). |
| `groundHeight(x, z, fromY, halfWidth=0) → number` | highest walkable top (`collide` boxes) ≤ fromY whose XZ footprint overlaps the square; `-Infinity` if none. Sets `world.groundHit`. |
| `addDynamicBox({min,max,surface?='metal',collide?,blocksBullets?,blocksSight?}) → id` / `removeDynamicBox(id) → boolean` | deployable barriers etc. |
| `boxSurface(i)`, `boxFlagsAt(i)`, `isDynamic(i)`, `getBox(i) → BoxInfo` (allocates), `boxCount`, `dynamicCount` | |

Helpers: `maskBits(mask)`, `boxFlags(box)`, `createRayHit()`, `BOXFLAG_COLLIDE/BULLETS/SIGHT`, `COLLISION_EPS`.

## movement.ts — character controller

- `type Stance = 0 | 1 | 2` (stand, crouch, prone); `STANCE_STAND/CROUCH/PRONE`, `stanceHeight(st)`.
- `createMoveState(feetPos, yaw=0) → MoveState` (starts on ground, standing, stamina 1).
- `stepMove(state, cmd, params, world, dt, out?) → MoveEvents` — mutates `state`; uses only its arguments (deterministic).
- `defaultMoveParams() → MoveParams`. Fields the game sets per frame: `adsMult` (use `adsMoveMultiplier(stats, adsT)`),
  `weaponMult` (= `WeaponStats.moveSpeedMult`), perks `perkMoveMult/perkSprintDurationMult/perkMantleSpeedMult/perkStanceSpeedMult`,
  rules `speedMult/gravityMult`, and gates `canMove` (pre-match freeze), `canSprint`, `canJump`, `fireStopsSprint`.
  Tuning defaults: baseSpeed 5.2 m/s, sprint ×1.45 (7.54), crouch ×0.55, prone ×0.22, full speed in 0.12 s, stop in 0.1 s,
  air accel limited (no strafe gain), gravity 20 m/s² (jump v0 uses base gravity → low-g mutator jumps higher), jump apex 1.0 m,
  jump cooldown 0.3 s, sprint 5 s of stamina (regen 0.4/s after 0.6 s; needs ≥0.15 to start), slide ×1.35 decaying to crouch speed over 0.7 s,
  slide cooldown 1 s, stance height speed 3 m/s, mantle 0.45 s within 0.7 m, footstep stride 2.2 m.
- `MoveState` (plain object): `pos` (feet), `vel`, `yaw`, `pitch`, `stance` (logical), `height` (current hull height, transitions toward
  `stanceHeight(stance)`), `onGround`, `sprinting`, `stamina` 0..1, `staminaDelay`, `slideTime` (remaining s, >0 = sliding), `slideSpeed0`,
  `slideCooldown`, `mantleTime` (remaining s, >0 = mantling), `mantleDuration`, `mantleFrom`, `mantleTo`, `jumpCooldown`, `prevBtn`,
  `stepAccum`, `airTime`, `lastSurface`, `groundY` (feet y when last grounded), `stanceOverride` (−1 none / 0 / 1).
- `MoveEvents`: `jumped`, `landed` + `fallSpeed` (m/s, positive), `slideStart`, `slideEnd`, `mantleStart`, `mantleEnd`, `stanceChanged`,
  `footstep: SurfaceType | null` + `footstepLoudness` (sprint 1, run 0.7, crouch 0.3, prone 0.12).
- Rules implemented:
  - Collide-and-slide per axis (Y, X, Z) with swept AABBs; substeps of ≤ 0.2 m; step-up ≤ `STEP_HEIGHT` on ground; ground snap
    (≤ STEP_HEIGHT) when walking down; walking off higher ledges falls.
  - Sprint: `SPRINT` held, on ground to start, stance stand, `fwd > 0.5` and `|str| ≤ fwd`, not `ADS`, not `FIRE` (if `fireStopsSprint`),
    stamina > 0. Drains stamina; at 0 sprint stops.
  - Stance from held `PRONE` (priority) / `CROUCH`. Rising requires headroom (overlap test); otherwise stays lower (tries the intermediate).
    A `SPRINT` edge while crouched/prone, or a `JUMP` edge, caps the stance (`stanceOverride`) until the buttons agree or a new CROUCH/PRONE edge:
    jump from prone → crouch, from crouch → stand (no jump), sprint → stand.
  - Slide: `CROUCH` edge while sprinting on ground at ≥ 80% run speed. Crouch hull, limited steering (1.2 rad/s), ends crouched
    (or on JUMP edge = slide-jump, leaving ground, hitting a wall, or PRONE).
  - Mantle: `JUMP` edge (stand/crouch) facing an obstacle within `mantleReach` whose top is in (STEP_HEIGHT, MANTLE_MAX_HEIGHT] above the feet,
    with free hull space above the current position and on top (stands, or crouches if only crouch fits). Holding JUMP while airborne
    also mantles, limited to MANTLE_MAX_HEIGHT above `groundY`. Deterministic interpolation, no collision: rise (55%) then forward.
- Helpers: `eyeHeight(state)` / `eyeHeightForHull(h)` (piecewise-linear EYE_HEIGHT_* by current hull height), `eyePos(state,out?)`,
  `isOutOfBounds(pos, bounds)` (outside X/Z or below `bounds.min.y`), `moveHull(state,outMin,outMax)`, `jumpVelocity(params)`,
  `isSliding`, `isMantling`, `createMoveEvents()`.

## hitbox.ts

Local frame: origin at feet, +Z forward (yaw), +X right. `world = pos + rotY(yaw)·(lx, ly·scaleY, lz)`:
`wx = pos.x + lx·cos(yaw) + lz·sin(yaw)`, `wz = pos.z − lx·sin(yaw) + lz·cos(yaw)`.

- Layouts `HITBOX_STAND`, `HITBOX_CROUCH`, `HITBOX_PRONE` (`HITBOX_LAYOUTS[stance]`): `{name, stance, nominalHeight, bounds, boxes: HitboxDef[]}`,
  `HitboxDef {part: 'head'|'chest'|'stomach'|'armL'|'armR'|'legL'|'legR', zone: HitZone, min, max}`. Head contains the stance's eye height.
  Prone: head over the hull centre, body extends to z = −1.7 (behind).
- `selectHitboxLayout(pose)` picks the layout by **current hull height** (so it matches the hull/avatar during transitions);
  `hitboxScaleY(pose, layout?)` = height / nominal (stand/crouch, clamped 0.7–1.3; prone 1).
- `type HitPose = {pos, yaw, stance, height}` (a `MoveState` or a `PoseHistory` sample works).
- `raycastPlayer(origin, dir, maxDist, pose, out?) → {dist, zone, part, point} | null` (nearest box; cheap XZ reject first).
- `hitboxCenterWorld(pose, part, out?)` (bot aim / debug), `HITBOX_MAX_RADIUS_XZ`.

## weapon.ts

- `resolveWeaponStats(def, attachments) → WeaponStats`: multiplies `mods` in order, then clamps (rpm 20–2400, magSize/reserve integers,
  minDamage ≤ damage, rangeEnd ≥ rangeStart, times ≥ sane minimums, spreads 0–30°, moveSpeedMult 0.5–1.3, adsZoom 0.1–1).
  An attachment `opticZoom` replaces `adsZoom` (last wins).
- `createWeaponRuntime(primaryStats, secondaryStats) → WeaponRuntime` (full mags + reserves, slot 0 active). `refillAmmo(rt, stats)`.
- `stepWeapon(rt, cmd, ctx, dtMs, out?) → WeaponEvents`. `WeaponCtx = { stats: [WeaponStats, WeaponStats], defs: [WeaponFireDef, WeaponFireDef]
  (fireMode, burstCount, burstDelayMs, pellets — a WeaponDef works), sprinting, sliding, airborne, stance, moving (0..1), canAct, infiniteAmmo,
  switchSpeedMult, adsAllowed, seed }`.
- `WeaponRuntime` (plain): `active`, `ammo[2]`, `reserve[2]`, `fireCooldownMs`, `reloadLeftMs`, `reloadTotalMs`, `reloadEmpty`, `reloadCommitted`,
  `switchLeftMs`, `switchTotalMs`, `switchTo`, `sprintRecoverMs`, `burstLeft`, `burstCooldownMs`, `adsT`, `shotIndex`, `triggerLatch`,
  `meleeLeftMs`, `meleeCooldownMs`, `inspectLeftMs`, `boltLeftMs`, `fireBufferMs`, `prevBtn`.
- Behaviour (actions happen at the start of the tick, `…LeftMs` timers count down at its end):
  - auto: continuous while FIRE held, exact average cadence (fractional carry only during sustained fire; 600 rpm → 10 shots/s at 60 Hz).
    semi/bolt: one shot per trigger pull (`triggerLatch`), clicks ≤ 120 ms before ready are buffered. burst: `burstCount` shots at rpm
    (continues if the trigger is released), then `burstDelayMs`. bolt sets `boltLeftMs` = interval.
  - Cannot fire while sprinting, during `sprintToFireMs` after the sprint ends, while switching, during melee (350 ms) or if `!canAct`.
  - ADS: `adsT` += dt/adsMs while ADS held (not sprinting/switching/meleeing, `adsAllowed`); exits 1.33× faster.
  - Reload: RELOAD edge (ammo < mag, reserve > 0 or infiniteAmmo). Tactical = `reloadMs`, empty = `reloadEmptyMs`. Ammo moves from reserve at
    80% of the reload (`reloadCommit` event); a fresh FIRE press with ammo > 0 cancels it (ammo kept if already committed);
    switching and melee cancel it; sprinting does not. Firing an empty weapon → `dryFire` then auto reload. `infiniteAmmo` = reserve not consumed.
  - Switch: SWITCH edge toggles, SLOT1/SLOT2 select; duration `stats[target].switchMs / switchSpeedMult`; `active` changes at the end (`switchDone`).
  - MELEE edge → `meleeSwing` (cooldown 700 ms). INSPECT edge when idle → `inspectStart` (2.6 s); any action cancels (`inspectCancel`).
- `WeaponEvents`: `shots: ShotEvent[]` (`{shotIndex, slot, spreadDeg, pellets: Vec3[]}` — unit dirs, 1 per pellet), `reloadStart`, `reloadCommit`,
  `reloadDone`, `reloadCancel`, `switchStart`, `switchDone`, `dryFire`, `meleeSwing`, `inspectStart`, `inspectCancel`, `lowAmmo` (mag crossed ≤25%).
- Spread: `computeSpreadDeg(stats, adsT, moving, stance, airborne, sliding)` = lerp(hip·(1+0.6·moving), ads, adsT) × crouch 0.8 / prone 0.6
  × 1.8 airborne or sliding. `spreadDirection(yaw, pitch, spreadDeg, seed, shotIndex, pelletIndex, out?)` → unit dir uniform in the cone,
  hash-based (same inputs → same dir on client and server). Recoil is visual (client camera), not simulated here.
- Also: `fireIntervalMs(stats)`, `adsMoveMultiplier(stats, adsT)`, `isReloading`, `isSwitching`, `WEAPON_TUNING` constants.

## ballistics.ts

- `damageAtDistance(stats, dist)`: `damage` until `rangeStart`, linear to `minDamage` at `rangeEnd`.
- `computeHitDamage(def, stats, zone, dist, {headshotsOnly?, oneShotKill?, hardcoreMult?=1}) → int`: `damageAtDistance × zoneMult[zone] × hardcoreMult`,
  rounded (min 1 if > 0); 0 for non-head when `headshotsOnly`; `ONE_SHOT_KILL_DAMAGE` (10000) with `oneShotKill`. Apply per pellet.
- `traceShot(world, origin, dir, maxRange, targets: Iterable<{id, pose: HitPose}>, ignoreId) → { player?: {id, zone, part, dist, point}, world?: RayHit, end }`:
  nearest of world (mask `'bullet'`, so non-bullet-blocking boxes are ignored) and player hitboxes. For lag compensation pass rewound poses.

## projectile.ts

- `createProjectile(pos, vel) → ProjectileState {pos (centre), vel, age, stuck, stuckTo?, stuckBox, restTime, settled, bounces}`.
- `stepProjectile(p, world, dt, {gravity, bounce, sticky, radius, friction?=4, airDrag?=0.05}, out?) → {bounced, surface?, stuck, settled, impactSpeed}`:
  cube of half-size `radius` against `'move'` boxes, per-axis sweeps with substeps (no tunnelling at any speed); bounce = −v·bounce on the hit axis
  plus tangential loss, impacts < 1.5 m/s just stop that axis (no event); rolling friction on ground; settles after 0.25 s below 0.25 m/s.
  `sticky` → sticks on first contact (`stuck`, `stuckBox`); sticking to players (`stuckTo`) is decided by the game layer.
- `explosionFalloff(center, radius, targetFeet, world, targetHeight=PLAYER_HEIGHT_STAND) → 0..1`: linear falloff on the distance from the centre to
  the target's vertical segment; segments to chest (60% height) and head (90%) with mask `'bullet'`; both blocked → ×0.25.
- `throwVelocity(yaw, pitch, speed, inheritVel?, out?)` = dir(yaw, pitch + `THROW_LOFT_RAD` 0.12)·speed + inheritVel·`THROW_INHERIT` (0.5).

## lagcomp.ts

- `new PoseHistory(capacity=64)`: preallocated ring of `HistoryPose {t (ms), pos, yaw, pitch, stance, height}`.
  `push(t, {pos, yaw, pitch, stance, height})` (t equal to newest overwrites, older ignored, full → drops oldest),
  `sample(t, out?) → HistoryPose | null` (clamped to [oldest, newest]; pos/height/pitch linear, yaw shortest-path, stance from nearer sample),
  `size`, `oldestTime()`, `newestTime()`, `at(i)`, `clear()`.
- `rewindTime(nowMs, clientRt, maxMs = MAX_LAG_COMP_MS) → ms`: `clientRt` clamped to [now − maxMs, now]; non-finite → now.

Typical server hit validation: `t = rewindTime(now, cmd.rt)`; for each other player `history.sample(t)` → `traceShot(world, eye, pellet, stats.maxRange, rewound, shooterId)`.
