-- ZERO FRONT · esquema inicial (Cloudflare D1 / SQLite)
-- Aplicar: npx wrangler d1 migrations apply zero-front-db [--local | --remote]

CREATE TABLE IF NOT EXISTS profiles (
  id              TEXT PRIMARY KEY,
  -- SHA-256 (hex) del token de perfil; el token en claro nunca se guarda.
  token_hash      TEXT    NOT NULL,
  name            TEXT    NOT NULL,
  xp              INTEGER NOT NULL DEFAULT 0,
  prestige        INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL,
  last_seen       INTEGER NOT NULL,
  -- Preferencias/clases/cosméticos del cliente (JSON opaco ≤ 64 KB).
  sync_data       TEXT,
  sync_updated_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_profiles_xp ON profiles (xp DESC);

CREATE TABLE IF NOT EXISTS player_stats (
  profile_id     TEXT PRIMARY KEY REFERENCES profiles (id) ON DELETE CASCADE,
  matches        INTEGER NOT NULL DEFAULT 0,
  wins           INTEGER NOT NULL DEFAULT 0,
  losses         INTEGER NOT NULL DEFAULT 0,
  kills          INTEGER NOT NULL DEFAULT 0,
  deaths         INTEGER NOT NULL DEFAULT 0,
  assists        INTEGER NOT NULL DEFAULT 0,
  score          INTEGER NOT NULL DEFAULT 0,
  shots          INTEGER NOT NULL DEFAULT 0,
  hits           INTEGER NOT NULL DEFAULT 0,
  headshots      INTEGER NOT NULL DEFAULT 0,
  damage         INTEGER NOT NULL DEFAULT 0,
  objectives     INTEGER NOT NULL DEFAULT 0,
  time_played_ms INTEGER NOT NULL DEFAULT 0,
  best_streak    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_stats_kills ON player_stats (kills DESC);
CREATE INDEX IF NOT EXISTS idx_stats_wins ON player_stats (wins DESC);

CREATE TABLE IF NOT EXISTS weapon_stats (
  profile_id TEXT    NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  weapon_id  TEXT    NOT NULL,
  kills      INTEGER NOT NULL DEFAULT 0,
  shots      INTEGER NOT NULL DEFAULT 0,
  hits       INTEGER NOT NULL DEFAULT 0,
  headshots  INTEGER NOT NULL DEFAULT 0,
  xp         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (profile_id, weapon_id)
);

CREATE TABLE IF NOT EXISTS matches (
  id           TEXT PRIMARY KEY,
  room_code    TEXT    NOT NULL,
  mode_id      TEXT    NOT NULL,
  map_id       TEXT    NOT NULL,
  ranked       INTEGER NOT NULL,
  reason       TEXT    NOT NULL,
  winner_team  INTEGER,
  winner_id    INTEGER,
  team_score_a INTEGER NOT NULL DEFAULT 0,
  team_score_b INTEGER NOT NULL DEFAULT 0,
  duration_ms  INTEGER NOT NULL,
  ended_at     INTEGER NOT NULL,
  players      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_matches_ended ON matches (ended_at DESC);

CREATE TABLE IF NOT EXISTS match_players (
  match_id   TEXT    NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  player_id  INTEGER NOT NULL,
  profile_id TEXT,
  name       TEXT    NOT NULL,
  team       INTEGER NOT NULL,
  bot        INTEGER NOT NULL,
  kills      INTEGER NOT NULL DEFAULT 0,
  deaths     INTEGER NOT NULL DEFAULT 0,
  assists    INTEGER NOT NULL DEFAULT 0,
  score      INTEGER NOT NULL DEFAULT 0,
  xp         INTEGER NOT NULL DEFAULT 0,
  won        INTEGER NOT NULL DEFAULT 0,
  ended_at   INTEGER NOT NULL,
  PRIMARY KEY (match_id, player_id)
);
CREATE INDEX IF NOT EXISTS idx_mp_profile ON match_players (profile_id, ended_at DESC);

CREATE TABLE IF NOT EXISTS friends (
  profile_id TEXT    NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  friend_id  TEXT    NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (profile_id, friend_id)
);
CREATE INDEX IF NOT EXISTS idx_friends_friend ON friends (friend_id);
