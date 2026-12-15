-- KaiFlix Request a Title System
-- Additive migration only: creates the requests table and its indexes.
-- It does not modify or delete any existing table or record.

CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  category TEXT NOT NULL
    CHECK (category IN ('Movie', 'TV Series', 'Anime')),
  year INTEGER CHECK (year IS NULL OR year BETWEEN 1888 AND 2200),
  note TEXT CHECK (note IS NULL OR length(note) <= 500),
  status TEXT NOT NULL DEFAULT 'Pending'
    CHECK (status IN ('Pending', 'Added', 'Rejected')),
  ip_hash TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_requests_status_created
  ON requests (status, created_at);

CREATE INDEX IF NOT EXISTS idx_requests_ip_created
  ON requests (ip_hash, created_at);
