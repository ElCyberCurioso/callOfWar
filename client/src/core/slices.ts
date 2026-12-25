/** Trabajo largo repartido en turnos del navegador, para que la página siga respondiendo mientras se carga. */

/** Un trozo de trabajo termina en cada `yield`; el valor devuelto es el resultado. */
export type Steps<T> = Generator<void, T, void>;

/** Siguiente turno. No es `setTimeout`: con la pestaña oculta el navegador lo retrasa un segundo cada vez. */
export function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => { c.port1.close(); resolve(); };
    c.port2.postMessage(null);
  });
}

/** Hace todo de una vez (cuando no se puede esperar). */
export function runAll<T>(work: Steps<T>): T {
  let r = work.next();
  while (!r.done) r = work.next();
  return r.value;
}

/**
 * Hace el trabajo cediendo el turno cada `budgetMs`. Si `alive` deja de cumplirse (la pantalla se cerró) lo abandona y
 * devuelve null; los `finally` del generador se ejecutan.
 */
export async function runInSlices<T>(work: Steps<T>, alive: () => boolean, budgetMs = 25): Promise<T | null> {
  for (;;) {
    const until = performance.now() + budgetMs;
    do {
      const r = work.next();
      if (r.done) return r.value;
    } while (performance.now() < until);
    await nextTurn();
    if (!alive()) {
      work.return(undefined as never);
      return null;
    }
  }
}
