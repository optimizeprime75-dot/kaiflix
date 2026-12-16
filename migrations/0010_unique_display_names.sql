-- KaiFlix unique display names (additive, run once)
-- Adds users.name_key: the normalised display name (worker folds case,
-- accents, punctuation and extra spaces) with a UNIQUE index, so two
-- accounts cannot share the same display name ("Kia" vs "kia" vs "KIA ").
-- Existing display names are NOT changed. Backfill here uses lower/trim
-- (SQLite has no accent folding; the worker computes the full key for
-- every new signup). If existing accounts already share a name, the
-- oldest keeps the plain key and later ones get a "#<id>" suffix on
-- name_key only -- their visible name stays as it was, but that name is
-- then taken for new signups. Empty names keep name_key NULL (SQLite
-- unique indexes allow many NULLs).
ALTER TABLE users ADD COLUMN name_key TEXT;
UPDATE users SET name_key = lower(trim(name))
  WHERE name IS NOT NULL AND trim(name) <> '';
UPDATE users SET name_key = name_key || '#' || id
  WHERE name_key IS NOT NULL
    AND id NOT IN (
      SELECT MIN(id) FROM users WHERE name_key IS NOT NULL GROUP BY name_key
    );
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_name_key ON users(name_key);
