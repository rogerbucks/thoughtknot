-- ThoughtKnot Stage 2 Core Model — Initial SQLite3MC Schema (#3115 Slice 1)
-- Applies identically to both research.sqlite (Tier 2) and private.sqlite (Tier 1).

CREATE TABLE vault_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE nodes (
  id                TEXT PRIMARY KEY,
  role              TEXT NOT NULL CHECK (role IN ('element', 'container', 'lens')),
  kind              TEXT NOT NULL,
  title             TEXT NOT NULL DEFAULT '',
  topic             TEXT NOT NULL,
  context_id        TEXT,
  privacy_tier      TEXT NOT NULL CHECK (privacy_tier IN ('tier1_private', 'tier2_research')),
  lifecycle_status  TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('seed','active','paused','planned','reference','archived')),
  trust_status      TEXT NOT NULL DEFAULT 'not checked' CHECK (trust_status IN ('not checked','my link','official')),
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

CREATE TABLE edges (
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
  trust_status     TEXT NOT NULL DEFAULT 'not checked' CHECK (trust_status IN ('not checked','my link','official')),
  verified_at      TEXT,
  created_by_kind  TEXT NOT NULL DEFAULT 'human' CHECK (created_by_kind IN ('human','ai','importer','system')),
  valid_from       TEXT,
  valid_to         TEXT,
  rev              INTEGER NOT NULL DEFAULT 1,
  created_at       TEXT NOT NULL,
  deleted_at       TEXT,
  CHECK (kind != 'annotates' OR anchor_space IS NOT NULL)
);

CREATE TABLE snapshots (
  id               TEXT PRIMARY KEY,
  root_node_id     TEXT NOT NULL REFERENCES nodes(id),
  as_at_rev_id     INTEGER NOT NULL,
  recorded_at      TEXT NOT NULL,
  basis_hash       TEXT NOT NULL,
  payload_json     TEXT NOT NULL CHECK (json_valid(payload_json)),
  created_by_kind  TEXT NOT NULL CHECK (created_by_kind IN ('human','system')),
  created_at       TEXT NOT NULL
);

CREATE TABLE placements (
  id                  TEXT PRIMARY KEY,
  parent_id           TEXT NOT NULL REFERENCES nodes(id),
  child_id            TEXT NOT NULL REFERENCES nodes(id),
  x                   REAL,
  y                   REAL,
  w                   REAL CHECK (w IS NULL OR w > 0),
  h                   REAL CHECK (h IS NULL OR h > 0),
  col                 INTEGER,
  order_idx           REAL NOT NULL DEFAULT 0,
  col_span            INTEGER NOT NULL DEFAULT 1 CHECK (col_span >= 1),
  row_span            INTEGER NOT NULL DEFAULT 1 CHECK (row_span >= 1),
  tab_order           INTEGER,
  frozen_snapshot_id  TEXT REFERENCES snapshots(id) ON DELETE RESTRICT,
  properties_json     TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(properties_json)),
  created_by_kind     TEXT NOT NULL DEFAULT 'human' CHECK (created_by_kind IN ('human','ai','importer','system')),
  rev                 INTEGER NOT NULL DEFAULT 1,
  deleted_at          TEXT
);

CREATE TABLE blobs (
  blob_id          TEXT PRIMARY KEY,
  sha256           TEXT NOT NULL CHECK (length(sha256) = 64),
  byte_size        INTEGER NOT NULL CHECK (byte_size >= 0),
  mime             TEXT NOT NULL,
  chunk_ver        INTEGER NOT NULL DEFAULT 1,
  pinned_at        TEXT,
  created_at       TEXT NOT NULL
);

CREATE TABLE node_blobs (
  node_id          TEXT NOT NULL REFERENCES nodes(id),
  blob_id          TEXT NOT NULL REFERENCES blobs(blob_id),
  PRIMARY KEY (node_id, blob_id)
);

CREATE TABLE node_goals (
  node_id          TEXT NOT NULL REFERENCES nodes(id),
  goal_id          TEXT NOT NULL,
  PRIMARY KEY (node_id, goal_id)
);

CREATE TABLE datasets (
  dataset_id       TEXT PRIMARY KEY REFERENCES nodes(id) ON DELETE RESTRICT,
  table_name       TEXT NOT NULL UNIQUE,
  columns_json     TEXT NOT NULL CHECK (json_valid(columns_json)),
  schema_rev       INTEGER NOT NULL DEFAULT 1,
  created_at       TEXT NOT NULL
);

CREATE TABLE spans (
  span_id          TEXT PRIMARY KEY,
  node_id          TEXT NOT NULL REFERENCES nodes(id),
  blob_id          TEXT REFERENCES blobs(blob_id),
  source_file      TEXT,
  span_type        TEXT NOT NULL CHECK (span_type IN ('text_block_range','region_box','card_block','media_time')),
  locator_json     TEXT NOT NULL CHECK (json_valid(locator_json)),
  excerpt_sha256   TEXT CHECK (excerpt_sha256 IS NULL OR length(excerpt_sha256) = 64),
  created_at       TEXT NOT NULL,
  deleted_at       TEXT
);

CREATE TABLE ink_strokes (
  stroke_id        TEXT PRIMARY KEY,
  ink_node_id      TEXT NOT NULL REFERENCES nodes(id),
  seq              INTEGER NOT NULL,
  coord_unit       TEXT NOT NULL DEFAULT 'norm' CHECK (coord_unit IN ('norm','px','pct')),
  page             INTEGER,
  ref_w            REAL,
  ref_h            REAL,
  min_x            REAL NOT NULL,
  min_y            REAL NOT NULL,
  max_x            REAL NOT NULL,
  max_y            REAL NOT NULL,
  path_json        TEXT NOT NULL CHECK (json_valid(path_json) AND length(CAST(path_json AS BLOB)) <= 262144),
  color            TEXT NOT NULL,
  width            REAL NOT NULL DEFAULT 2.0 CHECK (width > 0),
  rev              INTEGER NOT NULL DEFAULT 1,
  created_at       TEXT NOT NULL,
  deleted_at       TEXT
);

CREATE TABLE timeline_tracks (
  id               TEXT PRIMARY KEY,
  container_id     TEXT NOT NULL REFERENCES nodes(id),
  name             TEXT NOT NULL,
  audio_node_id    TEXT REFERENCES nodes(id),
  duration_ms      INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
  rev              INTEGER NOT NULL DEFAULT 1,
  deleted_at       TEXT
);

CREATE TABLE timeline_cues (
  id               TEXT PRIMARY KEY,
  track_id         TEXT NOT NULL REFERENCES timeline_tracks(id) ON DELETE CASCADE,
  step_idx         INTEGER CHECK (step_idx IS NULL OR step_idx >= 0),
  at_ms            INTEGER NOT NULL DEFAULT 0 CHECK (at_ms >= 0),
  duration_ms      INTEGER NOT NULL DEFAULT 300 CHECK (duration_ms >= 0),
  easing           TEXT NOT NULL DEFAULT 'ease-in-out',
  target_node_id   TEXT NOT NULL REFERENCES nodes(id),
  target_stroke_id TEXT REFERENCES ink_strokes(stroke_id) ON DELETE CASCADE,
  target_span_id   TEXT REFERENCES spans(span_id) ON DELETE CASCADE,
  props_json       TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(props_json)),
  rev              INTEGER NOT NULL DEFAULT 1,
  CHECK (NOT (target_stroke_id IS NOT NULL AND target_span_id IS NOT NULL))
);

CREATE TABLE view_overrides (
  id                   TEXT PRIMARY KEY,
  target_container_id  TEXT NOT NULL REFERENCES nodes(id),
  owner_id             TEXT NOT NULL DEFAULT 'default',
  name                 TEXT NOT NULL DEFAULT '',
  layout_mode          TEXT,
  chrome               TEXT CHECK (chrome IS NULL OR chrome IN ('unbounded','whisper','boxed')),
  nesting_style        TEXT CHECK (nesting_style IS NULL OR nesting_style IN ('flush','indented')),
  deltas_json          TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(deltas_json)),
  persistence          TEXT NOT NULL DEFAULT 'ephemeral' CHECK (persistence IN ('saved','ephemeral')),
  bin_state            TEXT NOT NULL DEFAULT 'open' CHECK (bin_state IN ('open','binned','paused_linked')),
  closed_at            TEXT,
  expires_at           TEXT,
  created_by_kind      TEXT NOT NULL DEFAULT 'human' CHECK (created_by_kind IN ('human','ai','system')),
  rev                  INTEGER NOT NULL DEFAULT 1,
  updated_at           TEXT NOT NULL,
  deleted_at           TEXT
);

CREATE TABLE revisions (
  rev_id           INTEGER PRIMARY KEY AUTOINCREMENT,
  tx_id            TEXT NOT NULL,
  entry_kind       TEXT NOT NULL CHECK (entry_kind IN ('diff','snapshot')),
  base_rev_id      INTEGER,
  record_rev       INTEGER NOT NULL,
  table_name       TEXT NOT NULL,
  record_id        TEXT NOT NULL,
  op               TEXT NOT NULL CHECK (op IN ('insert','update','delete','batch','purge')),
  diff_json        TEXT NOT NULL CHECK (json_valid(diff_json)),
  pinned_reason    TEXT CHECK (pinned_reason IS NULL OR pinned_reason IN ('official','frozen')),
  recorded_at      TEXT NOT NULL,
  source           TEXT NOT NULL,
  actor_kind       TEXT NOT NULL CHECK (actor_kind IN ('human','ai','importer','system')),
  actor_id         TEXT NOT NULL,
  trust_status     TEXT,
  confirm_digest   TEXT,
  verified_at      TEXT
);

-- Core Indexes (18)
CREATE INDEX idx_nodes_scope      ON nodes(topic, role, kind) WHERE deleted_at IS NULL;
CREATE INDEX idx_nodes_context    ON nodes(context_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_nodes_ephemeral  ON nodes(expires_at) WHERE persistence = 'ephemeral' AND deleted_at IS NULL;
CREATE INDEX idx_edges_from       ON edges(from_id, kind) WHERE deleted_at IS NULL;
CREATE INDEX idx_edges_to         ON edges(to_id, kind) WHERE deleted_at IS NULL;
CREATE INDEX idx_edges_sub_to     ON edges(to_id, to_sub_kind, to_sub_id) WHERE to_sub_id IS NOT NULL;
CREATE INDEX idx_place_parent     ON placements(parent_id, order_idx) WHERE deleted_at IS NULL;
CREATE INDEX idx_place_child      ON placements(child_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_ink_node_seq     ON ink_strokes(ink_node_id, deleted_at, seq);
CREATE INDEX idx_spans_node       ON spans(node_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_tl_container     ON timeline_tracks(container_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_tl_cues_track    ON timeline_cues(track_id, at_ms, step_idx);
CREATE INDEX idx_tl_cues_target   ON timeline_cues(target_node_id);
CREATE INDEX idx_vo_container     ON view_overrides(target_container_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_vo_ephemeral     ON view_overrides(expires_at) WHERE persistence = 'ephemeral' AND deleted_at IS NULL;
CREATE INDEX idx_rev_record       ON revisions(table_name, record_id, rev_id);
CREATE INDEX idx_rev_tx           ON revisions(tx_id);
CREATE INDEX idx_rev_time         ON revisions(recorded_at);

-- FTS5 Full-Text Search Virtual Table & Sync Triggers
-- Soft-deleted rows (deleted_at IS NOT NULL) are excluded from the FTS5 index.
CREATE VIRTUAL TABLE nodes_fts USING fts5(
  title,
  content_json,
  properties_json,
  topic,
  content='nodes',
  content_rowid='rowid'
);

CREATE TRIGGER trg_nodes_fts_ai AFTER INSERT ON nodes
WHEN NEW.deleted_at IS NULL
BEGIN
  INSERT INTO nodes_fts(rowid, title, content_json, properties_json, topic)
  VALUES (NEW.rowid, NEW.title, NEW.content_json, NEW.properties_json, NEW.topic);
END;

CREATE TRIGGER trg_nodes_fts_ad AFTER DELETE ON nodes
WHEN OLD.deleted_at IS NULL
BEGIN
  INSERT INTO nodes_fts(nodes_fts, rowid, title, content_json, properties_json, topic)
  VALUES ('delete', OLD.rowid, OLD.title, OLD.content_json, OLD.properties_json, OLD.topic);
END;

CREATE TRIGGER trg_nodes_fts_au_remove AFTER UPDATE ON nodes
WHEN OLD.deleted_at IS NULL
BEGIN
  INSERT INTO nodes_fts(nodes_fts, rowid, title, content_json, properties_json, topic)
  VALUES ('delete', OLD.rowid, OLD.title, OLD.content_json, OLD.properties_json, OLD.topic);
END;

CREATE TRIGGER trg_nodes_fts_au_insert AFTER UPDATE ON nodes
WHEN NEW.deleted_at IS NULL
BEGIN
  INSERT INTO nodes_fts(rowid, title, content_json, properties_json, topic)
  VALUES (NEW.rowid, NEW.title, NEW.content_json, NEW.properties_json, NEW.topic);
END;

-- Ownership Triggers for timeline_cues (BEFORE INSERT / BEFORE UPDATE)
-- Enforces that target_stroke_id belongs to target_node_id (ink_strokes.ink_node_id)
-- and target_span_id belongs to target_node_id (spans.node_id).
CREATE TRIGGER trg_timeline_cues_owner_ins BEFORE INSERT ON timeline_cues
BEGIN
  SELECT CASE
    WHEN NEW.target_stroke_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM ink_strokes
       WHERE stroke_id = NEW.target_stroke_id
         AND ink_node_id = NEW.target_node_id
     )
    THEN RAISE(ABORT, 'timeline_cues: target_stroke_id does not belong to target_node_id')
  END;
  SELECT CASE
    WHEN NEW.target_span_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM spans
       WHERE span_id = NEW.target_span_id
         AND node_id = NEW.target_node_id
     )
    THEN RAISE(ABORT, 'timeline_cues: target_span_id does not belong to target_node_id')
  END;
END;

CREATE TRIGGER trg_timeline_cues_owner_upd BEFORE UPDATE OF target_node_id, target_stroke_id, target_span_id ON timeline_cues
BEGIN
  SELECT CASE
    WHEN NEW.target_stroke_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM ink_strokes
       WHERE stroke_id = NEW.target_stroke_id
         AND ink_node_id = NEW.target_node_id
     )
    THEN RAISE(ABORT, 'timeline_cues: target_stroke_id does not belong to target_node_id')
  END;
  SELECT CASE
    WHEN NEW.target_span_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM spans
       WHERE span_id = NEW.target_span_id
         AND node_id = NEW.target_node_id
     )
    THEN RAISE(ABORT, 'timeline_cues: target_span_id does not belong to target_node_id')
  END;
END;
