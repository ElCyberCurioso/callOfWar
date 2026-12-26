# Render: weapons, viewmodel, avatars, menu scene, camera FX

Procedural models and animation for ZERO FRONT. Every mesh is generated in code; cloth uses CC0 scans. Material values: `docs/VISUALS.md`.
Units: metres, seconds (or ms where the name says `dtMs`), radians unless the name ends in `Deg`.
Babylon conventions: left-handed, +Y up, yaw 0 faces +Z, `camera.rotation = (-pitch, yaw, roll)`.

Dev page: `client/dev/models.html` (`npx vite` in `client/`, then open `/dev/models.html`).
Tabs: `weapons` (18-weapon gallery, attachment selectors, camos, LOD, action/mag sliders),
`avatars` (8 operators, all animations, relation/highlight/LOD, hitbox wireframes, fire/die/revive/inspect),
`viewmodel` (first-person test room; click to capture the mouse; WASD, Shift sprint, Space jump, C crouch/slide,
Z prone, 1/2 switch, LMB fire, RMB ADS, R reload, X inspect, V melee, G grenade), `menu` (MenuScene preview).
URL params: `mode`, `w=<weaponId>`, `anim=<name>`, `menu=background|operator|weapon`, `q=<preset>`.
`window.__vmDemo` (viewmodel tab) exposes `vm`, `S`, `press(code)`, `setRmb(b)`, `setLmb(b)` for automation.

Measurement page: `client/dev/check.html`. `window.zfCheck` has `adsAll(vmFov, weapon?)` (reticle offset and
viewmodel coverage of the central window for every weapon and optic), `contrast(map, preset, spots)` (avatar against
background at 30 m in the darkest spots), `blacks(map, preset)`, `glowTest(map, preset, spot, entity)` (with a noise
floor in `control`), `perf(map, preset, frames, ads)` and `view(opts)`. Add `?idle=1` to load it without running anything.

## Files

| File | Content |
| --- | --- |
| `weaponModel.ts` | `buildWeaponMesh()` → `WeaponMesh` |
| `weapon/bodies.ts` | Layout + geometry of the 13 bodies (long guns, handguns, revolver) |
| `weapon/parts.ts` | Stocks, grips, magazines, muzzle devices, irons, optics, foregrips, laser, light, bipod |
| `weapon/wsurf.ts`, `weapon/wtex.ts` | Surface shader (finish, edge wear, oil, stipple per vertex) and its two textures |
| `weapon/wgeo.ts`, `weapon/wmat.ts` | Per-(group, material) geometry batches; weapon materials and camos |
| `viewmodel.ts` | `ViewModel` (first-person arms + weapon, second camera) |
| `avatar.ts`, `avatar/*.ts` | `PlayerAvatar` (third-person soldier), skeleton (`rig.ts`), body (`body.ts`, `kit.ts`, `head.ts`, `cloth.ts`), vertex shading (`bake.ts`), gloved hands (`hands.ts`), first-person arms (`fpArms.ts`), materials and textures (`amat.ts`, `atex.ts`) |
| `menuScene.ts` | `MenuScene` (hangar backdrop, operator, armory) |
| `cameraFx.ts` | Pure camera effects (shake, recoil kick, FOV, head bob, flinch, landing) |

## Weapons — `buildWeaponMesh(scene, def, attachments, camo, assets, opts?)`

`opts: { viewmodel?: boolean; lod?: 0 | 1; flashlightLight?: boolean; layerMask?: number }`

Weapon space: +Z = muzzle, +Y up, origin = trigger at bore height. Returns `WeaponMesh`:

- Nodes: `root`, `muzzle` (+Z = fire direction), `eject` (+X = ejection), `sight` (ADS eye point, includes the
  optic's eye relief), `magazine`, `boltOrSlide`, `gripR` / `gripL` / `magHand` / `actionHand` (wrist anchors,
  hand frame: −Y = fingers), `butt`, `slotAnchors[slot]`, optional `laserBeam`, `flashlight` (SpotLight).
- Info: `actionKind` (`charging|side|bolt|pump|cover|slide|cylinder`), `reticle`, `scoped`, `opticZoom`,
  `suppressed`, `isHandgun`, `layout`, `meshes`. In `layout`, `aimPoint` is what must sit on the camera axis at ADS
  (front sight or optic lens), `lens` the optic's window half size, `adsVmZoom` an optional viewmodel FOV factor.
- LOD 0 parts get automatic chamfers; `EDGE` in `weapon/wgeo.ts` sets how bright the worn edges are per material.
- Methods: `setCamo(camo)`, `setActionT(0..1)`, `setMagOffset(x, y, z, rx?, rz?)`, `setLaserLength(m)`,
  `setLightsEnabled(b)`, `setEnabled(b)`, `setLayerMask(mask)`, `getMuzzleWorld(outPos, outDir)`,
  `drawCalls()`, `dispose()`.
- Static parts are merged per material; magazine and action are separate meshes. Measured: 6 draw calls for
  a bare AX-14, 10–13 with optic + muzzle + grip + laser, 4–6 at LOD 1 (no glass/reticle).
- Camos: solid, metal (clear-coat / iridescence), pattern (world-UV camo texture), animated (UV scroll +
  emissive pulse, registered once per scene).

## ViewModel — `new ViewModel(scene, worldCamera, assets, gfx)`

Second camera `vm.camera` (TargetCamera parented to the world camera, `layerMask = VIEWMODEL_LAYER`
(0x10000000), own FOV) appended to `scene.activeCameras` right after the world camera; it renders after the
world with the depth buffer cleared, so the weapon never clips into walls. The world camera keeps the default
mask (the constructor strips `VIEWMODEL_LAYER` from it). Shadow maps are rendered once per frame, so the extra
camera only costs the viewmodel draw calls. The map glow layer is
bound to the world camera by the constructor; bind other effect layers to it as well.
`attachCamera()` re-inserts the camera if game code replaces `scene.activeCameras`.

- `setWeapons(primary: ViewModelWeapon | null, secondary)` — `{ def, attachments, camo }`; rebuilds only what
  changed (camo-only changes are a material swap).
- `setGloves(color)`, `setSleeves(color, accent?)`, `setFov(hfovDeg)` (same convention as `gfx.fov`),
  `setReduceMotion(b)`.
- `update(dtMs, input: ViewModelInput)` every frame after the world camera moved:
  `activeSlot 0|1`, `adsT 0..1`, `moveSpeed m/s`, `sprinting`, `sliding`, `crouched`, `prone`, `airborne`,
  `landed?` (downward impact speed m/s on the landing frame), `reloadT 0..1|null`, `reloadEmpty`,
  `switchT 0..1|null` (0–0.5 lowers the previous weapon, 0.5–1 raises `activeSlot`), `inspectT`, `meleeT`,
  `throwT` (grenade leaves the hand at ≈0.42), `lookDeltaYaw/Pitch` (rad this frame), `reduceMotion`, `hidden`.
- `fire(intensity = 1)` → `ViewModelShot` (shared object): `pos`/`dir` and `ejectPos`/`ejectDir` in world space,
  corrected for the FOV difference so world-camera effects (tracers, flashes) line up on screen with the
  viewmodel muzzle; `muzzleNode` (raw VM node, for effects drawn in `VIEWMODEL_LAYER`), `suppressed`, `slot`.
  Bolt-action and pump weapons cycle automatically after each shot (duration from `rpm`).
- `onShot: (e: ViewModelShot) => void` hook, `getMuzzleWorld()`, `getEjectWorld()`.
- `getAdsInfo()` → `{ reticle, scoped, opticZoom, scopeOverlay }`: with a precision scope the viewmodel hides
  above adsT 0.9 and the HUD should draw the scope overlay.
- Aiming: at full ADS the viewmodel FOV is always 68° (`ADS_VM_FOV`, times `layout.adsVmZoom`), whatever the player
  chose, because the sights are sized for it. `aimPoint` is held on the camera axis, and the reticle is collimated
  (`alignReticle`): it stays at the screen centre, where the bullet goes, while the housing sways and kicks.
- Light rig: `vm-key` and `vm-rim`, fixed to the camera and restricted to `VIEWMODEL_LAYER`. Colour and strength
  come from the map's `map-sun` and `map-hemi`, so the weapon follows the map's mood.
- Animations: idle breathing, distance-driven figure-8 bob, sprint/crawl pose, slide cant, airborne float,
  landing dip, look sway (springs), recoil springs about the trigger hand, ADS (sight anchor → screen centre),
  reloads per type (box/curved/drum/belt magazine, pistol drop-free, LMG feed cover, shotgun shell-by-shell +
  pump, revolver swing-out + speed loader, bolt/charging handle/slide release on empty), switch lower/raise,
  inspect, weapon-bash melee, left-arm grenade throw. Two-bone IK puts the hands on the weapon anchors.
- Draw calls: 4 (arms: sleeves, gloves, gear, accent) + weapon → measured 10 (bare AX-14) to 13.
- `drawCalls()`, `dispose()` (removes the camera from `scene.activeCameras`).

## PlayerAvatar — `new PlayerAvatar(scene, assets, cosmetics, operator, relation, opts?)`

`relation: 'ally' | 'enemy' | 'self'`; `opts: { lod?: 0|1; weaponLod?: 0|1 (default 1); castShadows? (default true) }`.
Skeleton of 17 bones (pelvis, spine, chest, neck, head, upper/fore arms, hands, thighs, shins, feet) as
TransformNodes linked to a Babylon `Skeleton`; the body is one skinned mesh per material. Proportions match
`shared/src/sim/hitbox.ts` (1.8 m standing, eyes ≈1.63; crouch 1.2; prone 0.6 lying along the yaw direction,
legs towards −Z) — verified with the hitbox overlay of the dev page.

- `setWeapon(def, attachments?, camo?, switching?)` (`switching`: the model changes halfway through the gesture),
  `setWeaponCamo(camo)`, `setCosmetics(cosmetics, operator)`,
  `setRelation(rel)` (team strips on back plate, shoulders and helmet), `setHighlighted(b)` (overlay + outline
  in the relation colour), `setLod(0|1)`, `playGesture('reload' | GestureKind)` (`avatar/gestures.ts`).
- `update(dtMs, st: AvatarState)`: `pos` (feet, world), `yaw`, `pitch` (+ up), `stance 0|1|2`, `speed` (m/s),
  `localVel { fwd, right }` (m/s), `sprinting`, `sliding`, `airborne`, `ads`, `reloading`, `alive`, `visible`,
  optional `flags` (PF of the simulation: start and withdraw the gestures), `lowReady 0..1`, optional `height` (hull height for exact stance blending).
  Gait phase advances with distance; strafing/back-pedal from `localVel`; crouch-walk, prone crawl, slide,
  jump tuck, aim pitch spread over spine/chest/neck/head, reload gesture, weapon recoil.
- `fire()` → `{ pos, dir }` muzzle world (shared vectors) and calls `onShot(pos, dir, suppressed)`.
- `die(hitDir?)`: buckles, falls along the shot direction, weapon stays in the right hand, fades out after
  ≈3.2 s; `update` with `alive: true` revives. `isDead`, `getHeadPosition(out)`, `drawCalls()`, `dispose()`.
- Draw calls: 8–9 for the body at LOD 0 (13–14k triangles), 2 at LOD 1 (under 3k), plus weapon 5–6 at LOD 1.
- A new look costs 60–110 ms of CPU, then it is cached: call `prepareSoldier()` before the player is needed
  (`RemotePlayers.prewarm`).

## MenuScene

Supported constructors (the UI adapter tries the first, then the second):

```ts
new MenuScene(gameEngine, canvas?)            // GameEngine: creates its scene, calls ge.setScene() and
                                              // ge.setFrameCallback(update). The caller runs ge.start().
new MenuScene(babylonEngine, canvas?, { gfx }) // raw AbstractEngine: call update(dtMs) + render() yourself.
new MenuScene(gameEngine, canvas, { autoRun: false }) // GameEngine without taking over the loop.
```

- `setMode('background' | 'operator' | 'weapon')`, `getMode()`.
- `setOperator(cosmetics, operator?)` (operator defaults to `OPERATOR_BY_ID[cosmetics.operator]`).
- `setWeapon(def, attachments?, camo?)` or `setWeapon(loadout: WeaponLoadout)` (ids are resolved).
- `highlightAttachmentSlot(slot | null)`: the armory camera focuses the slot and shows an amber marker.
- `attachInput(el)` → detach function (also `detachInput()`): drag turns the operator (operator/background)
  or orbits the weapon (weapon); wheel zooms in weapon mode.
- `update(dtMs)`, `render()`, `dispose()` (releases the GameEngine loop only if it owns it).
- The subject is framed right of centre. Draw calls measured: 40 (operator mode), 26 (armory).

## cameraFx.ts (pure, no Babylon)

`CameraFx({ seed, baseFovDeg, reduceMotion })` aggregates:
`shake: TraumaShake` (`add(0..1)`), `recoil: RecoilKick` (`kick({ recoilVert, recoilHoriz, recoilRecovery }, mult)`,
seeded biased horizontal wander, recovery at `recoilRecovery` °/s, `visualOnly` when the sim owns aim recoil),
`fov: FovController` (ADS × `adsZoom` or `opticZoom`, sprint +5° unless reduce motion), `bob: HeadBob`,
`flinch: DamageFlinch` (`hit(relYaw, amount)`), `landing: LandingDip` (`land(impactSpeed)`).
`update(dtMs, { adsT, adsZoom, opticZoom?, sprinting, speed, grounded, crouched })` →
`{ pitch, yaw, roll, x, y, fovDeg }`: add pitch/yaw to the view, roll to `camera.rotation.z`, x/y to the eye
position (view space) and convert `fovDeg` with `horizontalFovToVerticalRad()`. `setReduceMotion(b)`,
`setBaseFov(deg)`, `reset()`.

## Disposal

Everything created here is disposed by its owner's `dispose()`. Materials are shared through the
`AssetManager` cache (keyed by colour / camo) and are freed with the AssetManager, not by the models.
