# audio — ZERO FRONT

Audio 100 % procedural (Web Audio, sin samples). Dos capas:

- `synth/*` — DSP puro (Float32Array, semilla determinista, testeable en Node).
- `audioEngine.ts` — `AudioEngine` (nodos, buses, espacialización, voces, eventos).

```ts
import { AudioEngine } from './audio';
const audio = new AudioEngine();
audio.unlockOnFirstGesture();            // o llama a `await audio.unlock()` desde un click
void audio.preloadCommon((d, t) => progress(d / t)); // trozos de ~10 ms; puede ir antes de unlock()
```

## Desbloqueo
Los navegadores crean el contexto "suspended". Llama a `audio.unlock()` desde un handler de click/tecla
(o `unlockOnFirstGesture()` una vez). Hasta entonces `play*` no hace nada (salvo bucles). `init()` crea el
contexto sin reanudarlo. Con `init()` se auto-suspende/reanuda en `visibilitychange`; también `suspend()/resume()`.

## Buses y volúmenes
`master` (compresor) -> `sfx`, `music`, `ambient`, `ui`, `voice`.
`audio.setVolumes({ master, sfx, music, ambient, ui, voice })` (0..1, parcial). `getVolumes()`.

## API
| Método | Descripción |
|---|---|
| `init()` / `unlock()` / `unlockOnFirstGesture(target?)` | Ciclo de vida. |
| `suspend()` / `resume()` / `dispose()` | Pausa por pestaña oculta / limpieza. |
| `setListener(pos, yaw, pitch)` | Cada frame (cámara local). Coords del juego (+Y arriba, yaw 0 -> +Z). Internamente se refleja Z para Web Audio. |
| `setOcclusionProvider((from, to) => 0..1)` | 0 = libre, 1 = totalmente tapado (p. ej. nº de muros / raycast). Se llama al reproducir y en `handle.setPosition`. Aplica lowpass + reducción de ganancia. |
| `play2D(key, {volume, pitch, loop, bus, pan, delay})` | UI, propio, música. Devuelve `SoundHandle`. |
| `play3D(key, pos, {volume, pitch, category, occlusion, loop, delay})` | Posicional (PannerNode, `inverse`; HRTF para gunshot/footstep/impact/voice). `handle.setPosition(pos)` para emisores móviles; `handle.stop()`. |
| `playWeaponShot(weaponId, spec, pos, {self, suppressed, distance})` | Elige variante aleatoria (3) y near/distant (>70 m, con retardo corto). `self` = 2D. Genera perezosamente. |
| `prepareWeapon(weaponId, spec, {suppressed?, distant?})` | Pre-genera variantes al fijar el loadout (async, por trozos). Cambiar el `spec` invalida la caché. |
| `playFootstep(surface, pos, {self, sprint, volumeMult})` | 4 variantes por superficie, sprint más pesado. `volumeMult` = perk "Discreto". |
| `playSlide(surface, pos, self?)` | Deslizamiento por familia (hard/soft/metal/wood/water). |
| `setAmbient(themeOrMapIdOrWeather\|null, fadeSec?)` | `'foundry' 'skyline' 'whiteout' 'terminal' 'mirage' 'blackcurrent'`, id de mapa que lo contenga, o clima (`snow`->whiteout, `rain`->blackcurrent, `dust`->mirage, `embers`->foundry). Black Current lanza truenos aleatorios. |
| `playMusic('menu' \| 'none', fadeSec?)` | Crossfade. El final de partida es `play2D('music_stinger_end')`. |
| `onSoundEvent(cb) => unsubscribe` | `{ key, pos, category, loudness 0..1 }` por cada sonido 3D audible (indicadores visuales/subtítulos). |
| `preloadCommon(onProgress?)` / `preloadKeys(keys)` | Pre-generación en trozos (`music_menu` ≈ 0.6 s de una vez: precárgalo en la pantalla de carga). |
| `getStats()` | voces, buffers, estado. |

Categorías (`SoundCategory`): `gunshot | footstep | explosion | impact | voice | ability | misc` — definen
refDistance/rolloff/distancia máxima (`spatial.ts`), prioridad de voz y loudness de eventos.
Límite 32 voces simultáneas: se roba la de menor puntuación (categoría > propio > cercanía); a igualdad no se roba.

## Claves (`SoundKey`, autocompletado en `soundKeys.ts`)
- UI: `ui_hover ui_click ui_confirm ui_back ui_error ui_toggle ui_countdown ui_countdown_final ui_match_start ui_notification ui_medal ui_streak_ready ui_streak_activate ui_obj_captured ui_obj_lost ui_obj_contested ui_round_win ui_round_lose ui_level_up ui_low_ammo ui_heartbeat ui_damage_taken ui_spawn ui_hitmarker ui_headshot_ding ui_kill_confirm ui_armor_hit`
- Armas: `reload_mag_out reload_mag_in reload_bolt_pull reload_bolt_release reload_shell_insert reload_chamber dry_fire weapon_switch inspect_cloth inspect_metal melee_swoosh melee_hit`
- Movimiento: `jump land_soft land_hard mantle_cloth mantle_metal slide_{hard,soft,metal,wood,water}`; `step_<surface>_<1-4>`, `sprint_<surface>_<1-4>` (helper `stepKey`), `slideFamilyOf(surface)`.
- Impactos: `impact_<surface>_<1-3>` (`impactKey`), `body_hit`, `grenade_bounce_<surface>` (`bounceKey`).
- Equipo: `explosion_{frag,incendiary,emp,flash,stun,smoke} flashbang_ring grenade_pin mine_beep sticky_stick thunder_1 thunder_2`
- Habilidades: `ability_<AbilityId>` (`abilityKey`), loops `ability_{med_station,barrier,jammer}_loop`.
- Rachas: `streak_<StreakId>` (`streakKey`), `streak_{scout_drone,combat_drone,gunship,emp_storm}_loop`, `streak_auto_turret_shot`, `streak_auto_turret_servo`, `streak_precision_strike_whistle`.
- Ambiente/música: `ambient_<id>`, `music_menu`, `music_stinger_end`.
Los bucles (`*_loop`, `ambient_*`, `music_menu`) loopean por defecto; guarda el handle y llama a `stop()`.

## Ejemplos
```ts
audio.setListener(cam.pos, cam.yaw, cam.pitch);          // cada frame
audio.setOcclusionProvider((a, b) => map.wallsBetween(a, b) > 0 ? 0.7 : 0);
audio.playWeaponShot(w.id, w.sound, shooterPos, { self: isLocal, suppressed });
audio.playFootstep(surface, pos, { sprint, volumeMult: quietPerk ? 0.5 : 1 });
audio.play2D('ui_hitmarker'); audio.play2D(headshot ? 'ui_headshot_ding' : 'ui_kill_confirm');
audio.play3D('explosion_frag', pos, { category: 'explosion' });
const drone = audio.play3D('streak_scout_drone_loop', pos); drone.setPosition(newPos); drone.stop();
audio.onSoundEvent((e) => hud.sonar(e.pos, e.loudness, e.category));
audio.setAmbient(map.theme.weather === 'none' ? map.id : map.theme.weather);
audio.playMusic('menu');
```
`flashbang_ring` es un tono de ~4 s para el efecto de aturdimiento (usar `play2D`).
