-- sparky: which export wrote each reading, so a later-ending export wins and a part-finished one never replaces a complete one.
-- source_sha is the SHA-256 of the file that wrote the row ('post' for a posted reading); source_end is the UTC time that file's
-- last interval ends. Existing rows (none are stored before the database is bound) read as the oldest possible source.
-- Applied by the owner's live steps, never by a deploy.
ALTER TABLE readings ADD COLUMN source_sha TEXT NOT NULL DEFAULT '';
ALTER TABLE readings ADD COLUMN source_end TEXT NOT NULL DEFAULT '';
