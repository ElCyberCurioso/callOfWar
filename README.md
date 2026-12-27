# ZERO FRONT

Shooter multijugador en primera persona **original**, 100 % en el navegador (TypeScript + Babylon.js, WebGL2), con servidor
autoritativo en Cloudflare Workers + Durable Objects (o Node en un VPS) y entrenamiento contra bots sin conexión.
Cliente estático desplegable en GitHub Pages; todo el contenido audiovisual (modelos, texturas, sonido) se genera por código.

> **Estado (2026-12-22, versión 0.1.0 sin publicar):** el juego se puede jugar en el navegador, sin conexión (entrenamiento y
> campo de tiro) y en línea (salas). Nunca se ha desplegado en GitHub Pages ni en Cloudflare, ni se ha probado entre dos redes
> distintas. Lee [Límites conocidos](#límites-conocidos) y [PROGRESS.md](PROGRESS.md).

## Características

"Implementado" significa que está en el código y se llega a ello desde la interfaz; no implica que se haya probado en navegador.
Lo comprobado en navegador se indica en [PROGRESS.md](PROGRESS.md).

| Característica | Notas |
|---|---|
| 18 armas en 7 clases, 23 accesorios, 12 ventajas, 8 habilidades, 10 rachas, 11 equipamientos | Armero 3D con comparación de dos armas, 10 clases, operadores y camuflajes |
| 10 modos, hardcore, 10 mutadores, reglas configurables | Incluye armas permitidas y equipamiento igualado (Duelo) |
| 6 mapas multijugador y campo de tiro | El campo de tiro tiene 5 pruebas de habilidad y comparación de dos configuraciones |
| Bots con 4 dificultades y 5 perfiles | |
| Entrenamiento sin conexión y arranque sin servidor (Service Worker) | El Service Worker solo se registra en el build de producción, no en `npm run dev` |
| Salas por código o enlace (hasta 12), lobby, equipos, reconexión, unión tardía | Controles del anfitrión y votaciones también durante la partida (menú de pausa) |
| Killcam 3D, mejor jugada y espectador | La killcam y la mejor jugada se pueden desactivar en Ajustes → Accesibilidad |
| Amigos, jugadores recientes, silenciar y bloquear | Los amigos requieren cuenta en el servidor; los recientes son locales |
| Torneos privados 1 contra 1 (eliminación directa, 2-16) | Requieren cuenta; una partida por cruce |
| Eventos según la fecha (semana y lista del día) | Bonificación de XP configurable con `EVENT_XP_BONUS` |
| Chat de voz WebRTC opcional | Apagado por defecto; sin STUN/TURN propio ([Chat de voz](#chat-de-voz)) |
| Progresión (55 niveles, prestigio hasta 10, niveles de arma, desafíos), estadísticas, clasificaciones | Perfil local; cuenta opcional en el servidor |
| Interfaz y contenido en español e inglés; subtítulos, colores del HUD, paletas para daltonismo | |

## Capturas de pantalla

Todavía no hay capturas en el repositorio. No se incluyen imágenes simuladas.

## Requisitos

- Node.js **>= 22.12** (lo exige Vitest 5; desarrollado con Node 22) y npm.
- Navegador con **WebGL2** (el motor intenta WebGL1 como respaldo, sin verificar). Probado en Chromium y, parcialmente, en Edge;
  **Firefox no se ha probado**.
- Opcional: cuenta de Cloudflare (`wrangler` se instala con las dependencias).

## Instalación

```bash
npm ci          # instala los tres workspaces (shared, client, server)
```

## Desarrollo local

Para jugar en tu equipo basta con dos terminales:

```bash
npm run dev:server   # terminal 1: servidor Node en http://localhost:8787
npm run dev          # terminal 2: cliente en http://localhost:5173
```

En `npm run dev`, si `VITE_API_URL` está vacío el cliente usa `http://localhost:8787`. Para entrenar o usar el campo de tiro no
hace falta el servidor. Para probar una sala, crea una y abre su enlace en otra pestaña o navegador.

| Comando | Qué hace |
|---|---|
| `npm run dev` | Cliente con Vite en http://localhost:5173 |
| `npm run dev:server` | Servidor **Node** (WebSocket `ws://localhost:8787/ws/:code`) |
| `npm run start:server` | El mismo servidor Node, pensado para arrancarlo en un VPS |
| `npm run dev:worker` | Worker de Cloudflare con `wrangler dev` en el puerto 8787 (ver [DEPLOYMENT.md](DEPLOYMENT.md)) |
| `npm run build` | Cliente → `client/dist` |
| `npm run preview` | Sirve ese build en http://localhost:4173 |

`build`/`preview` no usan el valor por defecto anterior: define `VITE_API_URL=http://localhost:8787` **antes** de compilar o el
juego quedará solo sin conexión.

Páginas de desarrollo del render: `http://localhost:5173/dev/render.html?map=foundry&preset=high` y `/dev/models.html`.

### Variables de entorno

Cliente (públicas; copia `.env.example` a `.env` en la raíz):

| Variable | Descripción | Por defecto |
|---|---|---|
| `VITE_API_URL` | URL HTTP(S) del backend (Worker o Node) | vacío (en `dev`: `http://localhost:8787`; en build: sin conexión) |
| `VITE_WS_URL` | URL WS(S); si se omite se deriva de `VITE_API_URL` | derivada |
| `VITE_BASE_PATH` | Ruta base del build (p. ej. `/zero-front/`) | `./` |
| `VITE_GAME_VERSION` | Versión mostrada | `0.1.0` |
| `VITE_PUBLIC_URL` | Dirección de la versión web, para las invitaciones enviadas desde la versión de Windows | vacío (se copia el código) |
| `VITE_ICE_SERVERS` | Servidores STUN/TURN de la voz (lista o JSON) | vacío |

Nunca pongas secretos en variables `VITE_*`: se incrustan en el bundle. El servidor Node también lee ese `.env`
(`PORT`, `ALLOWED_ORIGINS`, `EVENT_XP_BONUS`…); las variables del entorno del proceso tienen prioridad. Ver [server/README.md](server/README.md).

## Compilar

```bash
npm run build           # cliente → client/dist
npm run build:windows   # instalador de Windows → desktop/dist (ver desktop/README.md)
npm run build:server    # comprobación de empaquetado del Worker (wrangler deploy --dry-run)
npm run typecheck       # shared, server, client, tests y e2e
```

## Pruebas

| Comando | Descripción |
|---|---|
| `npm test` | Vitest (unitarias e integración) |
| `npm run test:watch` | Vitest en modo vigilancia |
| `npm run test:e2e` | Playwright en Chromium (ver [Pruebas E2E](#pruebas-e2e)) |
| `npm run test:load` | Carga del servidor (p. ej. `-- --rooms 5 --players 6`) |

Cifras medidas de rendimiento y carga en [PERFORMANCE.md](PERFORMANCE.md).

## Pruebas E2E

Playwright (`tests/e2e/`, `playwright.config.ts`). Arranca solo el servidor Node (puerto 8797) y compila el cliente en
`tests/e2e/.dist`, que sirve en el 4273; `offline.spec.ts` usa además el 4373. Entrada real (pointer lock, ratón y teclado).

```bash
npx playwright install chromium    # solo la primera vez
npm run test:e2e
```

| Comando | Qué ejecuta |
|---|---|
| `npm run test:e2e` | Chromium |
| `npm run test:e2e:edge` | Microsoft Edge instalado |
| `npm run test:e2e:firefox` | Firefox (antes: `npx playwright install firefox`; **nunca ejecutado**) |
| `npm run test:e2e:report` | Abre el último informe HTML |

- `PW_CHROMIUM_PATH` usa otro Chromium; `PW_WORKERS` cambia el paralelismo; `E2E_SKIP_BUILD=1` reutiliza el build.
- En local se reutiliza lo que ya escuche en 4273 u 8797 (cuidado con servidores o builds antiguos).
- Sin GPU (CI o `PW_SOFTWARE_GL=1`) se usa WebGL por software: el juego arranca en `verylow`, con menú sin 3D, y `ultra` se prueba a 800×450.
- El último resultado está en [PROGRESS.md](PROGRESS.md). CI (`.github/workflows/e2e.yml`)
  nunca se ha ejecutado.

## Despliegue (resumen)

- **Cliente**: GitHub Pages mediante el workflow `.github/workflows/client-pages.yml` (Settings → Pages → Source: GitHub Actions).
- **Servidor**: Cloudflare Workers + Durable Objects + D1 mediante `.github/workflows/server-cloudflare.yml` (se activa con la
  variable de repositorio `CLOUDFLARE_DEPLOY=true`) o con `wrangler deploy` manual; alternativa: servidor Node en un VPS.

Guía paso a paso en [DEPLOYMENT.md](DEPLOYMENT.md).

## Controles (por defecto, reasignables en Ajustes)

| Acción | Tecla | Acción | Tecla |
|---|---|---|---|
| Mover | W A S D | Disparar | Botón izquierdo |
| Esprintar | Shift izq. | Apuntar (ADS) | Botón derecho |
| Saltar | Espacio | Recargar | R |
| Agacharse | Ctrl izq. | Interactuar (plantar/desactivar/recoger) | F |
| Tumbarse | Z | Cuerpo a cuerpo | V |
| Arma primaria / secundaria | 1 / 2 | Equipamiento letal / táctico | G / Q |
| Rachas 1 / 2 / 3 | 3 / 4 / 5 | Habilidad | E |
| Marcador | Tab | Inspeccionar arma | X |
| Chat / chat de equipo | T / Y | Marcar (ping táctico) | Botón central |
| Mensaje rápido | B y luego 1-7 (o clic) | Pausa | Esc |
| Hablar (voz, mantener) | N | Votar sí / no | J / K |
| Diagnóstico | F3 | | |

- Voz y votos (N, J, K) se cambian en **Social → Chat de voz**, no en Ajustes. Si chocan con una tecla del juego, manda el juego.
- Proponer una votación, gestionar jugadores y los controles del anfitrión: menú de pausa en una sala en línea.
- Espectador: disparar / apuntar cambian de jugador; Espacio cambia de vista. En cámara libre (solo espectadores de la sala):
  WASD, Espacio sube, Ctrl baja, Shift acelera; disparar o apuntar vuelve a seguir a un jugador.
- Killcam: se omite con clic o Espacio.
- Campo de tiro: Tab abre el panel, 3 reinicia estadísticas, 4 alterna munición ilimitada, 5 empieza o cancela una prueba.

## Chat de voz

Opcional, solo en salas en línea y apagado en cada visita; el navegador pide permiso de micrófono. Es una conexión directa
entre jugadores, así que **quienes lo activan pueden ver la IP de los demás que lo activan**. Por defecto `VITE_ICE_SERVERS`
está vacío (sin STUN ni TURN), por lo que **entre redes domésticas distintas fallará a menudo**. No se ha probado entre dos redes.

## Límites conocidos

- El retroceso y el desvío al recibir impactos los aplica el cliente y **el servidor no los valida**: un cliente modificado puede
  omitirlos ([detalle](shared/src/game/README.md)).
- El nivel que declara el cliente abre desbloqueos en las salas; XP, estadísticas y clasificación usan solo lo que registra el servidor.
- No hay opción WebGPU (se probó y se retiró) ni compresión de texturas.
- Sin desplegar nunca en GitHub Pages ni Cloudflare; sin probar entre dos redes; Firefox sin probar.
- Rendimiento en gama media y baja **sin medir**.
- Sin mejor jugada si el anfitrión corta la partida; la killcam de granada no muestra la explosión.
- La presencia de amigos solo existe dentro de salas; el bloqueo sin cuenta es por nombre y solo en ese navegador.
- El repositorio no tiene fichero `LICENSE` para el código propio (decisión pendiente del propietario).

## Estructura del proyecto

```
shared/src   types · constants · content (balance) · maps · sim · game (MatchSim, bots) · room (RoomCore) · protocol
server/      src/ (worker, RoomDO, RegistryDO, persistencia D1, servidor Node) · migrations/ · wrangler.toml
client/      src/ (engine, render, audio, ui, net, offline, player, game, range, voice, persistence, settings…) · sw/ · dev/ · public/
tests/       integration/ · load/ · e2e/ (Playwright)
desktop/     programa e instalador de Windows (WebView2)
docs/        NETWORKING.md · MAPS.md · GAMEPLAY_SIM.md · SPEC_AUDIT.md
.github/     workflows/ (client-pages.yml, server-cloudflare.yml, e2e.yml)
```

## Solución de problemas

| Síntoma | Causa probable y solución |
|---|---|
| "Servidor multijugador no disponible" o "no configurado" | Servidor apagado, build sin `VITE_API_URL`, o `ALLOWED_ORIGINS` no incluye el origen del cliente. Comprueba http://localhost:8787/api/health. Entrenamiento y campo de tiro no necesitan servidor |
| Fondo de un color liso con el marcador encima | No se han podido preparar los shaders (el juego avisa). Recarga con Ctrl+F5; si pasa con `npm run dev`, para el servidor y arráncalo con `npm run dev -w client -- --force` |
| Pantalla negra o error de WebGL | Activa la aceleración por hardware, actualiza navegador y drivers; baja el preset gráfico |
| Rendimiento bajo | Preset inferior o menor escala/resolución en Ajustes → Gráficos |
| El ratón no mira | Haz clic sobre el juego para capturar el puntero |
| `EADDRINUSE` en 8787 o 5173 | `dev:server` y `dev:worker` usan ambos el 8787: arranca solo uno. Otro puerto: `PORT=8788 npm run dev:server` (PowerShell: `$env:PORT=8788; npm run dev:server`) y `VITE_API_URL=http://localhost:8788` en `.env` |
| Error de CORS o cierre 4430 | Añade el origen exacto (sin barra final) a `ALLOWED_ORIGINS`. Si abres el cliente por la IP de tu red (`http://192.168.x.x:5173`), ese origen y `VITE_API_URL` deben usar la IP |
| La voz no conecta | Falta STUN/TURN (ver [Chat de voz](#chat-de-voz)) o no diste permiso de micrófono |
| `wrangler dev` falla por D1 | `cd server && npx wrangler d1 migrations apply zero-front-db --local` y crea `server/.dev.vars` |
| Fallan pruebas de red de `tests/integration` | Miden tiempos: con la CPU cargada pueden fallar. `npx vitest run tests/integration --no-file-parallelism` |
| Se ve una versión antigua del juego publicado | El Service Worker activa la nueva al cerrar todas las pestañas |
| Rutas rotas en GitHub Pages | Mantén `VITE_BASE_PATH=./` o define `/<repo>/`; el router usa hash (`#/room/CODE`) |

## Documentación

[ROADMAP](ROADMAP.md) · [PROGRESS](PROGRESS.md) · [ARCHITECTURE](ARCHITECTURE.md) · [GAME_DESIGN](GAME_DESIGN.md) ·
[DEPLOYMENT](DEPLOYMENT.md) · [PERFORMANCE](PERFORMANCE.md) · [CHANGELOG](CHANGELOG.md) · [LICENSES](LICENSES.md) ·
[docs/NETWORKING](docs/NETWORKING.md) · [docs/MAPS](docs/MAPS.md) · [docs/GAMEPLAY_SIM](docs/GAMEPLAY_SIM.md) · [docs/VISUALS](docs/VISUALS.md) · [docs/SPEC_AUDIT](docs/SPEC_AUDIT.md) ·
[desktop/README](desktop/README.md) · [server/README](server/README.md) · [shared/src/content](shared/src/content/README.md) · [shared/src/sim](shared/src/sim/README.md) ·
[shared/src/game](shared/src/game/README.md) · [shared/src/maps](shared/src/maps/README.md) ·
[client/src/ui](client/src/ui/README.md) · [client/src/audio](client/src/audio/README.md) ·
[client/src/render](client/src/render/README.md) · [client/src/render/README.models](client/src/render/README.models.md)

## Licencia y recursos

Los recursos audiovisuales son originales y procedurales, salvo 16 texturas escaneadas CC0 de Poly Haven (ver [LICENSES.md](LICENSES.md), que también lista las licencias de las
dependencias). **El repositorio todavía no incluye un fichero `LICENSE` con la licencia del código**; LICENSES.md los describe como
"igual que el código del proyecto". Define y añade una licencia antes de publicar el repositorio.
