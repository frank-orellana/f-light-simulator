-- Client error reports, kept apart from usage events. No IP address or user agent is stored.
CREATE TABLE errors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  received_at INTEGER NOT NULL,      -- server time, ms since epoch
  install_id TEXT NOT NULL,          -- random UUID per browser install
  app_version TEXT NOT NULL,
  level TEXT NOT NULL,               -- warning | error | fatal
  code TEXT NOT NULL,                -- stable id, e.g. shader_compile
  message TEXT NOT NULL,
  payload TEXT NOT NULL              -- the validated report as JSON (source, browser, gpu, at)
);

CREATE INDEX errors_level ON errors (level, received_at);
CREATE INDEX errors_code ON errors (code, app_version);
CREATE INDEX errors_received ON errors (received_at);
CREATE INDEX errors_install ON errors (install_id, received_at);
