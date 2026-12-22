-- Gaon play logs. Anonymous: a random per-tab session id (never stored on the player's device),
-- no IP addresses, no full user-agent strings, no cookies. Times are unix milliseconds (UTC).

-- one row per session, upserted by /api/log
CREATE TABLE IF NOT EXISTS sessions (
  sid          TEXT PRIMARY KEY,
  first_seen   INTEGER NOT NULL,
  last_seen    INTEGER NOT NULL,
  day          TEXT NOT NULL,          -- YYYY-MM-DD (UTC) of first_seen
  build        TEXT,
  test         INTEGER NOT NULL DEFAULT 0,  -- 1 = a developer/test session (?log=test)
  -- where (from Cloudflare's request.cf, never the IP)
  country      TEXT,
  region       TEXT,
  city         TEXT,
  timezone     TEXT,
  -- device (coarse)
  browser      TEXT,                   -- e.g. "Chrome 131"
  os           TEXT,                   -- e.g. "Windows", "macOS"
  screen_w     INTEGER,
  screen_h     INTEGER,
  dpr          REAL,
  lang         TEXT,
  gpu          TEXT,
  cores        INTEGER,
  memory       REAL,                   -- navigator.deviceMemory (GB, coarse)
  connection   TEXT,                   -- navigator.connection.effectiveType
  -- where they came from
  referrer     TEXT,                   -- hostname only
  utm          TEXT,
  shared_link  INTEGER NOT NULL DEFAULT 0,  -- arrived on a "share this spot" link
  -- performance
  quality      TEXT,                   -- picture quality preset
  quality_auto INTEGER,                -- 1 = chosen automatically from the GPU
  pixel_ratio  REAL,                   -- renderer pixel ratio (render scale) at the last summary
  t_modules    INTEGER,                -- ms: page start -> code loaded
  t_ready      INTEGER,                -- ms: page start -> start button ready
  t_world      INTEGER,                -- ms: building the world (t_ready - t_modules)
  t_begin      INTEGER,                -- ms: page start -> pressed start
  fps_med      REAL,                   -- median fps over the session (per-second samples)
  fps_low      REAL,                   -- 5th-percentile fps
  fps_minutes  TEXT,                   -- JSON [[median, worst], ...] one pair per minute played
  -- the funnel: 0 opened, 1 loaded, 2 first key, 3 one minute, 4 five minutes, 5 fifteen minutes
  funnel       INTEGER NOT NULL DEFAULT 0,
  play_s       INTEGER NOT NULL DEFAULT 0,  -- seconds played (tab visible, after start)
  vehicles     TEXT,                   -- JSON {vehicle: seconds}
  regions      TEXT,                   -- JSON {region: seconds}
  actions      TEXT,                   -- JSON {action: count}
  errors       INTEGER NOT NULL DEFAULT 0,
  ended        INTEGER NOT NULL DEFAULT 0,  -- 1 = the tab was closed / hidden at the last message
  hits         INTEGER NOT NULL DEFAULT 0   -- messages received (abuse cap)
);
CREATE INDEX IF NOT EXISTS sessions_day ON sessions(day);

CREATE TABLE IF NOT EXISTS errors (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  sid      TEXT,
  at       INTEGER NOT NULL,
  day      TEXT NOT NULL,
  kind     TEXT,                       -- error | rejection | frame | webgl
  message  TEXT,
  stack    TEXT,                       -- trimmed
  build    TEXT,
  gpu      TEXT,
  browser  TEXT,
  os       TEXT,
  test     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS errors_day ON errors(day);
CREATE INDEX IF NOT EXISTS errors_sid ON errors(sid);

CREATE TABLE IF NOT EXISTS feedback (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  sid      TEXT,
  at       INTEGER NOT NULL,
  day      TEXT NOT NULL,
  message  TEXT NOT NULL,
  contact  TEXT,                       -- only if the player typed one
  context  TEXT,                       -- JSON: where in the game, build, browser
  country  TEXT,
  test     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS feedback_day ON feedback(day);
