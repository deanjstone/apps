-- sparky upload ledger, and the interval length on each reading. Applied by the owner's live steps, never by a deploy.
-- Existing rows are 15-minute readings, which is the default.
-- The key includes the interval, so an hourly total and the quarter rows inside its hour can both be kept.
-- Nothing is stored yet (no database), so the table is rebuilt here rather than altered in place.

CREATE TABLE readings_by_interval (
  channel TEXT NOT NULL CHECK (length(channel) BETWEEN 1 AND 64),
  at TEXT NOT NULL,
  kwh REAL NOT NULL CHECK (kwh >= 0),
  seconds INTEGER NOT NULL DEFAULT 900 CHECK (seconds IN (900, 3600)),
  PRIMARY KEY (channel, at, seconds)
) WITHOUT ROWID;

INSERT INTO readings_by_interval (channel, at, kwh, seconds)
  SELECT channel, at, kwh, 900 FROM readings;

DROP TABLE readings;

ALTER TABLE readings_by_interval RENAME TO readings;

-- One row per accepted file, keyed by the SHA-256 of its bytes: the same file twice is one row.
CREATE TABLE IF NOT EXISTS uploads (
  sha256 TEXT PRIMARY KEY CHECK (length(sha256) = 64),
  kind TEXT NOT NULL CHECK (kind IN ('bill', 'emporia')),
  file_name TEXT NOT NULL CHECK (length(file_name) BETWEEN 1 AND 120),
  bytes INTEGER NOT NULL CHECK (bytes >= 0),
  rows INTEGER NOT NULL CHECK (rows >= 0),
  detail TEXT NOT NULL,
  received_at TEXT NOT NULL
);
