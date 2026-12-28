-- The server no longer keeps a provider's tokens (src/auth.ts, databaseHooks.account).
UPDATE "account" SET
  "accessToken" = NULL, "refreshToken" = NULL, "idToken" = NULL,
  "accessTokenExpiresAt" = NULL, "refreshTokenExpiresAt" = NULL;
