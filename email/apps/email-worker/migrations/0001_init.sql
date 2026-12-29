-- Message metadata. `id` is an INTEGER PRIMARY KEY (rowid alias) so it can be
-- reused directly as messages_fts's rowid, letting search results join back
-- to this table without a separate mapping.
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id TEXT,
  sender TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  recipients_json TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  in_reply_to TEXT,
  references_header TEXT,
  read_state INTEGER NOT NULL DEFAULT 0,
  trash_state INTEGER NOT NULL DEFAULT 0,
  received_at INTEGER NOT NULL,
  r2_key TEXT NOT NULL
);

CREATE INDEX idx_messages_thread_id ON messages (thread_id);
CREATE INDEX idx_messages_message_id ON messages (message_id);

-- Standalone (non-external-content) FTS5 table — stores its own copy of
-- subject+body. Inserted with an explicit rowid matching messages.id so
-- search results can join straight back to the metadata row.
CREATE VIRTUAL TABLE messages_fts USING fts5(subject, body);
