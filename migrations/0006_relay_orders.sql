-- Durable checkout orders for the payment relay and webhook: every order is
-- saved here before the buyer is redirected to the provider, so both paths can
-- match the provider's objects back to this project's own record. Also the
-- per-event ledger that makes fulfillment happen once across both paths.
CREATE TABLE IF NOT EXISTS checkout_orders (
  order_id TEXT PRIMARY KEY,
  session_id TEXT,
  subscription_id TEXT,
  payment_intent_id TEXT,
  project_id TEXT NOT NULL,
  plan TEXT NOT NULL,
  tier TEXT NOT NULL,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  purchaser TEXT NOT NULL,
  mode TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_checkout_orders_session ON checkout_orders (session_id);
CREATE INDEX IF NOT EXISTS idx_checkout_orders_purchaser ON checkout_orders (purchaser);

CREATE TABLE IF NOT EXISTS pay_events (
  event_id TEXT PRIMARY KEY,
  order_id TEXT,
  type TEXT NOT NULL,
  mode TEXT NOT NULL,
  deduped INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pay_events_order ON pay_events (order_id);
