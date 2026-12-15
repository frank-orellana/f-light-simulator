-- UTC milliseconds. The user row owns all account data via cascading foreign keys.
CREATE TABLE account_deletions (
  user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  delete_at INTEGER NOT NULL
);
CREATE INDEX idx_account_deletions_due ON account_deletions(delete_at);
