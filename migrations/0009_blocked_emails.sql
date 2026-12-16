-- KaiFlix blocked emails (additive, run once)
-- When the admin deletes an account, only a SHA-256 hash of the normalised
-- (trimmed, lowercase) email is kept here, so that email cannot open a new
-- account by email registration or Google signup. No plain email is stored.
CREATE TABLE IF NOT EXISTS blocked_emails (
  email_hash TEXT PRIMARY KEY,
  blocked_at TEXT NOT NULL DEFAULT (datetime('now')),
  reason TEXT
);
