-- pragma: foreign_keys=off
-- Add 'working' (trusted-to-discuss) trust tier to nodes and edges (#3242).
-- Rebuilds nodes and edges safely while preserving all rows, rowids, constraints,
-- 001 + 004 indexes, and 003 FTS5 external-content sync triggers.

CREATE TABLE nodes_new (
  id                TEXT PRIMARY KEY,
  role              TEXT NOT NULL CHECK (role IN ('element', 'container', 'lens')),
  kind              TEXT NOT NULL,
  title             TEXT NOT NULL DEFAULT '',
  topic             TEXT NOT NULL,
  context_id        TEXT,
  privacy_tier      TEXT NOT NULL CHECK (privacy_tier IN ('tier1_private', 'tier2_research')),
  lifecycle_status  TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('seed','active','paused','planned','reference','archived')),
  trust_status      TEXT NOT NULL DEFAULT 'not checked' CHECK (trust_status IN ('not checked','my link','working','official')),
  verified_at       TEXT,
  default_layout    TEXT,
  default_chrome    TEXT CHECK (default_chrome IS NULL OR default_chrome IN ('unbounded','whisper','boxed')),
  nesting_style     TEXT CHECK (nesting_style IS NULL OR nesting_style IN ('flush','indented')),
  source_query      TEXT,
  query_grammar     TEXT CHECK (query_grammar IS NULL OR query_grammar IN ('guard_v1','kv_v1')),
  inspector_binding TEXT CHECK (inspector_binding IS NULL OR inspector_binding IN ('selection')),
  inspector_hint    TEXT CHECK (inspector_hint IS NULL OR json_valid(inspector_hint)),
  representations   TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(representations)),
  content_json      TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(content_json) AND length(CAST(content_json AS BLOB)) <= 900000),
  properties_json   TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(properties_json)),
  persistence       TEXT NOT NULL DEFAULT 'saved' CHECK (persistence IN ('saved', 'ephemeral')),
  bin_state         TEXT NOT NULL DEFAULT 'open' CHECK (bin_state IN ('open','binned','paused_linked')),
  closed_at         TEXT,
  expires_at        TEXT,
  created_by_kind   TEXT NOT NULL DEFAULT 'human' CHECK (created_by_kind IN ('human','ai','importer','system')),
  updated_by_kind   TEXT NOT NULL DEFAULT 'human' CHECK (updated_by_kind IN ('human','ai','importer','system')),
  schema_ver        INTEGER NOT NULL DEFAULT 1,
  valid_from        TEXT,
  valid_to          TEXT,
  rev               INTEGER NOT NULL DEFAULT 1,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  deleted_at        TEXT,
  CHECK (trust_status != 'official' OR verified_at IS NOT NULL),
  CHECK (role != 'element' OR persistence = 'saved')
);

INSERT INTO nodes_new (
  rowid, id, role, kind, title, topic, context_id, privacy_tier,
  lifecycle_status, trust_status, verified_at, default_layout, default_chrome,
  nesting_style, source_query, query_grammar, inspector_binding, inspector_hint,
  representations, content_json, properties_json, persistence, bin_state,
  closed_at, expires_at, created_by_kind, updated_by_kind, schema_ver,
  valid_from, valid_to, rev, created_at, updated_at, deleted_at
)
SELECT
  rowid, id, role, kind, title, topic, context_id, privacy_tier,
  lifecycle_status, trust_status, verified_at, default_layout, default_chrome,
  nesting_style, source_query, query_grammar, inspector_binding, inspector_hint,
  representations, content_json, properties_json, persistence, bin_state,
  closed_at, expires_at, created_by_kind, updated_by_kind, schema_ver,
  valid_from, valid_to, rev, created_at, updated_at, deleted_at
FROM nodes;

DROP TABLE nodes;
ALTER TABLE nodes_new RENAME TO nodes;

-- Recreate nodes indexes from 001_init.sql
CREATE INDEX idx_nodes_scope      ON nodes(topic, role, kind) WHERE deleted_at IS NULL;
CREATE INDEX idx_nodes_context    ON nodes(context_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_nodes_ephemeral  ON nodes(expires_at) WHERE persistence = 'ephemeral' AND deleted_at IS NULL;

-- Recreate nodes scale indexes from 004_scale_indexes.sql
CREATE INDEX IF NOT EXISTS idx_nodes_legacy_col
  ON nodes(json_extract(properties_json, '$._legacy_collection'), id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_nodes_mission_store
  ON nodes(json_extract(properties_json, '$._mission_store'), id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_nodes_legacy_id
  ON nodes(json_extract(properties_json, '$._legacy_id'))
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_nodes_kind_lower
  ON nodes(LOWER(kind))
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_nodes_updated_active
  ON nodes(updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_nodes_kind_updated_active
  ON nodes(kind, updated_at DESC)
  WHERE deleted_at IS NULL;

-- Recreate FTS5 sync triggers from 003_nodes_fts_integrity.sql
DROP TRIGGER IF EXISTS trg_nodes_fts_ai;
DROP TRIGGER IF EXISTS trg_nodes_fts_ad;
DROP TRIGGER IF EXISTS trg_nodes_fts_au_remove;
DROP TRIGGER IF EXISTS trg_nodes_fts_au_insert;
DROP TRIGGER IF EXISTS trg_nodes_fts_au;

CREATE TRIGGER trg_nodes_fts_ai AFTER INSERT ON nodes
BEGIN
  INSERT INTO nodes_fts(rowid, title, content_json, properties_json, topic)
  VALUES (NEW.rowid, NEW.title, NEW.content_json, NEW.properties_json, NEW.topic);
END;

CREATE TRIGGER trg_nodes_fts_ad AFTER DELETE ON nodes
BEGIN
  INSERT INTO nodes_fts(nodes_fts, rowid, title, content_json, properties_json, topic)
  VALUES ('delete', OLD.rowid, OLD.title, OLD.content_json, OLD.properties_json, OLD.topic);
END;

CREATE TRIGGER trg_nodes_fts_au AFTER UPDATE ON nodes
BEGIN
  INSERT INTO nodes_fts(nodes_fts, rowid, title, content_json, properties_json, topic)
  VALUES ('delete', OLD.rowid, OLD.title, OLD.content_json, OLD.properties_json, OLD.topic);
  INSERT INTO nodes_fts(rowid, title, content_json, properties_json, topic)
  VALUES (NEW.rowid, NEW.title, NEW.content_json, NEW.properties_json, NEW.topic);
END;

INSERT INTO nodes_fts(nodes_fts) VALUES ('rebuild');

-- Rebuild edges with 'working' trust tier
CREATE TABLE edges_new (
  id               TEXT PRIMARY KEY,
  from_id          TEXT NOT NULL REFERENCES nodes(id),
  from_sub_kind    TEXT CHECK (from_sub_kind IS NULL OR from_sub_kind IN ('row','span','stroke','placement')),
  from_sub_id      TEXT,
  to_id            TEXT NOT NULL REFERENCES nodes(id),
  to_sub_kind      TEXT CHECK (to_sub_kind IS NULL OR to_sub_kind IN ('row','span','stroke','placement')),
  to_sub_id        TEXT,
  kind             TEXT NOT NULL,
  direction_mode   TEXT NOT NULL DEFAULT 'directed' CHECK (direction_mode IN ('directed','undirected','bidirectional')),
  anchor_space     TEXT CHECK (anchor_space IS NULL OR anchor_space IN ('element','container')),
  anchor_json      TEXT CHECK (anchor_json IS NULL OR json_valid(anchor_json)),
  properties_json  TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(properties_json)),
  trust_status     TEXT NOT NULL DEFAULT 'not checked' CHECK (trust_status IN ('not checked','my link','working','official')),
  verified_at      TEXT,
  created_by_kind  TEXT NOT NULL DEFAULT 'human' CHECK (created_by_kind IN ('human','ai','importer','system')),
  valid_from       TEXT,
  valid_to         TEXT,
  rev              INTEGER NOT NULL DEFAULT 1,
  created_at       TEXT NOT NULL,
  deleted_at       TEXT,
  CHECK (kind != 'annotates' OR anchor_space IS NOT NULL)
);

INSERT INTO edges_new (
  rowid, id, from_id, from_sub_kind, from_sub_id, to_id, to_sub_kind, to_sub_id,
  kind, direction_mode, anchor_space, anchor_json, properties_json,
  trust_status, verified_at, created_by_kind, valid_from, valid_to, rev,
  created_at, deleted_at
)
SELECT
  rowid, id, from_id, from_sub_kind, from_sub_id, to_id, to_sub_kind, to_sub_id,
  kind, direction_mode, anchor_space, anchor_json, properties_json,
  trust_status, verified_at, created_by_kind, valid_from, valid_to, rev,
  created_at, deleted_at
FROM edges;

DROP TABLE edges;
ALTER TABLE edges_new RENAME TO edges;

-- Recreate edges indexes from 001_init.sql
CREATE INDEX idx_edges_from       ON edges(from_id, kind) WHERE deleted_at IS NULL;
CREATE INDEX idx_edges_to         ON edges(to_id, kind) WHERE deleted_at IS NULL;
CREATE INDEX idx_edges_sub_to     ON edges(to_id, to_sub_kind, to_sub_id) WHERE to_sub_id IS NOT NULL;

-- Recreate edges scale indexes from 004_scale_indexes.sql
CREATE INDEX IF NOT EXISTS idx_edges_active_id
  ON edges(id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_edges_created_active
  ON edges(created_at DESC)
  WHERE deleted_at IS NULL;
