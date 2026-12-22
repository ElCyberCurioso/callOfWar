/**
 * Clase enviada a una sala según su regla «todo desbloqueado».
 *
 * El servidor recorta la clase al recibirla, con las reglas de ese momento, y no recuerda lo que quitó. Por eso
 * al entrar se envía la clase elegida entera y se vuelve a enviar cuando el anfitrión cambia la regla. Lo que se
 * guarda en la sesión es siempre lo que el servidor aceptará: la predicción sale de ahí (ventajas incluidas).
 */
import type { RoomService, RoomSession } from '../core/services';
import { activeClass, chosenClass, setRoomUnlockRule } from '../core/state';

export function withRoomLoadout(svc: RoomService): RoomService {
  return {
    async connect(code, join) {
      const s = await svc.connect(code, { ...join, loadout: chosenClass() });
      followRoomRules(s);
      return s;
    },
  };
}

/** Mantiene la clase al día con la regla de la sala. Devuelve cómo dejar de hacerlo. */
export function followRoomRules(s: RoomSession): () => void {
  let applied = s.lobby.settings.rules.unlockAll;
  const rule = (): boolean => applied && (s as { hasLeft?: boolean }).hasLeft !== true;
  setRoomUnlockRule(rule);
  s.setLoadout(activeClass(applied));
  const offs = [
    s.on('lobby', (l) => {
      // En juego valen las reglas con las que empezó la partida: el cambio se aplica al volver a la sala.
      if (l.phase === 'playing' || l.settings.rules.unlockAll === applied) return;
      applied = l.settings.rules.unlockAll;
      s.setLoadout(activeClass(applied));
    }),
    s.on('closed', () => stop()),
    s.on('kicked', () => stop()),
  ];
  const stop = (): void => {
    for (const off of offs) off();
    setRoomUnlockRule(null);
  };
  return stop;
}
