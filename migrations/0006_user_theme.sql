-- KaiFlix migration 0006: per-user colour theme (additive, run once).
ALTER TABLE users ADD COLUMN theme TEXT NOT NULL DEFAULT 'cyan';
