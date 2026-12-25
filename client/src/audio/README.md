# audio — ZERO FRONT

Audio procedural (Web Audio). Si hay grabación de un sonido, la usa; si falta o no carga, suena la síntesis. Hoy hay grabaciones CC0 de los disparos, de los rebotes de
granada, del impacto en metal y del golpe cuerpo a cuerpo (origen en [AUDIO_CC0](../../../docs/AUDIO_CC0.md)).

- `synth/*` — DSP puro (Float32Array, semilla determinista, testeable en Node). `synth/render.ts` lo ofrece como encargos.
- `synthClient.ts` / `synthWorker.ts` — generan los sonidos por adelantado en otro hilo (~4 s de CPU en total que no paran el juego).
  Si algo hace falta antes de estar listo, se genera en el momento.
- `samples.ts` — qué grabación corresponde a cada sonido, volumen y tono de los disparos grabados. `sampleBank.ts` las descarga de
  `public/audio` y `samples.generated.ts` dice cuáles hay (lo escribe `tools/audio/prepare.py`; ver [AUDIO_ELEVENLABS](../../../docs/AUDIO_ELEVENLABS.md)).
- `spatial.ts` / `acoustics.ts` — matemática pura: atenuación, filtros, oclusión y sondeo del entorno.
- `audioEngine.ts` — `AudioEngine` (nodos, buses, capas, reverberación, voces, eventos).

```ts
import { AudioEngine } from './audio';
const audio = new AudioEngine();
audio.unlockOnFirstGesture();            // o llama a `await audio.unlock()` desde un click
void audio.preloadCommon((d, t) => progress(d / t)); // en otro hilo; puede ir antes de unlock()
```

## Desbloqueo
Los navegadores crean el contexto "suspended". Llama a `audio.unlock()` desde un handler de click/tecla
(o `unlockOnFirstGesture()` una vez). Hasta entonces `play*` no hace nada (salvo bucles). `init()` crea el
contexto sin reanudarlo. Con `init()` se auto-suspende/reanuda en `visibilitychange`; también `suspend()/resume()`.

## Variación
Una voz son una o varias capas (`Part`). Cada reproducción elige una variante distinta de la última y mueve tono y volumen al azar:
`variants` y `vary` en `synth/registry.ts` (por defecto ±5 % de tono y ±10 % de volumen; nada en UI, música y bucles).

| Sonido | Capas | Variantes |
|---|---|---|
| Disparo de cerca | `punch` (golpe) + `crack` (bala supersónica) + `mech` (cierre; ciclo completo con cerrojo manual) + `tail_in`/`tail_out` | 4 / 4 / 4 / 3 |
| Disparo con silenciador | un buffer: golpe sordo, gas y mecanismo | 4 |
| Disparo lejano | un buffer grave con ecos; se funde con las capas de cerca entre 35 y 90 m | 3 |
| Paso | pisada por superficie + `gear_stealth/walk/sprint` | 4 + 5 |

En automático, la cola del disparo anterior se apaga al llegar el siguiente: solo se oye entera la del último.

## Distancia, paredes y entorno
| Qué | Cómo |
|---|---|
| Atenuación | `PannerNode` `inverse`; disparo: ref 8 m, caída 0,85, máx. 260 m; paso: ref 1,5 m, 1,5, 38 m |
| Aire | paso bajo `20000 / (1 + (d/22)^1,25)` Hz: 10 kHz a 22 m, 2,6 kHz a 100 m |
| Oclusión (`occlusionBetween`) | 0 a la vista; 0,35–0,45 si se rodea un obstáculo; 0,7 pared fina; 0,95 edificio. Paso bajo hasta ~650 Hz y −7 dB |
| Retardo | `d / 343` s a partir de 30 m, máx. 0,35 s |
| Reverberación | tres `ConvolverNode` fijos: sala (RT60 0,45 s, metálica), nave (1,5 s) y campo abierto (2,2 s, ecos sueltos). `setAcoustics` reparte la entrada |
| Envío a reverberación | 12 % de cerca, hasta 85 % de lejos o tras una pared |
| Bajo techo | el ambiente exterior baja 7 dB con paso bajo a 700 Hz y entra un zumbido eléctrico |

`GameScreen` sondea el entorno 4 veces por segundo (13 rayos, `probeAcoustics`).

## Buses y volúmenes
`master` (compresor) -> `sfx`, `music`, `ambient`, `ui`, `voice`.
Los buffers están normalizados por pico; las ganancias de `registry.ts` igualan el nivel percibido (dB ponderados A).
`audio.setVolumes({ master, sfx, music, ambient, ui, voice })` (0..1, parcial). `getVolumes()`.

## API
| Método | Descripción |
|---|---|
| `init()` / `unlock()` / `unlockOnFirstGesture(target?)` | Ciclo de vida. |
| `suspend()` / `resume()` / `dispose()` | Pausa por pestaña oculta / limpieza. |
| `setListener(pos, yaw, pitch)` | Cada frame (cámara local). Coords del juego (+Y arriba, yaw 0 -> +Z). Internamente se refleja Z para Web Audio. |
| `setOcclusionProvider((from, to) => 0..1)` | 0 = libre, 1 = totalmente tapado (`occlusionBetween`). Se llama al reproducir y en `handle.setPosition`. Aplica lowpass + reducción de ganancia. |
| `setAcoustics({indoor, size} \| null)` | Reparte reverberación y ambiente según dónde está el oyente. `null` = sin reverberación. |
| `play2D(key, {volume, pitch, loop, bus, pan, delay, muffle})` | UI, propio, música. Devuelve `SoundHandle`. |
| `play3D(key, pos, {volume, pitch, category, occlusion, loop, delay})` | Posicional (PannerNode, `inverse`; HRTF para gunshot/footstep/impact/voice). `handle.setPosition(pos)` para emisores móviles; `handle.stop()`. |
| `playWeaponShot(weaponId, spec, pos, {self, suppressed, distance, shooter, bolt, indoor})` | Disparo por capas. `self` = 2D. `shooter` identifica de quién es la cola que se apaga; `indoor` = techo sobre el que dispara. |
| `playCasing(surface, hull?, delay?)` | Vaina (o cartucho) que cae ~0,45 s después, según el suelo. |
| `prepareWeapon(weaponId, spec, {suppressed?, distant?, bolt?})` | Pre-genera variantes al fijar el loadout (en otro hilo). Cambiar el `spec` invalida la caché. |
| `playFootstep(surface, pos, {self, gait, volumeMult})` | Pisada + roce del equipo. `gait`: `stealth \| walk \| sprint`. `volumeMult` = perk "Discreto". |
| `playSlide(surface, pos, self?)` | Deslizamiento por familia (hard/soft/metal/wood/water). |
| `setAmbient(themeOrMapIdOrWeather\|null, fadeSec?)` | `'foundry' 'skyline' 'whiteout' 'terminal' 'mirage' 'blackcurrent'`, id de mapa que lo contenga, o clima (`snow`->whiteout, `rain`->blackcurrent, `dust`->mirage, `embers`->foundry). `range` usa el de mirage. Encima suenan sucesos sueltos al azar (`AMBIENT_EVENTS`); Black Current, además, truenos. |
| `playMusic('menu' \| 'none', fadeSec?)` | Crossfade. El final de partida es `play2D('music_stinger_end')`. |
| `onSoundEvent(cb) => unsubscribe` | `{ key, pos, category, loudness 0..1 }` por cada sonido 3D audible (indicadores visuales/subtítulos). |
| `preloadCommon(onProgress?)` / `preloadKeys(keys)` | Carga las grabaciones y genera en otro hilo lo que no las tenga. |
| `getStats()` | voces, buffers, estado. |

Categorías (`SoundCategory`): `gunshot | footstep | explosion | impact | voice | ability | misc` — definen
refDistance/rolloff/distancia máxima (`spatial.ts`), prioridad de voz y loudness de eventos.
Límite 32 voces simultáneas: se roba la de menor puntuación (categoría > propio > cercanía); a igualdad no se roba.

## Claves (`SoundKey`, autocompletado en `soundKeys.ts`)
- UI: `ui_hover ui_click ui_confirm ui_back ui_error ui_toggle ui_countdown ui_countdown_final ui_match_start ui_notification ui_medal ui_streak_ready ui_streak_activate ui_obj_captured ui_obj_lost ui_obj_contested ui_round_win ui_round_lose ui_level_up ui_low_ammo ui_heartbeat ui_damage_taken ui_spawn ui_hitmarker ui_headshot_ding ui_kill_confirm ui_armor_hit`
- Armas: `reload_mag_out reload_mag_in reload_bolt_pull reload_bolt_release reload_shell_insert reload_chamber dry_fire weapon_switch inspect_cloth inspect_metal melee_swoosh melee_hit ads_in ads_out`, `casing_{hard,metal,wood,soft,water,hull}` (`casingKey`)
- Movimiento: `jump land_soft land_hard mantle_cloth mantle_metal slide_{hard,soft,metal,wood,water}`; `step_<surface>_<1-4>`, `sprint_<surface>_<1-4>` (helper `stepKey`), `gear_{stealth,walk,sprint}`, `slideFamilyOf(surface)`. Superficies: metal concrete dirt gravel wood water snow glass sand tile.
- Impactos: `impact_<surface>_<1-4>` (`impactKey`), `body_hit`, `grenade_bounce_<surface>` (`bounceKey`).
- Equipo: `explosion_{frag,incendiary,emp,flash,stun,smoke} flashbang_ring grenade_pin mine_beep sticky_stick thunder_1 thunder_2`
- Habilidades: `ability_<AbilityId>` (`abilityKey`), loops `ability_{med_station,barrier,jammer}_loop`.
- Rachas: `streak_<StreakId>` (`streakKey`), `streak_{scout_drone,combat_drone,gunship,emp_storm}_loop`, `streak_auto_turret_shot`, `streak_auto_turret_servo`, `streak_precision_strike_whistle`.
- Ambiente/música: `ambient_<id>`, `amb_hum_loop`, `amb_{bird,gust,city,creak,drip}`, `music_menu`, `music_stinger_end`.
Los bucles (`*_loop`, `ambient_*`, `music_menu`) loopean por defecto; guarda el handle y llama a `stop()`.

## Ejemplos
```ts
audio.setListener(cam.pos, cam.yaw, cam.pitch);          // cada frame
audio.setOcclusionProvider((a, b) => occlusionBetween(world, a, b));
audio.setAcoustics(probeAcoustics(world, cam.pos));         // unas 4 veces por segundo
audio.playWeaponShot(w.id, w.sound, shooterPos, { self: isLocal, suppressed });
audio.playFootstep(surface, pos, { gait: 'walk', volumeMult: quietPerk ? 0.5 : 1 });
audio.play2D('ui_hitmarker'); audio.play2D(headshot ? 'ui_headshot_ding' : 'ui_kill_confirm');
audio.play3D('explosion_frag', pos, { category: 'explosion' });
const drone = audio.play3D('streak_scout_drone_loop', pos); drone.setPosition(newPos); drone.stop();
audio.onSoundEvent((e) => hud.sonar(e.pos, e.loudness, e.category));
audio.setAmbient(map.theme.weather === 'none' ? map.id : map.theme.weather);
audio.playMusic('menu');
```
`flashbang_ring` es un tono de ~4 s para el efecto de aturdimiento (usar `play2D`).
