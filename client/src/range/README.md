# Campo de tiro

Sesión local de un jugador sobre el mapa `range`. Reutiliza `GameScreen`, la predicción y `MatchSim`; no hay red ni
jugadores ficticios. Las dianas viven solo en el cliente y reciben los disparos predichos.

| Archivo | Responsabilidad |
|---|---|
| `session.ts` | Abre la sesión; el lanzador lo importa bajo demanda |
| `rangeTransport.ts` | Transporte local con `MatchSim`: cambio de clase en el sitio, munición ilimitada, puesto de tiro |
| `RangeController.ts` | Une pantalla, dianas, estadísticas, pruebas y panel; se libera con `addCleanup` |
| `targets.ts` | Puro: dianas fijas, móviles y abatibles; impactos con la balística compartida; explosiones |
| `stats.ts` | Puro: precisión, DPS, tiempo de baja medido y teórico, trazado |
| `skillTests.ts` | Puro: las cinco pruebas y su puntuación |
| `compare.ts` | Puro: dos configuraciones completas fila a fila (también lo usa el Arsenal) |
| `records.ts` | Puro: récords, fusión y saneado (persisten en `rangeTests`) |
| `loadout.ts` | Clase resultante al elegir arma, accesorios o equipo dentro del presupuesto |
| `targetMotion.ts` | Puro: caída, subida, sacudidas e inercia de los muñecos (solo se ve, no decide impactos) |
| `targetVisuals.ts` | Muñecos de `tools/blender/dianas.py` con instancias, marcas de bala, luz testigo, bases y vías |
| `damageNumbers.ts`, `rangeHud.ts`, `rangePanel.ts` | Interfaz |

## Reglas

- Los maniquíes siguen `HITBOX_STAND` (y sin el modelo se dibujan sus cajas): lo que se ve es lo que recibe el disparo.
  Lo que queda fuera, detrás y pegado al suelo, es soporte. Las sacudidas con el muñeco en pie están limitadas.
- Todas las pruebas empiezan en `FIRING_POINT`, desde donde se ven todas las dianas. Cruzar el mostrador durante una
  prueba la cancela, para que los récords sean comparables.
- En práctica libre, una diana dañada recupera la vida tras `HEAL_MS` sin impactos: el tiempo de baja mide un solo
  enfrentamiento.
- Cambiar de arma o accesorios reinicia las estadísticas en vivo.
- El control del retroceso puntúa la puntería (con la subida del arma), no dónde cae la bala: la dispersión aleatoria
  no cuenta. Aun así hay que dar en la diana.
- La comparación guarda una configuración B (arma y accesorios); «Cambiar a B» intercambia las dos para dispararlas.

## Teclas (se leen de los ajustes)

Marcador: panel. Racha 1: reiniciar estadísticas. Racha 2: munición ilimitada. Racha 3: empezar o cancelar la última
prueba.
