# Audio con ElevenLabs: lista de generación e integración

El sonido del juego es síntesis por código, con [grabaciones CC0](AUDIO_CC0.md) en disparos y algunos impactos. Esta lista define las grabaciones que la sustituyen: nombre de archivo,
duración, prompt listo para pegar y valores de mezcla. **Con ElevenLabs no hay ningún audio generado;** el motor los
carga en cuanto existan (ver [Integración](#integración-en-el-motor)).

Contexto usado en los prompts: combate moderno en recintos industriales y urbanos (fundición, azoteas, base nevada, terminal,
desierto y puerto con lluvia) y las siete familias de armas de `shared/src/content/weapons.ts`.

## Cómo generar

- **Efectos:** modelo `eleven_text_to_sound_v3`, *prompt influence* `0.6`; en los bucles, `0.4` y *loop* activado.
- **Tomas:** cada generación da varias. Se numeran `_01`, `_02`… detrás del nombre: `rifle_shot` → `rifle_shot_01.mp3` … `rifle_shot_04.mp3`.
- **Mínimo útil:** 3 tomas buenas por sonido. Descarta las que traigan dos disparos o pasos, música, voces o silencio inicial largo.
- **Coste:** unos 10 créditos por segundo y toma (estimación del propio conector: 60 créditos por 4 tomas de 1,5 s).
  Los 104 efectos suman 370 tomas y unos 5.000 créditos; las voces y la música van aparte.
- **Orden:** armas, pasos, impactos, recargas, explosiones, ambiente y, al final, lo demás. Si los créditos se acaban, lo que más se oye ya está hecho.

En las tablas, **Vol.** es la ganancia de partida en el motor (0 a 1, con el archivo normalizado a −0,5 dBFS de pico) y **Tono**, la variación
aleatoria en cada reproducción. Son los valores que usa hoy la síntesis: hay que reajustarlos de oído con las grabaciones.

## 1. Disparos

Una grabación por familia; cada arma la reproduce algo más grave o aguda según su `sound.pitch`, así que las 18 armas suenan distintas.

| Archivo | s | Tomas | Vol. | Tono | Prompt |
|---|---|---|---|---|---|
| `rifle_shot` | 2 | 4 | 0.9 | ±5 % | `One single 5.56 assault rifle gunshot outdoors in an urban street, violent punchy crack, heavy low-end thump, echo slapping off concrete buildings, raw field recording, only one shot` |
| `smg_shot` | 1.5 | 4 | 0.85 | ±5 % | `One single 9mm submachine gun shot outdoors in an urban street, tight snappy crack, light low-end punch, short concrete echo, raw field recording, only one shot` |
| `sniper_shot` | 3 | 4 | 1.0 | ±4 % | `One single .50 caliber sniper rifle gunshot outdoors, enormous blast, sharp supersonic crack, chest-hitting bass, long rolling echo fading across the city, raw field recording, only one shot` |
| `shotgun_shot` | 2 | 4 | 0.95 | ±5 % | `One single 12 gauge shotgun blast outdoors in an urban street, thick explosive boom, gritty midrange, heavy bass, concrete echo, raw field recording, only one shot` |
| `lmg_shot` | 2 | 4 | 0.95 | ±5 % | `One single 7.62 machine gun shot outdoors in an urban street, deep heavy bark, thick low end, metallic receiver rattle, concrete echo, raw field recording, only one shot` |
| `pistol_shot` | 1.5 | 4 | 0.8 | ±5 % | `One single 9mm pistol gunshot outdoors in an urban street, sharp dry pop, quick slide snap, short slapback echo, raw field recording, only one shot` |
| `magnum_shot` | 2 | 4 | 0.95 | ±4 % | `One single .44 magnum revolver gunshot outdoors in an urban street, massive booming crack, heavy bass kick, ringing steel, concrete echo, raw field recording, only one shot` |
| `rifle_shot_indoor` | 1.5 | 4 | 0.9 | ±5 % | `One single 5.56 rifle gunshot inside a concrete warehouse, deafening crack, dense hard wall reflections, metallic room ring, raw recording, only one shot` |
| `light_shot_indoor` | 1.5 | 4 | 0.8 | ±5 % | `One single 9mm gunshot inside a concrete room, sharp loud pop, dense short wall reflections, raw recording, only one shot` |
| `heavy_shot_indoor` | 2 | 4 | 1.0 | ±4 % | `One single large caliber gunshot inside a concrete warehouse, crushing bass blast, dense hard reflections, dark booming decay, raw recording, only one shot` |
| `rifle_suppressed` | 1 | 4 | 0.8 | ±5 % | `One single suppressed 5.56 rifle shot, muffled dull thump, short gas hiss, clear metallic bolt clack, close-mic, dry, only one shot` |
| `light_suppressed` | 0.8 | 4 | 0.7 | ±5 % | `One single suppressed 9mm pistol shot, soft muted thud, brief air puff, metallic slide click, close-mic, dry, only one shot` |
| `heavy_suppressed` | 1.2 | 4 | 0.85 | ±4 % | `One single suppressed sniper rifle shot, deep muffled thump, airy gas release, low rumble tail, close-mic, only one shot` |
| `rifle_distant` | 3 | 3 | 1.0 | ±5 % | `One single rifle gunshot heard from very far away across a city, soft dull thud, no sharp crack, rolling echo between buildings, only one shot` |
| `light_distant` | 2 | 3 | 0.8 | ±5 % | `One single small caliber gunshot heard from far away across a city, faint dull pop, soft echo, only one shot` |
| `heavy_distant` | 4 | 3 | 1.0 | ±4 % | `One single heavy caliber gunshot heard from very far away, deep muffled boom, long rolling thunder-like echo, only one shot` |
| `bolt_cycle_auto` | 0.5 | 4 | 0.4 | ±3 % | `Automatic rifle bolt cycling once, crisp steel clack, spring snap, close-up foley, studio dry` |
| `bolt_cycle_manual` | 1.2 | 4 | 0.45 | ±3 % | `Bolt-action sniper rifle cycled by hand, bolt lifted, pulled back, pushed forward and locked, heavy oiled steel, close-up foley, studio dry` |

Reparto de las tomas compartidas: `rifle_*` para fusiles y ametralladoras ligeras; `light_*` para subfusiles y pistolas;
`heavy_*` para francotiradores, escopetas y revólver.

**Reverberación:** 12 % de envío, no más. Las tomas ya traen eco de calle o de nave, y con un envío mayor sonaría doble.

## 2. Recargas, manejo y casquillos

Seco y cercano, sin reverberación propia: el motor la añade según la sala. En los casquillos, retardo de 0,38 a 0,54 s tras el disparo.

| Archivo | s | Tomas | Vol. | Tono | Prompt |
|---|---|---|---|---|---|
| `reload_mag_out` | 0.6 | 4 | 0.7 | ±3 % | `Rifle magazine ejected, release button click, polymer magazine sliding out of steel, close-up foley, studio dry` |
| `reload_mag_in` | 0.6 | 4 | 0.8 | ±3 % | `Full rifle magazine slapped firmly into place, solid metallic lock click, close-up foley, studio dry` |
| `reload_bolt_pull` | 0.5 | 4 | 0.75 | ±3 % | `Rifle charging handle pulled back, steel sliding on steel, spring tension, close-up foley, studio dry` |
| `reload_bolt_release` | 0.5 | 4 | 0.8 | ±3 % | `Rifle bolt released slamming forward, hard metallic clack, close-up foley, studio dry` |
| `reload_shell_insert` | 0.5 | 4 | 0.7 | ±3 % | `Single shotgun shell pushed into a tube magazine, plastic scrape, spring click, close-up foley, studio dry` |
| `reload_chamber` | 0.8 | 4 | 0.8 | ±3 % | `Rifle racked once to chamber a round, bolt back and slammed forward, heavy steel, close-up foley, studio dry` |
| `dry_fire` | 0.5 | 3 | 0.7 | ±3 % | `Empty rifle trigger pull, single dry hammer click, close-up foley, studio dry` |
| `weapon_switch` | 0.8 | 4 | 0.65 | ±3 % | `Soldier swapping weapons, nylon sling whip, rifle rattle, hand gripping polymer, close-up foley, studio dry` |
| `ads_move` | 0.5 | 4 | 0.45 | ±5 % | `Rifle raised quickly to the shoulder, short thick fabric rustle, faint sling buckle tick, close-up foley, studio dry` |
| `inspect_cloth` | 0.8 | 3 | 0.5 | ±3 % | `Gloved hands turning a rifle, soft glove friction and jacket rustle, close-up foley, studio dry` |
| `inspect_metal` | 0.6 | 3 | 0.55 | ±3 % | `Rifle handled gently, small loose metal parts clicking, close-up foley, studio dry` |
| `melee_swoosh` | 0.5 | 4 | 0.7 | ±5 % | `Fast heavy rifle butt swing, low airy whoosh with sleeve fabric, close-mic, dry` |
| `melee_hit` | 0.5 | 4 | 0.9 | ±5 % | `Rifle butt striking a padded tactical vest, dull heavy thud, gear rattle, close-mic, dry` |
| `grenade_pin` | 0.6 | 3 | 0.6 | ±3 % | `Grenade pin pulled out, metal ring scrape, safety lever pinging off, close-up foley, studio dry` |
| `casing_hard` | 1 | 4 | 0.3 | ±5 % | `One brass bullet casing dropping on concrete, bright metallic ting, few quick bounces, short roll, close-mic, dry` |
| `casing_metal` | 1 | 4 | 0.3 | ±5 % | `One brass bullet casing dropping on a steel plate, ringing metallic bounces, close-mic, dry` |
| `casing_wood` | 0.8 | 4 | 0.3 | ±5 % | `One brass bullet casing dropping on wooden planks, hollow light taps, close-mic, dry` |
| `casing_soft` | 0.5 | 4 | 0.3 | ±5 % | `One brass bullet casing landing on loose dirt, tiny muted thud, close-mic, dry` |
| `casing_water` | 0.5 | 4 | 0.3 | ±5 % | `One brass bullet casing dropping into a shallow puddle, small plop, close-mic, dry` |
| `casing_hull` | 0.8 | 3 | 0.34 | ±5 % | `One empty plastic shotgun shell dropping on concrete, hollow plastic bounces with brass tick, close-mic, dry` |

## 3. Pasos y movimiento

Cuatro tomas por suelo, sin repetir la anterior, y encima una capa de equipo (`gear_*`). Tono ±5 % y volumen ±10 %.
**Reverberación:** 12 % de cerca; el motor la sube sola con la distancia.

| Archivo | s | Tomas | Vol. | Tono | Prompt |
|---|---|---|---|---|---|
| `step_concrete` | 0.5 | 4 | 0.55 | ±5 % | `One single footstep, heavy military combat boot walking on dry asphalt, gritty rubber sole, close-mic, dry, only one step` |
| `sprint_concrete` | 0.5 | 4 | 0.8 | ±5 % | `One single running footstep, heavy combat boot pounding hard on asphalt, gritty scuff, close-mic, dry, only one step` |
| `step_metal` | 0.5 | 4 | 0.4 | ±5 % | `One single footstep, heavy combat boot on a steel walkway, low hollow metallic thud, close-mic, dry, only one step` |
| `sprint_metal` | 0.5 | 4 | 0.43 | ±5 % | `One single running footstep, heavy combat boot pounding a steel walkway, loud hollow clang, close-mic, dry, only one step` |
| `step_gravel` | 0.5 | 4 | 0.55 | ±5 % | `One single footstep, heavy combat boot crunching on loose gravel, small stones shifting, close-mic, dry, only one step` |
| `sprint_gravel` | 0.5 | 4 | 0.8 | ±5 % | `One single running footstep, heavy combat boot digging hard into loose gravel, stones scattering, close-mic, dry, only one step` |
| `step_dirt` | 0.5 | 4 | 0.55 | ±5 % | `One single footstep, heavy combat boot on packed dirt, soft low thud, light grit, close-mic, dry, only one step` |
| `sprint_dirt` | 0.5 | 4 | 0.8 | ±5 % | `One single running footstep, heavy combat boot hitting packed dirt, deep thump, loose soil spray, close-mic, dry, only one step` |
| `step_wood` | 0.5 | 4 | 0.55 | ±5 % | `One single footstep, heavy combat boot on old wooden planks, hollow knock, slight creak, close-mic, dry, only one step` |
| `sprint_wood` | 0.5 | 4 | 0.66 | ±5 % | `One single running footstep, heavy combat boot pounding wooden planks, loud hollow knock, close-mic, dry, only one step` |
| `step_water` | 0.5 | 4 | 0.55 | ±5 % | `One single footstep, heavy combat boot stepping in a shallow puddle, wet splash over asphalt, close-mic, dry, only one step` |
| `sprint_water` | 0.6 | 4 | 0.8 | ±5 % | `One single running footstep, heavy combat boot stomping through a puddle, big splash, falling droplets, close-mic, dry, only one step` |
| `step_snow` | 0.5 | 4 | 0.55 | ±5 % | `One single footstep, heavy combat boot compressing dry snow, dense creaking crunch, close-mic, dry, only one step` |
| `sprint_snow` | 0.5 | 4 | 0.8 | ±5 % | `One single running footstep, heavy combat boot punching into deep snow, fast crunch, close-mic, dry, only one step` |
| `step_sand` | 0.5 | 4 | 0.55 | ±5 % | `One single footstep, heavy combat boot sinking in dry sand, soft grainy hiss, close-mic, dry, only one step` |
| `sprint_sand` | 0.5 | 4 | 0.8 | ±5 % | `One single running footstep, heavy combat boot kicking dry sand, muffled thump, grain spray, close-mic, dry, only one step` |
| `step_glass` | 0.5 | 4 | 0.4 | ±5 % | `One single footstep, heavy combat boot crushing broken glass on concrete, crisp shards cracking, close-mic, dry, only one step` |
| `sprint_glass` | 0.5 | 4 | 0.43 | ±5 % | `One single running footstep, heavy combat boot smashing broken glass on concrete, sharp crunch, close-mic, dry, only one step` |
| `step_tile` | 0.5 | 4 | 0.5 | ±5 % | `One single footstep, heavy combat boot on ceramic floor tiles, hard flat tap, close-mic, dry, only one step` |
| `sprint_tile` | 0.5 | 4 | 0.53 | ±5 % | `One single running footstep, heavy combat boot slapping ceramic floor tiles, hard impact, close-mic, dry, only one step` |
| `gear_stealth` | 0.5 | 4 | 0.13 | ±5 % | `Soldier moving slowly, very faint thick fabric rub, close-mic, dry` |
| `gear_walk` | 0.5 | 4 | 0.2 | ±5 % | `Soldier taking one step, tactical vest shift, nylon strap creak, faint pouch rattle, no footstep, close-mic, dry` |
| `gear_sprint` | 0.5 | 4 | 0.55 | ±5 % | `Soldier running, one quick tactical vest bounce, magazines and buckles rattling, no footstep, close-mic, dry` |
| `jump` | 0.5 | 4 | 0.45 | ±5 % | `Soldier jumping, boot push off, quick jacket and vest rustle, close-mic, dry` |
| `land_soft` | 0.5 | 4 | 0.8 | ±5 % | `Soldier landing from a small jump, two boots thud, vest rattle, close-mic, dry` |
| `land_hard` | 0.8 | 4 | 0.85 | ±5 % | `Soldier landing hard from a height, heavy double boot slam, gear crashing, close-mic, dry` |
| `mantle` | 0.8 | 4 | 0.5 | ±5 % | `Soldier climbing over a wall, gloves grabbing concrete, heavy fabric scrape, gear knock, close-mic, dry` |
| `slide_hard` | 1 | 3 | 0.55 | ±5 % | `Soldier sliding on asphalt, rough fabric and boot scrape slowing down, close-mic, dry` |
| `slide_soft` | 1 | 3 | 0.55 | ±5 % | `Soldier sliding on loose dirt, gritty drag, small stones rolling, close-mic, dry` |
| `slide_metal` | 1 | 3 | 0.55 | ±5 % | `Soldier sliding on a steel floor, metallic scrape, hollow vibration, close-mic, dry` |
| `slide_wood` | 1 | 3 | 0.55 | ±5 % | `Soldier sliding on wooden planks, dry fabric drag, hollow knocks, close-mic, dry` |
| `slide_water` | 1 | 3 | 0.55 | ±5 % | `Soldier sliding through a shallow puddle, long wet splash, close-mic, dry` |

## 4. Impactos de bala y explosiones

Impactos: máximo 32 m de alcance. **Reverberación:** la normal del motor en impactos; en explosiones, el mínimo (12 %), porque la toma ya trae cola.

| Archivo | s | Tomas | Vol. | Tono | Prompt |
|---|---|---|---|---|---|
| `impact_metal` | 0.8 | 4 | 0.8 | ±5 % | `One bullet hitting a steel plate, hard clang, high whining ricochet, close-mic, dry, only one hit` |
| `impact_concrete` | 0.7 | 4 | 0.8 | ±5 % | `One bullet hitting a concrete wall, sharp stone crack, dust burst, small debris falling, close-mic, dry, only one hit` |
| `impact_wood` | 0.6 | 4 | 0.8 | ±5 % | `One bullet hitting a wooden plank, dry splintering crack, chips flying, close-mic, dry, only one hit` |
| `impact_dirt` | 0.5 | 4 | 0.8 | ±5 % | `One bullet hitting packed dirt, dull punchy thud, soil spray, close-mic, dry, only one hit` |
| `impact_gravel` | 0.6 | 4 | 0.8 | ±5 % | `One bullet hitting loose gravel, sharp crack, stones scattering, close-mic, dry, only one hit` |
| `impact_sand` | 0.5 | 4 | 0.8 | ±5 % | `One bullet hitting dry sand, muffled puff, grain spray, close-mic, dry, only one hit` |
| `impact_snow` | 0.5 | 4 | 0.8 | ±5 % | `One bullet hitting packed snow, soft dense thump, close-mic, dry, only one hit` |
| `impact_water` | 0.6 | 4 | 0.8 | ±5 % | `One bullet hitting water, fast sharp splash, close-mic, dry, only one hit` |
| `impact_glass` | 0.8 | 4 | 0.8 | ±5 % | `One bullet hitting a glass pane, bright shatter, shards falling, close-mic, dry, only one hit` |
| `impact_tile` | 0.6 | 4 | 0.8 | ±5 % | `One bullet hitting ceramic tiles, brittle crack, shards clattering, close-mic, dry, only one hit` |
| `body_hit` | 0.5 | 4 | 0.85 | ±5 % | `One bullet hitting a kevlar tactical vest, dull dense thud, fabric snap, close-mic, dry, only one hit` |
| `armor_hit` | 0.5 | 4 | 0.75 | 0 | `One bullet hitting a ceramic body armor plate, hard cracking knock, close-mic, dry, only one hit` |
| `grenade_bounce_hard` | 0.6 | 4 | 0.7 | ±5 % | `One hand grenade bouncing once on concrete, heavy solid metal clunk, close-mic, dry` |
| `grenade_bounce_metal` | 0.6 | 4 | 0.7 | ±5 % | `One hand grenade bouncing once on a steel plate, heavy ringing clank, close-mic, dry` |
| `grenade_bounce_wood` | 0.6 | 4 | 0.7 | ±5 % | `One hand grenade bouncing once on wooden planks, heavy hollow knock, close-mic, dry` |
| `grenade_bounce_soft` | 0.5 | 4 | 0.7 | ±5 % | `One hand grenade landing on soft dirt, heavy muted thud, close-mic, dry` |
| `grenade_bounce_water` | 0.6 | 4 | 0.7 | ±5 % | `One hand grenade falling into shallow water, heavy plunk, close-mic, dry` |
| `explosion_frag` | 4 | 4 | 1.0 | ±5 % | `One fragmentation grenade explosion outdoors, violent sharp blast, deep sub bass, debris raining on concrete, long urban echo, raw field recording` |
| `explosion_incendiary` | 4 | 3 | 0.9 | ±5 % | `One incendiary grenade bursting, glassy pop, sudden whoosh of fire, roaring flames, raw field recording` |
| `explosion_flash` | 2 | 3 | 0.95 | ±5 % | `One flashbang detonating, extremely sharp loud bang, very short, hard concrete reflections, raw recording` |
| `explosion_smoke` | 3 | 3 | 0.6 | ±5 % | `One smoke grenade going off, small pop, strong pressurized gas hiss, close-mic, dry` |

`explosion_flash` sirve también para la granada aturdidora. PEM, habilidades, rachas e interfaz siguen siendo síntesis: son sonidos electrónicos.

## 5. Ambiente

Bus `ambient`, siempre unos 17 dB por debajo del disparo propio. **Sin reverberación ni variación de tono en los bucles.**
Bajo techo, el motor ya los baja 7 dB y les quita agudos.

| Archivo | s | Tomas | Vol. | Tono | Prompt |
|---|---|---|---|---|---|
| `ambient_foundry` | 20 | 1 | 0.57 | 0 | `Desolate industrial warzone ambience, wind through broken factory buildings, faint low rumble far away, distant metal creaks, no music, no voices, seamless loop` |
| `ambient_skyline` | 20 | 1 | 0.23 | 0 | `High rooftop ambience above an abandoned city, steady wind, very faint far away sirens, no music, no voices, seamless loop` |
| `ambient_whiteout` | 20 | 1 | 0.21 | 0 | `Blizzard at a remote arctic base, cold howling wind, fine snow hiss, no music, no voices, seamless loop` |
| `ambient_terminal` | 20 | 1 | 0.36 | 0 | `Abandoned transport terminal ambience, large empty hall tone, soft ventilation hum, distant wind, no music, no voices, seamless loop` |
| `ambient_mirage` | 20 | 1 | 0.22 | 0 | `Desert village ambience, dry warm wind, light sand blowing on walls, faint distant rumble, no music, no voices, seamless loop` |
| `ambient_blackcurrent` | 20 | 1 | 0.3 | 0 | `Rainy night at an industrial harbor, steady rain on concrete and steel, water lapping, low ship hum, no music, no voices, seamless loop` |
| `amb_hum_loop` | 10 | 1 | 0.2 | 0 | `Quiet indoor electrical hum, old fluorescent lights and distant ventilation, seamless loop` |
| `amb_gust` | 4 | 2 | 0.18 | ±8 % | `One gust of wind passing through a broken window, soft rise and fall` |
| `amb_bird` | 2 | 3 | 0.15 | ±8 % | `Single crow calling twice, far away outdoors, slight echo` |
| `amb_city` | 5 | 2 | 0.18 | ±8 % | `Very distant muffled artillery rumble beyond a city, low and soft` |
| `amb_creak` | 2 | 3 | 0.35 | ±8 % | `Large rusty metal structure creaking slowly in the wind, distant` |
| `amb_drip` | 1 | 3 | 0.2 | ±8 % | `Single water drip falling into a puddle inside an empty concrete building, echo` |
| `thunder` | 6 | 2 | 0.9 | ±10 % | `One distant thunder clap, deep rolling rumble slowly fading` |

## 6. Voces tácticas

Modelo `eleven_v4`, voz **Álvaro** (`3xATW5paiEuC6JI5e3fg`, español de España, joven), 2 tomas por frase. Está elegida por su
descripción, sin escucharla: si le falta tensión, prueba **ALCAR** (`hyNQoer8UTzqD00Z2eMq`, grave y con fuerza, acento latino).

| Archivo | Cuándo suena | Texto para pegar |
|---|---|---|
| `voice_reload` | Recarga propia o de un compañero cercano | `[shouting] [breathless] ¡Recargando!` |
| `voice_contact` | Mensaje rápido «Enemigo aquí» | `[shouting] [tense] ¡Contacto al frente!` |
| `voice_grenade_out` | El jugador lanza una granada | `[shouting] ¡Granada va!` |
| `voice_grenade_in` | Granada enemiga cerca | `[shouting] [panicked] ¡GRANADA! ¡A cubierto!` |
| `voice_enemy_down` | Baja confirmada | `[tense] [breathless] Enemigo abatido.` |
| `voice_man_down` | Cae un compañero cercano | `[shouting] [tense] ¡Hombre caído!` |
| `voice_low_ammo` | Mensaje rápido «Necesito munición» | `[tense] ¡Necesito munición!` |
| `voice_help` | Mensaje rápido «Necesito ayuda» | `[shouting] ¡Necesito ayuda! ¡Cubridme!` |
| `voice_move` | Inicio de ronda | `[tense] Vamos, vamos. ¡Moveos!` |

**Filtro de radio:** no lo pidas en el prompt, porque la voz lo lee o lo interpreta. Aplícalo en el motor: paso alto a 350 Hz, paso bajo a
3.200 Hz, realce de +4 dB en 1,8 kHz, saturación suave y estática a −30 dB, con un clic de emisora al abrir y otro al cerrar.

**Mezcla:** volumen 0.7, tono ±2 %, sin reverberación si llega por radio; en 3D, la normal del motor. No repitas la misma frase antes de 8 s ni solapes dos.
Las frases están solo en español: con el juego en inglés no deberían sonar.

## 7. Música

El conector instalado no genera música. Hazla en la web de ElevenLabs (Eleven Music) o añade el conector completo (`https://api.elevenlabs.io/v1/mcp`).

| Archivo | s | Vol. | Prompt |
|---|---|---|---|
| `music_menu` | 90 | 0.7 | `Dark minimalist military thriller menu theme, slow deep war drums far apart, tense analog synth drone, low bowed cellos and double basses, cold and restrained, 60 bpm, instrumental, no melody, no choir, loopable` |
| `music_tension` | 60 | 0.35 | `Dark tactical military thriller underscore, low pulsing sub bass, subtle metallic tension, quiet evolving drone, no drums, no melody, instrumental, loopable` |
| `music_round_end` | 30 | 0.45 | `Tactical countdown underscore, low heartbeat-like bass pulse slowly tightening, thin high string tension, muted metallic ticks, no melody, instrumental, loopable` |

Bus `music`, sin reverberación ni variación de tono. Fundidos de 1,5 s al entrar y 3 s al salir. La música de partida debe quedar unos 20 dB por debajo
del disparo propio, para no tapar los pasos. `music_tension` y `music_round_end` son pistas nuevas: hoy el juego solo tiene música de menú.

## Integración en el motor

1. **Dejar las tomas** en `art/audio-raw/` con los nombres de las tablas (`rifle_shot_01.mp3`, `rifle_shot_02.mp3`…; valen MP3, WAV y OGG).
2. **Prepararlas** con `tools/audio/prepare.py`. Usa el Python de Blender, que ya trae lo necesario para leer y escribir audio:

   ```
   "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup -P tools/audio/prepare.py -- art/audio-raw
   ```

   Recorta silencios, pasa a mono (salvo ambiente y música), cierra los bucles, normaliza a −0,5 dBFS y escribe `client/public/audio/*.ogg` (Opus)
   y la lista `client/src/audio/samples.generated.ts`. Avisa de tomas con un posible segundo golpe: escúchalas y borra las malas de `art/audio-raw/` antes de repetir.
   Cada pasada sustituye solo los sonidos que haya en la carpeta; los demás se quedan como estaban.
3. **Nada más:** el motor usa cada grabación que figure en la lista y mantiene la síntesis para el resto. Se puede sustituir sonido a sonido.

Cómo se usan:

- **Disparos.** La toma se corta en dos: los primeros 180 ms son el golpe y el resto, la cola. Así las ráfagas siguen apagando la cola del disparo anterior.
  Volumen por familia y tono de referencia, en `client/src/audio/samples.ts`; los demás volúmenes, en `client/src/audio/synth/registry.ts`.
- **Eco.** Las tomas CC0 actuales son secas, y el motor les añade el golpe grave y la cola de la síntesis. Los prompts de disparo piden eco de calle: si se
  sustituyen, hay que quitar esas dos capas en `playWeaponShot` (`SHOT_PUNCH_UNDER`) y la corrección de volumen de `SAMPLE_GAIN`.
- **Safari antiguo** (anterior a 18.4) no lee Opus en Ogg: ahí sigue sonando la síntesis.

Pendiente hasta tener las grabaciones:

- Las voces y las dos pistas de partida necesitan claves en `soundKeys.ts` y su disparador en `client/src/game/feedback.ts`. Mientras no los tengan,
  `samples.test.ts` falla si se añaden sus archivos.
- Reajustar volúmenes de oído, y los márgenes de tono y de número de capas que comprueba `tests/e2e/audio.spec.ts`, pensados para la síntesis.
- Registrar los archivos en `LICENSES.md`, como exige ese documento.

## Licencia

La cuenta conectada es gratuita. Las páginas de ElevenLabs no coinciden sobre lo que eso permite: la de voz habla de uso no comercial con atribución; las de
efectos dicen que incluyen uso comercial, también con atribución. Antes de publicar o monetizar el juego, comprueba los
[términos de uso](https://elevenlabs.io/terms-of-use) y, para la música, sus [condiciones por plan](https://elevenlabs.io/music-terms).
