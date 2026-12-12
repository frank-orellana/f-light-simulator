-- Events of types the server did not know (sent by a newer client), counted per type, not
-- stored. Shown by GET /v1/health. At most 100 types, so clients cannot fill it.
CREATE TABLE skipped_events (
  type TEXT PRIMARY KEY,             -- snake_case, else '(other)'
  count INTEGER NOT NULL,
  first_at INTEGER NOT NULL,         -- server time, ms since epoch
  last_at INTEGER NOT NULL,
  app_version TEXT NOT NULL          -- the latest client version that sent one
);
