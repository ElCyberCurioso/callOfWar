# client/src/render — world rendering

Maps, props, weather, minimap, combat effects, entity visuals and objective markers.
Geometry is procedural; surfaces and cloth use CC0 scans (`client/public/textures`). Exact look values: `docs/VISUALS.md`. Babylon.js 9 (`@babylonjs/core`, WebGL2).
Player avatars, weapons, the viewmodel, the menu scene and camera effects are documented in
[README.models.md](./README.models.md).

## Modules

| File | Purpose |
|---|---|
| `mapRenderer.ts` | `buildMapVisual(scene, map, gfx, assets) → MapVisual`; `mapVisualSteps(…)`, the same a piece per step |
| `props/*.ts` | One generator per `MapProp.kind`, plus a generic fallback |
| `weather.ts` | `WeatherSystem`: snow, rain, dust or embers that follow the camera |
| `minimap.ts` | `buildMinimap(map, opts)`: top-down canvas and coordinate transforms |
| `effects.ts` (+ `effects/`) | `EffectsManager`: muzzle flashes, tracers, impacts, decals, casings, explosions, smoke, fire, waves |
| `entities.ts` (+ `entities/`) | `EntityVisuals` for every `EntityKind`, and `ZoneVisuals` for capture zones and bomb sites |
| `dev/` | Dev page logic (`client/dev/render.html`) |

Every module is free of side effects on import (`core/adapters.ts` globs `render/**`).

## MapVisual (`mapRenderer.ts`)

```ts
const visual = buildMapVisual(scene, map, gfx, assets);   // synchronous, over 1.5 s: dev pages only
const visual = await runInSlices(mapVisualSteps(scene, map, gfx, assets), alive);   // a match (`core/slices.ts`); null if it was closed
visual.update(dtMs, camera.globalPosition);              // every frame
visual.setGraphics(gfx);  visual.setWeatherEnabled(on);  visual.dispose();
visual.minimap.canvas / .worldToMinimap(x, z) → {u, v} (0..1, north up) / .minimapToWorld / .bounds
visual.groundHeightAt(x, z, fromY)   visual.coverHeightAt(x, z)   visual.stats
```

How it builds a map:
- **Boxes:** visible boxes are merged into one mesh per `pattern:roughness:metallic` signature. The albedo comes from vertex colours, and the UVs are world-aligned at `material.tile`. Emissive and alpha materials (glass, grates) keep their own meshes. Boxes with `visible: false` are not drawn: clips, bounds, and the `solid:<kind>` collision of solid props.
- **Modules:** boxes tagged as covers, crates, pallets or ruins are filled with copies of the Blender modules (`props/modules.ts`, one draw call). Collision does not change; a slightly smaller box casts the shadow. Without `props.glb` (verylow, failed download) the plain box is drawn.
- **Props:** all props are merged per material, with one emissive mesh per colour. Signs share one text atlas. Water uses a scrolling normal map.
- **Lighting:** the sky (`sky.ts`) provides the environment texture. Exp² fog takes its density from the theme and from `drawDistance`. There is a hemispheric light and a sun.
- **Baked light:** from `low` up, `surface/lightVolume.ts` bakes one bounce of sky, sun and lamps into a 1 m grid plus a 0.4 m occupancy grid. `surface/surfacePlugin.ts` adds it to every static material as ambient light, together with corner dirt, worn edges and weather. The hemispheric light then only lights actors. `exposure.ts` reads the same grid to adapt the camera exposure.
- **Details:** `details/` adds decals, debris, plants and air in their own asset scope (`<scope>:dress`); a live preset change rebuilds only them.
- **Mood and legibility:** `mapMood(theme, lightDir)` derives the ambient strength (with a luminance floor), the ground bounce, the environment level and the contrast from the map theme, so shaded surfaces at player height stay readable. The hemispheric light is tilted towards the sun. A second one, `map-actors`, lights everything except the static map, so avatars and entities separate from the background. `liftAlbedo()` in `props/common.ts` keeps very dark colours above black, and `MAP_METAL_MAX` caps metalness (a metal surface with little to reflect renders black).
- **Shadows:** the `ShadowGenerator` is registered in `sceneRegistry`. The sun's shadow frustum is fixed to the map bounds. Static geometry casts shadows through a single *shadow proxy* mesh (`map:shadowProxy`), so there is one caster draw.
- **Map lights:** capped by `maxMapLights(gfx)`. They use the clustered container, or up to 3 regular lights as a fallback.
- **Glow:** a `GlowLayer` is used when bloom is on. The shadow proxy acts as a black occluder in the glow pass, so lamps and entity glows do not show through walls or props. Avatars and entity bodies are not occluders: a glow behind them still blooms over them, and fixing that would cost one more draw per avatar part in the glow pass. `ViewModel` binds the layer to the world camera (`setSceneGlowCamera`); otherwise Babylon runs the whole pass once per camera.
- **Freezing:** materials and world matrices are frozen after 30 frames. A change to `cheap` (verylow) rebuilds the static geometry.

## Props (`props/`)

Each generator is `(ctx, prop, matrix, scale) => void`, registered in `PROP_GENERATORS`
(`props/index.ts`). Unknown kinds use the generic fallback and are listed in `stats.unknownPropKinds`.

Every kind used by the 7 maps has its own generator: antenna, barrel, cable, fence, forklift,
generator, lamp, light_strip, pipe, satellite_dish, sign, tank, tree_dead, vehicle, vent. The
other generators are crane, furnace, container_detail, train_car, crate, console, desk, monitor,
server_rack, railing, helipad_marking and water_surface.

Solid props (barrel, forklift, vehicle, tank, generator, satellite_dish) are sized to
`PROP_BASE_SIZES × scale`, so their invisible clip boxes have a visible counterpart:
- The vehicle cabin covers the cabin collision box.
- The tank has a square support frame at the corners of its box.
- The dish stands on a 4×4 pad with a railing around it.
- The generator has no parts that stick out of its box.

## WeatherSystem (`weather.ts`)

The map renderer creates it from `theme.weather`. Particles live in world space, wrapped into a
box around the camera. Particles under roofs are culled with `coverHeightAt`. Particle counts
scale with `particleScale(gfx)`, and the system can be toggled with `setWeatherEnabled`.

## EffectsManager (`effects.ts`)

```ts
const fx = new EffectsManager(scene, assets, gfx);   fx.prewarm();   // after map load
fx.muzzleFlash(pos, dir, { suppressed?, big?, noLight? });  fx.tracer(from, to);
fx.impact(point, normal, surface /* SurfaceType | 'player' */);  fx.playerHit(point, dir);
fx.shell(ejectPos, ejectDir, scale?);  fx.explosion(pos, radius, 'frag'|'incendiary'|'emp'|'flash'|'stun'|'airstrike'|'small', fireMs?);
const id = fx.smoke(pos, radius, durationMs);  fx.fire(pos, radius, durationMs);  fx.stopVolume(id);
fx.empWave(pos, radius);  fx.reconPulse(pos, radius);  fx.smokeDensityAt(x, y, z) → 0..1
fx.update(dtMs);  fx.setGraphics(gfx);  fx.clear();  fx.dispose();
```

- **Pooling:** effects use 11 thin-instanced `BillboardSystem`s (`effects/billboards.ts`), and each costs 1 draw call only while active. There are also a bullet-hole ring and a scorch ring (`effects/decals.ts`), a pool of casings with bounce physics (`effects/shells.ts`), 4 pooled wave spheres and a smoke overlay on the camera. Nothing is allocated per frame.
- **Impacts by surface:** metal gives sparks and a glow, concrete gives dust and chips, wood gives splinters, sand and dirt give dust, snow gives a puff, glass gives shards, tile gives chips, and water gives a splash and a ring with no decal. `'player'` gives a dark, non-gory puff.
- **Decals:** the number of decals depends on the preset (`maxDecals(gfx)`: 48 to 256, and 0 when `!gfx.decals`). Decals fade out after 30 s.
- **Smoke:** the density does not depend on the particle preset, so smoke blocks vision the same way for everyone. It fills in under 1 s and grows to full size in 1.5 s. When the camera is inside, the overlay greys out the view.
- **Lights:** up to 4 pooled point lights in the cluster, used only if `allowEffectLights(gfx)` (not on verylow or low, and not with `reduceFlashes`). `reduceFlashes` also dims the flashes.

## EntityVisuals and ZoneVisuals (`entities.ts`)

```ts
const ents = new EntityVisuals(scene, assets, gfx);  for (const _ of ents.prewarmSteps());   // or prewarm()
ents.upsert(entityState, 'ally' | 'enemy' | 'self', snapshotDtMs?);  ents.remove(id);
ents.update(dtMs);  ents.getVisualPosition(id, outVec3);  ents.clear();  ents.setGraphics(gfx);  ents.dispose();
const zones = new ZoneVisuals(scene, gfx);
zones.update(objective.zones, myTeam, dtMs);  zones.setBombSites(map.objectives.bombSites | null);
```

- **Coverage:** every `EntityKind` has a procedural template (`entities/models.ts`), drawn as thin instances (`entities/parts.ts`). Each part, such as a body or a coloured glow, costs one draw call for all entities of that kind.
- **Colours:** ally and self are cyan, enemy is red, and neutral is amber.
- **Interpolation:** positions are smoothed with an exponential filter plus up to 250 ms of extrapolation from the estimated velocity. Jumps over 30 m snap.
- **States:** the renderer reads the `ES` values from `shared/game/state.ts`: 0 idle, 1 active, 2 armed, 3 triggered, 4 disabled, 5 falling.
  - Blink rates follow the state, for example a mine that is armed or triggered, or a bomb timer that speeds up.
  - EMP (disabled) turns off the glows, droops the turret and makes drones wobble.
  - The barrier shows damage stages based on hp.
  - The supply drop shows its parachute and signal smoke while falling, and the chute collapses on landing.
  - Missiles point along their velocity and leave a smoke trail.
  - The gunship banks based on its turn rate.
- **Barrier orientation:** the barrier is snapped to the axis-aligned server box (`barrierBox`).
- **Zones:** a crisp ground ring, a light curtain, a capture-progress fill in the capturing team's colour, a centre beam and a ground letter. Contested zones pulse amber. Inactive zones fade out.

## Conventions

- **Yaw:** forward is `(sin yaw, 0, cos yaw)`, as in shared.
- **Pitch:** positive pitch means up.
- **Colour space:** vertex colours for PBR are **linear** (`props/common.ts vertexColor`). Verylow uses StandardMaterial, so its vertex colours are gamma.
- **Matrices:** the row-vector order is `under(parent, local) = local · parent`. To scale a prop matrix `m`, use `under(m, S)`.
- **Glow colour:** the GlowLayer reads the material's emissive colour, not the per-instance colour. That is why glow pools are split per colour key.
- **Empty pools:** a hidden pool keeps an instance count of 1. At 0, Babylon compiles a non-instanced shader that fails (`instanceColor` undeclared).

## Dev page

Run `cd client && npx vite`, then open `/dev/render.html?map=<id>&preset=<verylow..ultra>&pos=x,y,z&yaw=&pitch=`.
The maps are foundry, skyline, whiteout, terminal09, mirage, blackcurrent, range and `sample` (every prop kind).

| Keys | Action |
|---|---|
| WASD, mouse drag, Shift, Q/E | Fly |
| F | Burst: muzzle flash, tracer, impact on the hit surface, casing |
| G | Explosion (cycles through the kinds) |
| H | Smoke |
| K | Fire |
| L | EMP wave or recon pulse (alternates) |
| J | Showcase of every entity kind, plus 3 zones and the bomb sites |
| R | Swap ally and enemy |
| N | Avatars (if `avatar.ts` exists) |
| M | Weapon rack (if `weaponModel.ts` exists) |
| V | Weather on or off |
| B | Bloom on or off |

Console hooks: `zfStats`, `zfCam(x,y,z,yawDeg,pitchDeg)`, `zfKey(code)`, `zfLoadMap(id)`, `zfMapStats()`, `zfExtras`.

## Measured budget

These figures come from the `high` preset at 1080p-class resolution, in the dev page (Babylon `drawCalls`, which includes the shadow and glow passes).

| Map | Draw calls (spawn / overview) | Static meshes | Materials | Boxes | Props | Map lights |
|---|---|---|---|---|---|---|
| foundry | 55 / 54 | 31 | 30 | 285 | 46 | 10 |
| skyline | 60 / 59 | 32 | 32 | 516 | 26 | 10 |
| whiteout | 47 / 55 | 30 | 29 | 302 | 38 | 10 |
| terminal09 | 47 / 46 | 25 | 24 | 372 | 20 | 10 |
| mirage | 45 / 45 | 24 | 23 | 357 | 42 | 10 |
| blackcurrent | 51 / 51 | 27 | 27 | 477 | 28 | 11 |
| range | 27 / 31 | 15 | 14 | 59 | 18 | 3 |

- **CPU:** about 1.2 to 2.9 ms per frame for the map and the renderer.
- **Presets:** foundry with an explosion uses 38 draw calls on verylow, 44 on low, 60 on medium, 58 on high and 66 on ultra.
- **Effects:** an explosion with smoke adds about 8 draw calls. The full entity showcase (all 27 kinds at once, both relations, zones) adds about 110 to 150, which is a worst case.
- **Textures:** about 80 to 100 MB, all 512 px or smaller. The total is stable across map rebuilds.
- **Prewarm:** `prewarm()` on effects and `prewarmSteps()` on entities build everything at load time. `engine/warmScene.ts` then compiles the shaders of what is visible while the loading message is still up (`GameEngine.held` stops the drawing), and those of hidden meshes in small bites during the first seconds, which avoids a hitch on the first grenade or streak.
- **New work at load time:** put a `yield` between its pieces; nothing should run for more than about 100 ms without one. A material that is not always needed goes in `onDemand` (`avatar/amat.ts`).
