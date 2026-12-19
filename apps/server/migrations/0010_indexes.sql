-- Query and cleanup indexes for events, auth, and user installs.
CREATE INDEX IF NOT EXISTS events_type_id ON events (type, id);
CREATE INDEX IF NOT EXISTS idx_user_email_lower ON "user" (LOWER("email"));
CREATE INDEX IF NOT EXISTS idx_session_expiresAt ON "session" ("expiresAt");
CREATE INDEX IF NOT EXISTS idx_verification_expiresAt ON "verification" ("expiresAt");
CREATE INDEX IF NOT EXISTS idx_user_installs_user_linked ON user_installs (user_id, linked_at);
