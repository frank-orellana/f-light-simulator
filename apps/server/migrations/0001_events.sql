-- Anonymous usage events. No IP address or user agent is stored.
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  received_at INTEGER NOT NULL,      -- server time, ms since epoch
  install_id TEXT NOT NULL,          -- random UUID per browser install
  app_version TEXT NOT NULL,
  type TEXT NOT NULL,                -- controller_seen | controller_saved | session_start
  controller_key TEXT,               -- "vid:pid" or the controller id; null for session_start
  payload TEXT NOT NULL              -- the validated event as JSON
);

CREATE INDEX events_type_key ON events (type, controller_key);
CREATE INDEX events_received ON events (received_at);
CREATE INDEX events_install ON events (install_id, received_at);
