-- Scale & query-path indexes for Phase B2 (#3213).
-- All statements are idempotent and safe to apply on existing encrypted vaults.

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

CREATE INDEX IF NOT EXISTS idx_edges_active_id
  ON edges(id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_edges_created_active
  ON edges(created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_place_parent_order_id
  ON placements(parent_id, order_idx, id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_vo_container_updated
  ON view_overrides(target_container_id, updated_at DESC)
  WHERE deleted_at IS NULL;
