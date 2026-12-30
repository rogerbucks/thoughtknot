-- Upgrade canonical container collections from role='element' to role='container'
-- and backfill default_layout where NULL (#3261).
-- Upgrade livelists rows to role='lens' while keeping content_json='{}' and
-- preserving any legacy inline metadata under properties_json._lens_meta.
-- Idempotent and safe for both research.sqlite and private.sqlite.
-- trust_status, verified_at, rev, and historical revisions.confirm_digest stay untouched.

UPDATE nodes
SET role = 'container',
    default_layout = CASE
      WHEN default_layout IS NOT NULL THEN default_layout
      WHEN COALESCE(json_extract(properties_json, '$._legacy_collection'), json_extract(properties_json, '$._mission_store'), kind) = 'topics' THEN 'spatial'
      ELSE 'flow'
    END
WHERE COALESCE(json_extract(properties_json, '$._legacy_collection'), json_extract(properties_json, '$._mission_store'), kind)
      IN ('topics', 'pages', 'containers', 'sections', 'missions')
  AND (role = 'element' OR (role = 'container' AND default_layout IS NULL));

UPDATE nodes
SET role = 'lens',
    properties_json = CASE
      WHEN content_json IS NOT NULL
        AND TRIM(content_json) NOT IN ('', '{}', 'null')
        AND json_extract(properties_json, '$._lens_meta') IS NULL
      THEN json_set(properties_json, '$._lens_meta', json(content_json))
      ELSE properties_json
    END,
    content_json = '{}'
WHERE COALESCE(json_extract(properties_json, '$._legacy_collection'), json_extract(properties_json, '$._mission_store'), kind) = 'livelists'
  AND (role != 'lens' OR TRIM(content_json) NOT IN ('', '{}'));
