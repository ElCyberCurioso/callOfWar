/** Aplica los ajustes en vivo: CSS vars, motor gráfico, audio, idioma, pantalla completa. */
import { hudPalette, type Settings } from './model';
import { setLanguage } from '../localization';
import { services } from '../core/services';
import { isDesktopApp } from '../core/desktop';

export function applySettings(s: Settings): void {
  const root = document.documentElement;
  const pal = hudPalette(s);
  root.style.setProperty('--ally', pal.ally);
  root.style.setProperty('--enemy', pal.enemy);
  root.style.setProperty('--objective', pal.objective);
  root.style.setProperty('--hud-accent', pal.accent);
  root.style.setProperty('--hud-scale', String(s.accessibility.hudScale));
  root.style.setProperty('--hud-opacity', String(s.accessibility.hudOpacity));
  const b = document.body;
  b.classList.toggle('high-contrast', s.accessibility.highContrast);
  b.classList.toggle('reduce-motion', s.accessibility.reduceCameraMotion);
  setLanguage(s.language);
  services.audio.setVolumes({ ...s.audio });
  services.scene.setGraphics(s.graphics);
  const wantFs = s.graphics.fullscreen;
  // En la versión de Windows la pantalla completa es de la ventana (F11).
  if (!isDesktopApp() && typeof document.fullscreenElement !== 'undefined') {
    const isFs = document.fullscreenElement !== null;
    if (wantFs && !isFs) void document.documentElement.requestFullscreen?.().catch(() => undefined);
    else if (!wantFs && isFs) void document.exitFullscreen?.().catch(() => undefined);
  }
}
