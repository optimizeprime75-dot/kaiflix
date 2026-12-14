-- KaiFlix Announcement System
-- Additive migration only: creates the announcements table and its indexes.
-- It does not modify or delete any existing table or record.

CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 160),
  message TEXT NOT NULL CHECK (length(trim(message)) BETWEEN 1 AND 2000),
  type TEXT NOT NULL DEFAULT 'info'
    CHECK (type IN ('urgent', 'important', 'info')),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  published_at DATETIME,
  expires_at DATETIME,
  CHECK (
    expires_at IS NULL
    OR published_at IS NULL
    OR datetime(expires_at) > datetime(published_at)
  )
);

CREATE INDEX IF NOT EXISTS idx_announcements_active
  ON announcements (status, published_at, expires_at);

CREATE INDEX IF NOT EXISTS idx_announcements_history
  ON announcements (status, created_at, id);
