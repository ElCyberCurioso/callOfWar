/** ¿La página se sirve desde este mismo equipo? Acepta `location.hostname` (IPv6 con o sin corchetes). */
export function isLocalHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
}
