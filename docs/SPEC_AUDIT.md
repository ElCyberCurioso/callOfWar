<!-- Auditoría de solo lectura del 2026-12-22 contra la especificación original. Es una foto de ese día: los arreglos posteriores se anotan en PROGRESS.md. Abreviaturas: C=client/src, S=shared/src, SV=server/src. -->
# ZERO FRONT: auditoria de spec contra codigo (solo lectura, 2026-12-22)

Metodo: lectura estatica. No se ejecutaron tests, build ni servidores. Rutas relativas a la raiz del repositorio.
Abreviaturas: C=client/src, S=shared/src, SV=server/src.
Omitido por estar en curso: UI de amigos, torneos, chat de voz, controles de anfitrion en partida, E2E Playwright.

## 1-2. Concepto y arquitectura

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| WebGPU opcional | MISSING | C/engine/gameEngine.ts:324 exige opts.webgpu; C/core/adapters.ts:124 y C/game/GameScreen.ts:294 no pasan opts |

DONE: TS monorepo shared/client/server, Babylon, Web Audio, IndexedDB (C/persistence/repos.ts usado por C/core/state.ts), balance en S/content, recursos procedurales.

## 3. Menu principal

DONE: 13 entradas + submenu jugar (C/ui/screens/home.ts, ITEMS/PLAY_SUB); nombre, nivel, emblema, barra XP, conexion, region, jugadores, version (C/ui/app.ts renderTopbar/buildShell); fondo 3D con operador e inspeccion (C/render/menuScene.ts:~635 playGesture).

## 4. Multijugador

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| Indicador de ping en partida | PARTIAL | sin ping en C/ui/hud/hud.ts; solo marcador y F3. network.showPing solo afecta al menu (C/ui/app.ts:72) |

DONE: DO por sala (SV/rooms/RoomDO.ts, SV/worker.ts), servidor autoritativo (S/room/RoomCore.ts:1166 onInputs -> S/game/match.ts), prediccion (C/player/prediction.ts usado en GameScreen simStep), interpolacion (C/game/interpolation.ts, remotes.ts), lag-comp, deltas (S/protocol/codec), reconexion (RoomCore.ts:746), backpressure (RoomCore tick), Node alternativo (SV/node/server.ts).

## 5. Salas

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| Skin seleccionada visible en la sala | MISSING | C/ui/screens/room.ts:118 solo pinta emblema; sin "operator/skin" en room.ts |

DONE: crear sin registro, codigo, enlace hash, QR (room.ts:210), token admin, password al entrar (room.ts:78), lista, equipos, nivel, preparado, ping, chat, mapa/modo/preview/reglas, cuenta atras, acciones de anfitrion (RoomCore.ts:1296 <- room.ts), traspaso (RoomCore.ts:1054), reserva 60 s, expiracion (RoomDO alarm), limite de busqueda (SV/registry/RegistryCore.ts), union tardia, retorno/revancha/voto de mapa (RoomCore.ts:2009).

## 6. Movimiento

DONE: acciones y controles por defecto, todos reasignables (C/settings/model.ts DEFAULT_BINDINGS -> C/player/input.ts), deslizamiento/trepar/escaleras por escalones (S/sim/movement.ts), FOV, sensibilidad ADS (input.ts:204), balanceo/bob/retroceso visual (C/render/viewmodel.ts, cameraFx.ts), reducir movimiento de camara.

## 7. Armas

DONE: 18 armas (4/3/2/2/2/2/3) en S/content/weapons.ts; stats usadas (S/sim/weapon.ts, ballistics.ts, movement.ts, game/combat.ts); 4 modos de disparo (weapon.ts:478-528); hitscan servidor; fogonazo, casquillos, humo (C/render/effects.ts muzzleFlash), impactos, decals (effects.ts:149), recarga tactica/vacia, cancelacion por cambio/cuerpo a cuerpo (weapon.ts:429,447), clic vacio y municion baja (C/game/feedback.ts:130-135, hud.ts:151).

## 8. Armero

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| Comparar estadisticas | PARTIAL | armero solo compara accesorios del arma actual; no hay selector de segunda arma en C/ui/screens/armory.ts |

DONE: vista 3D girar/zoom (menuScene modo weapon), resaltado de ranura (armory.ts:65), 7 ranuras, 23 accesorios, max 5, barras mejor/peor, guardar en clase (armory.ts saveToClass), probar en campo (armory.ts).

## 9. Clases

DONE: 10 clases, 5 por defecto, presupuesto 12, renombrar/duplicar/restablecer/codigos (C/ui/screens/classes.ts), cambio en partida aplicado al reaparecer (RoomCore onGameAction 'loadout').

## 10-13. Ventajas, habilidades, rachas, equipamiento

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| Discreto: menos ruido de pasos | PARTIAL | solo afecta a oido de bots (S/game/stepping.ts:65) y a tus propios pasos (feedback.ts:145). Humanos enemigos oyen igual: C/game/remotes.ts:221 ignora la ventaja |
| Asistencia por reconocimiento 25 pts | MISSING | reconAssist definido en S/content/scoring.ts:27; sin ningun uso (grep en shared, client, server) |
| Retroceso/Estabilidad/Concentracion validados | PARTIAL | retroceso y flinch solo en cliente (GameScreen.ts:870 los suma al yaw/pitch enviado); un cliente modificado los omite |

DONE: resto de 12 ventajas (S/game/loadout.ts:55-65, playerStep.ts, interest.ts:127, equipment.ts:345, streaks.ts:200, players.ts); 8 habilidades (S/game/abilities.ts <- Btn.ABILITY) con CD en HUD; 10 rachas (S/game/streaks.ts <- GameScreen.ts useStreak) con icono (hud.ts:160), sonido (feedback.ts:290), mapa tactico; conservar rachas al morir; limite de puntos por rachas; desactivables; 11 equipos (S/game/equipment.ts).

## 14. Mapas

DONE: 6 mapas + campo (S/maps/), objetivos todos los modos, duelArea, nav bots, minimapa. Calidad de diseno (coberturas, posiciones dominantes, equilibrio): UNVERIFIABLE sin jugar.

## 15. Modos

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| Armas permitidas | PARTIAL | rules.allowedWeapons se valida (S/content/classes.ts:34) pero C/ui/components/rulesEditor.ts:61 solo permite clases de arma |
| Duelo: equipamiento equivalente opcional | PARTIAL | equalLoadouts existe (S/game/loadout.ts:103); sin interruptor en rulesEditor.ts y el duelo no lo activa (S/content/modes.ts duel) |
| Captura decisiva en Eliminacion tactica | PARTIAL | medals.ts documenta plantar/desactivar decisivo; S/game/modes/rounds.ts no llama awardMedal |

DONE: 10 modos con sus limites (S/content/modes.ts, game/modes/index.ts), zona reducida de duelo (rounds.ts:108), intercambio de bando, chapas, progresion de armas, hardcore, 10 mutadores, resto de reglas personalizables (rulesEditor.ts). Revancha inmediata: via voto/boton (endOfMatch.ts onRematch).

## 16. Bots

DONE: 4 dificultades, 5 perfiles (asignados al azar, RoomCore addBot), A*, vista+oido (brain.ts:390), reaccion, error, cobertura, recarga, cambio, equipamiento, objetivos, flanqueo, habilidades, rachas, sustitucion por humanos (RoomCore handleHello), bots offline en Web Worker (C/offline/roomWorker.ts).

## 17. HUD

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| Personalizar colores del HUD | PARTIAL | solo tamano, opacidad, paleta daltonica y color de reticula; sin opcion de color de HUD (settings.ts accessibilityTab) |

DONE: minimapa, marcador, tiempo, objetivo, killfeed, avisos, vida, efectos, habilidad, arma/municion, equipamiento, rachas, reticula dinamica, hitmarker, confirmacion, puntos, dano direccional, avisos de interaccion, indicador de granada (C/game/hudFeed.ts, ui/hud/hud.ts, feedback.ts), 15 medallas visual+sonora (feedback.ts:284), HUD reducido.

## 18. Vida y reaparicion

DONE: 100 hp, regen tras 5 s, proteccion cancelada al disparar, algoritmo de spawn (S/game/spawns.ts:24), pantalla de muerte (gameOverlays.ts showDeath) con asesino, arma, dano, temporizador, cambiar clase, omitir.

## 19. Killcam

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| Desactivar repeticiones | PARTIAL | solo regla de sala (rulesEditor killcam); sin preferencia de usuario en settings/model.ts; la mejor jugada no se puede desactivar |

DONE: bufer circular (S/game/killcam.ts), vista del asesino con nombre/arma/accesorios/distancia/impactos/vida/omitir (C/game/replay/ReplayDirector.ts), mejor jugada (combat.ts:289 -> GameScreen onEnd), solo pistas de asesino y victima.

## 20. Personalizacion

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| Tarjeta de presentacion | PARTIAL | se elige (operators.ts) y solo se ve en el perfil propio (profile.ts:21); no en sala, muerte, killcam ni fin |

DONE: 8 operadores, colores, casco, mascara, guantes, chaleco (C/render/avatar/amat.ts:33), emblema, 14 camuflajes incl. animado (render/weapon/wmat.ts), PBR, sin efecto en stats.

## 21. Progresion

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| XP de arma por asistencia | MISSING | C/progression/apply.ts:158 y SV/persistence/aggregate.ts solo bajas y headshots |
| XP de arma por desafios | MISSING | los desafios solo dan XP de jugador (content/challenges.ts rewardXp; apply.ts) |
| Sala privada con todo desbloqueado | PARTIAL | regla unlockAll llega al servidor, pero C/core/state.ts:103 activeClass() y buildClassPicker usan unlockCtx(false) y eliminan lo bloqueado; el toggle de classes.ts:71 es solo vista previa |
| Prestigio en perfil de servidor | PARTIAL | D1Persistence.ts:60 inserta prestige 0 y nada lo actualiza; salas con cuenta usan 0 (RoomCore.ts:~877) |

DONE: 55 niveles, 25 de arma, prestigio local (profile.ts:32), recompensas por nivel, desbloqueos de accesorios/camuflajes, permanentes con los 6 ejemplos, diarios/semanales, no ranked con reglas modificadas (S/room/rules.ts isRanked, helpers.ts:50), sin pagos.

## 22. Perfil y estadisticas

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| Conservar progreso entre dispositivos | PARTIAL (bug) | C/net/api.ts:121 envia {data:payload}; servidor guarda el cuerpo entero (SV/http/api.ts:220) y devuelve {data:{data:..}}; profile.ts:43 lee r.data.profile -> "Descargar progreso" falla siempre |
| Vincular invitado sin perder progreso | PARTIAL | la cuenta nueva empieza en XP 0; las salas usan el nivel verificado del servidor (RoomCore.ts:876, room.ts:37), asi que un invitado de nivel alto pierde desbloqueos online |
| Stats competitivas verificadas | PARTIAL | el servidor las registra, pero stats.ts solo lee el perfil local; api.matchHistory (api.ts:126) no tiene llamadores |

DONE: invitado, guardado local, lista completa de metricas, graficas, historial, por arma (C/ui/screens/stats.ts), clasificaciones (leaderboard.ts).

## 23. Social

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| Bloquear jugadores | MISSING | toggleBlock solo se llama con 'muted' (room.ts:115) |
| Lista de jugadores recientes | MISSING (puede caer en el trabajo de amigos en curso) | addRecent guarda; getRecent (state.ts:131) sin llamadores |
| Silenciar dentro de la partida | PARTIAL | se respeta (gameOverlays.ts:216) pero el boton solo esta en la sala |
| Mensajes rapidos con teclado | PARTIAL | showQuickWheel muestra numeros 1-7 (gameOverlays.ts:147) pero solo responde a clic |

DONE: chat sala/partida/equipo (RoomCore.ts:1185), 7 mensajes, pings, enlaces, copiar/compartir resultados (endOfMatch.ts).

## 24. Campo de tiro

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| Prueba de control de retroceso | MISSING | C/range/records.ts:4 solo precision, reaction, tracking, handling; sin "recoil/retroceso" en skillTests.ts |
| Comparar dos configuraciones | PARTIAL | rangePanel.ts:106 compara contra otra arma SIN accesorios, no dos configuraciones |

DONE: acceso desde armero, cualquier arma y accesorios en vivo, dianas fijas/moviles/distancias, municion infinita, numeros de dano, precision, TTK, traza de retroceso (rangeHud.ts:81), 4 pruebas, records locales, offline.

## 25. Sonido

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| Saltos y deslizamientos (enemigos) | PARTIAL | jump/land/slide solo propios (feedback.ts:137-147); RemoteAudio solo tiene footstep (remotes.ts:24) |

DONE: audio espacial, oclusion, atenuacion, superficies, buses de volumen (settings audioTab -> apply.ts:18), ambiente por mapa (GameScreen.ts:252), captura de objetivos (feedback.ts:322), sintesis propia.

## 26. Graficos y rendimiento

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| LOD | PARTIAL | solo avatares/armas remotas (remotes.ts LOD_DIST) |
| Compresion de texturas | MISSING | texturas canvas sin comprimir; sin KTX/basis en render ni engine |
| Objetivos 60/30 FPS, gestion de memoria | UNVERIFIABLE | requiere ejecucion |

DONE: presets + custom, sombras, PBR, SSAO, niebla, reflejos IBL, particulas, decals, clima, limites FPS, resolucion dinamica (gameEngine.ts:248), thin instances, pooling, carga diferida, panel F3 con las 9 metricas (gameOverlays.ts:175; solo tecla F3).

## 27. Seguridad

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| No confiar en nivel/desbloqueos del cliente | PARTIAL | invitados: level y weaponLevels vienen de hello (RoomCore.ts:876-878); solo cosmetico/desbloqueo, no puntuacion |

DONE: simulacion autoritativa (velocidad, cadencia, municion, recarga, dano, LOS), permisos anfitrion (RoomCore.ts:1297), validacion de esquemas, rate limit, tamano maximo, tokens, origen (worker.ts), sanitizado, gestion de interes, registro de anomalias (RoomCore invalid/metrics).

## 28. Ajustes y accesibilidad

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| Resolucion | MISSING | settings.ts graphicsTab solo renderScale y resolucion dinamica |
| Subtitulos | MISSING | interruptor muerto: hud.ts:247 subtitle() sin llamadores |
| Desactivar desenfoque de movimiento | PARTIAL | interruptor sin efecto: motionBlur solo en model.ts/settings.ts (no existe desenfoque) |

DONE: pantalla completa (apply.ts:23, requiere gesto), calidad, sombras, particulas, AA, FPS, FOV, sensibilidades, invertir Y (input.ts:204), rebinding, auto-sprint (input.ts:169), hold/toggle, daltonismo (apply.ts), reticula, HUD, alto contraste (solo 4 variables CSS), movimiento, destellos, indicadores de sonido (GameScreen.ts:1050), auto-reconexion, diagnostico, autoguardado.

## 29. Adicionales

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| Votaciones: cambiar mapa, reiniciar, modo, equilibrar | MISSING | VoteKind declara 6 tipos (S/protocol/lobby.ts:49); solo se crea next_map al acabar (RoomCore.ts:2009); onVote exige phase 'ended' |
| Sistema de eventos (desafios temporales, rotacion, bonus XP, recompensas) | MISSING (PROGRESS lo marca en curso) | sin season/featured/doubleXp/rotacion en S, C, SV |
| Resumen: progreso de desafios | PARTIAL | endOfMatch.ts:112 solo muestra un recuento, no nombres ni barras |

DONE: espectador libre/primera/tercera (C/game/spectator.ts), mutadores, resto del resumen, offline con Service Worker (client/sw).

## 30-32. Despliegue, costes, recursos

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| Funciona en GitHub Pages / Cloudflare real | UNVERIFIABLE | sin commits; server/wrangler.toml database_id es marcador |

DONE: base relativa, hash, workflows cliente y servidor, D1 + migraciones, .env.example, modo sin servidor, hibernacion, cierre de salas, escritura solo al final, limites MAX_ROOMS, metricas, estimaciones (PERFORMANCE.md s.5), compresion opcional Node, LICENSES.md, AssetManager.

## 33. Pruebas

| Requisito | Estado | Evidencia / falta |
|---|---|---|
| Compatibilidad Chrome/Edge/Firefox | UNVERIFIABLE | README: Firefox sin verificar |

DONE: unitarias e integracion, netem 30-250 ms/jitter/cortes (tests/integration/network-conditions.test.ts), carga (tests/load). No ejecutadas en esta auditoria.

## 35. Criterios de aceptacion

| Criterio | Estado | Evidencia / falta |
|---|---|---|
| Sin botones sin funcionalidad | PARTIAL | subtitulos, motion blur, "Descargar progreso", enlace 'https://github.com/' en creditos (misc.ts:20) |
| Pendientes documentados | PARTIAL | README/ROADMAP/CHANGELOG obsoletos (dicen integracion en curso, E2E vacio) |
| Pages, dos redes, sin errores de consola, tests en verde | UNVERIFIABLE | requiere ejecucion/despliegue |

DONE (por lectura): npm ci/dev/build definidos, instrucciones de servidor, salas y enlaces, validacion de impactos, fin y retorno, encadenar, clases, rachas/habilidades con efecto, modos, bots, persistencia de ajustes.

## 36. Documentacion

DONE: los 10 documentos existen (NETWORKING.md en docs/). Obsoletos: ver s.35. Falta fichero LICENSE del codigo (README lo admite). UI: nombres/descripciones de contenido (armas, ventajas, modos, medallas, desafios) solo en espanol aunque se elija ingles (S/content sin campos en; localization/strings.ts solo cubre UI).

## Huecos priorizados

Jugabilidad
1. Sala "todo desbloqueado" inutilizable desde el cliente (state.ts:103).
2. Retroceso/flinch solo en cliente (GameScreen.ts:870).
3. Duelo sin opcion de equipamiento igualado (rulesEditor.ts).
4. Armas permitidas solo por clase (rulesEditor.ts:61).
5. Mensajes rapidos sin teclas numericas (gameOverlays.ts:147).

Multijugador
6. "Descargar progreso" roto (api.ts:121 / profile.ts:43).
7. Crear cuenta degrada el nivel online a 1 (RoomCore.ts:876).
8. Faltan votaciones (RoomCore.ts:2009).
9. Sin ping en HUD (hud.ts).
10. Skin no visible en sala (room.ts:118).
11. Sin bloquear (room.ts:115) ni silenciar en partida.

Rendimiento
12. Sin compresion de texturas; LOD solo avatares. WebGPU inalcanzable (adapters.ts:124).

Sensacion de combate
13. Discreto no afecta a humanos (remotes.ts:221).
14. Saltos/deslizamientos enemigos mudos (remotes.ts:24).

Visuales
15. Desenfoque de movimiento: interruptor sin efecto (settings.ts:103).

Personalizacion
16. Tarjeta invisible para otros (profile.ts:21).
17. Sin colores de HUD.
18. Sin selector de resolucion.
19. Subtitulos muertos (hud.ts:247).

Contenido
20. Prueba de control de retroceso (records.ts:4).
21. Comparacion de dos configuraciones (rangePanel.ts:106; armory.ts).
22. Asistencia por reconocimiento (scoring.ts:27).
23. Captura decisiva en S&D (rounds.ts).

Progresion
24. XP de arma por asistencias y desafios (apply.ts:158).
25. Prestigio de servidor siempre 0 (D1Persistence.ts:60).
26. Stats/historial del servidor no visibles (api.ts:126).
27. Progreso de desafios solo como recuento (endOfMatch.ts:112).

Extras
28. Sistema de eventos.
29. Jugadores recientes sin UI (state.ts:131).
30. Preferencia para desactivar repeticiones.
31. Contenido sin traducir al ingles.
32. Enlace de creditos, docs obsoletos, fichero LICENSE.

---

## Estado posterior (verificado leyendo el codigo, 2026-12-22)

Las tablas anteriores se conservan como foto original. Numeracion = "Huecos priorizados". "Arreglado" significa que el codigo
existe y se alcanza desde la interfaz; no se ejecuto ni se probo en navegador para esta revision.

| # | Hueco | Estado posterior | Evidencia |
|---|---|---|---|
| 1 | Sala "todo desbloqueado" | Arreglado | C/core/state.ts:118, C/game/roomLoadout.ts:23 |
| 2 | Retroceso/flinch solo en cliente | **ABIERTO** | C/game/GameScreen.ts:924; S/game/README.md:132 |
| 3 | Duelo sin equipamiento igualado | Arreglado | C/ui/components/rulesEditor.ts:57; S/content/modes.ts:190 |
| 4 | Armas permitidas solo por clase | Arreglado | C/ui/components/rulesEditor.ts:70 |
| 5 | Mensajes rapidos sin teclas | Arreglado | C/game/GameScreen.ts:754; C/game/quickKeys.ts |
| 6 | "Descargar progreso" roto | Arreglado | C/net/api.ts:42 y 159 |
| 7 | Cuenta nueva degrada desbloqueos online | Arreglado para desbloqueos (la XP de servidor sigue empezando en 0) | S/room/RoomCore.ts:975; SV/persistence/D1Persistence.ts:68 |
| 8 | Faltan votaciones | Arreglado | S/room/RoomCore.ts:1754; C/ui/overlays/gameOverlays.ts:155 |
| 9 | Sin ping en HUD | Arreglado | C/game/hudFeed.ts:91 |
| 10 | Skin no visible en sala | Arreglado (tarjeta con operador) | C/ui/screens/room.ts:126 |
| 11 | Sin bloquear ni silenciar en partida | Arreglado | C/ui/overlays/gameOverlays.ts:156; C/ui/components/social.ts:87 |
| 12 | Compresion de texturas; LOD; WebGPU | **ABIERTO**: sin compresion, LOD solo de avatares/armas; WebGPU retirado a proposito | C/game/remotes.ts:215; C/engine/gameEngine.ts:310 |
| 13 | Discreto no afecta a humanos | Arreglado | S/game/interest.ts:100; C/game/moveSounds.ts:48 |
| 14 | Saltos/deslizamientos enemigos mudos | Arreglado | C/game/moveSounds.ts:59 |
| 15 | Desenfoque sin efecto | Arreglado | C/game/GameScreen.ts:330 |
| 16 | Tarjeta invisible para otros | Arreglado (sala, muerte, fin) | room.ts:126; gameOverlays.ts:84; C/ui/overlays/endOfMatch.ts:92 |
| 17 | Sin colores de HUD | Arreglado | C/ui/screens/settings.ts:91 |
| 18 | Sin selector de resolucion | Arreglado | C/ui/screens/settings.ts:25 |
| 19 | Subtitulos muertos | Arreglado | C/game/feedback.ts:94; C/game/GameScreen.ts:148 |
| 20 | Prueba de retroceso | Arreglado | C/range/records.ts:4; C/range/skillTests.ts:299 |
| 21 | Comparar dos configuraciones | Arreglado | C/range/rangePanel.ts:110; C/ui/screens/armory.ts:147 |
| 22 | Asistencia por reconocimiento | Arreglado | S/game/combat.ts:185 |
| 23 | Captura decisiva en S&D | Arreglado | S/game/modes/rounds.ts:256 y 272 |
| 24 | XP de arma por asistencias y desafios | Arreglado: asistencias (al arma con mas impactos) y desafios propios de un arma, estos solo en el perfil local | S/room/weaponXp.ts:31; C/progression/apply.ts:199 |
| 25 | Prestigio de servidor siempre 0 | Arreglado | SV/http/api.ts:238; SV/persistence/D1Persistence.ts:422 |
| 26 | Stats/historial del servidor no visibles | Arreglado | C/ui/screens/stats.ts:50 |
| 27 | Progreso de desafios solo recuento | Arreglado | C/ui/overlays/endOfMatch.ts:124 |
| 28 | Sistema de eventos | Arreglado | S/room/events.ts:114; C/ui/screens/play.ts:50 |
| 29 | Jugadores recientes sin UI | Arreglado | C/ui/screens/friends.ts:90 |
| 30 | Desactivar repeticiones | Arreglado | C/settings/model.ts:69; C/ui/screens/settings.ts |
| 31 | Contenido sin ingles | Arreglado | C/localization/content.ts:44 |
| 32 | Enlace de creditos, docs, LICENSE | Enlace retirado y docs actualizadas; **fichero LICENSE ABIERTO** (decision del propietario) | C/ui/screens/misc.ts:22-28; no existe LICENSE en la raiz |

Otros puntos de las tablas:

| Punto | Estado posterior |
|---|---|
| s.27 No confiar en el nivel del cliente | **Parcial** por diseno: el nivel declarado abre desbloqueos, no puntua (S/room/RoomCore.ts:975) |
| s.26 Objetivos 60/30 FPS; s.14 calidad de diseno de mapas | **Sin verificar** |
| s.30-32 y s.35: Pages/Cloudflare reales, dos redes, consola sin errores, pruebas en verde | **Sin verificar**: nunca desplegado ni probado entre dos redes |
| s.33 Compatibilidad | **Sin verificar**: Firefox no probado |

