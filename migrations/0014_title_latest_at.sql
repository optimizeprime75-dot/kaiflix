-- Latest Added order: new titles and titles whose Watch/Download link
-- really changed (title or episode) come first. Poster/name/metadata
-- edits do not bump latest_at. Run once, after a database backup.
ALTER TABLE titles ADD COLUMN latest_at TEXT;
UPDATE titles SET latest_at = created_at WHERE latest_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_titles_latest_at ON titles (latest_at DESC, id DESC);
