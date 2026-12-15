-- KaiFlix Title Metadata (director, runtime, language, trailer, cast)
-- Additive migration only: adds five nullable columns to titles.
-- It does not modify or delete any existing table or record.
-- Existing titles keep NULL in the new columns until they are edited.
-- Note: SQLite ALTER TABLE ADD COLUMN has no IF NOT EXISTS, so this
-- migration must run exactly once. Running it again will error with
-- "duplicate column name", which is harmless but means it already ran.

ALTER TABLE titles ADD COLUMN director TEXT;
ALTER TABLE titles ADD COLUMN runtime_minutes INTEGER;
ALTER TABLE titles ADD COLUMN language TEXT;
ALTER TABLE titles ADD COLUMN trailer_url TEXT;
ALTER TABLE titles ADD COLUMN cast TEXT;
