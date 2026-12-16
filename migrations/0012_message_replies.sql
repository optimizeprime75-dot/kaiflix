-- Swipe-to-reply in messenger: a message may quote an earlier message in
-- the same conversation. Additive only: one nullable column + index.
-- Run once (SQLite ALTER ADD COLUMN has no IF NOT EXISTS).
ALTER TABLE messages ADD COLUMN reply_to_id INTEGER REFERENCES messages(id);
CREATE INDEX IF NOT EXISTS idx_messages_reply_to ON messages (reply_to_id);
