/**
 * Imágenes del contenido (armas, accesorios, equipo, rachas, mapas, operadores).
 * Viven en `public/img/<tipo>/<id>.webp`. Si una falta o no carga, se dibuja en su lugar el SVG de `icons.ts`
 * (o el plano real del mapa), así ninguna pantalla se queda con un hueco.
 */
import { ATTACHMENT_BY_ID, OPERATOR_BY_ID, STREAK_BY_ID, WEAPON_BY_ID } from '@zf/shared/content/index';
import type { StreakId } from '@zf/shared/types/content';
import { config } from '../../core/config';
import { drawMapPreview, loadMapDef } from '../../core/maps';
import { h } from '../dom';
import { glyph, operatorFigure, streakIcon, weaponClassIcon } from '../icons';

export type ArtKind = 'streaks' | 'weapons' | 'attachments' | 'equipment' | 'abilities' | 'maps' | 'operators';

const SIZES: Record<ArtKind, [number, number]> = {
  streaks: [256, 256], weapons: [640, 256], attachments: [256, 160], equipment: [256, 256], abilities: [256, 256], maps: [960, 540], operators: [384, 512],
};
/** Lo que ya se sabe de cada imagen: evita repetir peticiones fallidas y parpadeos al repintar. */
const known = new Map<string, boolean>();

/** La aplicación puede publicarse bajo una subruta: siempre a partir de la base. */
export const artUrl = (kind: ArtKind, id: string): string => `${config.base}img/${kind}/${encodeURIComponent(id)}.webp`;

function fallback(kind: ArtKind, id: string): Node {
  switch (kind) {
    case 'streaks': return streakIcon(STREAK_BY_ID[id as StreakId]?.icon ?? 'radar', 64);
    case 'weapons': return weaponClassIcon(WEAPON_BY_ID[id]?.class ?? 'ar', 64);
    case 'attachments': return glyph(ATTACHMENT_BY_ID[id]?.slot ?? 'extra', 48);
    case 'equipment': case 'abilities': return glyph(id, 48);
    case 'operators': { const o = OPERATOR_BY_ID[id]; return o ? operatorFigure(o) : glyph('assists', 48); }
    case 'maps': {
      const c = h('canvas', { class: 'art-plan', 'aria-hidden': 'true' });
      void loadMapDef(id).then((m) => drawMapPreview(c, m));
      return c;
    }
  }
}

export interface ArtOpts { /** Texto alternativo; vacío (por defecto) si el nombre ya está escrito al lado. */ alt?: string; class?: string; eager?: boolean }

export function artImg(kind: ArtKind, id: string, o: ArtOpts = {}): HTMLElement {
  const url = artUrl(kind, id);
  const alt = o.alt ?? '';
  const box = h('span', { class: `art art-${kind}${o.class ? ` ${o.class}` : ''}` });
  const toFallback = (): void => {
    box.classList.add('art-missing');
    if (alt) { box.setAttribute('role', 'img'); box.setAttribute('aria-label', alt); }
    box.replaceChildren(fallback(kind, id));
  };
  if (known.get(url) === false) { toFallback(); return box; }
  const [width, height] = SIZES[kind];
  const cached = known.get(url) === true;
  const img = h('img', { alt, width, height, draggable: 'false', loading: cached || o.eager ? 'eager' : 'lazy', decoding: cached ? 'sync' : 'async' });
  img.addEventListener('load', () => known.set(url, true), { once: true });
  img.addEventListener('error', () => { known.set(url, false); toFallback(); }, { once: true });
  img.src = url;
  box.appendChild(img);
  return box;
}
