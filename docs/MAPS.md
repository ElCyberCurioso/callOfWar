# Mapas de ZERO FRONT

Todos los mapas son originales: diseño de tres calles, coberturas bajas (1 m, se encaraman) y altas (2.2 m), interiores y exteriores, hitos reconocibles y límites claros. Equipo 0 aparece al sur, equipo 1 al norte. Detalles técnicos y API del constructor en `shared/src/maps/README.md`.

Leyenda de los planos (norte arriba, celda 2 m; campo de tiro 4 m): `.` suelo · `,` escalón · `o` cobertura baja · `O` media · `#` muro/obstáculo alto · `1`–`9` superficie transitable elevada (m) · `u` bajo el nivel 0 · `~` cristal/barandilla · `S`/`N` spawns equipo 0/1 · `+` FFA · `A`/`B`/`C` dominio · espacio = vacío/caída.

| Mapa | Tamaño | Cajas | Luces | Spawns | Visual máx. |
|---|---|---|---|---|---|
| foundry | Pequeño | 285 | 10 | 35 | 48.1 m |
| skyline | Mediano | 516 | 10 | 40 | 65.3 m |
| whiteout | Mediano | 302 | 10 | 34 | 71.9 m |
| terminal09 | Pequeño | 372 | 10 | 34 | 53.0 m |
| mirage | Mediano | 357 | 10 | 34 | 64.7 m |
| blackcurrent | Mediano | 477 | 11 | 34 | 72.5 m |
| range | Práctica | 59 | 3 | 10 | 95.3 m |

## FOUNDRY — fundición industrial al atardecer

*Pequeño · 56×56 m · simetría espejo norte/sur · 285 cajas · visual máx. 48 m*

**Concepto.** Nave de colada de ladrillo en el centro con horno incandescente; patio de contenedores al oeste y pasarela elevada al este.

**Calles.**
- *Oeste (contenedores)*: pila doble central, contenedores abiertos atravesables, escalera de cajas a la cubierta de un contenedor. Combate corto con muchas esquinas.
- *Centro (nave)*: puertas N/S y laterales escalonadas; horno al oeste, crisoles desplazados en simetría puntual, entreplanta a 3.5 m (escaleras en ambos extremos) y puerta alta al puente.
- *Este (pasarela)*: puente a 3.5 m desde la entreplanta hasta la pasarela perimetral (x 23.5–27.4), cinta transportadora y bombas escalonadas debajo; vía de flanqueo vertical.

**Hitos.** Horno y canal de metal fundido (brillo naranja), grúa-puente, transformador, camión, carretilla, letreros de naves.

**Visuales.** Ninguna supera 48 m: máquinas, pilas de vigas, palés y la pila de cajas (-21,0) cortan las diagonales.

**Spawns.** Equipo 0 en el patio sur (oficina SO, lingotes, barreras), equipo 1 simétrico al norte. FFA repartidos por los 4 cuadrantes, alejados de los carros de crisol.

**Objetivos.** Dominio A (0,0,-13) frente a la puerta sur, B en el centro de la nave, C (0,0,13). HP1–HP6 (nave, entreplanta, pasarela, patio de contenedores). Bombas A (-17,0,17.5) contenedores NO y B (13,0,15.5) junto al transformador norte. Duelo 25×25 en la nave.

```
.............33.............
....2..N...N....N..N........
..............N.....3333.N..
.....N...N........N.3333....
........22................N.
..........2......o33+.......
..................33........
..33.333..oo..C.oo......o###
..33......................44
..33...+.##########33.o...44
.........o.+...,O4433.o.2.45
....2333..2..4.+.44...o...44
.55......77......44.+.o.o.44
.55.3333.#7...B..444444444+4
+55.3333.#7......44444444444
.55+.....77......4+.+.o.o.44
....2333..2.+.4..44...o...44
.........o.+...,O4433.o.2.45
..33...+.##########33.o...+4
..33......................44
..33.333..oo..A.oo......o###
..................33........
........+.2......o33........
.....S..22................S.
.........S....S...S.3333....
....................3333.S..
....2..S...S....S..S........
.............33.............
```

## SKYLINE — azoteas en la hora azul

*Mediano · 72×72 m · giro 180° · 516 cajas · visual máx. 65 m · caer a la calle = muerte*

**Concepto.** Tres filas de edificios separadas por dos calles vacías (z ±10…±16) que solo se cruzan por puentes.

**Calles.**
- *Oeste*: oficinas acristaladas (interior a cota 0, mamparas, mesas, escalera a la azotea a 3 m) unidas por puentes a 3 m con las azoteas SO/NO.
- *Centro*: plaza con quiosco, tótem, climatizadores y jardinera; puentes a cota 0 hacia las terrazas de spawn (núcleos de ascensor como bloqueo visual).
- *Este*: simétrico por giro (las oficinas del este reflejan las del oeste).

**Hitos.** Depósito de agua (SO), torre con valla «NEXUS» y helipuerto (NO), invernadero de cristal (terraza N), torres de fondo.

**Visuales.** Diagonal máx. 65 m entre azoteas; la caseta de escalera tiene puertas E/O para cortar la línea spawn-spawn de 71 m.

**Spawns.** Terraza sur (equipo 0) y norte (equipo 1) a cota 0; FFA en oficinas, plaza y azoteas.

**Objetivos.** A (0,0,-24.5), B (0,0,0), C (0,0,24.5); HP en plaza, oficinas y azoteas a 3 m; bombas A en la torre NO (6 m) y B en la terraza norte.

```
666#####6666............333333333333
666666666666N....NN.N.o#33+553333333
666666666N66.~oo........333553339933
676N66666666.~...44..#..333333339933
676666666686.~.~.44..#22333333333333
666666666686.N....C.N.22333334N33333
666666666666.2........N.333334333333
33#333333333.....N....o#33N334333~~3
33#33+333333#o..........333333333~~3
333333433333............333333333333
    ~3            ~.          3~    
    ~3            ~.          3~    
    ~3            ~.          3~    
3o#33333333  ........22  33333333333
33333333333  .+.oo...22  333333333+3
33343333333  .....333..  33553+33+33
333433333+3...4...333..  33553333333
33333333333~~.4...B..+.  33333333333
33333333333  .+......4.~~33333333333
33+33335533  ..333...4...33+33334333
3+3333+5533  ..333.....  33333334333
33333333333  22...oo..+  33333333333
33333333333  22........  33333333#o3
    ~3          .~            3~    
    ~3          .~            3~    
    ~3          .~            3~    
333333333333............333334333333
3~~333333S33.......S..o#333333+33#33
3~~333433333#o..........333333333#33
33333S433333.S.S......2.666666666666
33333343333322....A....S686666666666
33333333333322#..44.~.~.686666666676
339933333333..#..44...~.66666666S676
339933355333.....S..oo~.66S666666666
3333333553+3#o.S...S...S666666666666
333333333333............666666666666
```

## WHITEOUT — estación científica en ventisca

*Mediano · 68×68 m · espejo norte/sur · 302 cajas · visual máx. 72 m (niebla densa)*

**Concepto.** Laboratorios cerrados al oeste, patio nevado abierto con la plataforma de perforación en el centro y túneles de mantenimiento bajo el hielo (y = -4) al este.

**Calles.**
- *Oeste (laboratorios)*: suelo a 0.3 m, salas con mobiliario, atrio con tanque de especímenes; combate interior.
- *Centro (patio)*: plataforma de perforación a 0.96 m con escalones, torre y baliza; ventisques, vehículo, contenedor y pilas de suministros como cobertura.
- *Este (túnel)*: casetas de escalera N/S bajan a la galería; cámara de bombas y ramal que sube junto al centro. Flanqueo protegido de la visión.

**Hitos.** Torre de perforación con baliza, tanques de combustible y antena/parábola al este, hangar sobre pilares, estación meteorológica.

**Visuales.** Las diagonales de esquina a esquina llegan a ~72 m, mitigadas por la niebla (0.022); las pilas de suministros cortan las del patio.

**Spawns.** Dormitorio y hangar al sur (equipo 0), simétrico al norte. FFA en laboratorios, túnel, patio y cobertizo del generador.

**Objetivos.** A (0,0,-17), B en la plataforma de perforación, C (0,0,17); HP en laboratorios, túnel (y -4) y cobertizo; bombas A en el laboratorio norte y B junto a los tanques NE.

```
..33333...........................
..33333..N.......N....N...........
..33333........N...N.........N....
...........N............N.u#......
....N.....................u#...44.
o....................o.........44.
........22.......................2
.+...............................2
...........2.....C............33..
2............o.....3333.......33..
2............2..................+.
..3,,,,,,2.............+......33..
..3,,,,,+,....................33..
.2,,,11,,,........................
..########...+......2.............
..#+,,,,,1.o...oooo......+..#...#.
..,,,~~,,,.....o44B..uu.....#+..#.
..,,,~~,,,.....o44o..uu.....#+..#.
..#+,,,,,1.o...oooo......+..#...#.
..########...+......2.............
.2,,,11,+,........................
..3,,,,,,,....................33..
..3,,,,,,2.............+......33..
2............2..................+.
2............o.....3333.......33..
...........2.....A............33..
.+...............................2
........22.......................2
o...S................o.........44.
........................S.u#...44.
...........S..............u#......
..33333........S...S..S......S....
..33333..S.......S................
..33333...........................
```

## TERMINAL 09 — terminal ferroviaria abandonada

*Pequeño · 54×62 m · giro 180° · interior con cubierta · 372 cajas · visual máx. 53 m*

**Concepto.** Nave cubierta: vestíbulo sur (1.1 m) · andén S · vía 1 (0 m) con el tren T1 · andén isla central (1.1 m) · vía 2 con T2 · andén N · vestíbulo norte.

**Calles.**
- *Oeste*: pasillo de servicio cerrado (luz ámbar de emergencia, tabiques con puertas alternadas que rompen la visual) y pasarela superior a 5.3 m con escaleras desde ambos andenes y desde el andén isla.
- *Centro*: coche 4 de T1 atravesable (puertas laterales abiertas a la altura del andén y pasillo de intercomunicación) y coche cerrado con morro como cobertura alta; andén isla con quiosco y pilares.
- *Este*: pasillo de servicio este y paso de vía de tablones al nivel del andén.

**Hitos.** Rótulo «TERMINAL 09», panel de salidas ámbar, quiosco con pantalla cian, «CAFÉ ORBITAL», «BILLETES», trenes blancos con franja turquesa.

**Visuales.** Máx. 53 m; vías y vagones alternan visuales largas en los andenes con cortas dentro de los coches. Luces frías fluorescentes + ámbar de emergencia.

**Spawns.** Vestíbulo sur (equipo 0) tras tornos y tiendas; norte simétrico. FFA en pasillos, vagón, andén isla, pasarelas.

**Objetivos.** A (0,1.1,-14.5) andén S, B (0,1.1,0) andén isla, C (0,1.1,14.5); HP en vagón, pasarelas y pasillo; bombas A (-15,1.1,14) y B (15,1.1,22) en el lado norte. Duelo 32×25 sobre vías y andén.

```
ooooo#ooo#ooooNoooooooooooo
ooooN#ooo#NoooooNooooooNooo
2oooo#####oooNooooooooooo+o
ooooooooooooo3ooooooooooooo
##oooooNoooNooooooooNoooooo
oo#ooooooooooooooooooooo###
oo#ooooooooooooooooooooo#oo
oo5~ooooooooooooooooooo~5oo
oo5~o+oooooo+Cooooooooo~5oo
o+5~ooooooooooooooooooo~+o3
oo5~oo....4444444444444~5o3
oo5~oo....4444444444+44~5##
##5~ooooooooooooooooooo~5oo
oo5~2ooooooooooo+ooooo2~5oo
oo5~ooooooooooooooo+ooo~5oo
oo55##oo332ooBoo233oo##55oo
oo5~ooo+ooooooooooooooo~5oo
oo5~2ooooo+ooooooooooo2~5oo
oo5~ooooooooooooooooooo~5##
##5~44+4444444444....oo~5oo
3o5~4444444444444....oo~5oo
3o+~ooooooooooooooooooo~5+o
oo5~oooooooooA+oooooo+o~5oo
oo5~ooooooooooooooooooo~5oo
oo#ooooooooooooooooooooo#oo
###ooooooooooooooooooooo#oo
oooooooSooooooooSooSooooo##
o+ooooooooooo3ooooooooooooo
oooooooooooooSooo#####Sooo2
oooSooooooSoooooS#ooo#ooooo
ooooooooooooSoooo#ooo#ooooo
```

## MIRAGE — complejo de investigación en el desierto

*Mediano · 72×72 m · giro 180° · 357 cajas · visual máx. 65 m*

**Concepto.** Bloque brutalista central con patio a cielo abierto, rodeado de explanadas de arena; galería subterránea (y = -4) bajo el bloque.

**Calles.**
- *Oeste/este*: campo de antenas (parábola sobre pedestal, mástiles, muretes) en un lado y cementerio de vehículos (camiones oxidados, contenedor, dunas, puesto de observación a 3 m con pretil y techo) en el otro; la simetría pone cada uno en un cuadrante distinto.
- *Centro*: bloque de hormigón con alas, mirillas y puertas desplazadas; patio interior (B) con jardineras y árbol seco.
- *Subterránea*: búnkeres de acceso en x ±22 bajan a la galería que cruza el mapa bajo el bloque.

**Hitos.** Obelisco del patio A/C, rótulo «INSTITUTO ESPEJISMO», parábolas, pilonos de hormigón, marquesina del parque móvil.

**Visuales.** Máx. 65 m; muros en ruinas, pilonos y bases de antena cortan los carriles perimetrales. Sol duro con polvo en suspensión.

**Spawns.** Parque móvil bajo marquesina (equipo 0 al sur, 1 al norte). FFA en bloque, galería, antenas, puesto y vehículos.

**Objetivos.** A (0,0,-16) patio sur, B (0,0,0) patio interior, C (0,0,16); HP en alas del bloque, puestos de observación y galería; bombas A (-22,0,20) y B (20,0,10) en el lado norte.

```
.................33.................
...........N...N.33.N...............
.........................N.3333.....
.....3333..................3333.....
....3........N....N....N.........N..
...N3...........................2...
...o3o..........................2...
222.......o......55.................
.oo.....22...................33..22.
........oo........C.....3...+....22.
..3........3...+.........22...22....
..3..3333....2........2..22...22....
..3...............................22
..3....33...############............
...o2o.33......2....+.o.........+...
...ooo...3+................22....o..
...+.....44..o..o..o..o.............
......uu...+..+...B.........uu......
......uu.............+...+..uu......
.............o..o..o..o..##.....+...
..o.+..22................3+...ooo...
.............o.+....2......33.o2o...
............############...33....3..
22...............................3..
....22...22..2.......+2....3333..3..
....22...22.......A.....3........3..
.22.....+..3..............oo........
.22..33...................22.....oo.
.................55......o.......222
...2..........................o3o...
...S...........................3.S..
.............S....S....S.......3....
.....3333..................3333.....
.....3333..S...S....S...............
.................33.....S...........
.................33.................
```

## BLACK CURRENT — plataforma petrolífera en tormenta

*Mediano · 64×70 m · giro 180° · 477 cajas · visual máx. 72 m (lluvia y niebla) · caer al mar = muerte*

**Concepto.** Tres módulos unidos sobre el mar (-6 m): alojamiento sur, módulo de proceso central, alojamiento norte. Cubiertas a 0, 4 y 8 m.

**Calles.**
- *Oeste*: puente a cota 0 → contenedor y tuberías → bajo la planta de perforación (4 m, torre de perforación roja) → zona de la grúa del otro lado.
- *Centro*: pasarela a 4 m desde la azotea del alojamiento hasta el anillo de la torre de control; sala de control en planta baja (B), sala del supervisor a 4 m y helipuerto a 8 m con dos escaleras.
- *Este*: puente a cota 0 → cubierta de tubos y grúa → bajo la planta de perforación este.

**Hitos.** Torre de perforación con baliza roja, grúa amarilla, helipuerto verde con «H», botes salvavidas naranjas, marcas de zona ámbar (sur) / azul (norte).

**Visuales.** Máx. ~72 m en diagonal a través del ventanal del comedor; la lluvia y la niebla (0.02) lo reducen en la práctica. La consola central de la sala alta corta la línea oeste-este a 4 m.

**Spawns.** Cubierta del alojamiento sur y comedor (equipo 0), simétrico al norte. FFA en proceso, anillo y plantas de perforación.

**Objetivos.** A (0,0,-11.5), B (0,0,0) sala de control, C (0,0,11.5); HP en helipuerto (8 m), sala de control, plantas de perforación y cubiertas de tubos; bombas A (-16,0,10.5) y B (20,0,12). Duelo 25×25 alrededor de la torre.

```
                                
    .2222.444444N444~..2222.    
    ......4~45544444~.N.....    
    .N....#~44444454~.....N.    
    .....No~44444444~..N....    
    ..333......44...........    
    ..333....N.44..N...2...N    
    .N.........44...........    
      ~.~      44        ~.~    
      ~.~      44        ~.~    
 ..............44.............. 
 .999......o...4C.....3333..+.o 
 .999...+.~444448##4+~......o.o 
 .999...22~4~~~~8~~~4~2.+...#.. 
 ~~~~~....~48+8898884~....~~4~~ 
 4++44....~4888888884~....44445 
 44444....~4888888884~....44445 
 44#444444448888B88844444444#44 
 54444....~4888888884~....444+4 
 54444....~4888888+84~....444+4 
 ~~4~~....~4888988884~....~~~~~ 
 ..#....+2~+~~~8~~~~4~22...999. 
 o.o......~44##844444~..+..999. 
 o.+..3333.....4A...o......999. 
 ..............44.............. 
    ~.~        44      ~.~      
    ~.~        44      ~.~      
    .S.........44..........S    
    ....o....S.44..S...333..    
    .....S.....44......333..    
    .......~44444444~o.S....    
    ..S....~45444444~#....S.    
    ......S~44444554~4......    
    .2222..~4444S44444.2222.    
                                
```

## CAMPO DE TIRO

*Práctica · 40×94 m · no está en la rotación MP · 59 cajas*

Zona de tiradores cubierta (z -9…0) con mostrador de 1 m en la línea de fuego (z = 0) y cabinas; siete calles de 4 m hasta el talud (z 79). Líneas de suelo y carteles a 10, 25, 50 y 75 m. 15 dianas en `RANGE_TARGETS` (11 fijas, 4 móviles: 3 en X y 1 en Z), `distance` medida desde la línea de fuego. Coberturas bajas/altas fuera de las calles centrales para practicar asomarse.

```
9999999999
9999999999
..........
..........
..........
..........
..........
..........
..........
..........
..........
..........
..........
..........
..........
..........
..........
..........
..........
..........
..........
.oooooooo.
..SSSSSSS.
..S..+..S.
```
