# CHANGELOG

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). Fechas en AAAA-MM-DD.

## [0.1.0] — Sin publicar (en desarrollo, 2026-12-22)

### Añadido
- **Torres de SKYLINE**: eran planchas blancas; ahora son edificios de noche con ventanas sueltas encendidas, en todas las calidades. Foto del menú nueva.
- **Cada acción lleva su tiempo**: cambiar de arma guarda una y saca la otra (en Juego de armas, además, se monta); granadas, habilidades, detonador y
  rachas ocupan las manos y su efecto llega cuando la mano lo hace ([docs/GAMEPLAY_SIM.md](docs/GAMEPLAY_SIM.md)). Cambia el protocolo: versión 2.
- **Gestos de racha y habilidad** ([docs/BLENDER.md](docs/BLENDER.md)): tableta, radio, baliza, torreta plegada, detonador, inyector, placa, pulsador y
  maletín en la mano; gestos propios al trepar y al trabajar en la bomba. Los demás jugadores también los ven.
- **La mano, en el cargador**: iba a un punto fijo, a 7–15 cm del cargador en las armas largas. Ahora se mide el cargador montado.
- **Versión instalable para Windows** ([desktop/README.md](desktop/README.md)): ventana propia sin navegador, siempre con la tarjeta gráfica
  dedicada, y sin que Ctrl+W o F5 cierren o recarguen la partida. `npm run build:windows`.
- **Radares por pulsos**: cada pulso recorre el mapa entero y marca dónde está cada enemigo. Quien queda fuera del minimapa sale en el borde, con una
  flecha hacia él. Las posiciones de los pulsos anteriores quedan como un rastro que se apaga.
- **Aviso si el navegador no usa la tarjeta gráfica**, y su nombre en Ajustes → Gráficos.
- **Menús visuales**: mapas, modos, armas, equipo, rachas y operadores con imagen o esquema, gráficos en estadísticas y arsenal, y el texto secundario
  plegado. Imágenes nuevas de las rachas, también en la partida.
- **Cuenta local** (`#/dev/account`, solo en local): cambia nivel, armas, rachas, desafíos y estadísticas del perfil.
- **Accesorios, equipo, apoyos y muñecos modelados en Blender** ([docs/BLENDER.md](docs/BLENDER.md)): miras, cañones, cargadores, empuñaduras, culatas y
  láseres; granadas, dispositivos y barrera; torreta, drones, cañonero, suministros y bomba; muñecos del campo de tiro. Cada uno se mueve según su función.
- **Miras de francotirador** rehechas: la lente deja ver a través del tubo, la vista completa funde desde el arma sin salto y la sombra acompaña al giro y
  al retroceso. Retícula nueva, igual en el arma y a pantalla completa.
- **Granadas**: la mano enseña la que se lanza, y sale de ella al abrirse; antes ya volaba con la mano cerrada.
- **Torreta, dron y cañonero propios**: su dueño ya ve y oye sus disparos. Los de los demás hacían disparar también al soldado que los llamó.
- **Bomba plantada**: su pantalla enseña la cuenta atrás de la ronda.
- **Las 18 armas modeladas en Blender** ([docs/BLENDER.md](docs/BLENDER.md)): las 17 que faltaban, cada una con su silueta, acabados, grabados y piezas
  móviles. Se descargan solo las de la partida. Cierre, palanca, corredera y gatillo se mueven según el arma; las recargas con clip valen para todas las
  armas largas de cargador; las pistolas vacías quedan abiertas; las armas pesadas tardan más en seguir la mirada. El soldado tiene mangas y hombros menos
  abultados, y al correr recoge el arma contra el pecho.
- **Errores de WebGL en la consola al empezar una partida**: un shader descartado mientras se compilaba se borraba a medias. Ahora se borra al terminar.
- **Modelos y animaciones de Blender** ([docs/BLENDER.md](docs/BLENDER.md)): soldado con esqueleto, IK y ciclos de movimiento; fusil AX-14 por
  piezas; brazos en primera persona; respiración, disparo y recargas (el cargador cae por su peso, el cierre queda atrás y se suelta de un
  manotazo) con el sonido en el instante de cada gesto; muros, barreras, cajas, sacos y escombros. Las colisiones no cambian.
- **Animación con peso** ([docs/BLENDER.md](docs/BLENDER.md)): rehechas las de primera persona (reposo, andar, esprint, apuntar, disparo y las dos
  recargas) y dos inspecciones nuevas, recámara y cargador; inercia, rebote y golpes, sin claves lineales. El arma, la cámara y el sonido
  comparten el mismo paso. Inspeccionar dura 4,4 s (antes 2,6). En tercera persona, el soldado anda, corre, esprinta y se agacha sin que
  resbalen las botas, y la mano izquierda ya no flota lejos del arma.
- **Acabado realista** ([docs/VISUALS.md](docs/VISUALS.md)): 16 texturas escaneadas CC0, luz indirecta calculada al cargar, exposición
  automática, gradación de «cámara de combate» (ajuste nuevo), desenfoque leve al apuntar, sombras de contacto en ultra; suciedad, desgaste,
  calcomanías, escombros, vegetación con viento, humo y polvo; armas, soldados y brazos rehechos.
- **Sonido realista** ([client/src/audio](client/src/audio/README.md)): disparos por capas con variación en cada tiro, cola distinta en interior y
  exterior, y fundido con el disparo lejano; vainas según el suelo, roce del equipo según el ritmo, tela al apuntar, recarga y rebotes rehechos;
  grava como superficie; oclusión gradual, reverberación según el lugar, ambiente que cambia bajo techo. La síntesis va en otro hilo.
- **Grabaciones reales** ([docs/AUDIO_CC0.md](docs/AUDIO_CC0.md)): los disparos usan tomas CC0 de armas de verdad sobre el golpe grave y la cola de la síntesis;
  también los rebotes de granada, el impacto en metal y el golpe cuerpo a cuerpo. Si no cargan, suena la síntesis.
- **Tirones al empezar una partida**: el mapa se construye por trozos, no se generan texturas que ya no se usan, y los soldados y los shaders de lo que
  se ve se preparan antes de quitar «Cargando» ([PERFORMANCE.md](PERFORMANCE.md) §1.5c).
- **`npm test`**: la prueba de red en tiempo real se ejecuta sola, al final; competía por la CPU con las demás y fallaba en GitHub Actions.
- **Minimapa**: giraba al revés; mirando al este o al oeste, avanzar movía al jugador hacia atrás. Las letras de los objetivos salen siempre derechas.
- **Equipos sin GPU**: en el primer arranque la calidad se elige según el equipo (`verylow` si WebGL lo dibuja la CPU, `low` con 4 núcleos
  o menos); sin GPU el menú usa un fondo estático y sin desenfoques. Los ajustes ya guardados no cambian.
- **Pantalla de un color liso al entrar en partida**: los shaders de Babylon se descargaban sueltos con la partida en marcha y, si fallaban, no se
  dibujaba nada. Ahora van en un fichero que se carga con el motor (`client/vite/babylonShaders.ts`). Si alguno no compila, aparece un aviso.
- **Pausa**: soltar el puntero justo después de capturarlo (Esc al reanudar, con pocos fps) ahora siempre abre el menú de pausa.
- **Monorepo** (npm workspaces): `shared`, `client`, `server`; contratos compartidos de contenido, mapas, juego y protocolo.
- **`shared/src/content`**: 18 armas (7 clases), 23 accesorios, 12 ventajas, 8 habilidades, 10 rachas, 11 equipamientos, 10 modos,
  hardcore, 10 mutadores, puntuación y 15 medallas, progresión (55 niveles, prestigio, 25 niveles de arma), 56 desafíos permanentes
  más diarios/semanales, clases con presupuesto, bots, cosméticos (49 tests).
- **`shared/src/sim`**: colisiones AABB con broadphase, movimiento FPS (sprint, deslizamiento, trepar, posturas), balística hitscan,
  hitboxes, proyectiles y compensación de latencia (68 tests).
- **`shared/src/maps`**: 6 mapas multijugador (FOUNDRY, SKYLINE, WHITEOUT, TERMINAL 09, MIRAGE, BLACK CURRENT) y campo de tiro,
  con validación y análisis de alcanzabilidad (36 tests).
- **`shared/src/game`**: `MatchSim` con los 10 modos, daño, equipamiento, habilidades, rachas, medallas, selección de aparición,
  gestión de interés, killcam y bots con navegación A* (97 tests).
- **`shared/src/room` y `shared/src/protocol`**: `RoomCore` (lobby, equipos, votación, revancha, reconexión, unión tardía), mensajes,
  validación, saneado de texto, snapshots delta cuantizados y sincronización de reloj.
- **`server/`**: Worker de Cloudflare, `RoomDO` (hibernación), `RegistryDO`, persistencia D1 (`migrations/0001_init.sql`), API HTTP,
  servidor Node alternativo con `ws`; `MatchSim` real conectada mediante `simFactory.ts` (69 tests + 1 de integración con partida real).
- **`client/src/audio`**: síntesis procedural y audio espacial (38 tests).
- **`client/src/render`**: renderizado de mapas, props, efectos con pooling, entidades, 18 armas con accesorios, viewmodel, avatares y
  escena de menú.
- **`client/src/ui`, `core`, `settings`, `persistence`, `localization`, `progression`**: menús, lobby, armero, clases, HUD, ajustes,
  perfil local (IndexedDB), localización es/en (41 tests).
- **CI/CD**: workflows de GitHub Actions para GitHub Pages (cliente) y Cloudflare Workers (servidor, opcional con `CLOUDFLARE_DEPLOY`).
- **Pruebas** de integración (servidor real) y de carga (`tests/load`).
- **Documentación**: README, GAME_DESIGN, DEPLOYMENT, PERFORMANCE, ARCHITECTURE, LICENSES, docs de red, mapas y simulación.

- **Cliente jugable**: red (WebSocket y Web Worker), predicción y reconciliación, interpolación, entrenamiento sin conexión y
  partidas en sala.
- **Campo de tiro** con dianas, estadísticas, 5 pruebas de habilidad y comparación de dos configuraciones.
- **Killcam 3D, mejor jugada y espectador** (primera persona, tercera y cámara libre).
- **Service Worker** (`client/sw`): arranque y entrenamiento sin servidor.
- **Controles del anfitrión en partida y votaciones** propuestas por los jugadores (mapa, modo, reinicio, revancha, equilibrio).
- **Social**: amigos y presencia, jugadores recientes, silenciar y bloquear.
- **Torneos privados 1 contra 1** (con cuenta, una partida por cruce).
- **Eventos según la fecha**: semana con modo destacado, desafío y recompensa; lista del día. `EVENT_XP_BONUS`.
- **Dificultad de los bots** modificable en plena partida.
- **Chat de voz WebRTC** opcional, apagado por defecto y sin STUN/TURN de serie.
- Migración D1 `0002_social.sql` (prestigio, bloqueos, torneos, eventos, recompensas).
- Contenido en inglés, equipamiento igualado, armas permitidas, subtítulos, colores del HUD, resolución, desenfoque de
  movimiento, ping en el HUD, teclas 1-7 en mensajes rápidos.
- Pruebas E2E con Playwright, workflow `e2e.yml` y script `npm run start:server`.

### Cambiado
- Retirada la opción WebGPU.

### Corregido
- **Parones en plena partida** ([docs/VISUALS.md](docs/VISUALS.md#parones-qué-se-prepara-durante-la-carga)): al caer el primer soldado, al empezar y
  acabar la repetición y con el primer impacto, el juego compilaba shaders o descomprimía texturas. Ahora se prepara todo durante la carga.
- **El soldado se atravesaba**: piernas cruzadas al andar de lado, manos y arma dentro de los muslos al esprintar o mirar abajo, culata en el chaleco,
  y pantalón por encima de las correas. Las armas largas giran un poco el pecho. Quedan roces de unos centímetros en algunas posturas.
- Huecos de la auditoría contra la especificación (entre ellos: "todo desbloqueado" en sala, "Descargar progreso", nivel al
  crear cuenta, efecto de Discreto sobre jugadores humanos, asistencia por reconocimiento, captura decisiva). Estado detallado en
  [docs/SPEC_AUDIT.md](docs/SPEC_AUDIT.md).

- Errores de WebGL en calidad Ultra: la oclusión ambiental (SSAO) usa ahora un búfer de geometría propio.
- Tras un parón, el temporizador del servidor y el del modo sin conexión repetían ticks de la partida.
- El servidor Node lee `.env`; `client-pages.yml` pasa `VITE_ICE_SERVERS`; la URL local de desarrollo ya no llega al build.
- Una tecla o un disparo justo después de capturar el ratón se perdían, y Tab podía sacar el foco del juego.

### Limitaciones conocidas
- El retroceso lo aplica el cliente y el servidor no lo valida.
- Sin despliegue real, sin prueba entre dos redes, Firefox sin probar, gama media y baja sin medir.
- Sin fichero `LICENSE` del código.
