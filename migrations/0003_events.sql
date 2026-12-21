-- The site's own measurement record (anonymous in aggregate mode).
CREATE TABLE IF NOT EXISTS shipsite_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  props TEXT NOT NULL,
  sid TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS shipsite_events_created_at ON shipsite_events (created_at);
CREATE INDEX IF NOT EXISTS shipsite_events_name ON shipsite_events (name);
