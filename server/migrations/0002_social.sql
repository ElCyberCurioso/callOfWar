-- ZERO FRONT · social: bloqueos entre perfiles, torneos privados, progreso de eventos y prestigio.
-- Aplicar: npx wrangler d1 migrations apply zero-front-db [--local | --remote]

-- XP total del perfil en el momento de su último prestigio: nivel = nivel de (xp - prestige_xp).
ALTER TABLE profiles ADD COLUMN prestige_xp INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS blocks (
  profile_id TEXT    NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  blocked_id TEXT    NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (profile_id, blocked_id)
);
CREATE INDEX IF NOT EXISTS idx_blocks_blocked ON blocks (blocked_id);

-- Un documento por torneo. `version` da concurrencia optimista: cada escritura exige la que leyó.
CREATE TABLE IF NOT EXISTS tournaments (
  code       TEXT PRIMARY KEY,
  data       TEXT    NOT NULL,
  version    INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tournaments_updated ON tournaments (updated_at);

-- Desafío de la semana: lo suma el servidor con cada partida competitiva registrada.
CREATE TABLE IF NOT EXISTS event_progress (
  profile_id TEXT    NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  event_key  TEXT    NOT NULL,
  progress   INTEGER NOT NULL DEFAULT 0,
  rewarded   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (profile_id, event_key)
);

-- Cosméticos concedidos por eventos ("emblem:id", "card:id").
CREATE TABLE IF NOT EXISTS profile_grants (
  profile_id TEXT NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  item       TEXT NOT NULL,
  PRIMARY KEY (profile_id, item)
);
