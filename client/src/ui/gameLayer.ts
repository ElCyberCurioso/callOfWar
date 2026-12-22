/** Capa de juego: HUD + overlays dentro de #game-layer. El integrador la crea al entrar en partida. */
import { Hud } from './hud/hud';
import { GameOverlays } from './overlays/gameOverlays';
import { getSettings } from '../core/state';
import { services } from '../core/services';

export interface GameUi { hud: Hud; overlays: GameOverlays; layer: HTMLElement; dispose(): void }

/** Pasa a modo juego (oculta menús, muestra la capa) y devuelve HUD + overlays. */
export function enterGameUi(): GameUi {
  const layer = document.getElementById('game-layer') as HTMLElement;
  layer.replaceChildren();
  document.body.classList.add('in-game');
  services.audio.playMusic('none');
  const hud = new Hud(layer);
  hud.applySettings(getSettings());
  const overlays = new GameOverlays(layer);
  return { hud, overlays, layer, dispose: () => leaveGameUi(hud, overlays) };
}
function leaveGameUi(hud: Hud, overlays: GameOverlays): void {
  hud.dispose(); overlays.dispose();
  document.body.classList.remove('in-game');
  services.audio.playMusic('menu');
}
