-- The version of a note that the user stands behind (#3457). What a place shows of a note comes from here while there
-- are changes that the user has not looked at yet. This only adds a table, which an older app ignores.
-- oldest_reader: 6
CREATE TABLE baselines (
  id             TEXT PRIMARY KEY,
  -- A note that is removed for good takes its baselines along, also when an older app removes it.
  node_id        TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  set_at         TEXT NOT NULL,
  -- 'user': the user set it. 'hold': what an item inside such a note said before an assistant changed it.
  kind           TEXT NOT NULL CHECK (kind IN ('user', 'hold')),
  node_json      TEXT NOT NULL CHECK (json_valid(node_json)),
  -- The last entry of the history when this was kept.
  as_at_rev_id   INTEGER NOT NULL DEFAULT 0,
  -- The last entry of the history when the user ticked. A later change of an item was there when they did.
  ticked_rev_id  INTEGER,
  -- What was inside the note, and where.
  items_json     TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(items_json)),
  -- The strokes of a drawing, once an assistant changed any.
  strokes_json   TEXT CHECK (strokes_json IS NULL OR json_valid(strokes_json)),
  is_current     INTEGER NOT NULL DEFAULT 1 CHECK (is_current IN (0, 1)),
  -- Since when the note has changes that wait for the user. Empty while the note itself is the baseline.
  waiting_since  TEXT,
  -- When the user took the tick off.
  ended_at       TEXT
);
CREATE UNIQUE INDEX idx_baselines_current ON baselines(node_id) WHERE is_current = 1;
CREATE INDEX idx_baselines_waiting ON baselines(node_id) WHERE is_current = 1 AND waiting_since IS NOT NULL;
CREATE INDEX idx_baselines_node ON baselines(node_id, set_at);

-- Each note that is ticked now gets the words that were ticked.
INSERT INTO baselines (id, node_id, set_at, kind, as_at_rev_id, ticked_rev_id, node_json, items_json)
SELECT 'base-' || n.id, n.id, COALESCE(n.verified_at, n.updated_at), 'user',
  (SELECT COALESCE(MAX(rev_id), 0) FROM revisions), (SELECT COALESCE(MAX(rev_id), 0) FROM revisions),
  json_object('id', n.id, 'role', n.role, 'kind', n.kind, 'title', n.title, 'topic', n.topic,
    'default_layout', n.default_layout, 'default_chrome', n.default_chrome, 'nesting_style', n.nesting_style,
    'representations', n.representations, 'content_json', n.content_json, 'properties_json', n.properties_json,
    'verified_at', n.verified_at, 'updated_at', n.updated_at, 'rev', n.rev, 'deleted_at', n.deleted_at),
  (SELECT json_group_array(json(o)) FROM (SELECT json_object('id', p.id, 'child_id', p.child_id, 'x', p.x, 'y', p.y,
      'w', p.w, 'h', p.h, 'col', p.col, 'order_idx', p.order_idx, 'col_span', p.col_span, 'row_span', p.row_span,
      'tab_order', p.tab_order, 'properties_json', p.properties_json, 'frozen_snapshot_id', p.frozen_snapshot_id) AS o
    FROM placements p WHERE p.parent_id = n.id AND p.deleted_at IS NULL ORDER BY p.order_idx, p.id))
FROM nodes n WHERE n.trust_status = 'official' AND n.deleted_at IS NULL;

-- The last entry of the history that this app made. Any later one is from an older app, which keeps no baselines.
INSERT OR REPLACE INTO vault_meta (key, value)
SELECT 'baselines_rev', CAST(COALESCE(MAX(rev_id), 0) AS TEXT) FROM revisions;
