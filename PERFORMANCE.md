# PERFORMANCE — ZERO FRONT

Todas las cifras de esta página son **medidas** salvo que se indique "estimación". Entorno de las mediciones: **máquina de desarrollo,
Windows de escritorio, fecha 2026-12-18**, Node 22. No son representativas de hardware de gama media/baja ni de redes reales.
Lo no medido figura como **pendiente de medición** (sección 4).

## 1. Resultados medidos

### 1.1 Núcleo de simulación (`shared/src/sim`)

| Operación | Coste medido |
|---|---|
| Un paso de movimiento de jugador | ≈ 2,4 µs |
| Un disparo trazado (hitscan) con 600 cajas de colisión | ≈ 3 µs |

### 1.2 `MatchSim` completo (12 bots, 6v6 duelo por equipos, 60 s simulados)

Milisegundos por tick de 30 Hz (presupuesto 33,3 ms):

| Mapa | Media | Pico |
|---|---|---|
| FOUNDRY | 0,186 ms | 1,7 ms |
| SKYLINE | 0,205 ms | 2,4 ms |
| BLACK CURRENT | 0,180 ms | 1,3 ms |

Construcción del grafo de navegación de bots: 75–145 ms, una sola vez por mapa (se cachea). Método: benchmark de `bots/bots.test.ts` y
`shared/src/game`; los mapas WHITEOUT, TERMINAL 09 y MIRAGE no figuran en las mediciones recibidas.

### 1.3 Red y servidor (prueba de carga `tests/load/load-test.ts`)

Servidor Node en un proceso aparte con la **simulación real** (`MatchSim`) y el mapa FOUNDRY; clientes sintéticos
que envían inputs a ~30 Hz. Medido el 2026-12-21, 12 s por escenario:

| Escenario | Tick del servidor (media / p95 / máx) | Bajada por cliente | Subida por cliente | Snapshot medio | Memoria servidor |
|---|---|---|---|---|---|
| 5 salas × 6 clientes + 6 bots por sala | 1,59 / 2,87 / 44,6 ms | 14,0 KiB/s | 5,3 KiB/s | 371 B | 119 MB |
| 10 salas × 12 clientes | 1,97 / 3,04 / 20,1 ms | 14,2 KiB/s | 5,7 KiB/s | 426 B | 111 MB |

En ambos: 30 snapshots/s por cliente, 0 snapshots descartados, 0 desincronizaciones del decodificador, 0 errores.
Presupuesto por tick a 30 Hz: 33,3 ms. 

**Origen de los picos.** `tests/load/tick-spikes.ts` ejecuta 6 partidas seguidas en un mismo proceso (FOUNDRY, 12 bots, 900 ticks
cada una, snapshot codificado para 12 receptores). Medido el 2026-12-21:

| Partida | Preparación | Tick medio / p95 / máx |
|---|---|---|
| 1.ª (proceso recién arrancado) | 89,7 ms | 2,08 / 3,59 / 22,5 ms |
| 2.ª a 6.ª | 1,3–2,2 ms | 1,25–1,47 / 1,69–2,10 / 2,6–4,9 ms |

Los dos ticks más lentos son el 0 y el 2 de la primera partida (el GC explica menos de 1 ms de cada uno); no se repiten en las
siguientes, lo que apunta a código aún sin optimizar por el motor de JavaScript. El pico de 44,6 ms de la tabla anterior se midió
con cinco partidas arrancando a la vez en un servidor recién iniciado, y es coherente con esto, aunque no se ha trazado ese caso.
La preparación de 89,7 ms (grafo de navegación, una vez por mapa y proceso) ocurre al iniciar la partida, fuera del tick, pero en
el servidor Node bloquea durante ese tiempo a las demás salas del proceso.

| Otras mediciones | Resultado |
|---|---|
| Snapshot, peor caso (12 jugadores + 4 entidades moviéndose; simulación de pruebas) | ≈ 730 B de media, 2364 B el snapshot completo |
| Bundle del Worker (`wrangler deploy --dry-run`) | 357 KiB |

Los snapshots son JSON sin comprimir; `WS_COMPRESSION=1` en el servidor Node reduce ≈ 3–4x los bytes a costa de CPU (no se mide aquí).

### 1.4 Renderizado (página de desarrollo `client/dev/render.html`, preset **high**)

Llamadas de dibujo (Babylon `drawCalls`, incluye pasadas de sombra y brillo) en la posición de aparición / vista general; CPU de 1,2 a 2,9 ms por frame:

| Mapa | Draw calls (aparición / vista general) |
|---|---|
| FOUNDRY | 55 / 54 |
| SKYLINE | 60 / 59 |
| WHITEOUT | 47 / 55 |
| TERMINAL 09 | 47 / 46 |
| MIRAGE | 45 / 45 |
| BLACK CURRENT | 51 / 51 |
| Campo de tiro | 27 / 31 |

Escalado por preset en FOUNDRY: **38** draw calls (verylow) → **66** (ultra). Modelos: arma desnuda 6, con accesorios 13; avatar 13;
viewmodel 10–13; escena de menú 40 (operador) / 26 (armero). Estas cifras son de la página de desarrollo, **no de una partida en vivo**.

### 1.5 FPS en partida (2026-12-21)

Partida real de entrenamiento en FOUNDRY, 1280×720, preset medio, Radeon RX 7800 XT, Chromium:

| Escenario | FPS | Tiempo por frame p50 / p95 / máx | Draw calls |
|---|---|---|---|
| Build de producción, sin bots, ratón y teclado reales (600 frames) | 144 | 6,9 / 7,6 / 9,9 ms | — |
| Con bots (medición de la integración) | 140 | — / 9,1 / — ms | mediana 169; hasta 360 en vivo |

144 FPS coincide con 6,9 ms por frame estables, compatible con el límite de refresco del monitor: el margen real de la GPU no se
ha medido. Es un equipo de gama alta; estas cifras **no** dicen nada de los objetivos en gama media o baja.

Coste de la iluminación actual frente a la versión anterior. Medido el 2026-12-22 con el equipo en reposo, sin límite de FPS,
FOUNDRY a 1280×720, página de medición (no una partida en vivo), pasadas alternas de ambas versiones (6 de 300 frames por caso):

| Preset | Antes (media) | Ahora (media / p95) | Diferencia |
|---|---|---|---|
| Medio | 4,61 ms | 4,58 / 5,27 ms | −1 % |
| Alto | 4,65 ms | 4,78 / 5,48 ms | +3 % |
| Ultra (SSAO; 2 pasadas) | — | 6,28 / 6,95 ms | — |

El +12 % en medio anotado antes se midió con otros procesos en marcha y no se reproduce en reposo.

**Acabado realista** ([docs/VISUALS.md](docs/VISUALS.md)). Medido el 2026-12-22, misma página y mismo equipo (RX 7800 XT), FOUNDRY a 1280×720 con
6 soldados y arma, una pasada de 300 frames por caso sin otras pruebas en marcha:

| Preset | Antes (media / p95) | Ahora (media / p95) | Draw calls |
|---|---|---|---|
| Medio | 4,54 / 5,30 ms | 5,46 / 6,40 ms | 231 → 253 |
| Alto | 4,84 / 5,70 ms | 6,05 / 6,90 ms | 231 → 253 |
| Ultra | 7,47 / 9,20 ms | 9,49 / 10,20 ms | 347 → 380 |

- **Descarga:** 9,4 MB más de texturas, que el Service Worker guarda en la primera visita, también con presets bajos.
- **Carga:** luz indirecta 0,2–0,7 s por mapa (con 32 rayos; ahora son 24); detalles 17–28 ms, hasta 148 ms la primera vez.
- **Soldados:** cada aspecto nuevo cuesta 60–110 ms y el primero hasta 0,6 s. Se preparan en la pantalla de carga (espera máxima
  1,5 s), y así verlos por primera vez cuesta 3–9 ms en lugar de 60–470 ms.
- No medido en gráficas integradas ni en equipos de gama media o baja.

### 1.5b Modelos de Blender (2026-12-24)

Mismo equipo y mismo código, bloqueando o no la descarga de `models/` (`zfCheck.perf` en `client/dev/check.html`, 1920×1080, 180 frames con la
GPU sincronizada, arma y 6 soldados a la vista). Media por frame y llamadas de dibujo:

| Mapa y preset | Geometría procedural | Modelos de Blender |
|---|---|---|
| foundry low | 4,41 ms · 142 | 4,37 ms · 124 |
| foundry medium | 6,11 ms · 253 | 6,40 ms · 220 |
| foundry high | 6,78 ms · 253 | 6,67 ms · 220 |
| mirage high | 5,72 ms · 243 | 5,75 ms · 209 |
| terminal09 high | 7,26 ms · 245 | 6,85 ms · 211 |

Descarga: 7,7 MB más (cinco GLB, 3,0 MB; el resto, texturas WebP). Arranque de una partida: unos 0,45 s más de trabajo repartido (medido antes de
los cambios de §1.5c). No medido en gráficas integradas ni con 16 jugadores.

### 1.5c Bloqueos al empezar una partida (2026-12-25)

Compilación de producción sin minificar, entrenamiento por defecto, 1280×720, mismo equipo (16 hilos). Tareas largas del navegador (> 50 ms) desde
el clic en «Comenzar entrenamiento». «En frío» es un perfil de navegador nuevo, sin shaders guardados; «en caliente», las partidas siguientes.

| | Antes | Ahora |
|---|---|---|
| Bloqueo más largo mientras carga | 1,67–1,76 s | 0,16–0,18 s |
| Bloqueo más largo ya jugando | 0,65–1,03 s | 0,08–0,13 s |
| Suma de bloqueos ya jugando | 0,94–1,56 s | 0,08–0,13 s |
| Del clic a jugar, foundry en caliente | 3,46 s | 4,1 s |
| Del clic a jugar, foundry en frío | 3,42–3,48 s | 5,2–5,3 s |
| Del clic a jugar, mirage en frío | 3,43–3,44 s | 4,9–5,1 s |
| Todos los shaders compilados, en frío (foundry y mirage) | 5,8–6,2 s | 5,6–6,0 s |

Dos o tres medidas por caso. Antes se quitaba «Cargando» con los shaders sin preparar: el trabajo ocurría igual, con el jugador ya en la partida.
En frío la espera añadida (1,5–1,8 s) supera en unos 0,5 s a los bloqueos quitados: es lo que tarda la gráfica en compilar, y pedirlo antes no lo
acorta (probado). Queda algún bloqueo suelto de unos 0,1 s al sintetizar un sonido por primera vez. Si la compilación pasa de 4 s, la partida
empieza igualmente y lo que falte aparece después.

### 1.5d Parones en partida y versión de Windows (2026-12-27)

Entrenamiento en FOUNDRY a 2560×1440, build de producción, Radeon RX 7800 XT, pantalla de 144 Hz. Causas y arreglos en
[docs/VISUALS.md](docs/VISUALS.md#parones-qué-se-prepara-durante-la-carga).

| | Preset | FPS medios | Parones > 50 ms | Pico |
|---|---|---|---|---|
| Chromium, antes | medium | ≈ 136 | hasta 8 | 234–256 ms |
| Chromium, después (3 partidas seguidas) | medium | 129–143 | 0 | 22–40 ms |
| Edge, primera partida con perfil nuevo | por defecto | 127 | 1 | 141 ms |
| Programa de Windows, primera partida | high | 104 | 3 | 149 ms |
| Programa de Windows, partidas siguientes | high | 104–119 | 0 | 21–39 ms |
| Sin aceleración gráfica (1920×1080) | por defecto | 12 | todos | 175 ms |

Tramos de 3 a 25 s. Los presets difieren: las filas no sirven para comparar el programa con el navegador.

### 1.6 Pruebas automáticas

Recuentos y último resultado en [PROGRESS.md](PROGRESS.md).

## 2. Optimizaciones implementadas

| Área | Técnica |
|---|---|
| Render | Fusión de cajas y props por material (una malla por firma de material); congelado de materiales y matrices tras 30 frames; proxy de sombras único; luces de mapa limitadas por preset; resolución dinámica y presets (`verylow`..`ultra`) |
| Render | Instancias finas (thin instances) para efectos (11 sistemas de billboards, 1 draw call solo mientras están activos) y para entidades; pooling de casquillos, marcas de bala, luces y ondas; sin asignaciones por frame |
| Render | LOD de armas y avatares (nivel 1 sin cristal/retícula, 4–6 draw calls por arma) |
| Carga | Mapa, soldados y objetos construidos por trozos (`core/slices.ts`); shaders de lo visible compilados antes de mostrar la partida y el resto en segundo plano (`engine/warmScene.ts`); materiales que solo se crean si se usan |
| Carga | Mapas con `import()` dinámico (`loadMap(id)`): solo se descarga el mapa usado; cache de materiales/texturas por ámbito y liberación al cambiar de mapa |
| Red | Snapshots delta con cuantización (1 cm, 1e-3 rad), solo campos cambiados; gestión de interés (un enemigo solo se envía si es visible, cercano, recién visto o revelado legítimamente); marcador ≤ 1 Hz y solo si cambia; contrapresión (se omiten snapshots si el búfer supera 256 KiB, sin desincronizar) |
| Servidor | El bucle de tick solo corre durante partidas; lobby inactivo compatible con hibernación de WebSocket (estado serializado en SQLite del DO); sala vacía expira a los 5 min; D1 solo se escribe en un único `batch` al final de la partida; los bots comparten el mapa y su grafo de navegación en caché |
| Simulación | Núcleo sin asignaciones en rutas calientes (parámetros `out`), broadphase en rejilla, nav con arrays tipados y heap binario, percepción de bots a 10 Hz escalonada |

## 3. Limitaciones conocidas

- Cargas de red medidas con clientes sintéticos en la misma máquina (latencia ≈ 0, sin pérdidas de red).
- Los draw calls (45–60 por mapa en `high`) se consideran altos en `docs`/PROGRESS; no se ha medido su efecto real en GPU integradas.
- Los snapshots son JSON; un formato binario reduciría bytes y CPU (no implementado).
- El servidor de Cloudflare coloca cada sala en un único hilo/región; no hay migración de sala entre regiones.
- `RegistryDO` es un singleton (límite de escalado a partir de miles de salas; sugerido en `docs/NETWORKING.md`: fragmentar por prefijo de código).

## 4. NO medido todavía (pendiente de medición)

| Qué | Estado |
|---|---|
| FPS en partida real en los otros 5 mapas, y con 12 jugadores humanos o bots a la vez | **Pendiente de medición** |
| FPS / frame time en hardware de gama media y baja, GPU integrada, portátiles y móviles | **Pendiente de medición** |
| Memoria del navegador y tiempos de carga reales (descarga de bundle y mapas) | **Pendiente de medición** |
| Latencia, jitter y pérdida con redes reales entre dos ubicaciones; calidad de la predicción/reconciliación | **Pendiente de medición** |
| Métricas de producción en Cloudflare (CPU/duración reales del DO, mensajes, errores) | **Pendiente de medición** (no hay despliegue) |
| Prueba de carga contra `wrangler dev`/Cloudflare (`--url`) | **Pendiente de medición** |
| MatchSim en WHITEOUT, TERMINAL 09 y MIRAGE; rendimiento del Web Worker offline | **Pendiente de medición** |

## 5. Estimación de costes en Cloudflare

> **Fuentes (consultadas el 2026-12-18):**
> - Durable Objects: https://developers.cloudflare.com/durable-objects/platform/pricing/
> - Workers: https://developers.cloudflare.com/workers/platform/pricing/
> - D1: https://developers.cloudflare.com/d1/platform/pricing/
>
> Los precios cambian: **verifícalos antes de decidir**. Lo siguiente es una **estimación derivada**, no una medición de facturación.

### 5.1 Tarifas utilizadas (según las páginas citadas)

| Concepto | Plan gratuito | Plan de pago (Workers Paid, mínimo 5 USD/mes) |
|---|---|---|
| DO: peticiones | 100 000 / día | 1 M incluidos/mes, luego 0,15 USD por millón |
| DO: duración | 13 000 GB-s / día | 400 000 GB-s incluidos/mes, luego 12,50 USD por millón de GB-s |
| DO: SQLite filas leídas | 5 M / día | 25 000 M incluidas/mes, luego 0,001 USD por millón |
| DO: SQLite filas escritas | 100 000 / día | 50 M incluidas/mes, luego 1,00 USD por millón |
| DO: almacenamiento SQLite | 5 GB | 5 GB-mes incluidos, luego 0,20 USD/GB-mes (según la página, la facturación de almacenamiento SQLite estaba prevista desde enero de 2026) |
| Workers: peticiones | 100 000 / día; 10 ms CPU por invocación | 10 M incluidas/mes (+0,30 USD/M); 30 M ms CPU incluidos (+0,02 USD/M ms) |
| D1 | 5 M filas leídas/día, 100 000 filas escritas/día, 5 GB | 25 000 M leídas y 50 M escritas/mes incluidas (+0,001 y +1,00 USD/M); 5 GB incluidos (+0,75 USD/GB-mes) |

Reglas de facturación relevantes (misma página de DO): los mensajes WebSocket **entrantes** se facturan a razón de **20:1** como
peticiones (100 mensajes = 5 peticiones); abrir un WebSocket cuenta como una petición; los mensajes salientes y los pings de protocolo
no se cobran; la duración se factura a 128 MB asignados; un objeto inactivo apto para hibernar no factura duración (WebSocket
Hibernation API); `accept()` sin hibernación factura duración durante toda la conexión. El plan gratuito solo ofrece DO con SQLite.
Los límites gratuitos se reinician a las 00:00 UTC y las operaciones pueden fallar al superarlos.

### 5.2 Modelo (supuestos)

- Entrada por cliente: 1 mensaje `in` cada 1/30 s (2 comandos por mensaje) + ≈ 1 `ping` por segundo ≈ **31 mensajes/s** (de `docs/NETWORKING.md`).
- Peticiones facturadas por jugador-hora: 31 / 20 x 3600 ≈ **5 580** (+1 por conexión). Los 30 snapshots/s de bajada **no** se facturan.
- Duración: solo con partida en curso (el bucle de tick mantiene el objeto activo): 0,125 GB x 3600 s = **450 GB-s por sala-hora**.
  El lobby hibernado no factura duración; los mensajes de lobby se ignoran (pocos).
- No incluye: peticiones del Worker de la API (crear sala, `GET /api/rooms/:code`, perfiles), escrituras D1 (≈ una decena de filas por
  jugador al final de partida más índices; **no medido**), RegistryDO (escritura agrupada cada 3 s), ni el cambio de plan.
  Estas partidas son marginales frente a lo anterior (estimación cualitativa).

Fórmulas: `peticiones/h = jugadores x 5 580` · `GB-s/h = salas x 450` ·
`coste marginal USD/h = peticiones/h / 1e6 x 0,15 + GB-s/h / 1e6 x 12,5` (por encima de lo incluido).

### 5.3 Resultados por escenario (por hora de partidas continuas en todas las salas)

| Escenario | Peticiones/h | GB-s/h | Horas/día que caben en el plan gratuito (límite) | Coste marginal (USD/h) | USD por 100 h/mes* |
|---|---|---|---|---|---|
| 2 jugadores, 1 sala | 11 160 | 450 | 9,0 h (peticiones) | 0,007 | 0,02 |
| 6 jugadores, 1 sala | 33 480 | 450 | 3,0 h (peticiones) | 0,011 | 0,35 |
| 12 jugadores, 1 sala | 66 960 | 450 | 1,5 h (peticiones) | 0,016 | 0,85 |
| 5 salas x 6 jugadores | 167 400 | 2 250 | 0,6 h (peticiones) | 0,053 | 2,36 |
| 10 salas x 6 jugadores | 334 800 | 4 500 | 0,3 h (peticiones) | 0,107 | 5,50 |
| 50 salas x 6 jugadores | 1 674 000 | 22 500 | 0,06 h (peticiones) | 0,532 | 48,09 |
| 10 salas x 12 jugadores | 669 600 | 4 500 | 0,15 h (peticiones) | 0,157 | 10,52 |
| 50 salas x 12 jugadores | 3 348 000 | 22 500 | 0,03 h (peticiones) | 0,783 | 73,19 |

\* Uso de DO por encima de lo incluido, **sin** el mínimo de 5 USD/mes del plan de pago, sin D1 ni Workers. Los 24/7 a ocupación completa
(730 h) darían, p. ej., ≈ 4 USD (6 jugadores), ≈ 383 USD (50 salas x 6) y ≈ 567 USD (50 salas x 12) más 5 USD base; es un tope teórico, no un caso esperado.

Lectura: en el plan gratuito el límite que se alcanza antes son las **peticiones** (por los mensajes de entrada a 30 por segundo),
no la duración; una sala de 6 jugadores consume el límite diario en ≈ 3 horas de juego, y una de 2 jugadores en ≈ 9 horas
(≈ 18 jugadores-hora/día en total). Para uso real con más de unos pocos jugadores-hora al día hace falta el plan de pago.
Coste marginal ≈ 0,0018 USD por jugador-hora con salas de 6 y ≈ 0,0013 con salas de 12.

Ancho de banda medido en la prueba de carga con la simulación real: ≈ 14 KiB/s de bajada y ≈ 5,5 KiB/s de subida por
cliente (no facturado en las páginas de precios consultadas). Ejemplo: 50 salas × 6 clientes ≈ 4,1 MiB/s de salida agregada.

## 6. Cuándo migrar la simulación a un VPS

El servidor Node (`npm run dev:server`) ya existe y comparte la misma `RoomCore`. Un solo proceso Node sirvió en la prueba de carga
10 salas × 12 clientes (120 jugadores) con la simulación real y tick medio de 1,97 ms (p95 3,0 ms) de 33 ms disponibles en el
equipo de desarrollo; un VPS pequeño con una CPU más lenta tendrá menos margen (**no medido**).

Punto de equilibrio (fórmula): con un coste mensual de VPS `V` (USD, **precio a consultar; no verificado**) frente a Cloudflare
`5 + 0,0018 x H` (H = jugadores-hora/mes con salas de 6, descontando lo incluido), el VPS sale más barato cuando
`H > (V - 5) / 0,0018`. Ejemplos ilustrativos con precios hipotéticos: V = 6 → ≈ 560 h/mes; V = 10 → ≈ 2 800 h/mes (≈ 4 jugadores
24/7). Por debajo de ≈ 540 jugadores-hora/mes (≈ 18 al día) el plan gratuito de Cloudflare cuesta 0.

Recomendaciones:
1. Mantener Cloudflare (gratuito/5 USD) mientras haya pocos cientos de jugadores-hora/mes y se valore no operar un servidor.
2. Migrar a VPS si la factura de DO supera el coste de un VPS, si se necesita menos latencia en una región concreta, o si se quiere
   comprimir snapshots (`WS_COMPRESSION=1`), a costa de operar TLS, reinicios, copias de `DATA_FILE` y escalado propio.
3. Un VPS no tiene persistencia D1: el servidor Node usa JSON/memoria (perfiles y clasificaciones menos robustos).
4. Antes de decidir, medir con la simulación real (`test:load` con `MatchSim`) y en producción (sección 4).
