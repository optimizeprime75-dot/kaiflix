-- KaiFlix comment spoiler shield (additive, run once)
ALTER TABLE comments ADD COLUMN is_spoiler INTEGER NOT NULL DEFAULT 0;
ALTER TABLE comment_reports ADD COLUMN reason_type TEXT NOT NULL DEFAULT 'other';
CREATE INDEX IF NOT EXISTS idx_comment_reports_spoiler
  ON comment_reports(comment_id, status, reason_type);
