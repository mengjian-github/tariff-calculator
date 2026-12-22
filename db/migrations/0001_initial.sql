-- 0001: the schema the Worker reads and writes, in its first form.
-- Applied with: npx wrangler d1 migrations apply DB --env preview (and --env production).

CREATE TABLE IF NOT EXISTS auth_sessions (
  id TEXT PRIMARY KEY,
  google_sub TEXT,
  email TEXT,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  order_id TEXT UNIQUE,
  buyer TEXT,
  email TEXT,
  project_id TEXT,
  tier TEXT,
  period TEXT,
  mode TEXT,
  currency TEXT,
  amount_minor INTEGER,
  provider TEXT,
  provider_order_id TEXT UNIQUE,
  customer_id TEXT,
  status TEXT,
  created_at INTEGER,
  paid_at INTEGER,
  granted_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders(buyer);
CREATE INDEX IF NOT EXISTS idx_orders_email ON orders(email);

CREATE TABLE IF NOT EXISTS pay_entitlements (
  order_id TEXT PRIMARY KEY,
  buyer TEXT NOT NULL,
  tier TEXT NOT NULL,
  period TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  granted_at INTEGER,
  refunded_at INTEGER,
  provider TEXT,
  project_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_pay_entitlements_buyer ON pay_entitlements(buyer);

CREATE TABLE IF NOT EXISTS pay_event_processed (
  id TEXT PRIMARY KEY,
  event_id TEXT,
  provider TEXT,
  mode TEXT,
  project_id TEXT,
  provider_order_id TEXT,
  kind TEXT,
  handled INTEGER,
  created_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pay_event_processed_event ON pay_event_processed(event_id, kind);
-- Idempotency key shared by the webhook and relay paths (test contract: UNIQUE(event_id, kind))
CREATE INDEX IF NOT EXISTS idx_pay_event_order ON pay_event_processed(provider_order_id, kind);

CREATE TABLE IF NOT EXISTS pay_checkout_events (
  id TEXT PRIMARY KEY,
  session_id TEXT,
  kind TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pay_customer (
  email TEXT PRIMARY KEY,
  customer_id TEXT,
  created_at INTEGER
);

CREATE TABLE IF NOT EXISTS shipsite_contact_messages (
  id TEXT PRIMARY KEY,
  path TEXT,
  payload TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS shipsite_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  props TEXT,
  occurred_at TEXT NOT NULL,
  sid TEXT
);

CREATE TABLE IF NOT EXISTS csv_exports (
  buyer_id TEXT NOT NULL,
  plan TEXT NOT NULL,
  request_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (buyer_id, request_id)
);
