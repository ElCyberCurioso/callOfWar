# ZERO FRONT — servidor

Servidor autoritativo de salas. La lógica de sala está en `shared/src/room` (RoomCore) y se ejecuta
igual en Cloudflare (Worker + Durable Objects + D1) o en Node (`ws`). Protocolo y API: [docs/NETWORKING.md](../docs/NETWORKING.md).

```
src/
  worker.ts              Worker: /api/* y /ws/:code → RoomDO
  env.ts                 Bindings (ROOMS, REGISTRY, DB, variables)
  rooms/RoomDO.ts        Durable Object por sala (WebSocket Hibernation, alarmas, serialización)
  rooms/roomHost.ts      RoomHost común (reloj, temporizadores, crypto, mapas, persistencia)
  registry/              RegistryCore (lógica) + RegistryDO (índice global, límites por IP)
  persistence/           Persistence: D1Persistence, MemoryPersistence (+ fichero JSON), agregación
  http/                  API HTTP común (rutas, CORS/Origin, utilidades); social.ts: amigos, bloqueos y torneos
  tournaments/           Servicio de torneos (reintentos por versión, resultados de sala, incomparecencias)
  game/simFactory.ts     Simulación de partida usada por el servidor
  node/                  Servidor Node alternativo (startNodeServer, main.ts)
  testing/sqliteD1.ts    Adaptador D1 sobre node:sqlite (pruebas)
migrations/0001_init.sql Esquema D1
migrations/0002_social.sql Prestigio, bloqueos, torneos, eventos y cosméticos de recompensa
```

## Opción A: Node (local o VPS)

```bash
npm install                 # en la raíz del monorepo
npm run dev:server          # http://localhost:8787  ·  ws://localhost:8787/ws/:code
```

Variables (todas opcionales): `PORT` (8787), `HOST` (0.0.0.0), `ALLOWED_ORIGINS` (por defecto
localhost/127.0.0.1 en 5173 y 4173), `DATA_FILE` (`server/.data/db.json`; vacío = solo memoria),
`TICK_HZ` (30), `REGION` (local), `MAX_ROOMS` (500), `TRUST_PROXY=1` (detrás de nginx/caddy),
`PUBLIC_WS_URL` (p. ej. `wss://juego.example.com`), `WS_COMPRESSION=1`, `EVENT_XP_BONUS` (25; % de XP extra
del modo destacado de la semana, 0–100), `LOG_LEVEL` (info).

En un VPS, ponerlo detrás de un proxy con TLS (wss://) y `TRUST_PROXY=1`. Ejemplo de uso como
librería (pruebas): `startNodeServer({ port: 0, allowedOrigins: [...] })` → `{ url, wsBase, close() }`.

## Opción B: Cloudflare (Workers + Durable Objects + D1)

Requisitos: cuenta de Cloudflare (el plan gratuito incluye Durable Objects con SQLite) y `npx wrangler login`.

```bash
cd server
npx wrangler d1 create zero-front-db          # copia el database_id en wrangler.toml
npx wrangler d1 migrations apply zero-front-db --local    # base local para wrangler dev
cp .dev.vars.example .dev.vars                 # sal de IPs para desarrollo
npm run dev                                    # wrangler dev en http://localhost:8787
```

Despliegue:

```bash
npx wrangler d1 migrations apply zero-front-db --remote
npx wrangler secret put IP_SALT                # valor aleatorio largo
npx wrangler deploy --var ALLOWED_ORIGINS:https://<usuario>.github.io
```

- `ALLOWED_ORIGINS`: orígenes del cliente separados por comas (sin barra final). `*` solo si lo pones tú.
- `MAX_ROOMS`, `TICK_HZ`, `REGION`, `EVENT_XP_BONUS`: en `[vars]` de `wrangler.toml`.
- Sin binding `DB` el juego funciona, pero las rutas de perfiles responden 503.
- El flujo de GitHub Actions `.github/workflows/server-cloudflare.yml` aplica migraciones y despliega
  (secretos `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`).
- Comprobación de empaquetado sin desplegar: `npm run build` (`wrangler deploy --dry-run`).

Coste: los Durable Objects solo facturan duración mientras hay actividad; en lobby inactivo el objeto
hiberna y en partida el bucle de tick lo mantiene activo. Salas vacías expiran a los 5 minutos.

## Secretos y datos

- No subas `.dev.vars` ni `server/.data/` (ya están en `.gitignore`).
- Nunca se guardan contraseñas ni tokens en claro: solo hashes SHA-256 (contraseña de sala con sal).
- Las IPs se reducen a un hash con sal (`IP_SALT`) para los límites de frecuencia.

## Funciones sociales

- **Amigos** mutuos; la presencia (sala actual) solo se da entre amigos aceptados, sale del registro de salas y se
  puede ocultar (`hidePresence` en `hello`). No hay presencia fuera de las salas.
- **Torneos**: el resultado entra solo por `RoomHost.onTournamentResult`; ninguna ruta HTTP acepta marcadores. Los
  torneos sin actividad en 30 días se borran.
- **Nivel**: `level` de `hello` solo abre desbloqueos y se muestra como declarado; XP, estadísticas, prestigio y
  clasificación usan únicamente lo que el servidor registró (`verifiedLevel`).
- **Voz**: el servidor solo reenvía señalización `rtc`; no transporta ni guarda audio.

## Pruebas

```bash
npx vitest run server shared/src/room shared/src/protocol
npx vitest run tests/integration --no-file-parallelism   # mide tiempos: en paralelo puede fallar si la CPU va cargada
npx tsx tests/load/load-test.ts --rooms 5 --players 6          # servidor en proceso
npx tsx tests/load/load-test.ts --rooms 5 --players 6 --url http://127.0.0.1:8787
npx tsx tests/load/smoke-worker.ts --url http://127.0.0.1:8787  # humo contra wrangler dev o Node
```

## Simulación de partida

`src/game/simFactory.ts` devuelve la simulación usada en las salas: la `MatchSim` real de
`shared/src/game` (`SIM_IMPL = 'real'`). La simulación de pruebas (`StubMatchSim`) solo se usa en
los tests de integración que la inyectan explícitamente (`tests/integration/helpers.ts`);
`tests/integration/real-match.test.ts` ejecuta una partida con la simulación real en FOUNDRY.
