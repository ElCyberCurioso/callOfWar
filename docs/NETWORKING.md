# Red y backend de ZERO FRONT

Servidor autoritativo, hasta 12 jugadores por sala, salas privadas por enlace/código sin registro.
La lógica de sala (`shared/src/room/RoomCore.ts`) es independiente del entorno y se ejecuta igual en:

- **Cloudflare**: Worker (`server/src/worker.ts`) + Durable Object por sala (`RoomDO`) + registro global (`RegistryDO`) + D1.
- **Node** (`server/src/node`): `http` + `ws`, misma API HTTP, persistencia en memoria con volcado a JSON.
- **Navegador** (modo local/entrenamiento): el cliente puede instanciar `RoomCore` en un Web Worker con un `RoomHost` propio.

Código del protocolo: `shared/src/protocol/` (`messages.ts` tipos, `validate.ts` validación estricta,
`sanitize.ts` texto, `codec.ts` snapshots delta, `clock.ts` sincronización de reloj).

## 1. Transporte y frecuencias

| Concepto | Valor | Constante |
|---|---|---|
| Simulación | 60 Hz (paso fijo) | `SIM_HZ` |
| Snapshots servidor → cliente | 30 Hz (10–60 configurable, `TICK_HZ`) | `DEFAULT_TICK_HZ` |
| Inputs cliente → servidor | 1 `InputCmd` por paso de sim (60/s), agrupados en mensajes `in` de ≤ 8 (recomendado: 2 por mensaje a 30 Hz) | `MAX_INPUTS_PER_MSG` |
| Retardo de interpolación | 100 ms | `INTERP_DELAY_MS` |
| Compensación de lag máx. | 250 ms | `MAX_LAG_COMP_MS` |
| Marcador (`sb`) | ≤ 1 Hz y solo si cambia | — |
| Ping | cada 1–2 s recomendado | — |
| Tamaño máx. de mensaje entrante | 16 KiB | `MAX_MESSAGE_BYTES` |

WebSocket de texto con JSON. Un objeto por frame; campo `t` = tipo. Los frames binarios se tratan como inválidos.

## 2. Mensajes

### Cliente → servidor (`C2S`)

| `t` | Campos | Notas |
|---|---|---|
| `hello` | `v` (= `PROTOCOL_VERSION`) + `JoinRequest` | Primer mensaje obligatorio (10 s de plazo, cierre 4408). |
| `ping` | `c` (reloj local ms), `rtt?` | Respuesta `pong`. `rtt` se muestra en el lobby. |
| `in` | `cmds: InputCmd[]` (1–8) | `{seq, fwd, str, yaw, pitch, btn, rt}`; validación estricta + `sanitizeInput`. |
| `chat` | `ch: 'all'\|'team'`, `text` | Saneado, ≤ 160 caracteres, 6 cada 10 s. |
| `quick` | `msg` (índice de `QUICK_MESSAGES`) | Solo en partida, al equipo. |
| `marker` | `pos`, `kind` | Marcador de ping táctico. |
| `ready` | `ready` | Lobby/cuenta atrás. |
| `team` | `team` | Solicitud de cambio de equipo (respeta bloqueo y equilibrio). |
| `loadout` / `cosmetics` | objeto | Validado contra niveles/desbloqueos (`sanitizeLoadout`). |
| `host` | `action: HostAction` | Solo anfitrión (o admin). |
| `vote` | `choice` | Votación en curso (próximo mapa o propuesta). |
| `vote_start` | `kind`, `option?` | Proponer: `change_map` (mapa), `next_mode` (modo), `restart`, `rematch`, `balance`. Ver §5. |
| `act` | `action: GameAction` | Acciones de juego no continuas. |
| `spectate` | `target` | Cambiar objetivo al observar. |
| `rtc` | `to`, `data` (≤ 8 KiB) | Señalización WebRTC de voz reenviada (20/s). Ver §5.1. |
| `resync` | — | El decodificador detectó desincronización → el siguiente snapshot es completo. |
| `leave` | — | Salida voluntaria (libera la plaza; cierre 1000). |

Ejemplo:

```json
{"t":"hello","v":1,"name":"Kestrel","level":12,"prestige":0,"cosmetics":{...},"loadout":{...},"reconnectToken":"…"}
{"t":"in","cmds":[{"seq":41,"fwd":1,"str":0,"yaw":1.571,"pitch":-0.05,"btn":16,"rt":1797610000123},{"seq":42,...}]}
```

### Servidor → cliente (`S2C`)

| `t` | Contenido |
|---|---|
| `welcome` | `you`, `reconnectToken` (nuevo en cada unión/reconexión), `serverTime`, `tickHz`, `room: LobbyState`, `isAdmin`, `protocol`, `resumed` |
| `pong` | `c` (eco), `s` (reloj del servidor) |
| `lobby` | `room: LobbyState` completo (se agrupan cambios: máx. 1 por lote de mensajes) |
| `chat` | `from`, `name`, `ch`, `text`, `ts`, `system?`, `key?`, `params?` (mensajes de sistema traducibles por `key`) |
| `start` | `mapId`, `modeId`, `rules`, `seed`, `tickHz`, `roster[]`, `startedAt`, `matchNumber`, `ranked`, `spectator` |
| `s` | Snapshot delta (ver §3) |
| `ev` | `evs: GameEvent[]` del tick (enrutados por equipo/jugador/proximidad) |
| `sb` | `Scoreboard` (≤ 1 Hz y solo si cambia; además, tras `start` al entrar o reanudar a mitad de partida) |
| `roster` | `joined?`, `left?`, `updated?` (altas/bajas a mitad de partida) |
| `end` | `result: MatchResult`, `xp: {playerId: {total, breakdown}}`, `nextVote`, `returnToLobbyAt` |
| `err` | `code: ErrorCode`, `msg` |
| `kicked` / `closed` | `reason` (antes de cerrar el socket) |
| `rtc` | `from`, `data` |

### Códigos de cierre (`CloseCode`)

`1000` normal · `4400` mensajes inválidos · `4401` autenticación (contraseña) · `4403` expulsado/baneado ·
`4404` sala inexistente · `4408` sin `hello` · `4409` sala llena · `4410` sala cerrada ·
`4411` sustituido por otra conexión del mismo jugador · `4423` partida en curso sin unión tardía ·
`4426` versión de protocolo · `4429` límite de frecuencia · `4430` origen no permitido · `4500` error interno.

Los rechazos previos a la sala (origen, código inexistente, límite) **aceptan** el WebSocket, envían
`err` y cierran con el código correspondiente, para que el navegador pueda leerlo.

## 3. Snapshots: delta + cuantización (`codec.ts`)

Cada cliente tiene un `SnapshotEncoder` en el servidor y un `SnapshotDecoder` en el cliente.
WebSocket es fiable y ordenado ⇒ la **línea base es el último snapshot enviado** (sin acks de snapshot).
Si el servidor omite snapshots por contrapresión, el siguiente se codifica contra el último enviado.

```json
{"t":"s","k":1834,"tm":61133,"a":3660,
 "sp":{"move":{"pos":{"x":1250,"y":0,"z":-310}}},
 "p":[[7,6,1262,-305],[9,4096,87]],
 "tl":4231}
```

- `k` tick, `tm` tiempo de sim, `a` ack = último `InputCmd.seq` procesado del receptor.
- `f:1` = completo (al empezar, tras `resync` o reinicio del codificador).
- `sf` claves de primer nivel de `SelfState` cambiadas (o `null`), `sp` subclaves cambiadas de objetos (`move`, `weapon`…), `sx` claves eliminadas.
- `p`/`e`: filas `[id, máscara, ...valores de los bits activos]` de jugadores/entidades; `pr`/`er` ids eliminados.
  Jugadores: `team,x,y,z,vx,vy,vz,yaw,pitch,stance,flags,weaponId,hp`. Entidades: `kind,owner,team,x,y,z,yaw,pitch,hp,maxHp,state,timeLeftMs`.
- `o` objetivo y `tl` tiempo restante (unidades de 100 ms) solo cuando cambian.
- Cuantización: posición 1 cm, velocidad 1 cm/s, ángulos 1e-3 rad, vida entera (techo), SelfState 1e-4, objetivo 1e-3.
- El decodificador marca `desynced` si recibe un delta sin línea base o con ids desconocidos → enviar `{"t":"resync"}` (máx. 1/s efectivo).

Tamaños medidos (JSON sin compresión):

| Escenario | Tamaño |
|---|---|
| 12 jugadores + 4 entidades, todo cambiando | completo 2364 B · delta medio ≈ 730 B · máx ≈ 860 B |
| Prueba de carga, 6 humanos moviéndose | ≈ 220 B/snapshot · ≈ 7,5 KiB/s de bajada por cliente |
| Prueba de carga, 12 humanos moviéndose | ≈ 300 B/snapshot · ≈ 11 KiB/s de bajada por cliente |

Subida típica: ≈ 5 KiB/s (2 inputs por mensaje a 30 Hz).

## 4. Reloj, predicción, reconciliación e interpolación (contrato con el cliente)

**Reloj** (`ClockSync`): el cliente envía `ping {c}` cada 1–2 s; con `pong {c, s}` llama a
`addSample(c, s, ahora)`. Usa la mediana de la mitad de muestras con menor RTT, corrige con
deriva suave (20 ms/s) y salta directamente si el error supera 250 ms; 3 muestras atípicas seguidas
reinician la ventana (cambio de reloj del sistema). `serverNow()` da el reloj del servidor estimado.

**Predicción local**: el cliente aplica cada `InputCmd` a su propio `MoveState` con la misma función
de movimiento compartida (`shared/src/sim`) y guarda los comandos no confirmados.

- Tras `start` (o `welcome` con `resumed` en mitad de partida) espera el primer `s` y empieza
  `seq` en `a + 1` (en una partida nueva, `a` es 0/−1 ⇒ empezar en 1). `seq` es estrictamente creciente;
  el servidor descarta duplicados/antiguos, así que se pueden reenviar los últimos comandos para
  tolerar pérdidas (no hay pérdidas en WebSocket, pero sí en futuros transportes).
- **Reconciliación**: al recibir `s`, tomar `self.move` como estado autoritativo en el tick `k`,
  descartar los comandos con `seq ≤ a` y re-simular los pendientes. Suavizar el error visual (no la física).
  El cliente guarda el estado predicho tras cada `seq` y **solo** corrige si el del servidor en `a` difiere
  más que el redondeo del snapshot (`self` viaja a 1e-4). Re-simular siempre desde el estado redondeado
  amplifica ese redondeo junto a escalones y paredes (hasta 0,3 m con 150 ms de RTT).
- Presupuesto: ≈ 75 comandos/s por jugador y ≤ 12 por tick; el exceso se descarta (anti speed-hack).

**Interpolación remota**: renderizar los demás jugadores y entidades en `serverNow() − INTERP_DELAY_MS`
interpolando entre los dos snapshots que lo rodean (`tm`); sin snapshot más nuevo (corte de red) se
extrapola como máximo 100 ms (`MAX_EXTRAPOLATION_MS`).

**Ausencias**: si un snapshot más nuevo **no incluye** a un jugador (gestión de interés, enemigo muerto), deja
de existir para el cliente desde ese instante: se oculta y no se extrapola (si no, quedaría un «fantasma»
visible pero imposible de impactar). Al volver aparece en su nueva posición, sin deslizarse. Una muerte no se
deshace con las poses anteriores a ella que aún quedan por dibujar (render ≈ 100 ms en el pasado).
El campo `rt` de cada `InputCmd` es el tiempo de servidor que el cliente estaba viendo al disparar
(`serverNow() − INTERP_DELAY_MS`); el servidor lo usa para la compensación de lag (≤ 250 ms).

**Eventos** (`ev`): efectos instantáneos (disparos, impactos, bajas, explosiones) con la
`tm` del snapshot del mismo tick. Los eventos `near` solo llegan a jugadores dentro del radio.

## 5. Ciclo de vida de una sala

```
POST /api/rooms ──► Registry reserva código ──► Sala (RoomDO / RoomCore) inicializada (hash del adminToken)
                                                   │
  ws /ws/:code ─ hello ─► welcome ──► LOBBY ◄──────────────────────────────┐
                                        │ host:start (o revancha)           │
                                        ▼                                   │
                                  COUNTDOWN (5 s, pausable)                 │
                                        ▼                                   │
                                     PLAYING ── tick 30 Hz: step → s/ev/sb  │
                                        │ getResult() / end_match / sin humanos (aborta)
                                        ▼                                   │
                                      ENDED ── end + votación (20 s; 3 s si votan todos)
                                        │ opción 0 = revancha (mismo mapa → cuenta atrás automática)
                                        └───────────────────────────────────┘
  Sala sin humanos ──► 5 min ──► cerrada, baja del registro, almacenamiento borrado
```

- **Anfitrión**: el administrador (portador del `adminToken`) tiene prioridad; si el anfitrión se
  va, pasa al administrador o al jugador más antiguo. La partida **no se detiene**.
- **Unión tardía**: si `allowJoinInProgress`, el nuevo jugador sustituye a un bot (mismo equipo y
  puntuación) o se añade; si no, cierre 4423. Los espectadores (equipo 9) reciben `snapshotSpectator`.
- **Reconexión**: plaza reservada 60 s (`RECONNECT_GRACE_MS`). El cliente guarda `reconnectToken`
  (p. ej. en `sessionStorage`) y lo manda en `hello`; recibe `welcome {resumed:true}` con el mismo `you`
  y un token **nuevo** (el anterior deja de valer). Una segunda conexión con el mismo token sustituye a
  la anterior (cierre 4411). Si la sala se restauró tras hibernar, una partida en curso no se recupera:
  la sala vuelve al lobby y el cliente debe pasar al lobby al recibir `lobby` con `phase:'lobby'`.
- **Entrar a observar**: `hello.spectate = true` entra en el equipo 9, también con la partida empezada (aunque
  `allowJoinInProgress` sea falso); no sustituye a ningún bot.
- **Poderes del anfitrión en partida**: `end_match` (termina sin XP), `restart` (en `playing` o `ended`), `kick`, `transfer`,
  bots y equilibrio. `start` solo vale en `lobby`. El permiso se comprueba en el servidor en cada acción.
- **Votaciones**: las proponen jugadores (no bots ni espectadores), duran 30 s y se aprueban con mayoría absoluta de los
  humanos conectados. Una a la vez; 10 s entre votaciones de la sala y 60 s entre propuestas de la misma persona. `change_map` y `restart` cortan
  la partida sin XP; `next_mode` se aplica al volver al lobby.
- **Nivel**: `JoinRequest.level` lo declara el cliente y solo sirve para desbloqueos y para mostrarse. Con perfil verificado,
  `LobbyPlayer.verifiedLevel` lleva el del servidor; clasificación y estadísticas nunca usan el declarado.
- **Evento semanal y lista del día**: se calculan de la fecha UTC (`shared/src/room/events.ts`), sin estado. En partidas
  competitivas la sala aplica la bonificación (`EVENT_XP_BONUS`) y persistencia registra el desafío y su recompensa una vez.
- **Salas de torneo**: solo juegan los dos inscritos del cruce, sin anfitrión ni votaciones; la partida empieza cuando ambos están
  listos. Salir a propósito pierde al momento; una caída, si no se vuelve en 60 s. El empate se repite. El resultado va del
  `RoomCore` al servicio de torneos, nunca del cliente.
- **Fin de partida**: XP solo en partidas competitivas (modo competitivo, reglas sin modificar salvo
  claves no competitivas, final natural). Se persiste en D1/memoria con un único lote.

### 5.1 Chat de voz (WebRTC, opcional)

Malla directa entre quienes lo activan; el servidor solo reenvía `rtc`. Apagado por defecto y nunca se recuerda activado.
Quien activa la voz anuncia `hi`; solo se negocia (y por tanto se revelan IPs) con quien también anuncia, y nunca con
bloqueados. En el lobby se oyen todos; en partida solo el mismo equipo (el emisor deja de enviar la pista a los demás).
`VITE_ICE_SERVERS` está vacío por defecto: sin STUN/TURN propio la voz suele funcionar solo en la misma red o con IP pública.

## 6. Contrapresión y límites

| Límite | Valor | Acción |
|---|---|---|
| Mensajes por conexión | 90/s, ráfaga 140 | `err rate_limited`; reincidencia → cierre 4429 |
| Mensajes inválidos | 10 (recarga 0,1/s) | cierre 4400 |
| Inputs | ≈ 75 cmds/s, ≤ 12/tick | descartados (métrica `inputAnomalies`) |
| Chat | 6 / 10 s | `err rate_limited` |
| RTC | 20/s, ráfaga 60 | descartado |
| Conexiones sin `hello` por sala | límite fijo | cierre 4429 |
| Contraseña errónea | 5 / min por cliente | `err rate_limited` + 4429 |
| Crear sala | 10 / 10 min por IP | HTTP 429 |
| Búsquedas de código fallidas | 20 / 10 min por IP | HTTP 429 y WS 4429 (también para códigos existentes) |
| Crear perfil | 20 / h por IP | HTTP 429 |
| Autenticación de perfil fallida | 30 / 10 min por IP | HTTP 429 |
| Solicitudes de amistad | 30 / h por perfil | HTTP 429 |
| Crear torneo | 10 / h por perfil | HTTP 429 |
| Acciones de torneo | 30 / min por perfil | HTTP 429 |
| Torneos inexistentes | 20 / 10 min por IP | HTTP 429 |
| Salas totales | `MAX_ROOMS` (500) | HTTP 503 `server_full` |

**Contrapresión**: si el búfer de salida de un socket supera 256 KiB (Node: `ws.bufferedAmount`),
se omiten snapshots de ese cliente (los eventos y mensajes fiables se siguen enviando). Como la línea
base es el último snapshot enviado, no hay desincronización. En Workers no existe `bufferedAmount`; el
runtime gestiona el envío.

## 7. Seguridad

- Validación estricta de todo mensaje (`parseC2S`): tamaño antes de `JSON.parse`, tipos, rangos,
  claves conocidas; inputs normalizados con `sanitizeInput`; loadouts y cosméticos validados contra
  desbloqueos (niveles verificados si hay perfil).
- Texto: NFKC, sin caracteres invisibles/bidi/etiquetas, zalgo recortado, espacios colapsados. El
  cliente **debe** mostrar nombres y chat como texto (`textContent`), nunca como HTML.
- Origen: lista `ALLOWED_ORIGINS` en HTTP (CORS) y WebSocket. `*` solo si se configura explícitamente.
  Las peticiones sin `Origin` (herramientas, no navegadores) se permiten.
- Secretos: contraseñas de sala con SHA-256 + sal por sala; `adminToken`, tokens de reconexión y de
  perfil se guardan solo como SHA-256 y se comparan en tiempo constante. IPs solo como hash con sal (`IP_SALT`).
- Códigos de sala: 6 caracteres de un alfabeto de 32 sin ambigüedades (≈ 10⁹ combinaciones) con
  muestreo sin sesgo + límite de búsquedas fallidas.
- Anti-trampas: el servidor es la única autoridad (movimiento, disparos, daño, puntuación); el cliente
  solo envía intenciones.

## 8. API HTTP

Todas las respuestas son JSON (`{error, message}` en errores) con CORS para los orígenes permitidos.

| Método y ruta | Descripción |
|---|---|
| `GET /api/health` | `{ok, region, time, version}` |
| `GET /api/stats` | `{region, rooms, publicRooms, playersOnline, peakPlayers, roomsCreated, messages, matchesPlayed, rateLimited, since}` |
| `GET /api/metrics` | Solo Node: tiempos de tick (media/p95/máx), bytes, snapshots, por sala |
| `POST /api/rooms` | Cuerpo `{name?, isPublic?, password?, settings?}` → `201 {code, adminToken, wsUrl}` (429/503) |
| `GET /api/rooms?limit=` | Salas públicas con humanos: `{rooms: PublicRoomEntry[], region}` |
| `GET /api/rooms/:code` | `RoomInfoResponse` o `404 {exists:false}`; fallos limitados (429) |
| `GET /ws/:code` | WebSocket de la sala |
| `POST /api/profiles` | `{name?}` → `201 {id, token, name}` (guardar `token`: no se puede recuperar) |
| `GET /api/profiles/:id` | Perfil público: nivel, XP, estadísticas, armas |
| `GET /api/profiles/:id/matches?limit=` | Historial (≤ 50) |
| `GET/PUT /api/profiles/:id/sync` | `Authorization: Bearer <token>`; blob JSON ≤ 64 KiB (`{data, updatedAt}`) |
| `GET /api/leaderboard?metric=xp\|kills\|wins\|kd&limit=` | `{metric, entries: [{rank, id, name, level, value, matches}]}` (K/D exige ≥ 5 partidas) |
| `POST /api/profiles/:id/prestige` | `Bearer <token>`; solo con el nivel **verificado** al máximo (409 si no) |
| `GET /api/events` | Evento de la semana, lista del día, bonificación y hora del servidor |

Las siguientes exigen `Authorization: Bearer <id>.<token>` (salvo ver un torneo):

| Método y ruta | Descripción |
|---|---|
| `GET /api/friends` | `{friends, blocked}`; cada amigo con `status` (`friend`/`sent`/`received`) y `room` si es mutuo y no lo oculta |
| `POST /api/friends` | `{targetId}`: solicita, o acepta si ya había una recibida. 201 / 200 (`exists`) / 404 / 409 (límite o no disponible) |
| `DELETE /api/friends/:id` | Elimina, rechaza o cancela. 200 / 404 |
| `POST /api/blocks`, `DELETE /api/blocks/:id` | Bloquear (rompe la amistad e impide solicitudes) y desbloquear |
| `POST /api/tournaments` | `{name, modeId, maxPlayers, play}` → 201 `{tournament, serverTime}` |
| `GET /api/tournaments/:code` | Cuadro actual (público para quien tenga el código) |
| `POST /api/tournaments/:code/(join\|leave\|start\|cancel)` | Inscripción y control (empezar y cancelar: solo quien organiza) |
| `POST /api/tournaments/:code/matches/:id/room` | Crea o devuelve la sala del cruce: `{roomCode, match}` |
| `POST /api/tournaments/:code/matches/:id/walkover` | `{winnerId}`: incomparecencia, solo quien organiza y tras 5 min |

Unirse con perfil: `hello` con `profileId` + `profileToken`. Si no verifican, se entra como invitado
(sin XP persistente), no se rechaza.

## 9. Cloudflare: Durable Objects e hibernación

- **Un `RoomDO` por sala** (`idFromName(code)`): toda la sala vive en un hilo; sin bloqueos ni
  sincronización entre procesos. El Worker solo valida y reenvía el upgrade.
- **WebSocket Hibernation API**: los sockets se aceptan con `ctx.acceptWebSocket`; cada uno lleva un
  attachment `{cid, remoteId, playerId}` (se actualiza al unirse vía `RoomConnection.onJoined`).
- **Serialización**: tras cada cambio de estado de lobby (debounce 400 ms) se guarda `RoomCore.serialize()`
  en el almacenamiento SQLite del DO. Si el runtime desaloja el objeto (solo posible sin temporizadores
  pendientes, es decir en lobby inactivo), el constructor restaura la sala y re-vincula los sockets
  (`reattach`) sin que los clientes lo noten. Durante una partida el bucle de tick mantiene el objeto activo
  (se factura duración de DO solo mientras hay partida o actividad).
- **Expiración**: alarma a 5 min cuando la sala queda vacía → cierre, baja del registro y `deleteAll()`.
- **`RegistryDO`** (único, "global"): reserva de códigos, índice de salas públicas, contadores y límites
  por IP; persiste índice y contadores en su almacenamiento (escritura agrupada cada 3 s). Las ventanas de
  límite viven en memoria. Para escalar más allá de un objeto: fragmentar por prefijo de código.
- **D1**: perfiles, estadísticas, armas, partidas, historial y amigos (`server/migrations/0001_init.sql`);
  prestigio, bloqueos, torneos, eventos y recompensas (`0002_social.sql`).
  El fin de partida se escribe en **un único `batch`** (transacción) e idempotente por `matchId`.

## 10. Servidor Node alternativo

`npm run dev:server` (puerto 8787). Variables: `PORT`, `HOST`, `ALLOWED_ORIGINS`, `DATA_FILE`
(por defecto `server/.data/db.json`; vacío = solo memoria), `TICK_HZ`, `REGION`, `MAX_ROOMS`,
`TRUST_PROXY=1` (usar `X-Forwarded-For` detrás de un proxy), `PUBLIC_WS_URL`, `WS_COMPRESSION=1`
(permessage-deflate: ~3–4× menos bytes a cambio de CPU), `LOG_LEVEL`.
Mismas rutas y mensajes; `/api/metrics` adicional; latido ping/pong cada 30 s; temporizadores con
compensación de deriva (en Windows `setInterval(33 ms)` daría ≈ 24 Hz).

Pruebas: `npx vitest run tests/integration` (servidor real en puerto aleatorio + clientes `ws`).
Carga: `npx tsx tests/load/load-test.ts --rooms 5 --players 6 [--duration 20] [--url http://host:8787]`.
Resultado de referencia (Node en proceso, simulación de pruebas, Windows): 10 salas × 12 clientes →
tick medio 1,8 ms, p95 2,6 ms (presupuesto 33 ms), 30 snapshots/s por cliente, 0 descartes.

## 11. Pruebas con condiciones de red simuladas

`tests/integration/network-conditions.test.ts` (+ `tests/integration/netem.ts`): servidor Node real, simulación real
(`createMatchSim`), FOUNDRY, modo `training` con 1 bot, cliente `ws` con un proxy TCP en medio. 23 pruebas, ≈ 15 s
(`npx vitest run tests/integration/network-conditions.test.ts`). Los escenarios se ejecutan a la vez (un servidor y un puerto
cada uno); `NETEM_SEQUENTIAL=1` los encadena (71 s) y da las mismas medidas, así que la concurrencia no distorsiona.

**`netem.ts`** — `startNetem(puertoServidor, {rttMs, jitterMs, seed}) → {port, wsBase, setConditions, pause, cut, close}`.
Retardo `rtt/2` por sentido + jitter uniforme `±jitterMs/2` por sentido (PRNG con semilla), orden de bytes siempre conservado
(el jitter se ve como ráfagas), `pause(ms)` congela ambos sentidos y `cut()` destruye los sockets. Nota: en Windows
`setTimeout` tiene ≈ 15,6 ms de granularidad (retraso medio medido 8 ms por temporizador), lo que falseaba +15 ms de RTT; el proxy
duerme hasta 18 ms antes y espera el resto con `setImmediate`.

**Reglas de la partida de prueba**: `training`, `maxHealth: 1000`, bot `recruit`, sin límite de tiempo. Así el bot no mata al
jugador en los ≈ 8 s de la prueba; una muerte/reaparición teletransporta al jugador y haría inválida la comparación de predicción.

### Resultados medidos (jitter = 20 % del RTT; ventana de 5 s tras 1 s de calentamiento)

| RTT config. | RTT medido (`ClockSync`, mediana de 16) | Snapshots/s | Hueco máx. entre snapshots | Edad media del input al confirmarse (ack) | Error de predicción máx. / medio |
|---|---|---|---|---|---|
| 30 ms (±6) | 30,1 | 30,0 | 45 ms | 39 ms | 6,5·10⁻⁵ m / 4,0·10⁻⁵ m |
| 80 ms (±16) | 80,6 | 30,0 | 47 ms | 89 ms | 6,8·10⁻⁵ m / 2,8·10⁻⁵ m |
| 150 ms (±30) | 149,2 | 30,1 | 62 ms | 159 ms | 6,9·10⁻⁵ m / 3,4·10⁻⁵ m |
| 250 ms (±50) | 262,3 | 30,1 | 79 ms | 263 ms | 7,2·10⁻⁵ m / 2,3·10⁻⁵ m |

(Rangos entre ejecuciones: RTT medido 30,1–30,9 · 80,6–82,3 · 145,9–150,0 · 262–269; el resto varía < 10 %.)

- **Tolerancia del RTT** (`ClockSync.rtt`): `[rtt − max(6; 8 %), rtt + max(15; 12 %)]`. El RTT de una muestra es `rtt + u₁ + u₂` con
  `u` uniforme en ±jitter/2 (media 0); la mediana de 16 tiene σ ≈ 6 ms a 250 ms. El sesgo positivo (+12…+19 ms a 250 ms) viene del
  orden forzado de TCP (cabeza de línea) y del proceso del servidor. Además `minRtt > rtt − jitter − 2` y |offset| < max(6; 5 % RTT)
  (mismo reloj en ambos lados: el offset real es 0).
- **Retardo de ack**: edad del input confirmado = RTT + espera al siguiente snapshot (0–33 ms) + paso de sim + lote de 2 inputs ≈ RTT + 8…14 ms de media.
- **Paridad de predicción**: 180 snapshots por RTT, 6 s de movimiento guionizado (caminar, strafe, sprint, salto, sprint+agachar → deslizamiento,
  agachado, diagonal; yaw/pitch variables; choques con geometría). Predicción en bucle abierto (sin reconciliar) con
  `stepPlayerCore` + `resolveLoadout` + `weaponSeedFor` desde el primer snapshot. Error ≈ 7·10⁻⁵ m, es decir, solo la cuantización de
  `SelfState` (1e-4) del estado inicial: el código compartido es determinista y no hay ninguna entrada que difiera. Umbral de la prueba: 1 mm.
- **`rt` / compensación de lag**: no es observable desde fuera sin acertar disparos a un enemigo en movimiento (no determinista con bots).
  La prueba comprueba lo observable: tramos con `rt = 0`, `rt` futuro lejano y `rt` > `MAX_LAG_COMP_MS` no producen `err`, cierres, ni cambian el
  movimiento (la paridad sigue siendo ≈ 0). El recorte (`rewindTime`) lo fijan además `shared/src/sim/lagcomp.test.ts` y se repite aquí con dos aserciones.

### Interrupciones (80 ms de RTT)

- **Parón de 2 s** (`pause`): 0 snapshots durante el parón; al terminar salen en ráfaga y en orden, el cliente está al día (ack a < RTT + 150 ms de lo
  enviado) en 80–120 ms, 30 snapshots/s después, sin desincronización ni `err`. Efecto de diseño a tener en cuenta: los 120 inputs enviados durante el
  parón llegan juntos y el servidor conserva solo los últimos `MAX_QUEUED_INPUTS` (12) y el resto se descarta; durante el parón avanzó con inputs de reposo
  (`idleInputAfterMs` = 250 ms). `ack` salta ≈ 110 y una predicción sin reconciliar queda 7–10 m desviada. El cliente **debe** reconciliar (`Predictor.reconcile` ya
  lo hace; por encima de `SNAP_ERROR_M` = 2 m corrige de golpe).
- **Corte** (`cut`) a mitad de partida: el servidor marca al jugador desconectado y la partida sigue; con el último `reconnectToken` llega `welcome {resumed:true}`
  con el mismo `you`, mismo equipo, token nuevo, seguido de `start`, `chat`, `lobby` y un snapshot completo (decodificador nuevo sin `desynced`); la puntuación
  (300 puntos concedidos antes del corte) se conserva y el input vuelve a procesarse.
- **Token antiguo** (ya consumido por una reconexión): se trata como unión nueva (`resumed:false`, otro `you`); no suplanta al jugador ni expulsa al conectado.
- Marcador: quien se une o reanuda a mitad de partida recibe `sb` justo después de `start` (el envío periódico solo ocurre si el marcador cambia).
