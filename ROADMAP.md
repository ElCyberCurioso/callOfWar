# ZERO FRONT — ROADMAP

Plan de trabajo vivo. Estado: ✅ hecho · 🟡 parcial / en curso · ⬜ pendiente. Última revisión: 2026-12-22 (contrastada con el código).
✅ significa implementado en el código; lo no verificado en navegador o en producción se indica aparte.
El detalle de la última sesión está en [PROGRESS.md](PROGRESS.md).

## Análisis inicial (2026-12-18)

- Repositorio vacío. Entorno: Node 22, npm 10, Windows.
- Decisión clave de arquitectura: **una única simulación autoritativa en `shared/`** que usan
  el servidor (Cloudflare Durable Object o Node) y el cliente (entrenamiento sin conexión en un
  Web Worker). Así el modo offline, los bots y el multijugador comparten reglas y protocolo.

## Arquitectura (resumen)

```
shared/src
  types/       contratos (contenido, mapas, matemáticas)
  constants/   constantes globales (ticks, límites, botones)
  content/     datos de balance: armas, accesorios, ventajas, habilidades, rachas, modos…
  maps/        6 mapas declarativos + constructor + navegación de bots
  sim/         colisiones AABB, movimiento FPS, balística hitscan, proyectiles, hitboxes, lag-comp
  game/        MatchSim: reglas de modos, daño, rachas, habilidades, equipamiento, bots, killcam
  room/        RoomCore: sala de espera + partida + protocolo, torneos y eventos, independiente del transporte
  protocol/    mensajes cliente↔servidor y validación
server/src     Worker HTTP + Durable Objects (Room, Registry) + D1 + servidor Node alternativo
client/src     Babylon.js (render procedural), audio Web Audio, UI DOM, red, predicción
```

## Fases

| Fase | Contenido | Estado |
|---|---|---|
| 0 | Monorepo, contratos compartidos, ROADMAP | ✅ |
| 1 | Núcleo jugable: motor, movimiento, armas, daño, HUD, campo de tiro | ✅ |
| 2 | Multijugador: servidor autoritativo, salas, lobby, sincronización, marcador, revancha, reconexión | ✅ en local · ⬜ Cloudflare y dos redes sin probar |
| 3 | Combate: animaciones, efectos, audio espacial, retroceso, granadas, ventajas, habilidades, rachas, medallas | ✅ con pendientes (retroceso no validado en servidor; pulido visual) |
| 4 | Personalización: armero 3D, accesorios, clases, operadores, camuflajes, menús | ✅ |
| 5 | Contenido: 6 mapas, 18 armas, 10 modos, bots, reglas, mutadores, inglés | ✅ · sin pruebas de juego con jugadores |
| 6 | Progresión: perfiles, XP, desbloqueos, estadísticas, desafíos, clasificaciones, D1 | ✅ en local · ⬜ D1 real sin probar |
| 7 | Killcam, mejor jugada, espectador, social, torneos 1v1, eventos, voz opcional, offline | 🟡 implementado; killcam, espectador y offline vistos en Chromium; social, torneos, voz y eventos pendientes de cerrar su verificación (ver [PROGRESS.md](PROGRESS.md)) |
| 8 | Optimización y publicación: rendimiento, E2E, CI/CD, GitHub Pages, Cloudflare, docs | 🟡 E2E completo en Chromium y Edge; workflows sin ejecutar nunca, sin despliegue real |

## Estrategia de ejecución

Trabajo por oleadas con subagentes en directorios disjuntos (sin conflictos de ficheros):

1. **Oleada 1**: `shared/sim` · `shared/content` · `shared/maps` · `client` motor/render/audio.
2. **Oleada 2**: `shared/game` (MatchSim + bots) · `shared/room` + `server` · `client` UI/menús.
3. **Oleada 3**: integración del cliente (red, predicción, interpolación, HUD en vivo, killcam).
4. **Oleada 4**: pruebas E2E (Playwright), pruebas de red/carga, CI/CD, documentación, rendimiento.

## Objetivos pendientes / riesgos conocidos

- Desplegar en GitHub Pages y Cloudflare (nunca hecho) y probar entre dos redes distintas.
- E2E en Firefox y en CI (nunca ejecutados).
- Medir rendimiento en gama media y baja y FPS con la carga de una partida completa ([PERFORMANCE.md](PERFORMANCE.md)).
- Validar en el servidor el retroceso y el desvío por impacto (cambia protocolo y predicción).
- Voz: decidir si se usa un servidor STUN/TURN (`VITE_ICE_SERVERS`).
- Compresión de texturas y LOD de mapa (ver [docs/SPEC_AUDIT.md](docs/SPEC_AUDIT.md)).
- Falta un fichero `LICENSE` para el código del proyecto (decisión del propietario).
