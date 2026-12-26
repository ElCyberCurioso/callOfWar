/** Router hash puro + clase Router con guards. `#/range?weapon=ax14` */

export type RouteName =
  | 'home' | 'play' | 'room' | 'training' | 'range' | 'classes' | 'class' | 'armory' | 'weapon'
  | 'operators' | 'streaks' | 'challenges' | 'profile' | 'stats' | 'leaderboard' | 'settings'
  | 'credits' | 'game' | 'friends' | 'tournament' | 'devAccount' | 'notfound';

export interface Route {
  name: RouteName;
  params: Record<string, string>;
  query: Record<string, string>;
  /** Ruta normalizada sin query, p. ej. `/room/ABC123`. */
  path: string;
}

interface Pattern { name: RouteName; segs: string[] }

const PATTERNS: Pattern[] = [
  ['home', ''], ['play', 'play'], ['room', 'room/:code'], ['training', 'training'], ['range', 'range'],
  ['classes', 'classes'], ['class', 'classes/:id'], ['armory', 'armory'], ['weapon', 'armory/:weaponId'],
  ['operators', 'operators'], ['streaks', 'streaks'], ['challenges', 'challenges'], ['profile', 'profile'],
  ['stats', 'stats'], ['leaderboard', 'leaderboard'], ['settings', 'settings/:tab?'], ['credits', 'credits'],
  ['game', 'game'], ['friends', 'friends'], ['tournament', 'tournament/:code?'], ['devAccount', 'dev/account'],
].map(([name, p]) => ({ name: name as RouteName, segs: (p as string).split('/').filter(Boolean) }));

function safeDecode(s: string): string {
  try { return decodeURIComponent(s); } catch { return s; }
}

export function parseQuery(q: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!q) return out;
  for (const part of q.split('&')) {
    if (!part) continue;
    const i = part.indexOf('=');
    const k = safeDecode(i < 0 ? part : part.slice(0, i));
    const v = i < 0 ? '' : safeDecode(part.slice(i + 1).replace(/\+/g, ' '));
    if (k) out[k] = v;
  }
  return out;
}

export function parseHash(hash: string): Route {
  let h = hash.startsWith('#') ? hash.slice(1) : hash;
  const qi = h.indexOf('?');
  const queryStr = qi >= 0 ? h.slice(qi + 1) : '';
  if (qi >= 0) h = h.slice(0, qi);
  const segs = h.split('/').filter(Boolean).map(safeDecode);
  const query = parseQuery(queryStr);
  for (const p of PATTERNS) {
    const params: Record<string, string> = {};
    let ok = true;
    const required = p.segs.filter((s) => !s.endsWith('?')).length;
    if (segs.length < required || segs.length > p.segs.length) continue;
    for (let i = 0; i < p.segs.length && ok; i++) {
      const ps = p.segs[i] as string;
      const val = segs[i];
      if (ps.startsWith(':')) {
        const optional = ps.endsWith('?');
        const key = ps.slice(1).replace('?', '');
        if (val === undefined) { if (!optional) ok = false; } else params[key] = val;
      } else if (ps !== val) ok = false;
    }
    if (ok) return { name: p.name, params, query, path: '/' + segs.join('/') };
  }
  return { name: 'notfound', params: {}, query, path: '/' + segs.join('/') };
}

export function buildHash(path: string, query?: Record<string, string | number | boolean | undefined>): string {
  const p = path.startsWith('/') ? path : '/' + path;
  const qs = query
    ? Object.entries(query)
        .filter(([, v]) => v !== undefined && v !== '')
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join('&')
    : '';
  return '#' + p + (qs ? '?' + qs : '');
}

/** Devuelve una redirección (hash) o null para continuar. */
export type Guard = (to: Route, from: Route | null) => string | null | Promise<string | null>;

export class Router {
  current: Route | null = null;
  private guards: Guard[] = [];
  private listeners = new Set<(r: Route, from: Route | null) => void>();
  private started = false;
  private seq = 0;
  private onHash = (): void => { void this.resolve(); };

  addGuard(g: Guard): void { this.guards.push(g); }
  onChange(cb: (r: Route, from: Route | null) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  start(): void {
    if (this.started) return;
    this.started = true;
    window.addEventListener('hashchange', this.onHash);
    void this.resolve();
  }
  stop(): void {
    window.removeEventListener('hashchange', this.onHash);
    this.started = false;
  }
  navigate(path: string, query?: Record<string, string | number | boolean | undefined>): void {
    const h = path.startsWith('#') ? path : buildHash(path, query);
    if (location.hash === h) void this.resolve();
    else location.hash = h;
  }
  replace(path: string, query?: Record<string, string | number | boolean | undefined>): void {
    const h = path.startsWith('#') ? path : buildHash(path, query);
    history.replaceState(null, '', h);
    void this.resolve();
  }
  back(fallback = '/'): void {
    if (history.length > 1) history.back();
    else this.navigate(fallback);
  }
  private async resolve(): Promise<void> {
    const my = ++this.seq;
    const to = parseHash(location.hash);
    for (const g of this.guards) {
      const redirect = await g(to, this.current);
      if (my !== this.seq) return;
      if (redirect) { this.replace(redirect); return; }
    }
    const from = this.current;
    this.current = to;
    for (const l of [...this.listeners]) l(to, from);
  }
}

/** Extrae un código de sala (6 caracteres del alfabeto de salas) de un código suelto o de una URL de invitación. */
export function extractRoomCode(input: string): string | null {
  const s = input.trim();
  const m = /#\/room\/([A-Za-z0-9]{4,10})/.exec(s) ?? /^([A-Za-z0-9]{4,10})$/.exec(s);
  return m ? (m[1] as string).toUpperCase() : null;
}
