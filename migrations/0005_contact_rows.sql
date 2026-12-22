-- The contact message row the owner's Studio inbox reads (owner-accounts.md):
-- (id, path, payload, created_at) with id "msg_" + 16 hex, created_at ISO time.
-- The old table stored (topic, email, message, epoch-ms); rebuild the row shape
-- in place, keeping existing ids and content.
CREATE TABLE IF NOT EXISTS shipsite_contact_messages_v2 (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL
);

INSERT INTO shipsite_contact_messages_v2 (id, path, payload, created_at)
SELECT
  'msg_' || substr(lower(hex(id)), 1, 16),
  'contact',
  json_object(
    'email', COALESCE(email, ''),
    'message', COALESCE(message, ''),
    'topic', COALESCE(topic, '')
  ),
  CASE
    WHEN typeof(created_at) = 'integer'
      THEN strftime('%Y-%m-%dT%H:%M:%SZ', created_at / 1000, 'unixepoch')
    ELSE COALESCE(created_at, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  END
FROM shipsite_contact_messages
WHERE id IS NOT NULL
ON CONFLICT(id) DO NOTHING;

DROP TABLE shipsite_contact_messages;

ALTER TABLE shipsite_contact_messages_v2 RENAME TO shipsite_contact_messages;

CREATE INDEX IF NOT EXISTS idx_shipsite_contact_messages_created_at
  ON shipsite_contact_messages (created_at);
