-- trial_task settlement rows are deduplicated by a stable event id derived
-- from the logical job, so a retry or a replayed settlement inserts nothing.
ALTER TABLE shipsite_events ADD COLUMN event_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS shipsite_events_event_id ON shipsite_events (event_id);
