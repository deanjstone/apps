-- sparky: what decides which reading wins, and the billed kWh typed in with a bill.
-- source_partial is 1 for the last interval of the export that wrote a reading (it may be part-finished);
-- source_total is that export's house total at the instant. The bill columns stay NULL when nothing was typed in.
-- Applied by the owner's live steps, never by a deploy.
ALTER TABLE readings ADD COLUMN source_partial INTEGER NOT NULL DEFAULT 0 CHECK (source_partial IN (0, 1));
ALTER TABLE readings ADD COLUMN source_total REAL NOT NULL DEFAULT 0;
ALTER TABLE bills ADD COLUMN kwh REAL CHECK (kwh IS NULL OR kwh >= 0);
ALTER TABLE bills ADD COLUMN peak_kwh REAL CHECK (peak_kwh IS NULL OR peak_kwh >= 0);
ALTER TABLE bills ADD COLUMN off_peak_kwh REAL CHECK (off_peak_kwh IS NULL OR off_peak_kwh >= 0);
ALTER TABLE bills ADD COLUMN general_kwh REAL CHECK (general_kwh IS NULL OR general_kwh >= 0);
