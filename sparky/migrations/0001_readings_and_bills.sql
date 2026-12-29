-- sparky D1 schema, first migration. Applied by the owner's live steps, never by a deploy.
-- Times are ISO 8601 UTC text (millisecond precision, ending in Z), so a range query compares text in time order.

CREATE TABLE IF NOT EXISTS readings (
  channel TEXT NOT NULL CHECK (length(channel) BETWEEN 1 AND 64),
  at TEXT NOT NULL,
  kwh REAL NOT NULL CHECK (kwh >= 0),
  PRIMARY KEY (channel, at)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS bills (
  id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 64),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  file_name TEXT
);
