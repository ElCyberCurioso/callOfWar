# ARCHITECTURE — ZERO FRONT

## Visión general

```
┌──────────────────────── Navegador (GitHub Pages, estático) ────────────────────────┐
│  client/                                                                           │
│   UI DOM (menús, lobby, HUD)  ◄──►  GameClient  ◄──►  Transporte                   │
│   Babylon.js (render procedural)      │  predicción + reconciliación   ├─ WebSocket  ─┼──► Servidor
│   Web Audio (síntesis procedural)     │  interpolación remota          └─ LocalWorker ─┼──► RoomCore en Web Worker
│   IndexedDB (perfil, clases, ajustes) │  sincronización de reloj                       │    (entrenamiento offline)
└────────────────────────────────────────────────────────────────────────────────────┘

┌──────────────── Servidor (Cloudflare Workers + Durable Objects + D1) ────────────────┐
│  worker.ts  → API HTTP (salas, perfiles, clasificaciones) + upgrade WebSocket        │
│  RoomDO     → 1 instancia por sala: RoomCore (lobby + MatchSim autoritativa)         │
│  RegistryDO → índice global de salas públicas, límites, métricas, anti fuerza bruta │
│  D1         → perfiles, estadísticas agregadas, historial (escritura al final)       │
│  Alternativa: server/src/node (Node + ws) con la MISMA RoomCore y la misma API       │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

## Principio rector: una sola simulación

`shared/` contiene TODA la lógica de juego determinista y es importada tanto por el servidor como
por el cliente:

| Módulo | Responsabilidad | Usado por |
|---|---|---|
| `shared/src/sim` | Colisiones AABB con broadphase, movimiento FPS (sprint, deslizamiento, superar obstáculos, posturas), armas (cadencia, ráfagas, recargas, dispersión determinista), hitboxes por zona, proyectiles, historial de poses para compensación de latencia | Servidor (autoridad), cliente (predicción), bots |
| `shared/src/content` | Datos de balance (armas, accesorios, ventajas, habilidades, rachas, equipamiento, modos, mutadores, progresión, desafíos, clases) | Todo |
| `shared/src/maps` | Mapas declarativos (cajas, props, luces, tema, spawns, objetivos) + validación | Servidor (colisión), cliente (render, minimapa), bots |
| `shared/src/game` | `MatchSim`: reglas de modos, daño, rachas, habilidades, equipamiento, reapariciones, medallas, killcam, gestión de interés, bots | RoomCore |
| `shared/src/room` | `RoomCore`: lobby, permisos de anfitrión, equipos, votaciones, ciclo de partida, enrutado de eventos, snapshots delta, límites de mensajes; cuadro de torneos y eventos por fecha. Independiente del transporte | RoomDO, servidor Node, Web Worker offline |
| `shared/src/protocol` | Mensajes, validación de esquemas, saneado, codificación delta, sincronización de reloj | Servidor y cliente |

Ventajas: el entrenamiento offline y el online ejecutan exactamente las mismas reglas; la predicción
del cliente usa las mismas funciones que el servidor (reconciliación casi siempre sin corrección);
los bots generan `InputCmd` y pasan por el mismo pipeline que un humano (no pueden hacer trampas).

## Cliente

- `client/src/engine`: creación del motor Babylon (WebGL2), ajustes gráficos y
  presets, límite de FPS, resolución dinámica, `AssetManager` (texturas/materiales procedurales en caché,
  liberación por ámbito al cambiar de mapa).
- `client/src/render`: mapa (fusión de mallas por material, cielo, niebla, sombras, clima, props),
  armas procedurales con accesorios visibles y camuflajes, brazos en primera persona animados por código,
  avatares con esqueleto procedural, efectos con pooling, entidades (granadas, drones, torretas…),
  escena 3D del menú y armero.
- `client/src/audio`: síntesis procedural, buses de volumen, audio espacial HRTF, oclusión simplificada.
- `client/src/ui`: shell, router por hash (`#/room/CODE`), menús, lobby, armero, clases, HUD, ajustes.
- `client/src/net`: transportes (WebSocket / Worker local), sesión de sala, reconexión y cliente de la API.
- `client/src/offline`: la misma `RoomCore` dentro de un Web Worker.
- `client/src/player`: entrada, predicción y reconciliación del jugador local.
- `client/src/game`: bucle de partida, interpolación de remotos, HUD en vivo, killcam, mejor jugada y espectador
  ([README](client/src/game/README.md)).
- `client/src/range`: campo de tiro ([README](client/src/range/README.md)); las dianas solo existen en el cliente.
- `client/src/voice`: malla WebRTC opcional; el servidor solo reenvía la señalización.
- `client/src/persistence`: IndexedDB (perfil invitado, ajustes, clases, récords del campo de tiro).
- `client/sw`: plugin de Vite que genera `sw.js` en cada build con la lista completa de ficheros y una versión derivada de su
  contenido. Tras la primera visita, el juego arranca y permite entrenar sin conexión. `index.html` se pide siempre primero a la
  red; una versión nueva se instala en segundo plano y se activa al cerrar todas las pestañas, nunca a mitad de partida. Solo se
  registra en producción y no intercepta la API ni los WebSocket.

## Servidor

- **Worker** (`server/src/worker.ts`): rutas HTTP, CORS y validación de `Origin`, creación de salas
  (código aleatorio + credencial de administración), consulta de salas con límite por IP, perfiles
  persistentes opcionales, clasificaciones, amigos, bloqueos, torneos y eventos, upgrade WebSocket hacia el Durable
  Object de la sala.
- **RoomDO**: una instancia por sala (`idFromName(code)`); API de hibernación de WebSockets. Durante el
  lobby el estado se serializa en el almacenamiento del DO (hibernación segura); durante la partida un
  intervalo ejecuta los ticks. Sin partida activa no hay bucle de simulación.
- **RegistryDO**: singleton con el índice de salas, salas públicas, recuento global, límites de creación
  y de búsquedas fallidas (protección contra adivinación de códigos), métricas de consumo.
- **D1**: perfiles, estadísticas, historial, amigos, bloqueos, torneos y progreso de eventos (`migrations/0001` y `0002`);
  los resultados se escriben en lote al final de cada partida.
- **Node** (`server/src/node`): servidor alternativo con `ws` que reutiliza RoomCore y la API HTTP;
  se usa en desarrollo local, pruebas de integración/carga y como opción de migración a VPS.

## Flujo de datos de una partida

1. Cliente → `hello` (nombre, cosméticos, clase, token de reconexión/admin).
2. Servidor → `welcome` + `lobby`. Cambios de lobby se difunden como `lobby`.
3. Anfitrión → `host:start` → cuenta atrás → `start` (mapa, modo, reglas, plantilla de jugadores).
4. Cliente envía `in` (lotes de `InputCmd` a ~30 Hz, cada uno = un paso de 1/60 s) → servidor los
   procesa con `stepMove`/`stepWeapon` y resuelve disparos con compensación de latencia limitada.
5. Servidor (30 Hz) → `s` (snapshot delta por cliente con gestión de interés) + `ev` (eventos) + `sb`.
6. Fin → `end` (resultado, XP calculada en servidor, votación) → vuelta automática al lobby.

Límite de la autoridad: el servidor simula movimiento, cadencia, munición, dispersión y daño, pero el retroceso y el desvío
por impacto los suma el cliente a los ángulos que envía y no se validan ([detalle](shared/src/game/README.md)).

Más detalle del protocolo en [docs/NETWORKING.md](docs/NETWORKING.md).
