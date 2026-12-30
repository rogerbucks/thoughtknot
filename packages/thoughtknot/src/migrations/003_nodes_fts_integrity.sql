-- Repair FTS5 external-content sync triggers so soft-deleted rows never break
-- VALUES('rebuild') or VALUES('integrity-check'). Queries filter n.deleted_at IS NULL.
-- Uses a single AFTER UPDATE trigger so delete always runs before insert (SQLite fires
-- multiple AFTER UPDATE triggers in LIFO order).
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
