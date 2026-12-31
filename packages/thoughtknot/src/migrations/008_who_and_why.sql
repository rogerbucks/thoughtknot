-- Which assistant made a change, why, for what job, and what it started from (#3457). The kind of who made it was there already.
-- An older app that writes to this vault leaves them empty.
-- oldest_reader: 6
ALTER TABLE revisions ADD COLUMN agent_name TEXT CHECK (agent_name IS NULL OR length(agent_name) BETWEEN 1 AND 60);
ALTER TABLE revisions ADD COLUMN why TEXT CHECK (why IS NULL OR length(why) BETWEEN 1 AND 500);
ALTER TABLE revisions ADD COLUMN job TEXT CHECK (job IS NULL OR length(job) BETWEEN 1 AND 120);
-- The version of the record that the writer started from. Empty when a tool did not say.
ALTER TABLE revisions ADD COLUMN from_rev INTEGER;
