# DEPLOYMENT — ZERO FRONT

Dos piezas independientes:

1. **Cliente** (estático) → GitHub Pages.
2. **Servidor** (WebSocket + HTTP + D1) → Cloudflare Workers/Durable Objects, o Node en un VPS.

> **Estado de verificación (2026-12-22):** los workflows y la configuración de `wrangler.toml` están escritos, y el empaquetado del
> Worker se comprobó con `wrangler deploy --dry-run` (357 KiB). **Nunca se ha desplegado en GitHub Pages ni en Cloudflare** (no había credenciales
> ni repositorio remoto) y los workflows no se han ejecutado. Los pasos de abajo siguen los ficheros del repositorio y la
> documentación de Cloudflare, pero no están probados de extremo a extremo.

## 1. Cliente en GitHub Pages

Workflow: `.github/workflows/client-pages.yml` (se ejecuta en cada push a la rama **`main`** y manualmente con `workflow_dispatch`).
Ejecuta `npm ci`, `npm run typecheck`, `npm test`, `npm run build`, copia `index.html` a `404.html` (fallback SPA) y publica `client/dist`.
Si los tipos o las pruebas fallan, **no se despliega**.

> Los workflows escuchan en `main`, que es la rama local actual. El repositorio todavía no tiene ningún commit.

1. Sube el repositorio a GitHub.
2. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
3. **Settings → Secrets and variables → Actions → pestaña Variables** (son públicas; no son secretos):

| Variable | Valor | Obligatoria |
|---|---|---|
| `VITE_API_URL` | URL HTTPS del backend, p. ej. `https://zero-front-server.<subdominio>.workers.dev` | No (vacía = el cliente funciona sin conexión) |
| `VITE_WS_URL` | URL WSS del backend; si se omite, se deriva de `VITE_API_URL` | No |
| `VITE_BASE_PATH` | Por defecto `./` (rutas relativas) | No |
| `VITE_GAME_VERSION` | Versión visible; por defecto el SHA del commit | No |

4. Haz push a `main` (o lanza el workflow a mano desde la pestaña Actions). La URL aparece en el job `deploy`.

Notas:
- **Voz**: define la variable del repositorio `VITE_ICE_SERVERS` para usar STUN/TURN. Sin ella, la voz fallará a menudo entre redes
  domésticas. Es pública: no pongas credenciales TURN permanentes.
- **Ruta base**: `./` funciona tanto en `https://<usuario>.github.io/<repo>/` como en un dominio propio, porque el router del cliente
  es por **hash** (`#/room/CODE`) y no necesita reescrituras del servidor. Solo define `/<repo>/` si necesitas rutas absolutas.
- **Dominio propio**: Settings → Pages → Custom domain, y crea el registro DNS (CNAME hacia `<usuario>.github.io`). Activa "Enforce HTTPS".
  Con dominio propio el origen cambia: actualiza `ALLOWED_ORIGINS` del servidor (sección 2.7).
- El `ALLOWED_ORIGINS` debe contener el **origen** (esquema + host, sin ruta ni barra final): `https://<usuario>.github.io`, no
  `https://<usuario>.github.io/<repo>/`.
- Como `VITE_*` se incrustan en el bundle, cambiar una variable exige **volver a ejecutar el workflow**.
- **Service Worker**: el build genera `sw.js` (precarga ≈ 4,3 MB sin comprimir). Con conexión, `index.html` se revalida en cada
  carga, así que un despliegue se ve al recargar. No publiques `sw.js` con una caché larga en un proxy o CDN propio.

Build local equivalente: `VITE_API_URL=https://... npm run build && npm run preview`.

## 2. Servidor en Cloudflare (paso a paso)

Requisitos: cuenta de Cloudflare (el plan gratuito permite Durable Objects **con almacenamiento SQLite**; `wrangler.toml` declara
`new_sqlite_classes = ["RoomDO", "RegistryDO"]`, que es lo que exige el plan gratuito). Límites y precios en [PERFORMANCE.md](PERFORMANCE.md).

### 2.1 Cuenta y login
```bash
cd server
npx wrangler login          # abre el navegador y autoriza wrangler
npx wrangler whoami
```

### 2.2 Crear la base de datos D1
```bash
npx wrangler d1 create zero-front-db
```
Copia el `database_id` que imprime en `server/wrangler.toml`, sustituyendo el marcador `00000000-0000-0000-0000-000000000000`
del bloque `[[d1_databases]]`. (El id no es secreto, pero sin él el despliegue y las migraciones remotas fallan.) Haz commit de ese cambio:
el workflow de GitHub lo necesita.

### 2.3 Aplicar migraciones
```bash
npx wrangler d1 migrations apply zero-front-db --local     # base local para `wrangler dev`
npx wrangler d1 migrations apply zero-front-db --remote    # producción
```
Migraciones en `server/migrations/`: `0001_init.sql` (`profiles`, `player_stats`, `weapon_stats`, `matches`, `match_players`,
`friends`) y `0002_social.sql` (`blocks`, `tournaments`, `event_progress`, `profile_grants` y la columna `profiles.prestige_xp`).
El comando aplica las pendientes en orden; una base creada solo con la primera necesita la segunda antes de desplegar.

### 2.4 Variables y secretos
Variables no secretas en `[vars]` de `server/wrangler.toml`:

| Variable | Valor por defecto | Significado |
|---|---|---|
| `ALLOWED_ORIGINS` | localhost 5173/4173 | Orígenes del cliente separados por comas, sin barra final. `*` solo si lo pones tú explícitamente |
| `REGION` | `global` | Etiqueta informativa (se devuelve en `/api/health`) |
| `MAX_ROOMS` | `500` | Máximo de salas simultáneas (HTTP 503 `server_full` al superarlo) |
| `TICK_HZ` | `30` | Frecuencia de snapshots (10–60) |
| `EVENT_XP_BONUS` | `25` | % de XP extra en el modo destacado de la semana (0–100) |

Secreto obligatorio en producción (sal para hashear IPs en los límites de frecuencia):
```bash
npx wrangler secret put IP_SALT      # pega un valor aleatorio largo
```
Opcional: `PUBLIC_WS_URL` si hay un proxy delante.

### 2.5 Durable Objects
No hay que crearlos a mano: la sección `[[migrations]] tag = "v1"` de `wrangler.toml` los registra al primer `deploy`. Hay una instancia de
`RoomDO` por sala (`idFromName(code)`) y un `RegistryDO` global.

### 2.6 Despliegue manual
```bash
npm run build                                   # (en server/) dry-run: comprueba el empaquetado
npx wrangler deploy --var ALLOWED_ORIGINS:https://<usuario>.github.io
```
Anota la URL `https://zero-front-server.<cuenta>.workers.dev` y úsala en `VITE_API_URL` (el WebSocket usa `wss://` sobre el mismo host).

### 2.7 `ALLOWED_ORIGINS`
Debe incluir el origen exacto del cliente publicado (y el dominio propio si lo hay), separados por comas:
`https://<usuario>.github.io,https://juego.example.com`. Para la versión de Windows añade `https://zerofront.example`. Si falta, el navegador recibe errores CORS y el WebSocket se cierra con el código 4430.

### 2.8 Despliegue automático con GitHub Actions
Workflow: `.github/workflows/server-cloudflare.yml` (push a `main` que toque `server/**`, `shared/**` o el propio workflow, o manual).
Ejecuta typecheck y tests y, **solo si la variable de repositorio `CLOUDFLARE_DEPLOY` vale `true`**, aplica migraciones remotas y
despliega con `cloudflare/wrangler-action`.

**Secrets** (Settings → Secrets and variables → Actions → Secrets):

| Secret | Contenido |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Token de API (Cloudflare → My Profile → API Tokens → Create Token). Permisos mínimos esperados: *Account → Workers Scripts → Edit* y *Account → D1 → Edit* (la plantilla "Edit Cloudflare Workers" cubre Workers; añade D1). Restringe el token a tu cuenta. **Permisos exactos no verificados en esta sesión**: ajusta si `wrangler` informa de un permiso que falta |
| `CLOUDFLARE_ACCOUNT_ID` | ID de cuenta (panel de Cloudflare → Workers & Pages, barra lateral derecha) |
| `IP_SALT` | Valor aleatorio largo para el hash de IPs (límites anti fuerza bruta); el workflow lo sube como secreto del Worker |

**Variables**:

| Variable | Contenido |
|---|---|
| `CLOUDFLARE_DEPLOY` | `true` para habilitar el job `deploy` |
| `ALLOWED_ORIGINS` | Orígenes permitidos (el workflow ejecuta `deploy --var ALLOWED_ORIGINS:<valor>`) |

`IP_SALT`: añádelo como **secret** de GitHub (`IP_SALT`, valor aleatorio largo); el workflow lo sube como secreto del Worker
en cada despliegue. Alternativa manual: `npx wrangler secret put IP_SALT` (los secretos persisten entre despliegues). Si `ALLOWED_ORIGINS` queda vacío en GitHub, el valor desplegado quedará vacío.

### 2.9 Configuración local (`.dev.vars`)
```bash
cd server
cp .dev.vars.example .dev.vars      # edita IP_SALT; NO se sube al repositorio (.gitignore)
npx wrangler d1 migrations apply zero-front-db --local
npm run dev                          # http://localhost:8787
```
Opcionales en `.dev.vars`: `ALLOWED_ORIGINS`, `PUBLIC_WS_URL`. Desarrollo sin Cloudflare: `npm run dev:server` (Node).
Sin binding `DB`, el juego funciona pero las rutas de perfiles responden 503.

### 2.10 Configuración de producción: resumen
`wrangler.toml` (vars) + `IP_SALT` (secreto) + `database_id` real + `ALLOWED_ORIGINS` coherente con el cliente + variables `VITE_*` del
cliente apuntando al Worker.

## 3. Alternativa: servidor Node en un VPS

Usa la misma `RoomCore` y la misma API que el Worker, con `ws`. Persistencia en memoria con volcado a JSON (`DATA_FILE`);
no usa D1.

```bash
git clone <repo> && cd <repo>
npm ci
# arranque (el repo usa tsx; no hay paso de compilación específico del servidor Node)
PORT=8787 HOST=0.0.0.0 TRUST_PROXY=1 \
ALLOWED_ORIGINS=https://<usuario>.github.io \
PUBLIC_WS_URL=wss://juego.example.com \
DATA_FILE=/var/lib/zero-front/db.json \
npm run start:server
```

El servidor Node lee `.env` de la raíz si existe; las variables ya definidas en el entorno tienen prioridad.

Variables: `PORT` (8787), `HOST` (0.0.0.0), `ALLOWED_ORIGINS`, `DATA_FILE` (vacío = solo memoria), `TICK_HZ` (30), `REGION`, `MAX_ROOMS` (500),
`TRUST_PROXY=1` (detrás de nginx/caddy, usa `X-Forwarded-For`), `PUBLIC_WS_URL`, `EVENT_XP_BONUS` (25), `WS_COMPRESSION=1` (≈ 3–4x menos bytes a cambio de CPU), `LOG_LEVEL`.
`ALLOWED_ORIGINS` por defecto solo admite localhost.

> `npm run start:server` ejecuta `tsx src/node/main.ts` (no hay compilación previa, así que las dependencias de desarrollo deben
> estar instaladas). Para un uso serio conviene un usuario sin privilegios y supervisión del proceso.

### systemd (ejemplo, no probado)
```ini
# /etc/systemd/system/zero-front.service
[Unit]
Description=ZERO FRONT server
After=network.target

[Service]
User=zerofront
WorkingDirectory=/opt/zero-front
Environment=PORT=8787 HOST=127.0.0.1 TRUST_PROXY=1 ALLOWED_ORIGINS=https://<usuario>.github.io
Environment=PUBLIC_WS_URL=wss://juego.example.com DATA_FILE=/var/lib/zero-front/db.json
ExecStart=/usr/bin/npm run start:server
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```
O con pm2: `pm2 start npm --name zero-front -- run start:server && pm2 save && pm2 startup`.

### Proxy inverso con TLS (WSS) — Caddy (ejemplo)
```
juego.example.com {
    reverse_proxy 127.0.0.1:8787
}
```
Caddy obtiene el certificado automáticamente y reenvía el upgrade de WebSocket. Con nginx, añade `proxy_http_version 1.1`,
`Upgrade`/`Connection "upgrade"` y un `proxy_read_timeout` alto. El navegador exige `wss://` desde una página HTTPS.
Después define `VITE_API_URL=https://juego.example.com` (y opcionalmente `VITE_WS_URL=wss://juego.example.com`) en GitHub y relanza el workflow del cliente.

## 4. Verificar un despliegue

```bash
curl https://<tu-servidor>/api/health        # {"ok":true,"region":...,"time":...,"version":...}
curl https://<tu-servidor>/api/stats
curl -X POST https://<tu-servidor>/api/rooms -H "Content-Type: application/json" -H "Origin: https://<usuario>.github.io" -d '{"name":"prueba"}'
# → 201 {"code":"ABC123","adminToken":"…","wsUrl":"…"}
curl https://<tu-servidor>/api/rooms/ABC123
```
Prueba de humo incluida: `npx tsx tests/load/smoke-worker.ts --url https://<tu-servidor>`. Carga: `npx tsx tests/load/load-test.ts --rooms 5 --players 6 --url https://<tu-servidor>`
(ojo: genera tráfico facturable en Cloudflare). Desde el cliente: abre la página publicada, crea una sala y une un segundo navegador con el enlace/código.
Registros: `npx wrangler tail` (la observabilidad está activada en `wrangler.toml`).

## 5. Rollback

- **Cliente**: Actions → ejecutar de nuevo el workflow sobre un commit anterior (o `git revert` + push); GitHub Pages sirve el último despliegue correcto.
- **Worker**: `npx wrangler deployments list` y `npx wrangler rollback [version-id]` (desde `server/`), o redespliega un commit anterior.
  Las migraciones de Durable Objects (`[[migrations]]`) **no se revierten**; no borres ni renombres clases ya desplegadas sin una migración nueva.
- **D1**: no hay migraciones "down". Antes de cambios de esquema, exporta: `npx wrangler d1 export zero-front-db --remote --output backup.sql`.
- **Compatibilidad cliente/servidor**: el protocolo lleva `PROTOCOL_VERSION`; una discrepancia cierra con el código 4426. Despliega servidor y cliente a la vez.
- **Node/VPS**: conserva la versión anterior del directorio y reinicia el servicio; `DATA_FILE` es un JSON que puedes copiar.
