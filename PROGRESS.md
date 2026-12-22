# PROGRESS — ZERO FRONT

Documento de traspaso entre sesiones. Actualizar al terminar cada bloque de trabajo.

## Estado (2026-12-22)

El juego está implementado y probado **en local**. No está desplegado ni se ha probado entre dos redes distintas.

| Módulo | Estado | Notas |
|---|---|---|
| `shared` (contenido, simulación, mapas, partida, sala, protocolo) | ✅ | Una sola simulación para servidor, modo sin conexión y predicción |
| `server` (Worker + Durable Objects + D1, y servidor Node) | ✅ local | El Worker se ha probado solo con `wrangler dev` |
| Cliente: red, predicción, partida, HUD, menús, armero, clases, ajustes, audio | ✅ | |
| Campo de tiro, killcam, mejor jugada, espectador | ✅ | Límites: sin mejor jugada si el anfitrión corta la partida; la killcam de granada no muestra la explosión |
| Controles del anfitrión, votaciones, amigos, torneos 1 contra 1, eventos | ✅ | Sin probar en navegador: reinicio, expulsión y traspaso de anfitrión, varios tipos de votación, torneos de más de dos jugadores, partida puntuable completa con cuenta |
| Voz WebRTC | 🟡 | Probada en un mismo equipo. Sin STUN/TURN fallará a menudo entre redes domésticas (`VITE_ICE_SERVERS`) |
| Service Worker | ✅ | Arranque y entrenamiento sin servidor, actualización de versión |
| Miras, iluminación y rendimiento | ✅ con pendientes | Antebrazos de pistola y culatas anchas al apuntar; contraste muy bajo en los peores puntos de MIRAGE, BLACK CURRENT y campo de tiro |
| Workflows de GitHub Actions | ⬜ | Nunca ejecutados |

## Pruebas realizadas (2026-12-22)

| Prueba | Resultado |
|---|---|
| `npm ci` y `npm run build` en una copia limpia | ✅, 0 vulnerabilidades en `npm audit` |
| `npm run typecheck` | ✅ |
| `npm test` (unitarias e integración) | ✅ 620/620 |
| E2E Edge | ✅ 48/48 |
| E2E Chromium | ✅ 48/48, dos pasadas seguidas |
| E2E Firefox, CI | No ejecutados |

Rendimiento, red y carga: [PERFORMANCE.md](PERFORMANCE.md) y [docs/NETWORKING.md](docs/NETWORKING.md).

## Criterios de aceptación (sección 35 de la especificación)

| Criterio | Estado |
|---|---|
| `npm ci`, `npm run dev`, `npm run build`, instrucciones del servidor local | ✅ |
| El frontend funciona en GitHub Pages | ⬜ sin desplegar; rutas relativas preparadas |
| Salas reales, enlace de invitación, dos navegadores, verse y enfrentarse | ✅ dos contextos de navegador contra un servidor real, en el mismo equipo |
| El servidor valida impactos; la partida termina, vuelve a la sala y se encadena otra | ✅ |
| Clases, rachas y habilidades, modos, bots | ✅ los 10 modos y 6 mapas arrancan en E2E; sus reglas se prueban con tests de simulación |
| Ajustes persistentes, sin errores críticos en consola | ✅ |
| Pendientes documentados | ✅ aquí, en [ROADMAP.md](ROADMAP.md) y en [docs/SPEC_AUDIT.md](docs/SPEC_AUDIT.md) |

## Problemas conocidos
- El retroceso y el desvío por impacto los aplica el cliente: el servidor no distingue si se han eliminado.
- El mapa táctico de las rachas no tiene prueba E2E (hay que ganarse una racha para abrirlo).
- Un fallo aislado en Edge al disparar sin conexión (primera pasada) no se ha explicado; no se ha repetido desde entonces.
- Los letreros dentro de los mapas están solo en español.
- Las pruebas de red miden tiempos: con el equipo muy cargado podrían fallar.

## Siguiente tarea
1. Decisión del propietario: fichero `LICENSE`, cuenta de Cloudflare (`database_id` y secretos) y publicación en GitHub.
2. Desplegar, ejecutar los workflows y probar entre dos redes distintas (también la voz).
3. Firefox: `npx playwright install firefox` y `npm run test:e2e:firefox`.
4. Medir en equipos de gama media y baja.

## Comandos
```bash
npm install            # instalar
npm run dev            # cliente (Vite, :5173)
npm run dev:server     # servidor Node local (:8787)
npm run dev:worker     # Worker con wrangler (:8787)
npm test               # unitarias e integración
npm run test:e2e       # navegador (ver README)
npm run typecheck
npm run build
```
