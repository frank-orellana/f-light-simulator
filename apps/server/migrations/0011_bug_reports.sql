-- Bug reports players send from inside the game (packages/core/src/bugReport.ts). Their files (screenshot, log, flight) are in the
-- private file store, under the report's id. No IP address or user agent is stored.
CREATE TABLE bug_reports (
  id TEXT PRIMARY KEY,               -- made by the client, e.g. 1226-K7FQ2
  received_at INTEGER NOT NULL,      -- server time, ms since epoch
  status TEXT NOT NULL,              -- open | done
  note TEXT NOT NULL DEFAULT '',     -- the owner's: what fixed it
  install_id TEXT,                   -- telemetry's, where the player has it on
  report TEXT NOT NULL,              -- the validated report as JSON
  files TEXT NOT NULL                -- JSON: [{ name, type, bytes }]
);

CREATE INDEX bug_reports_received ON bug_reports (received_at);
CREATE INDEX bug_reports_status ON bug_reports (status, received_at);
