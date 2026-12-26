# client/src/ui — API para el agente de integración

UI DOM/CSS sin framework. Estilos en `ui/styles.css` (importado por `main.ts`). Textos vía `t()` (`localization/`, es por defecto).

## Servicios (`core/services.ts`)
Registrar implementaciones reales (cada `register*` notifica a la UI):

| Función | Interfaz | Notas |
|---|---|---|
| `registerRoomService(impl)` | `RoomService.connect(code, JoinRequest) -> Promise<RoomSession>` | Sin registrar: error "no disponible". Con `?mock=1` en DEV se usa `MockRoomSession` (`core/mockRoom.ts`, etiquetado DEV MOCK). |
| `registerGameLauncher(impl)` | `GameLauncher { startTraining, startRange, enterMatch, leaveGame, real? }` | **Poner `real: true`**; si no, la UI muestra el aviso "en desarrollo" (`ui/launch.ts`). |
| `registerAudioService(impl)` | `AudioService` | Por defecto adaptador a `audio/AudioEngine` (carga diferida; `getAudioEngine()` en `core/adapters.ts`). |
| `registerSceneService(impl)` | `SceneService` | Por defecto `createSceneAdapter()`: busca `MenuScene` en `render/**` y `createGameEngine`; si falla, fondo CSS. `getGameEngine()` expone el motor. |

`RoomSession`: `you, isAdmin, lobby, on(lobby|chat|error|kicked|closed|start|end|connection), hostAction, setReady, setTeam, chat(text, 'lobby'|'team'), vote, startVote?, sendRtc?, offline?, setLoadout, setCosmetics, leave, ping, connectionState`.
- Evento `start` => la UI llama a `GameLauncher.enterMatch(session)`.
- Evento `end` `{ result: MatchResult|null }` => la UI muestra el resumen (`showEndOfMatch`).
- `TrainingOptions { mapId, modeId, rules, botCount, botDifficulty, mutators }`, `RangeOptions { weaponId?, attachments?, camo?, compare? }`.
- Rutas `#/range?weapon=ax14&compare=vx9`: la pantalla del campo de tiro llama a `startRange`.

## Entrar/salir de partida
```ts
import { enterGameUi } from './ui/gameLayer';
const ui = enterGameUi();      // oculta menús (body.in-game), crea Hud + GameOverlays en #game-layer
ui.hud.update(frame);          // cada frame
ui.dispose();                  // vuelve al menú
```
Estado persistente: `core/state.ts` (`getSettings`, `getProfile`, `activeClass()`, `unlockCtx()`, `weaponLevels()`, `saveRangeRecord`...). Ajustes en vivo: `stateEvents.on('settings', ...)`; el HUD recibe `hud.applySettings(settings)`.

## Hud (`ui/hud/hud.ts`)
`new Hud(parent)`; `update(frame: HudFrame)` solo toca el DOM si cambian valores.

`HudFrame`: `mode?('full'|'reduced'|'limited')`, `health{hp,max,armor,effects[]}`, `ability{label,cooldown 0..1 restante,ready}|null`, `weapon{name,mag,reserve,magMax,reloading,infinite?}`, `lethal/tactical{label,count}|null`, `streaks[3]{id,name,icon,progress,ready}|null`, `score{ally,enemy,limit,timeMs(-1=sin límite),teams}`, `objective?{zones[{id,label,owner:'ally'|'enemy'|'neutral',progress,contested}],text,rounds{ally,enemy}}`, `crosshair{spreadPx,visible}` (poner `visible=false` al apuntar con óptica), `yaw` (rad; brújula/minimapa), `minimap?{self,allies,enemies(solo detectados legítimamente),objectives,markers,rotating,jammed}`, `prompt?{key,text,progress?}`, `spectator?{name}`.

Minimapa: `hud.setMinimapBase(canvas, (x,z) => ({u,v}))` (imagen cenital + conversión mundo->píxel; ver `render/minimap.ts`). El giro está en `hud/minimapView.ts`: delante queda siempre arriba.

Eventos: `killfeed({killer,victim,weapon,headshot,killerSide,victimSide,self?})`, `hitmarker('normal'|'headshot'|'kill')`, `scorePopup(amount, reason)`, `damageIndicator(angleRad relativo a la vista)`, `grenadeNearby(angle, label)`, `soundIndicator(angle, loudness)` (accesibilidad), `medal(name)`, `banner(text, sub?)`, `notification(text)`, `subtitle(text|null)`, `killConfirm(name)`, `setMode()`.

## Overlays (`ui/overlays/gameOverlays.ts`, `GameOverlays`)
- `showScoreboard(sb: Scoreboard, myId, {modeName,mapName,teams,limit?})` / `hideScoreboard()` (Tab).
- `showDeath(DeathInfo, {onChangeClass,onSkipKillcam})`, `updateDeath(respawnMs)`, `hideDeath()`; `showKillcam({killerName,weaponId,distance,headshot}, onSkip)` (solo etiquetas; el replay 3D es del integrador).
- `showPause({onResume,onSettings,onChangeClass,onLeave})`; para ajustes en pausa usar `buildSettingsPanel()` de `ui/screens/settings.ts` en un `modal()`.
- `chat: ChatBox` (`open('lobby'|'team')`, `add(name,text,channel)`, `onSend`, `onFocusChange` para soltar/retomar controles).
- `showQuickWheel(onPick(index))` (índice en `QUICK_MESSAGES`), `showTacticalMap({map,toWorld,onPick(x,z),onCancel})`.
- `setConnection(state)` (banner de reconexión), `toggleDiagnostics()` + `updateDiagnostics(DiagData)` (F3).
- Fin de partida: `showEndOfMatch(result, myId, {xpAward?, onBestPlay, vote, onVote, rematchMs, onRematch, mapNames})` aplica la progresión (`finalizeMatch`, idempotente) y devuelve `{close, updateVote, setRematch}`. Partidas `modeId==='training'` o `ranked===false` no tocan nivel ni estadísticas: las locales van a `profile.training` y las en línea a `profile.unranked`.

## Progresión (`progression/apply.ts`)
`applyMatchResult(profile, result, myId, xpAward?)` -> `{profile, report}`; `computeXpBreakdown`, `applyPrestige`, `dailyChallenges(now)`, `weeklyChallenges(now)`.

## Ajustes y atajos (`settings/model.ts`)
`Settings`, `ACTIONS`, `DEFAULT_BINDINGS` (códigos `KeyboardEvent.code` o `Mouse0..2`), `findConflicts`, `rebind`, `COLORBLIND_PALETTES`. La UI escribe los ajustes; el juego lee `getSettings().controls.bindings` y `accessibility`. Los colores del HUD salen de `hudPalette(settings)` (personalizados o los del modo daltónico) y se aplican como variables CSS en `settings/apply.ts`. `graphics.resolution` fija las líneas de la imagen (0 = nativa) y los perfiles gráficos no la tocan. `HudFrame.ping` es `null` si no se muestra. El volumen «Chat de voz» es el mismo valor que en Social.

## Piezas visuales de los menús
Criterio: primero la imagen o el esquema, después el nombre, y el texto secundario en `tip()` o `more()` (los dos funcionan con teclado). Nada de emojis: `icon()` o `glyph()`.
- `components/art.ts`: `artImg(kind, id)` muestra `public/img/<kind>/<id>.webp` (`streaks`, `weapons`, `attachments`, `equipment`, `abilities`, `maps`, `operators`) y, si falta, un dibujo de reserva. También lo usan las rachas del HUD.
- `components/visual.ts`: `screenHead`, `tip`, `more`, `choiceGrid` (grupo de radios con imagen; cada opción lleva `data-value`), `mapChoices`, `modeChoices`, `keepFocus` (conserva el foco al repintar, por `data-key`), `emptyArt`.
- `components/schemes.ts`: esquemas SVG de modos, rachas, alcance y ajustes. Colores: cian aliado, rojo enemigo, ámbar objetivo. `components/charts.ts`: anillo, radar, línea, barras.
- `components/items.ts`: ficha común de equipo, habilidades, ventajas y rachas.
- `modal(..., { leave: true })` se cierra al cambiar de pantalla.

## Contenido en dos idiomas (`localization/content.ts`)
Los catálogos de `S/content` están en español. Al pasar a inglés, `setLanguage` cambia `name`/`description` de sus propios objetos con los textos de `content.en.ts` (por id) y al volver los restaura; la interfaz los lee como siempre. No guardar esos textos en constantes de módulo. Los mapas se traducen en `core/maps.ts` y los errores de clase con `loadoutErrorText`. `content.test.ts` falla si falta algún id.

## Comparar y reglas de armas
`components/weaponCompare.ts` dibuja la tabla A/B del Arsenal y del campo de tiro. `components/weaponRules.ts` mantiene coherentes clases y armas permitidas: ninguna o todas significa sin restricción.

## API REST (`net/api.ts`)
Rutas y cuerpos: [docs/NETWORKING.md](../../../docs/NETWORKING.md) §8. `net/contract.test.ts` prueba el cliente contra las rutas reales del servidor. Los errores conocidos se traducen con `err.api.<código>` (`apiErrorText` en `components/social.ts`).

## Social
- `net/active.ts`: `activeSession()` / `onlineSession()` (sala abierta en esta pestaña), `lobbyPlayer(name)`, `isSilenced(name)`. Lo usan los overlays y la voz.
- `components/social.ts`: `callingCard`, `openPlayersDialog` (silenciar, bloquear, añadir), `openHostDialog` (solo anfitrión, con confirmación), `openVoteDialog`, `voicePanel`, `shortcutsPanel`.
- `overlays/matchSocial.ts`: votación en curso con teclas y quién habla. Los botones sociales de la pausa solo salen en salas en línea.
- Pantallas: `screens/friends.ts` (`#/friends?tab=friends|recent|blocks|voice`, `?add=<id>` propone una solicitud) y `screens/tournament.ts` (`#/tournament/:code?`). Observar: `#/room/CODE?spectate=1`.
- `components/events.ts`: evento de la semana y lista del día, en Jugar y Desafíos.
- Atajos `talk`, `voteYes`, `voteNo` (N, J, K): se cambian en Social → Chat de voz. Si chocan con una tecla del juego, manda el juego y el panel lo avisa; la pantalla de Ajustes no los conoce.
- Voz (`voice/voice.ts`): apagada en cada visita. `voice.enable()` pide el micrófono y solo debe llamarse tras el aviso de IP.
- Pantallas que dependen del servidor: `offlineNotice()` y `onServerKnown(cb)` de `ui/app.ts` para repintar cuando responde `/api/health`.
- Límites: la presencia solo existe dentro de salas; el bloqueo sin cuenta es por nombre y solo de este dispositivo; los jugadores recientes son locales (de este navegador).

## Mocks / pendiente de integración
`MockRoomSession` (DEV), lanzador "en desarrollo", fondo CSS si no hay `MenuScene`.
