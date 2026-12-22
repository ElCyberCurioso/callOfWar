# Integración de la partida (cliente)

Une red, predicción, entrada, render, audio y HUD en una partida jugable. Online y offline usan el mismo
código: solo cambia el transporte.

```
UI (sala / entrenamiento) ─► launcher.ts ─► GameScreen ─► render/*, audio, HUD
                                 │              ▲
                                 ▼              │ onGame: start · snapshot · events · scoreboard · end
                          NetRoomSession ◄──────┘
                          │            │
                 WsTransport     WorkerTransport (RoomCore + MatchSim en un Web Worker)
```

## Módulos

| Archivo | Responsabilidad |
|---|---|
| `launcher.ts` | `GameLauncher` real: entrenamiento, entrada online, revancha y destino al salir |
| `GameScreen.ts` | Ciclo de vida de una partida: carga, bucle, eventos, pausa, fin de partida, liberación |
| `interpolation.ts` | Búfer de poses remotas, presencia/ausencia e instante de render |
| `roomLoadout.ts` | Envía la clase según la regla «todo desbloqueado» de la sala y la reenvía si cambia |
| `remotes.ts` | Avatares remotos: relación, muerte, pasos, línea de visión |
| `moveSounds.ts` | Puro: salto, caída y deslizamiento de los demás a partir de sus estados; volumen con Discreto |
| `subtitles.ts` | Puro: qué sonidos se rotulan, desde qué dirección y cuál manda |
| `motionBlur.ts` | Desenfoque de movimiento opcional (una pasada; apagado no existe) |
| `quickKeys.ts` | Puro: teclas de la rueda de mensajes |
| `feedback.ts` | Eventos de juego → efectos, sonido, marcadores, medallas, avisos |
| `hudFeed.ts` | Estado → `HudFrame` por frame (objetos reutilizados) |
| `screenFx.ts` | Cegado, daño direccional, destellos reducidos |
| `replay/timeline.ts` | Puro: tramo reproducible, interpolación, disparos y duración de una repetición |
| `replay/pov.ts` | Cámara y viewmodel en primera persona de otro jugador (repetición y espectador) |
| `replay/ReplayDirector.ts` | Killcam y mejor jugada: arranque, omisión y limpieza |
| `spectator.ts` | Observar a otro jugador (primera/tercera persona) y cámara libre |
| `../range/*` | Campo de tiro (ver su README) |
| `debug.ts` | `window.__zf` (solo desarrollo con `?devinput=1`) |
| `../player/input.ts` | `InputMapper` (teclas → `InputCmd`) e `InputController` (DOM, pointer lock) |
| `../player/prediction.ts` | `FixedStepper` y `Predictor` (mismo `stepPlayerCore` que el servidor) |
| `../net/*` | Transportes, reconexión y `NetRoomSession` |
| `../offline/*` | `RoomHost` del navegador, worker y transporte local |

## Reglas que no hay que romper

- **Un `InputCmd` = un paso fijo de 1/60 s.** Los ángulos y ejes se redondean *antes* de predecir, para que
  cliente y servidor simulen los mismos números.
- **`scene.detachControl()` en toda escena que use `#game-canvas`.** Babylon se engancha solo al crear una
  `Scene` y hace `preventDefault` en `pointerdown`; el navegador deja entonces de emitir `mousedown` y no se
  puede capturar el puntero, disparar ni apuntar. No sirve cambiar a `pointerdown`: solo se emite para el
  primer botón y rompería apuntar + disparar.
- **`?devinput=1` no usa pointer lock**, así que no detecta fallos de entrada real. Los cambios de entrada se
  comprueban con ratón y teclado de verdad.
- **Online no se navega fuera de `#/room/CODE`** durante la partida: la pantalla de sala sigue montada y su
  `dispose` abandona la sala.
- Los nombres y el chat se pintan siempre con `textContent`.
- Las rutas por frame no asignan memoria.
- **El volumen de un rival lo marca el servidor** (`PF.QUIET`, ver `shared/src/game/README.md`): el cliente no
  conoce las ventajas de nadie y no debe deducirlas.
- **Con un diálogo abierto, Escape es suyo.** El oyente del juego va antes que el del diálogo; `togglePause` no hace
  nada si hay uno en `#modal-root`.

## Ganchos

| Gancho | Uso |
|---|---|
| `GameScreen.current` | Partida activa o `null` |
| `screen.onKillcam(data, screen)` | Devuelve `true` para sustituir el resumen por una repetición 3D |
| `screen.cameraOverride(cam, dtMs, screen)` | Devuelve `true` para controlar la cámara (repetición, cámara libre) |
| `screen.onFrame(dtMs, screen)` | Tras cada frame (diagnóstico, campo de tiro) |
| `screen.onLocalShot(eye, pellets, slot, screen)` | Disparo propio predicho; puede devolver la distancia de impacto de cada perdigón |
| `screen.onLocalStep(res, screen)` | Resultado de cada paso predicho (recarga o cambio de arma terminados) |
| `screen.onExplosion(pos, kind, radius, screen)` | Explosión de equipo |
| `screen.onAction(a, down)` / `screen.onEscape()` | Interceptar acciones de interfaz y Escape (`true` = consumido) |
| `screen.pauseAction` | Botón extra del menú de pausa |
| `screen.addCleanup(fn)` | Se ejecuta al salir, antes de liberar la escena |
| `Launcher.startRange(o)` | Punto de entrada del campo de tiro |

## Repeticiones (killcam y mejor jugada)

- Se reproducen los fotogramas de `KillcamData` tal cual: cámara y arma del tirador, avatar de la víctima y los
  disparos registrados. `setReplaying(true)` oculta las entidades vivas y silencia el mundo; al terminar se
  restauran. La simulación, la red y la predicción siguen funcionando por debajo.
- **Nunca retrasa la reaparición**: `killcamLength` recorta el clip para acabar antes de la reaparición automática
  y, si el servidor revive antes al jugador, se corta. Omitir (clic o Espacio) envía `skip`.
- Sin fotogramas suficientes (`isReplayable`) queda el resumen de texto. La regla `killcam` de la sala la desactiva.
- Ajustes → Accesibilidad puede saltarse la killcam y la mejor jugada; esta última sigue en un botón de los resultados.
- En la mejor jugada, una tecla solo omite si se pulsa después de `SKIP_GUARD_MS` y no es repetición automática
  (`isSkipPress`): quien acababa la partida saltando o corriendo se la saltaba sin verla.
- La mejor jugada llega en `result.bestPlay`; la simulación solo propone bajas que se pueden reproducir. Si el anfitrión termina la partida, el servidor manda `null` y se pasa
  directamente a los resultados.

## Espectador

- Se entra desde la sala («Observar»); el servidor solo admite el cambio en el lobby.
- En modos sin reaparición, a los `DEATH_VIEW_MS` de morir se sigue a un compañero vivo. Los candidatos salen de lo
  que envía el servidor; un jugador muerto nunca puede seguir a un rival ni usar la cámara libre.

## Depuración

`npm run dev` y `http://localhost:5173/?devinput=1`. `window.__zf.debug` ofrece `press`, `down`, `up`, `look`,
`setView`, `aimNearest` y `state()` (ping, correcciones, FPS, draw calls, remotos). No existe en producción.

`window.__zfProbe` existe en desarrollo sin ningún parámetro: `resources()` (escenas, mallas, materiales y texturas
vivas; al volver al menú debe dar lo mismo que antes de jugar), `game()` y `range()`. Sirve para medir mientras se
juega con ratón y teclado reales.
