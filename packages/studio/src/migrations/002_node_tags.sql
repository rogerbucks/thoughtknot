-- System-wide first-class tags table (#3116).
CREATE TABLE IF NOT EXISTS node_tags (
  node_id    TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  tag        TEXT NOT NULL CHECK (length(trim(tag)) > 0 AND length(tag) <= 64),
  created_at TEXT NOT NULL,
  PRIMARY KEY (node_id, tag)
);

CREATE INDEX IF NOT EXISTS idx_node_tags_tag ON node_tags(tag);
