# shared/src/content — configuración de datos de ZERO FRONT

Todo el balance y contenido vive aquí (los tipos "contrato" están en `../types/content.ts`; los extra en `./types.ts`).
El motor no debe codificar valores de balance. Importar desde el barrel `./index` (o `@zf/shared/content/index`).
Todo es determinista: sin `Math.random`/`Date` en el ámbito de módulo; los generadores reciben semillas.

## Exports principales

| Archivo | Exports |
|---|---|
| `weapons.ts` | `WEAPONS` (18), `WEAPON_BY_ID`, `weaponDamageAt`, `bulletsToKill`, `shotsToKill`, `timeToKillMs` |
| `attachments.ts` | `ATTACHMENTS` (23), `ATTACHMENT_BY_ID`, `HIGHER_IS_BETTER` (dirección buena de cada stat), `modEffect` |
| `perks.ts` | `PERKS` (12, 3 categorías), `PERK_BY_ID` |
| `abilities.ts` | `ABILITIES` (8), `ABILITY_BY_ID` |
| `streaks.ts` | `STREAKS` (10), `STREAK_BY_ID` |
| `equipment.ts` | `EQUIPMENT` (11), `EQUIPMENT_BY_ID` |
| `modes.ts` | `MODES` (10), `MODE_BY_ID`, `MODE_PARAMS`, `DEFAULT_RULES`, `HARDCORE_PATCH`, `MUTATORS`, `resolveRules`, `GUN_GAME_PROGRESSION` |
| `scoring.ts` | `SCORE_VALUES`, `STREAK_POINTS_FROM_STREAKS_CAP`, `streakPointsFor`, `MEDALS` |
| `cosmetics.ts` | `OPERATORS`, `CAMOS`, `EMBLEMS`, `CARDS`, `GLOVES`, `DEFAULT_COSMETICS` |
| `progression.ts` | `MAX_LEVEL`, `MAX_PRESTIGE`, `xpForLevel`, `levelFromXp`, `WEAPON_MAX_LEVEL`, `weaponXpForLevel`, `weaponLevelFromXp`, `XP_VALUES`, `LEVEL_REWARDS`, `WEAPON_LEVEL_REWARDS`, `isUnlocked` |
| `challenges.ts` | `CHALLENGES`, `CHALLENGE_METRICS`, `generateDailyChallenges(seed)`, `generateWeeklyChallenges(seed)` |
| `classes.ts` | `CLASS_BUDGET`, `loadoutCost`, `validateLoadout`, `sanitizeLoadout`, `DEFAULT_CLASSES`, `MAX_CUSTOM_CLASSES`, `encodeLoadout`, `decodeLoadout` |
| `bots.ts` | `BOT_DIFFICULTY_PARAMS`, `BOT_DIFFICULTY_NAMES`, `BOT_PROFILES`, `BOT_NAMES` |
| `social.ts` | `QUICK_MESSAGES` |

## Convenciones

- Ids en inglés `snake_case` estables (se guardan en perfiles y códigos de clase); nombres y descripciones en español. El inglés está en el cliente (`client/src/localization/content.en.ts`), por id: al añadir o cambiar un texto aquí hay que hacerlo también allí (su test falla si falta un id).
- Los códigos de clase (`encodeLoadout`) usan **índices en los arrays** (`WEAPONS`, `ATTACHMENTS`, `CAMOS`, `EQUIPMENT`, `PERKS`, `ABILITIES`, `STREAKS`): solo se puede **añadir al final**, nunca reordenar ni borrar.
- Desbloqueo: elementos de jugador por `unlockLevel`; accesorios y camuflajes por nivel de arma (`unlockWeaponLevel`, 1 si falta). `isUnlocked(kind, id, ctx)`; con `ctx.weaponId` usa el nivel de esa arma. Los emblemas de prestigio exigen `unlockPrestige`.
- `unlockAll` (ctx o `rules.unlockAll`) desbloquea todo para validar, pero el id debe existir.
- Presupuesto de clase: `CLASS_BUDGET = 12`. Coste = arma primaria + secundaria + accesorios (1 c/u, máx. 5 por arma, 1 por ranura) + ventajas (1) + habilidad (1–2) + equipamiento (0–1). Las rachas son gratis. Las armas cuestan 3–4 (pistolas 1–2).
- Reglas `allowedWeaponClasses`: restringen por clase. Si ninguna arma de una ranura está permitida (p. ej. mutador "solo pistolas" => sin primaria) esa ranura queda **deshabilitada** y no se valida (`slotDisabledByRules`).
- `allowedWeapons`: lista de armas sueltas; se exige a la vez que la de clases. `equalLoadouts`: todos con la primera clase por defecto.
- `resolveRules(mode, overrides, mutators, hardcore)`: modo -> mutadores (el último gana si chocan) -> hardcore -> overrides explícitos.
- Accesorios: cada uno tiene ventajas y inconvenientes reales según `HIGHER_IS_BETTER` (tests lo verifican). Los multiplicadores son sobre `WeaponStats` (1.1 = +10%).
- Métricas de desafíos documentadas en `CHALLENGE_METRICS`; `killstreak_max` y `classes_used` son métricas de máximo/conjunto, no acumulativas (`MAX_METRICS`).

## Filosofía de balance

- Salud 100, regeneración tras 5 s. TTK rápido: AR 3–4 balas al torso de cerca (5 a larga distancia), SMG 3–4 (6 a larga), LMG 3–4, tácticas 2 ráfagas / 3 semi, pistolas 3–5 (magnum 3, cabeza = 1 disparo).
- Francotiradores de cerrojo: 1 disparo a torso/cabeza a cualquier distancia, 2 a extremidades. El semiautomático mata a 2 al torso, 1 a la cabeza.
- Escopetas: 8 perdigones, muerte de un disparo hasta 6 m (pump), inútiles más allá de ~18 m.
- Zonas: cabeza 1.3–1.6 (francotiradores 2.2–2.5, magnum 2.7), torso/estómago 1.0, extremidades 0.9.
- Armas pesadas (LMG, francotiradores) se mueven a 0.88–0.92; SMG/pistolas 1.0–1.05. ADS 130–450 ms.
- Rachas de puntos acumuladas con bajas por rachas valen 25% y máx. 200 por vida (`STREAK_POINTS_FROM_STREAKS_CAP`).
- Progresión: nivel 55 = 171 153 XP (~68 partidas de ~2500 XP); arma nivel 25 = 25 440 XP (~250 bajas).
- Bots: incluso `expert` tiene reacción >= 230 ms y error de puntería residual de 1.3°.

## Armas

TTK = tiempo hasta matar con todos los proyectiles impactando al torso a 0 m. "Disp." = disparos al torso / a la cabeza a 0 m.

| Arma | Clase | Modo | Daño→mín | Caída (m) | RPM | Cargador/Reserva | Disp. torso / cabeza | TTK (ms) | ADS (ms) | Mov. | Nivel | Coste |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| AX-14 | ar | auto | 30→22 | 18–45 | 680 | 30/150 | 4 / 3 | 265 | 210 | 0.96 | 1 | 3 |
| Kestrel V | ar | auto | 28→21 | 22–52 | 720 | 30/150 | 4 / 3 | 250 | 230 | 0.95 | 6 | 3 |
| Corvus C5 | ar | auto | 34→26 | 15–40 | 600 | 25/125 | 3 / 3 | 200 | 200 | 0.96 | 13 | 3 |
| Halcyon G3 | ar | auto | 36→28 | 20–50 | 520 | 20/100 | 3 / 2 | 231 | 240 | 0.93 | 38 | 3 |
| VX-9 | smg | auto | 26→17 | 10–28 | 900 | 32/160 | 4 / 3 | 200 | 150 | 1.04 | 2 | 3 |
| Nox S7 | smg | auto | 28→18 | 9–24 | 780 | 25/150 | 4 / 3 | 231 | 140 | 1.05 | 9 | 3 |
| Wraith 5 | smg | auto | 34→20 | 8–22 | 720 | 24/120 | 3 / 3 | 167 | 150 | 1.0 | 20 | 3 |
| Atlas R | sniper | bolt | 110→100 | 40–90 | 52 | 5/30 | 1 / 1 | 0 | 380 | 0.9 | 3 | 4 |
| Longinus SA-50 | sniper | semi | 75→55 | 35–80 | 150 | 10/40 | 2 / 1 | 400 | 330 | 0.92 | 30 | 4 |
| Striker M3 | shotgun | semi (pump) | 15x8→3 | 6–18 | 75 | 6/36 | 1 / 1 | 0 | 200 | 0.95 | 4 | 3 |
| Phantom 12 | shotgun | semi | 13x8→2 | 4–15 | 260 | 8/40 | 1 / 1 | 0 | 230 | 0.93 | 26 | 3 |
| Bastion LM-5 | lmg | auto | 28→22 | 20–50 | 620 | 100/200 | 4 / 3 | 290 | 400 | 0.88 | 4 | 4 |
| Anvil HG | lmg | auto | 34→26 | 18–45 | 520 | 75/150 | 3 / 3 | 231 | 450 | 0.88 | 18 | 4 |
| Vectoris | tactical | burst x3 | 22→18 | 25–60 | 700 | 24/120 | 5 bal. (2 ráf.) / 4 | 457 | 230 | 0.95 | 3 | 3 |
| Sentinel SD-8 | tactical | semi | 42→34 | 35–80 | 240 | 12/60 | 3 / 2 | 500 | 250 | 0.93 | 23 | 3 |
| Sparrow P9 | pistol | semi | 24→17 | 12–30 | 380 | 15/75 | 5 / 3 | 632 | 140 | 1.05 | 1 | 1 |
| Raven K2 | pistol | auto | 20→13 | 8–22 | 950 | 20/100 | 5 / 4 | 253 | 130 | 1.05 | 11 | 1 |
| Hades 44 | pistol | semi | 38→30 | 15–40 | 160 | 6/36 | 3 / 1 | 750 | 170 | 1.0 | 15 | 2 |
