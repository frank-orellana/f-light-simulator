-- Optional unique @handle on user (lowercase, validated by @f-light/core/account).
-- user.name holds the player's free display name (like Steam's persona name).

ALTER TABLE "user" ADD COLUMN "handle" TEXT;
CREATE UNIQUE INDEX "idx_user_handle" ON "user"("handle") WHERE "handle" IS NOT NULL;
