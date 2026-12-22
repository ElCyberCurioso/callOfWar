# GAME DESIGN — ZERO FRONT

Documento de diseño de jugabilidad. **Fuente de verdad: el código.** Todas las cifras de armas, accesorios, ventajas,
habilidades, rachas, equipamiento, modos, puntuación y progresión están extraídas de `shared/src/content/*.ts` y de las
reglas de `shared/src/game` / `shared/src/sim` (revisadas el 2026-12-18). Si el código cambia, este documento debe regenerarse.
Cualquier valor de balance se cambia en esos ficheros, nunca en el motor (ver [§ 14](#14-cómo-ajustar-el-balance)).

> Estado (2026-12-22): el juego es jugable en el navegador, pero no se ha probado con grupos de jugadores; las notas de balance
> son de diseño y de simulación. Las tablas numéricas se extrajeron el 2026-12-18 y no se han vuelto a cotejar fila a fila.

## 1. Mecánicas básicas

### Movimiento (`shared/src/sim/movement.ts`, valores por defecto de `defaultMoveParams`)

| Mecánica | Valor |
|---|---|
| Velocidad base | 5,2 m/s |
| Sprint | x1,45 (≈ 7,54 m/s); 5 s de resistencia, se regenera a 0,4/s tras 0,6 s; se necesita ≥ 0,15 para empezar |
| Agachado / tumbado | x0,55 / x0,22 de velocidad |
| Aceleración / frenada | velocidad máxima en 0,12 s / parada en 0,1 s |
| Salto | vértice 1,0 m; enfriamiento 0,3 s; gravedad 20 m/s²; control aéreo limitado (sin ganancia de strafe) |
| Deslizamiento | tras sprint: x1,35 decayendo a velocidad agachado en 0,7 s; enfriamiento 1 s |
| Trepar (mantle) | obstáculos de hasta 1,25 m (`MANTLE_MAX`), 0,45 s dentro de 0,7 m |
| Escalones | se superan automáticamente hasta 0,45 m |
| Posturas | de pie, agachado, tumbado; cambio de altura a 3 m/s |
| Pasos | zancada de 2,2 m (alimenta el audio) |
| Daño por caída | a partir de 13 m/s de velocidad de impacto; caer fuera de los límites = muerte |

La velocidad final se multiplica por el arma (`moveSpeedMult`), el apuntado (`adsMoveMult`), ventajas (Ligero +6 %),
reglas (`speedMult`) y efectos (impulso cinético x1,3, aturdimiento x0,5).

### Salud, regeneración y reaparición (`DEFAULT_RULES`)

| Regla | Valor por defecto |
|---|---|
| Salud máxima | 100 |
| Regeneración | tras 5 s sin recibir daño, 30 PV/s |
| Retraso de reaparición | 3 s (0 en rondas) |
| Protección al aparecer | 2 s; se cancela al disparar, lanzar letal o cuerpo a cuerpo; el daño del mundo la ignora |
| Fuego amigo | desactivado (activo en hardcore); un fratricidio resta la puntuación de una baja |
| Cuerpo a cuerpo | 100 de daño, 1,8 m, cono frontal de 40°, requiere línea de visión |
| Asistencia | ≥ 20 de daño a la víctima en los últimos 5 s |
| Armadura | absorbe antes que la salud; un disparo a la cabeza ignora el 50 % |
| Selección de aparición | puntúa cada punto por visibilidad enemiga, distancia al enemigo más cercano, aliados, muertes recientes, zonas calientes y reuso (detalle en `docs/GAMEPLAY_SIM.md`) |

### Filosofía de TTK (tiempo hasta matar)

Fuente: `shared/src/content/README.md` y `weapons.ts`.

- Salud 100 y regeneración tras 5 s: los duelos se resuelven en una o dos "ráfagas" y quien pierde puede replegarse.
- Fusiles de asalto, subfusiles y ametralladoras: 3–4 balas al torso de cerca (5–6 a larga distancia según arma).
- Tácticos: 2 ráfagas (Vectoris) o 3 disparos semiautomáticos. Pistolas: 3–5; el revólver Hades 44 mata con 1 disparo a la cabeza.
- Francotiradores de cerrojo: 1 disparo a torso o cabeza a cualquier distancia, 2 a extremidades. El semiautomático: 2 al torso, 1 a la cabeza.
- Escopetas: 8 perdigones; muerte de un disparo hasta 6 m (corredera), inútiles más allá de ~18 m.
- Multiplicadores de zona: cabeza 1,3–1,6 (francotiradores 2,2–2,5; magnum 2,7), torso y estómago 1,0, extremidades 0,9.
- Las armas pesadas (ametralladoras, francotiradores) se mueven a 0,88–0,92; subfusiles y pistolas a 1,0–1,05. ADS entre 130 y 450 ms.
- Los bots, incluso en dificultad Experto, reaccionan en >= 230 ms con 1,3° de error de puntería residual (nunca perfectos).

## 2. Armas (18)

Todas las armas son hitscan (un trazado por bala/perdigón, dispersión determinista por semilla) con caída lineal de daño entre
"inicio" y "fin" de caída. "Daño→mín" es el daño por bala al torso antes de la caída y el mínimo tras ella. "Disp. torso/cabeza" =
disparos necesarios a 0 m (una escopeta cuenta los 8 perdigones impactando). Cada ranura admite una selección de accesorios por clase
(`allowedAttachments` en `weapons.ts`); el revólver no tiene ranura de cargador.

| Arma | Clase | Modo | Daño→mín | Caída (m) | RPM | Cargador/Reserva | Recarga (ms, vacía) | ADS (ms) | Mov. | Disp. torso/cabeza 0 m | Disp. torso 30 m | Mult. cabeza | Nivel | Coste |
| AX-14 | ar | auto | 30→22 | 18–45 | 680 | 30/150 | 2200 / 2800 | 210 | 0.96 | 4 / 3 | 4 | 1.4 | 1 | 3 |
| Kestrel V | ar | auto | 28→21 | 22–52 | 720 | 30/150 | 2200 / 2800 | 230 | 0.95 | 4 / 3 | 4 | 1.4 | 6 | 3 |
| Corvus C5 | ar | auto | 34→26 | 15–40 | 600 | 25/125 | 2200 / 2800 | 200 | 0.96 | 3 / 3 | 4 | 1.4 | 13 | 3 |
| Halcyon G3 | ar | auto | 36→28 | 20–50 | 520 | 20/100 | 2400 / 3000 | 240 | 0.93 | 3 / 2 | 3 | 1.4 | 38 | 3 |
| VX-9 | smg | auto | 26→17 | 10–28 | 900 | 32/160 | 1900 / 2400 | 150 | 1.04 | 4 / 3 | 6 | 1.4 | 2 | 3 |
| Nox S7 | smg | auto | 28→18 | 9–24 | 780 | 25/150 | 1900 / 2400 | 140 | 1.05 | 4 / 3 | 6 | 1.4 | 9 | 3 |
| Wraith 5 | smg | auto | 34→20 | 8–22 | 720 | 24/120 | 2100 / 2600 | 150 | 1 | 3 / 3 | 5 | 1.4 | 20 | 3 |
| Atlas R | sniper | bolt | 110→100 | 40–90 | 52 | 5/30 | 3300 / 3300 | 380 | 0.9 | 1 / 1 | 1 | 2.5 | 3 | 4 |
| Longinus SA-50 | sniper | semi | 75→55 | 35–80 | 150 | 10/40 | 2800 / 3200 | 330 | 0.92 | 2 / 1 | 2 | 2.2 | 30 | 4 |
| Striker M3 | shotgun | semi (8 perd.) | 15x8→3 | 6–18 | 75 | 6/36 | 3400 / 3800 | 200 | 0.95 | 1 / 1 | 5 | 1.3 | 4 | 3 |
| Phantom 12 | shotgun | semi (8 perd.) | 13x8→2 | 4–15 | 260 | 8/40 | 3000 / 3400 | 230 | 0.93 | 1 / 1 | 7 | 1.3 | 26 | 3 |
| Bastion LM-5 | lmg | auto | 28→22 | 20–50 | 620 | 100/200 | 5200 / 5800 | 400 | 0.88 | 4 / 3 | 4 | 1.4 | 4 | 4 |
| Anvil HG | lmg | auto | 34→26 | 18–45 | 520 | 75/150 | 5600 / 6200 | 450 | 0.88 | 3 / 3 | 4 | 1.4 | 18 | 4 |
| Vectoris | tactical | burst x3 | 22→18 | 25–60 | 700 | 24/120 | 2400 / 2900 | 230 | 0.95 | 5 / 4 | 5 | 1.5 | 3 | 3 |
| Sentinel SD-8 | tactical | semi | 42→34 | 35–80 | 240 | 12/60 | 2600 / 3000 | 250 | 0.93 | 3 / 2 | 3 | 1.6 | 23 | 3 |
| Sparrow P9 | pistol | semi | 24→17 | 12–30 | 380 | 15/75 | 1500 / 1900 | 140 | 1.05 | 5 / 3 | 6 | 1.4 | 1 | 1 |
| Raven K2 | pistol | auto | 20→13 | 8–22 | 950 | 20/100 | 1700 / 2100 | 130 | 1.05 | 5 / 4 | 8 | 1.4 | 11 | 1 |
| Hades 44 | pistol | semi | 38→30 | 15–40 | 160 | 6/36 | 3000 / 3000 | 170 | 1 | 3 / 1 | 4 | 2.7 | 15 | 2 |

Clases: `ar` fusil de asalto, `smg` subfusil, `sniper` francotirador, `shotgun` escopeta, `lmg` ametralladora ligera,
`tactical` fusil táctico (DMR), `pistol` pistola. Nivel = nivel de jugador de desbloqueo (55 máximo). Coste = puntos de
presupuesto de clase.

TTK teórico (todos los proyectiles al torso a 0 m, sin contar el primer disparo): AX-14 265 ms · Kestrel V 250 ms · Corvus C5 200 ms ·
Halcyon G3 231 ms · VX-9 200 ms · Nox S7 231 ms · Wraith 5 167 ms · Bastion LM-5 290 ms · Anvil HG 231 ms · Vectoris 457 ms ·
Sentinel SD-8 500 ms · Sparrow P9 632 ms · Raven K2 253 ms · Hades 44 750 ms · Longinus SA-50 400 ms · cerrojo y escopetas 0 ms
(un solo disparo). (Valores de `README.md` de contenido, calculados por `timeToKillMs`.)

Otros datos por arma (retroceso, dispersión, cambio de arma, ruido, modelo, sonido) están en `weapons.ts`.

## 3. Accesorios (23, 7 ranuras)

Máximo 5 por arma y 1 por ranura (`MAX_ATTACHMENTS_PER_WEAPON`). Cada accesorio tiene ventajas **e** inconvenientes reales
(los tests lo verifican con `HIGHER_IS_BETTER`). Los porcentajes son multiplicadores sobre las estadísticas del arma.
Se desbloquean por **nivel de arma**, no de jugador.

| Accesorio | Ranura | Nivel de arma | Ventajas | Inconvenientes |
|---|---|---|---|---|
| Mira de punto rojo R1 | optic | 1 | dispersión ADS -15%, retroceso horizontal -5% | tiempo ADS +3% |
| Mira holográfica H2 | optic | 5 | dispersión ADS -20%, retroceso vertical -4% | tiempo ADS +6% |
| Visor de media distancia M3 | optic | 11 | dispersión ADS -30%, inicio caída +5% | tiempo ADS +12%, velocidad en ADS -5% |
| Mira de precisión P6 | optic | 17 | dispersión ADS -50%, inicio caída +10%, alcance máx. +10% | tiempo ADS +25%, velocidad en ADS -10%, dispersión cadera +10% |
| Silenciador S-40 | muzzle | 7 | ruido -60%, sin marca en radar | inicio caída -10%, fin caída -8%, daño mín. -5% |
| Compensador C3 | muzzle | 2 | retroceso vertical -15% | ruido +15% |
| Freno de boca B2 | muzzle | 13 | retroceso horizontal -20%, recuperación retroceso +10% | ruido +10%, tiempo ADS +3% |
| Cañón corto | barrel | 6 | tiempo ADS -8%, velocidad +2%, dispersión cadera -8% | inicio caída -15%, fin caída -12% |
| Cañón reforzado | barrel | 3 | inicio caída +8%, retroceso vertical -5% | tiempo ADS +4% |
| Cañón largo | barrel | 12 | inicio caída +18%, fin caída +12%, alcance máx. +10% | tiempo ADS +10%, velocidad -3% |
| Cañón pesado | barrel | 18 | retroceso vertical -12%, dispersión ADS -15% | velocidad -5%, tiempo ADS +12% |
| Empuñadura vertical V1 | grip | 1 | retroceso vertical -12% | tiempo ADS +5%, dispersión cadera +5% |
| Empuñadura angulada A2 | grip | 4 | tiempo ADS -7%, salida de sprint -15% | retroceso vertical +5% |
| Empuñadura ergonómica E3 | grip | 9 | retroceso horizontal -15%, dispersión cadera -10% | cambio de arma +8% |
| Cargador reforzado | magazine | 1 | cargador +20% | recarga +5%, recarga vacía +5% |
| Cargador extendido | magazine | 15 | cargador +50%, reserva +15% | recarga +18%, recarga vacía +18%, velocidad -2% |
| Cargador de recarga rápida | magazine | 8 | recarga -25%, recarga vacía -25% | cargador -10% |
| Culata ligera | stock | 5 | velocidad +3%, tiempo ADS -7%, salida de sprint -15% | retroceso vertical +10%, retroceso horizontal +10% |
| Culata táctica | stock | 10 | cambio de arma -10%, salida de sprint -10%, retroceso vertical -5% | tiempo ADS +4% |
| Culata estabilizada | stock | 20 | retroceso vertical -15%, recuperación retroceso +15%, dispersión ADS -15% | velocidad -4%, tiempo ADS +8%, cambio de arma +10% |
| Puntero láser | extra | 3 | dispersión cadera -25% | tiempo ADS +4%, el láser delata |
| Linterna táctica | extra | 6 | dispersión cadera -8%, salida de sprint -10% | tiempo ADS +4%, la luz delata |
| Agarre trasero | extra | 14 | salida de sprint -20%, cambio de arma -10% | retroceso vertical +8% |


## 4. Ventajas (12)

Una por categoría en una clase (1 Movilidad, 2 Combate, 3 Tecnología). Coste 1 cada una.

| Ventaja | Cat. | Efecto | Nivel |
|---|---|---|---|
| Corredor | 1 | Puedes esprintar un 50% más de tiempo antes de agotarte. | 1 |
| Ligero | 1 | Te mueves un 6% más rápido con cualquier arma. | 3 |
| Acróbata | 1 | Trepas obstáculos un 40% más rápido. | 12 |
| Agilidad | 1 | Cambias entre de pie, agachado y tumbado un 35% más rápido. | 22 |
| Estabilidad | 2 | Reduce el retroceso de todas las armas un 20%. | 1 |
| Manos rápidas | 2 | Sacas y cambias de arma un 35% más rápido. | 4 |
| Concentración | 2 | Los impactos recibidos desvían tu puntería un 50% menos. | 14 |
| Reabastecimiento | 2 | Recuperas munición de reserva lentamente (4% de un cargador por segundo). | 26 |
| Discreto | 3 | Tus pasos suenan un 70% más bajo. | 2 |
| Interferencia | 3 | Resistes un 75% de los efectos electrónicos (EMP, interferencia). | 10 |
| Ingeniero | 3 | Detectas equipamiento enemigo cercano (minas, sensores, torretas) a través de los muros. | 18 |
| Espectro | 3 | No apareces en radares ni pulsos de reconocimiento enemigos. | 30 |


## 5. Habilidades (8)

Una por clase; se activan con la tecla de habilidad y tienen enfriamiento. Parámetros completos en `abilities.ts`.

| Habilidad | Duración | Recarga | Coste | Efecto | Contrajuego | Nivel |
|---|---|---|---|---|---|---|
| Impulso cinético | 4 s | 30 s | 1 | Multiplica tu velocidad de movimiento por 1.3 durante 4 segundos. | Controla el terreno y las rutas: el enemigo acelerado sigue siendo un blanco directo. Las granadas de aturdimiento reducen su velocidad. | 1 |
| Pulso de reconocimiento | 2.5 s | 40 s | 1 | Revela a los enemigos en un radio de 25 m durante 2.5 segundos, incluso tras los muros. | La ventaja Espectro oculta al jugador del pulso. Un inhibidor lo anula en su radio. | 2 |
| Barrera desplegable | 20 s | 40 s | 1 | Despliega una cobertura de 2.4 x 1.6 x 0.25 m con 300 de vida durante 20 segundos. | Se destruye con explosivos o fuego concentrado. Rodéala y flanquea al ocupante. | 3 |
| Estación médica | 8 s | 45 s | 1 | Cura 20 PV/s a los aliados en un radio de 5 m durante 8 segundos. | Es destructible (120 PV). Una granada incendiaria sobre la zona obliga a abandonarla. | 4 |
| Placa blindada | 15 s | 45 s | 2 | Obtienes +40 de armadura durante 15 segundos. La armadura absorbe daño antes que la salud. | Los disparos a la cabeza ignoran parte de la armadura (50%). Focaliza al portador antes de que la use. | 8 |
| Caja de suministros | 30 s | 60 s | 1 | Coloca una caja durante 30 segundos que recarga munición y equipamiento de quien la use. | Destrúyela para negar el reabastecimiento enemigo. La ventaja Ingeniero la detecta tras muros. | 14 |
| Señuelo holográfico | 8 s | 35 s | 1 | Lanza un holograma que camina y dispara en falso durante 8 segundos para distraer al enemigo. | No inflige daño real y desaparece con un solo impacto fuerte. Se mueve en línea recta. | 20 |
| Inhibidor | 6 s | 45 s | 2 | Desactiva equipamiento y radar enemigos en un radio de 15 m durante 6 segundos. | La ventaja Interferencia reduce el efecto. Es destructible mientras está activo. | 28 |


## 6. Rachas de puntuación (10)

Se ganan con **puntos de racha** acumulados en una vida (todo lo que da puntuación suma); al morir los puntos se reinician, pero las
rachas ya ganadas y sin usar se conservan. Cada racha se puede ganar una vez por vida. Las bajas conseguidas con rachas
(dron, torreta, nave…) otorgan solo el 25 % de los puntos, con un máximo de 200 por vida (`STREAK_POINTS_FROM_STREAKS_CAP`).
No se pueden activar bajo EMP. "Contrarrestable" = el enemigo puede derribarla/destruirla. Activación: `instant` inmediata,
`placed` se coloca, `target` se marca en el mapa táctico o con la mira.

| Racha | Coste (pts) | Duración | Activación | Contrarrestable | Efecto | Nivel |
|---|---|---|---|---|---|---|
| Radar de reconocimiento | 300 | 25 s | instant | no | Muestra en el minimapa a los enemigos en movimiento o que disparan sin silenciador. | 1 |
| Cápsula de suministros | 450 | 30 s | instant | sí | Lanza una cápsula a tu posición con munición y equipamiento para el equipo. | 1 |
| Inhibidor de radar | 550 | 20 s | instant | no | Los radares y minimapas enemigos solo muestran ruido durante 20 segundos. | 2 |
| Dron explorador | 650 | 40 s | instant | sí | Dron de vigilancia que marca enemigos en 35 m. Puede ser derribado. | 3 |
| Torreta automática | 800 | 45 s | placed | sí | Coloca una torreta que dispara a los enemigos en su cono de visión durante 45 segundos. | 4 |
| Ataque de precisión | 950 | 6 s | target | no | Marca un punto en el mapa táctico: tres impactos de artillería tras un breve retardo. | 7 |
| Dron de combate | 1100 | 35 s | instant | sí | Dron armado que patrulla y ataca a enemigos visibles durante 35 segundos. | 12 |
| Radar avanzado | 1250 | 30 s | instant | no | Revela a todos los enemigos con su dirección de mirada, estén quietos o no. | 17 |
| Nave de apoyo | 1500 | 30 s | target | sí | Una nave sobrevuela la zona marcada y ataca a los enemigos durante 30 segundos. | 24 |
| Tormenta EMP | 2000 | 15 s | instant | no | Desactiva equipamiento, rachas, radares y miras electrónicas enemigas durante 15 segundos. | 32 |


## 7. Equipamiento (11)

Un letal y un táctico por clase. Mecha = tiempo hasta detonar tras lanzar (`—` = se activa por otras condiciones: mina de proximidad,
carga remota, sensor).

| Equipamiento | Tipo | Mecha | Radio | Daño | Efecto (s) | Máx. | Descripción | Nivel | Coste |
|---|---|---|---|---|---|---|---|---|---|
| Granada de fragmentación | letal | 3 s | 5.5 m | 120 | — | 2 | Explota a los 3 s. Letal en el centro, daño decreciente hacia el borde. | 1 | 0 |
| Explosivo adhesivo | letal | 2.5 s | 4.5 m | 120 | — | 2 | Se adhiere a superficies y jugadores. Explota a los 2.5 s. | 4 | 1 |
| Mina de proximidad | letal | — | 4 m | 130 | — | 1 | Se arma en 1.2 s y detona cuando un enemigo entra en su radio de activación. | 8 | 1 |
| Carga remota | letal | — | 5 m | 140 | — | 1 | Colócala y detónala manualmente cuando quieras. Se destruye al morir. | 14 | 1 |
| Granada incendiaria | letal | 1.8 s | 4 m | 25 | 6 | 1 | Crea un charco de fuego durante 6 s: daño inicial y quemaduras continuas. | 20 | 1 |
| Granada de humo | táctico | 1.2 s | 6 m | — | 12 | 2 | Cortina de humo de 12 s que bloquea la visión. | 1 | 0 |
| Granada cegadora | táctico | 1.4 s | 12 m | — | 3 | 2 | Ciega a quien la mire de frente hasta 3 s. También afecta al lanzador. | 2 | 0 |
| Granada de aturdimiento | táctico | 1.5 s | 9 m | — | 3.5 | 2 | Reduce a la mitad la velocidad y distorsiona la puntería durante 3.5 s. | 3 | 0 |
| Granada EMP | táctico | 1.2 s | 10 m | — | 5 | 1 | Desactiva equipamiento, miras electrónicas y radar en su radio durante 5 s. | 16 | 1 |
| Sensor de movimiento | táctico | — | 14 m | — | 40 | 1 | Detecta enemigos en movimiento en 14 m y los marca para tu equipo. | 10 | 1 |
| Señuelo sonoro | táctico | 1 s | 25 m | — | 8 | 1 | Imita pasos y disparos durante 8 s y aparece en el radar enemigo como un jugador. | 24 | 1 |

## 8. Puntuación y medallas

### Puntos de partida (`SCORE_VALUES`)

| Acción | Puntos | Acción | Puntos |
|---|---|---|---|
| Baja | 100 | Colocar dispositivo | 150 |
| Asistencia | 50 | Desactivar dispositivo | 200 |
| Bonus cabeza | 25 | Baja al portador de la bomba | 50 |
| Bonus tiro lejano (> 40 m) | 25 | Chapa confirmada | 100 |
| Bonus venganza | 25 | Chapa negada | 75 |
| Bonus cuerpo a cuerpo | 50 | Destruir equipamiento enemigo | 50 |
| Captura de objetivo | 200 | Destruir racha enemiga | 100 |
| Defensa de objetivo | 125 | Asistencia de reconocimiento | 25 |
| Baja a quien captura/defiende | 25 | Curar (10 por cada 20 PV, máx. 50 por vida) | 10 |
| Tick de zona mantenida | 10 | Rescate | 50 |
| Ronda ganada | 100 | | |

### Medallas (15, con XP)

| Medalla | Condición | XP |
|---|---|---|
| Primera sangre | primera baja de la partida | 100 |
| Doble / Triple / Multibaja | 2 / 3 / 4+ bajas con menos de 4 s entre ellas | 50 / 100 / 200 |
| Disparo a la cabeza | baja con disparo a la cabeza | 25 |
| Tiro lejano | baja a más de 40 m | 50 |
| Venganza | eliminar a quien te eliminó en tu vida anterior | 50 |
| Rescate | eliminar a quien estaba a punto de eliminar a un aliado | 75 |
| Defensa del objetivo | eliminar a quien ataca tu objetivo | 75 |
| Captura decisiva | captura que cambia el liderato | 150 |
| Racha de 5 / 10 / 15 / 20 | bajas sin morir | 100 / 250 / 400 / 600 |
| Última bala | baja con la última bala del cargador | 50 |

## 9. Modos de juego (10) + hardcore, mutadores y reglas

| Modo (id) | Reglas por defecto | Equipos | Rondas | Clasificatorio |
|---|---|---|---|---|
| Duelo por equipos (`tdm`) | límite 75 bajas, 10 min | sí | no | sí |
| Todos contra todos (`ffa`) | 30 bajas, 10 min | no | no | sí |
| Dominio (`dom`) | 3 zonas, 200 puntos; captura 8 s, +1 punto/zona cada 4 s | sí | no | sí |
| Punto móvil (`hardpoint`) | 1 zona activa que rota cada 60 s (aviso 5 s), 250 puntos, +1/s; primera zona a los 10 s | sí | no | sí |
| Eliminación táctica (`sd`) | sin reaparición en la ronda; 6 rondas, 120 s por ronda; plantar 4 s, desactivar 6 s, bomba 40 s; sin radar ni rachas ni killcam; bandos se intercambian | sí | sí | sí |
| Baja confirmada (`kc`) | chapas de 20 s; gana con 65 confirmaciones | sí | no | sí |
| Juego de armas (`gun`) | escalera de 14 armas (`GUN_GAME_PROGRESSION`), sin rachas ni habilidades, equipamiento igualado; baja cuerpo a cuerpo hace bajar al rival, suicidio baja uno | no | no | sí |
| Francotiradores (`snipers`) | solo clase francotirador + pistola, 40 bajas, sin rachas | sí | no | sí |
| Duelo 1v1 (`duel`) | zona reducida, 5 rondas para ganar (al mejor de 9), 90 s por ronda | sí | sí | sí (2 jugadores) |
| Entrenamiento (`training`) | 6 bots por defecto (máx. 11), dificultad Soldado, 50 bajas, 15 min; no da XP ni cuenta estadísticas | sí | no | no |

Jugadores por sala: 2–12 (entrenamiento desde 1; duelo exactamente 2).

**Hardcore** (`HARDCORE_PATCH`): salud máxima 30, sin regeneración, HUD limitado, fuego amigo activo, sin radar.

**Mutadores (10)**: gravedad baja (x0,5), velocidad aumentada (+25 %), solo pistolas, solo francotiradores, munición infinita,
salud reducida (50), un disparo una baja, sin radar, sin habilidades, sin rachas. Orden de resolución (`resolveRules`):
modo → mutadores (el último gana) → hardcore → reglas explícitas del anfitrión.

**Equipamiento igualado**: opcional en Duelo 1v1 (interruptor en las reglas de sala). **Armas permitidas**: el anfitrión puede
limitar por clase o arma a arma.

**Reglas configurables** (`RulesConfig`): límite de tiempo y puntuación, salud máxima, regeneración (activa, retraso, velocidad),
retraso de reaparición, protección al aparecer, fuego amigo, radar, rachas, habilidades, clases/armas permitidas, munición
infinita, solo cabezas, un disparo una baja, rondas a ganar y duración de ronda, cantidad y dificultad de bots, gravedad y velocidad,
hardcore, HUD limitado, unión en curso, desbloquear todo, killcam, equipamiento igualado. Las partidas con reglas modificadas
fuera de las claves "no competitivas" no otorgan XP (ver `docs/NETWORKING.md` §5).

## 10. Mapas

Seis mapas multijugador originales más un campo de tiro (7 en total). Resumen (detalle, planos ASCII, hitos y objetivos en
[docs/MAPS.md](docs/MAPS.md)):

| Mapa | Tamaño | Ambiente | Cajas de colisión | Spawns | Visual máx. |
|---|---|---|---|---|---|
| FOUNDRY | Pequeño (56x56 m) | fundición industrial al atardecer | 285 | 35 | 48,1 m |
| SKYLINE | Mediano (72x72 m) | azoteas en hora azul; caer a la calle = muerte | 516 | 40 | 65,3 m |
| WHITEOUT | Mediano (68x68 m) | estación científica en ventisca | 302 | 34 | 71,9 m |
| TERMINAL 09 | Pequeño (54x62 m) | terminal ferroviaria abandonada | 372 | 34 | 53,0 m |
| MIRAGE | Mediano (72x72 m) | complejo de investigación en el desierto | 357 | 34 | 64,7 m |
| BLACK CURRENT | Mediano (64x70 m) | plataforma petrolífera en tormenta; caer al mar = muerte | 477 | 34 | 72,5 m |
| Campo de tiro (`range`) | Práctica (40x94 m) | fuera de la rotación multijugador | 59 | 10 | 95,3 m |

Diseño común: tres calles, coberturas bajas de 1 m (se encaraman) y altas de 2,2 m, equipo 0 al sur y equipo 1 al norte, objetivos
de Dominio A/B/C, 4 o más puntos de Punto móvil, dos sitios de bomba y una zona de duelo por mapa.

## 11. Bots

Los bots son generadores de `InputCmd` que pasan por la misma ruta que un humano (mismas reglas de arma, dispersión, ADS, recarga,
equipamiento y habilidades; no leen estado oculto). Navegación con malla de 1,5 m y A* (se construye una vez por mapa).

| Dificultad | Reacción | Error de puntería | Asentamiento | Giro máx. | Visión | Oído | Granadas | Habilidades |
|---|---|---|---|---|---|---|---|---|
| Recluta | 650 ms | 6,5° | 750 ms | 120°/s | 45 m | 15 m | 3 % | 5 % |
| Soldado (`normal`) | 450 ms | 4° | 500 ms | 190°/s | 65 m | 22 m | 8 % | 20 % |
| Veterano | 320 ms | 2,4° | 340 ms | 270°/s | 80 m | 28 m | 14 % | 40 % |
| Experto | 230 ms | 1,3° | 230 ms | 360°/s | 95 m | 35 m | 20 % | 60 % |

| Perfil | Agresividad | Busca cobertura | Foco en objetivo | Distancia preferida | Flanqueo | Clases preferidas |
|---|---|---|---|---|---|---|
| Agresivo | 0,9 | 0,25 | 0,4 | 12 m | 0,25 | smg, shotgun, ar |
| Defensivo | 0,35 | 0,85 | 0,7 | 28 m | 0,05 | ar, lmg, tactical |
| Apoyo | 0,5 | 0,6 | 0,85 | 22 m | 0,1 | lmg, ar, tactical |
| Explorador | 0,65 | 0,4 | 0,3 | 18 m | 0,55 | smg, ar, tactical |
| Francotirador | 0,2 | 0,9 | 0,2 | 60 m | 0,02 | sniper, tactical |

Estados de comportamiento: deambular, objetivo, combate, cobertura, investigar. Detalle en `docs/GAMEPLAY_SIM.md`.

## 12. Progresión

| Elemento | Valor |
|---|---|
| Niveles de jugador | 55 (`MAX_LEVEL`). XP para pasar de nivel: 1500 + 63 por nivel. XP total para el nivel 55: 171 153 (≈ 68 partidas de ≈ 2500 XP) |
| Prestigio | hasta 10 (`MAX_PRESTIGE`); los emblemas de prestigio exigen `unlockPrestige` |
| Niveles de arma | 25 (`WEAPON_MAX_LEVEL`). XP total para el nivel 25: 25 440 (≈ 250 bajas). Desbloquea accesorios y camuflajes de esa arma |
| XP por acción | baja 100, asistencia 50, cabeza +25, tiro lejano +25, objetivo 100, captura 150, defensa 100, plantar 150, desactivar 150, chapa confirmada 50, destruir equipamiento 25, racha usada 25, victoria 750, completar partida 500; XP de arma: baja 100, cabeza +50; más el XP de las medallas |
| Desbloqueos de jugador | armas, ventajas, habilidades, rachas, equipamiento, operadores, emblemas y tarjetas por nivel (`unlockLevel`) |
| Cosméticos | 8 operadores, 14 camuflajes, 24 emblemas, 12 tarjetas, 6 guantes |
| Desafíos | 56 permanentes (20 generales + 2 por arma: 100 bajas y 25 bajas a la cabeza) más diarios y semanales generados de forma determinista por semilla (`generateDailyChallenges`, `generateWeeklyChallenges`) |
| Clases | presupuesto 12 puntos (armas 3–4, pistolas 1–2, accesorios/ventajas/habilidad 1 c/u, rachas gratis); hasta 10 clases personalizadas; 5 clases por defecto (Asalto, Explorador, Francotirador, Apoyo, Especialista); códigos de clase compartibles |
| Partidas de entrenamiento | no otorgan XP ni estadísticas competitivas |

La XP competitiva se calcula en el servidor al terminar la partida; los perfiles persistentes (D1) son opcionales y el perfil de
invitado vive en IndexedDB del navegador.

### Detalles añadidos

- XP de arma por asistencia: la simulación no registra con qué arma se asistió, así que va al arma con más impactos de la
  partida (`shared/src/room/weaponXp.ts`). Los desafíos dan XP de jugador, no de arma.
- Asistencia por reconocimiento: 25 puntos.

### Campo de tiro

Cinco pruebas: precisión, reacción, seguimiento, manejo y control del retroceso (esta puntúa la puntería con la subida del
arma, no la dispersión). Récords locales y comparación de dos configuraciones completas. Detalle en `client/src/range/README.md`.

### Killcam, mejor jugada y espectador

La killcam muestra la baja desde el asesino, se puede omitir y nunca retrasa la reaparición; la regla de sala o la preferencia
del jugador la desactivan. La mejor jugada se ve al acabar (no si el anfitrión corta la partida). Eliminados en modos sin
reaparición siguen a un compañero; la cámara libre es solo para espectadores de la sala.

### Social, torneos, eventos y voz

- Anfitrión: controles también en partida. Votaciones de jugadores (30 s, mayoría de humanos conectados): cambiar mapa,
  reiniciar, revancha, siguiente modo y equilibrar.
- Amigos (con cuenta), jugadores recientes, silenciar y bloquear.
- Torneos: eliminación directa 1 contra 1 de 2 a 16 jugadores con cuenta, una partida por cruce (el empate se repite), en
  `duel`, `ffa`, `gun`, `tdm`, `snipers` o `kc`; sin equipos ni series.
- Eventos calculados de la fecha UTC: semana con modo destacado (XP extra, desafío y recompensa cosmética) y lista especial
  del día con mutadores (no competitiva).
- Voz WebRTC opcional y apagada por defecto; en partida solo se oye al equipo.

## 13. Notas de balance

Estas notas describen **intención de diseño y comprobaciones de simulación**, no resultados de partidas con jugadores reales
(pendiente de playtests).

- El TTK de armas automáticas se mueve en 167–290 ms con todos los disparos al torso; las pistolas y tácticos de ráfaga/semi son
  más lentos (253–750 ms), compensados por su precisión o movilidad.
- Las escopetas y subfusiles dependen de la distancia: caídas de daño marcadas (p. ej. Wraith 5: 34→20 entre 8 y 22 m).
- Los accesorios siempre combinan ventaja e inconveniente; los tests de contenido lo verifican.
- Las rachas tienen un tope de realimentación (25 %, 200 por vida) para evitar cadenas infinitas.
- Partidas: 12 jugadores máximo; bots rellenan huecos en el servidor y se sustituyen por humanos al unirse.
- Pendiente: telemetría real de uso de armas, tasas de victoria por mapa/modo y ajuste con partidas multijugador.

## 14. Cómo ajustar el balance

| Qué ajustar | Dónde |
|---|---|
| Daño, cadencia, cargador, retroceso, ADS, movilidad de un arma | `shared/src/content/weapons.ts` (bases por clase y sobrescrituras por arma) |
| Accesorios | `shared/src/content/attachments.ts` |
| Ventajas / habilidades / rachas / equipamiento | `perks.ts`, `abilities.ts`, `streaks.ts`, `equipment.ts` |
| Modos, mutadores, hardcore y reglas por defecto | `modes.ts` (`DEFAULT_RULES`, `MODES`, `MODE_PARAMS`, `MUTATORS`, `HARDCORE_PATCH`) |
| Puntuación y medallas | `scoring.ts` |
| XP, niveles y desbloqueos | `progression.ts`; desafíos en `challenges.ts` |
| Presupuesto y validación de clases | `classes.ts` (`CLASS_BUDGET`) |
| Bots (dificultad y perfiles) | `bots.ts` |
| Parámetros internos de la simulación (ventanas de asistencia, daño cuerpo a cuerpo, daño por caída, spawns, interés…) | `shared/src/game/tuning.ts` (`GAME_TUNING`) |
| Movimiento | `defaultMoveParams` en `shared/src/sim/movement.ts` |
| Mapas | `shared/src/maps/*.ts` (+ `validateMap` y tests) |

Reglas de oro: los ids son estables y los **códigos de clase usan índices en los arrays** (`WEAPONS`, `ATTACHMENTS`, `CAMOS`,
`EQUIPMENT`, `PERKS`, `ABILITIES`, `STREAKS`), así que solo se puede **añadir al final**, nunca reordenar ni borrar. Tras tocar
balance ejecuta `npx vitest run shared/src/content shared/src/game`. El cliente y el servidor importan los mismos datos, así que un
cambio se aplica a ambos a la vez (el cliente debe volver a compilarse y el Worker a desplegarse con la misma versión).
