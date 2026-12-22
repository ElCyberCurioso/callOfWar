/** Motivo por el que una partida no da experiencia (título y nota de la pantalla de resultados). Puro. */
import type { MatchResult } from '@zf/shared/types/game';

export type NoXpReason = 'spectator' | 'training' | 'host' | 'unranked';

export function noXpReason(result: Pick<MatchResult, 'modeId' | 'reason'>, o: { context?: 'training' | 'online'; spectator?: boolean }): NoXpReason {
  if (o.spectator) return 'spectator';
  if (o.context === 'training' || result.modeId === 'training') return 'training';
  return result.reason === 'host' ? 'host' : 'unranked';
}
