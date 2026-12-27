import { isDesktopApp } from './desktop';

/**
 * Registro del Service Worker (solo en producción). Sin él, el juego funciona igual pero no arranca sin conexión.
 * La precarga espera a que la página termine de cargar para no competir con ella.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  // En la versión de Windows los archivos ya están en el disco: una copia aquí serviría la versión vieja al actualizar.
  if (isDesktopApp()) return;
  const register = (): void => {
    navigator.serviceWorker
      .register(new URL('sw.js', document.baseURI))
      // register() no busca versiones nuevas si ya había registro, y el navegador puede tardar en hacerlo.
      .then((reg) => (navigator.onLine ? reg.update() : undefined))
      .catch((err: unknown) => console.warn('[sw] registro o actualización no disponible', err));
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
