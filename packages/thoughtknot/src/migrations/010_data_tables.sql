-- Tables of plain values, changed by named requests that are all in the history (#3542). This only adds: an older app
-- can still open the vault, and no longer exports or imports it.
-- oldest_reader: 6

-- The numbers of rows and columns are never used again, so these only go up. Empty means that the table is still in the
-- form from before, and it is made again before anything reads it.
ALTER TABLE datasets ADD COLUMN next_row_id INTEGER;
ALTER TABLE datasets ADD COLUMN next_col INTEGER;
-- How many rows it has, with those in the bin, and how large their values are. Counting them each time is slow.
ALTER TABLE datasets ADD COLUMN row_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE datasets ADD COLUMN size_bytes INTEGER NOT NULL DEFAULT 0;

-- What each request changed, in parts, so that the change log itself stays small. All of these go with their table, also
-- when an older app empties the bin.
CREATE TABLE data_changes (
  dataset_id    TEXT NOT NULL REFERENCES datasets(dataset_id) ON DELETE CASCADE,
  -- The entry of the change log that this belongs to.
  rev_id        INTEGER NOT NULL,
  part          INTEGER NOT NULL,
  -- 'checkpoint' is for the whole table as it was, which makes going back a long way quicker.
  kind          TEXT NOT NULL DEFAULT 'change' CHECK (kind IN ('change', 'checkpoint')),
  changes_json  TEXT NOT NULL CHECK (json_valid(changes_json)),
  PRIMARY KEY (dataset_id, rev_id, part)
);

-- Where a large paste waits until all of it is in. A paste for a new table has no table yet, and one that is all in keeps
-- one row, numbered 0, so that a part that is sent again is known.
CREATE TABLE data_pastes (
  actor_kind    TEXT NOT NULL,
  actor_id      TEXT NOT NULL,
  paste_id      TEXT NOT NULL,
  part          INTEGER NOT NULL,
  dataset_id    TEXT REFERENCES datasets(dataset_id) ON DELETE CASCADE,
  kept_at       TEXT NOT NULL,
  row_count     INTEGER NOT NULL,
  -- How many parts there will be, and what it is in words, so that it can be found and finished later.
  parts         INTEGER,
  about         TEXT,
  rows_json     TEXT NOT NULL CHECK (json_valid(rows_json)),
  PRIMARY KEY (actor_kind, actor_id, paste_id, part)
);
CREATE INDEX idx_data_pastes_table ON data_pastes(dataset_id) WHERE dataset_id IS NOT NULL;
