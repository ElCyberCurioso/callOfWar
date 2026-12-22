import type { QuickMessage } from './types';

export const QUICK_MESSAGES: QuickMessage[] = [
  { id: 'enemy_here', es: 'Enemigo aquí', en: 'Enemy here' },
  { id: 'need_help', es: 'Necesito ayuda', en: 'I need help' },
  { id: 'defend_zone', es: 'Defendamos esta zona', en: "Let's defend this area" },
  { id: 'attack_point', es: 'Ataquemos este punto', en: "Let's attack this point" },
  { id: 'need_ammo', es: 'Necesito munición', en: 'I need ammo' },
  { id: 'good_job', es: 'Buen trabajo', en: 'Good job' },
  { id: 'thanks', es: 'Gracias', en: 'Thanks' },
];

export const QUICK_MESSAGE_BY_ID: Record<string, QuickMessage> = Object.fromEntries(
  QUICK_MESSAGES.map((m) => [m.id, m]),
);
