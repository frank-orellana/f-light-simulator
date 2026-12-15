-- UTC ISO timestamps, like user.updatedAt. The identity endpoint supplies the server clock.
ALTER TABLE "user" ADD COLUMN "handleLockedUntil" TEXT;
CREATE TABLE handle_holds (
  handle TEXT PRIMARY KEY,
  expiresAt TEXT NOT NULL
);
CREATE INDEX idx_handle_holds_expiry ON handle_holds(expiresAt);

-- Run in the same statement as the unique claim. RAISE rolls back the entire identity edit.
CREATE TRIGGER check_handle_change BEFORE UPDATE OF handle ON "user"
WHEN OLD.handle IS NOT NEW.handle
BEGIN
  SELECT RAISE(ABORT, 'handle_cooldown') WHERE OLD.handleLockedUntil > NEW.updatedAt;
  SELECT RAISE(ABORT, 'handle_taken') WHERE EXISTS (
    SELECT 1 FROM handle_holds WHERE handle = NEW.handle AND expiresAt > NEW.updatedAt
  );
END;

CREATE TRIGGER hold_previous_handle AFTER UPDATE OF handle ON "user"
WHEN OLD.handle IS NOT NULL AND OLD.handle IS NOT NEW.handle
BEGIN
  DELETE FROM handle_holds WHERE expiresAt <= NEW.updatedAt;
  INSERT INTO handle_holds(handle, expiresAt) VALUES (OLD.handle, NEW.handleLockedUntil);
END;
