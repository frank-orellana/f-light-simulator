-- When a sign-in or reset code was asked for an address, to limit the mails to each (src/stores/auth.ts, CODE_LIMITS). The address
-- is only here as a hash keyed with the server's auth secret. The daily clean-up removes rows older than a day.
CREATE TABLE code_requests (
  address TEXT NOT NULL,
  at INTEGER NOT NULL                -- server time, ms since epoch
);

CREATE INDEX code_requests_address ON code_requests (address, at);
