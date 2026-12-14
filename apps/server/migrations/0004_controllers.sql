-- The controller database (docs/CONTROLLER_DB.md): known controllers, their inputs,
-- connections, layouts per browser and known issues. One row per record; the body is the
-- record as JSON, checked by packages/core/src/controllers/db.ts before it is written.
-- Ids are stable across databases (slugs, or a name plus a random part), so a later sync
-- to production merges row by row.
CREATE TABLE controller_records (
  kind TEXT NOT NULL,                -- model, input, connection, layout, issue
  id TEXT NOT NULL,                  -- e.g. radiomaster-pocket/sa
  body TEXT NOT NULL,                -- the record, JSON
  updated_at INTEGER NOT NULL,       -- ms since epoch, as in the body
  PRIMARY KEY (kind, id)
);

-- The owner's reference photo of a model, resized in the browser. Base64, at most about
-- 700 KB, so it stays well inside D1's row limit.
CREATE TABLE controller_images (
  model_id TEXT PRIMARY KEY,
  mime TEXT NOT NULL,                -- image/webp, image/jpeg or image/png
  data TEXT NOT NULL,                -- base64
  updated_at INTEGER NOT NULL
);
