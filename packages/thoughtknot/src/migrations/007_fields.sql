-- The list of fields (#3346). A value stays in properties_json on its note, under storage_key. Renaming a field never
-- changes that key. A deleted field gives its key up, so a later value under it is a field of its own.
-- This only adds a table, so an app that knows format 6 can still open the vault. It ignores the list.
-- oldest_reader: 6
CREATE TABLE fields (
  id               TEXT PRIMARY KEY,
  storage_key      TEXT NOT NULL,
  name             TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  kind             TEXT NOT NULL,
  choices_json     TEXT NOT NULL DEFAULT '[]' CHECK (json_type(choices_json) = 'array'),
  settings_json    TEXT NOT NULL DEFAULT '{}' CHECK (json_type(settings_json) = 'object'),
  -- The values of a deleted field wait here until the bin is emptied.
  kept_json        TEXT NOT NULL DEFAULT '[]' CHECK (json_type(kept_json) = 'array'),
  created_by_kind  TEXT NOT NULL DEFAULT 'human' CHECK (created_by_kind IN ('human','ai','importer','system')),
  rev              INTEGER NOT NULL DEFAULT 1,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  deleted_at       TEXT
);

CREATE UNIQUE INDEX idx_fields_name ON fields(name) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX idx_fields_key ON fields(storage_key) WHERE deleted_at IS NULL;
