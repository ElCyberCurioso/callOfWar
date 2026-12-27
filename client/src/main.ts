import './ui/styles.css';
import { initState, getSettings, stateEvents } from './core/state';
import { applySettings } from './settings/apply';
import { registerAudioService, registerGameLauncher, registerRoomService, registerSceneService, services } from './core/services';
import { createAudioAdapter, createSceneAdapter } from './core/adapters';
import { buildShell, defineScreens, ensureName, mountRoute, pollServer, router, showFatal } from './ui/app';
import { createGameLauncher } from './game/launcher';
import { withRoomLoadout } from './game/roomLoadout';
import { netRoomService } from './net/roomService';
import { isMockMode } from './core/config';
import { probeGl } from './engine/glProbe';
import { registerServiceWorker } from './core/serviceWorker';
import { t } from './localization';
import { toast } from './ui/components/kit';
import { getProfile } from './core/state';
import { localToolsEnabled } from './ui/components/devEntry';

const root = document.getElementById('ui-root');

async function boot(): Promise<void> {
  if (!root) throw new Error('#ui-root missing');
  await initState();
  const s = getSettings();
  registerAudioService(createAudioAdapter({ ...s.audio }));
  registerSceneService(createSceneAdapter());
  registerGameLauncher(createGameLauncher());
  if (!isMockMode()) registerRoomService(withRoomLoadout(netRoomService));
  document.body.classList.toggle('no-gpu', probeGl().software);
  applySettings(s);
  stateEvents.on('settings', applySettings);
  document.title = 'ZERO FRONT';

  defineScreens({
    home: async () => (await import('./ui/screens/home')).default,
    play: async () => (await import('./ui/screens/play')).default,
    room: async () => (await import('./ui/screens/room')).default,
    training: async () => (await import('./ui/screens/training')).default,
    range: async () => (await import('./ui/screens/misc')).range,
    classes: async () => (await import('./ui/screens/classes')).default,
    class: async () => (await import('./ui/screens/classes')).default,
    armory: async () => (await import('./ui/screens/armory')).default,
    weapon: async () => (await import('./ui/screens/armory')).default,
    operators: async () => (await import('./ui/screens/operators')).default,
    streaks: async () => (await import('./ui/screens/streaks')).default,
    challenges: async () => (await import('./ui/screens/challenges')).default,
    profile: async () => (await import('./ui/screens/profile')).default,
    stats: async () => (await import('./ui/screens/stats')).default,
    leaderboard: async () => (await import('./ui/screens/leaderboard')).default,
    settings: async () => (await import('./ui/screens/settings')).default,
    credits: async () => (await import('./ui/screens/misc')).credits,
    game: async () => (await import('./ui/screens/misc')).game,
    friends: async () => (await import('./ui/screens/friends')).default,
    tournament: async () => (await import('./ui/screens/tournament')).default,
    devAccount: async () => (await import('./ui/screens/devAccount')).default,
    notfound: async () => (await import('./ui/screens/misc')).notfound,
  });

  buildShell(root);
  if (probeGl().software) toast(t('gfx.noGpu'), 'error', 12_000);
  // Guard: no se puede estar en #/game sin partida activa.
  router.addGuard((to) => (to.name === 'game' && !document.body.classList.contains('in-game') ? '#/' : null));
  // La cuenta local solo existe sirviendo desde este equipo.
  router.addGuard((to) => (to.name === 'devAccount' && !localToolsEnabled() ? '#/' : null));
  router.onChange((r) => { void mountRoute(r); });
  router.start();

  // Audio: se desbloquea con el primer gesto del usuario.
  const unlock = (): void => { services.audio.unlock(); services.audio.playMusic('menu'); window.removeEventListener('pointerdown', unlock, true); window.removeEventListener('keydown', unlock, true); };
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
  // Sonidos de hover/click genéricos.
  document.addEventListener('mouseover', (e) => { if ((e.target as HTMLElement).closest?.('.btn,.chip,.card,.tabs button')) services.audio.play('ui_hover'); });
  document.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest?.('.btn,.chip,.card,.tabs button')) services.audio.play('ui_click'); });

  // 3D diferido: el primer pintado no espera al motor.
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  setTimeout(() => {
    void services.scene.init(canvas, getSettings().graphics).then((ok) => {
      document.getElementById('bg-fallback')?.classList.toggle('hidden', ok);
      if (!ok) canvas.style.display = 'none';
      else applySettings(getSettings());
    });
  }, 50);

  registerServiceWorker();
  void pollServer();
  setInterval(() => void pollServer(), 30_000);
  window.addEventListener('online', () => void pollServer());
  window.addEventListener('offline', () => void pollServer());
  if (!getProfile().name) setTimeout(() => void ensureName(), 400);
}

window.addEventListener('unhandledrejection', (e) => console.error('[unhandled]', e.reason));
boot().catch((e) => { if (root) showFatal(root, e); else console.error(e); });
void t;
