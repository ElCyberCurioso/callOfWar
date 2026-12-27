/** Versión instalable de Windows (`desktop/`): el mismo build dentro de una ventana de WebView2. */

/** WebView2 es el único que añade `chrome.webview` a la página. */
export function isDesktopApp(w: unknown = globalThis): boolean {
  return Boolean((w as { chrome?: { webview?: unknown } }).chrome?.webview);
}

/**
 * A pantalla completa la ventana no tiene aspa. El motor ignora `window.close()` en cuanto se ha navegado, así que se
 * lo pide al programa (`AlRecibir` en ZeroFront.cs).
 */
export function quitDesktopApp(): void {
  (window as unknown as { chrome: { webview: { postMessage(m: string): void } } }).chrome.webview.postMessage('salir');
}
