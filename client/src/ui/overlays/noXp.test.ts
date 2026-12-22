/** Etiqueta del motivo «sin experiencia» de la pantalla de resultados. */
import { describe, expect, it } from 'vitest';
import { noXpReason } from './noXp';

describe('end of match label', () => {
  it('online match ended by the host is not called training', () => {
    expect(noXpReason({ modeId: 'tdm', reason: 'host' }, { context: 'online' })).toBe('host');
    expect(noXpReason({ modeId: 'tdm', reason: 'score' }, { context: 'online' })).toBe('unranked');
    expect(noXpReason({ modeId: 'tdm', reason: 'host' }, { context: 'training' })).toBe('training');
    expect(noXpReason({ modeId: 'tdm', reason: 'host' }, { context: 'online', spectator: true })).toBe('spectator');
  });
});
