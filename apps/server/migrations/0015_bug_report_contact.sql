-- The account to write back to about a bug report: only where the player ticked "Contact me". The report outlives the account.
ALTER TABLE bug_reports ADD COLUMN user_id TEXT REFERENCES "user"(id) ON DELETE SET NULL;
CREATE INDEX bug_reports_user ON bug_reports (user_id);
