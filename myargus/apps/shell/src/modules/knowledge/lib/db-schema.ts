// Where the index lives in the browser: PGlite's OPFS store, named for the shell's origin.
// The module merge kept the origin and this name, so a profile that indexed chats
// while knowledge was its own app at /knowledge/ opens the same data. Renaming it orphans that data.
export const KNOWLEDGE_DATA_DIR = 'opfs-ahp://ai-knowledge'

// The trailing ALTER brings OPFS databases created before `metadata` existed up
// to date; CREATE TABLE IF NOT EXISTS alone would leave them without it.
export const SCHEMA = `
  CREATE TABLE IF NOT EXISTS chats (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    date        TEXT,
    source      TEXT,
    summary     TEXT,
    tags        TEXT,
    embedding   TEXT,
    indexed_at  TEXT,
    metadata    TEXT
  );

  CREATE TABLE IF NOT EXISTS chunks (
    id          TEXT PRIMARY KEY,
    chat_id     TEXT,
    chunk_index INTEGER,
    text        TEXT,
    embedding   TEXT
  );

  CREATE TABLE IF NOT EXISTS index_state (
    file_path  TEXT PRIMARY KEY,
    file_hash  TEXT,
    indexed_at TEXT
  );

  CREATE TABLE IF NOT EXISTS sync_queue (
    id         INTEGER PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    table_name TEXT,
    record_id  TEXT,
    operation  TEXT,
    payload    TEXT,
    created_at TEXT
  );

  ALTER TABLE chats ADD COLUMN IF NOT EXISTS metadata TEXT;
`
