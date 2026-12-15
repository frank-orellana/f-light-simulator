-- Synced player profiles and linked telemetry install IDs.
-- Cascade deletion removes both when a player deletes their account.

CREATE TABLE user_profiles (
  user_id TEXT PRIMARY KEY REFERENCES "user"("id") ON DELETE CASCADE,
  version INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,       -- ms since epoch
  body TEXT NOT NULL                 -- normalized Profile JSON
);

CREATE TABLE user_installs (
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  install_id TEXT NOT NULL,          -- anonymous browser telemetry UUID
  linked_at INTEGER NOT NULL,        -- ms since epoch
  PRIMARY KEY (user_id, install_id)
);
CREATE INDEX idx_user_installs_install ON user_installs(install_id);
