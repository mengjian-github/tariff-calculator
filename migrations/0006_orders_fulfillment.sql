-- Fulfillment bookkeeping: each order records who bought it, which plan and
-- the provider's checkout/payment intent so webhook and relay can verify
-- events against this site's own saved order. No cargo or card data.
ALTER TABLE orders ADD COLUMN email TEXT;
ALTER TABLE orders ADD COLUMN plan TEXT;
ALTER TABLE orders ADD COLUMN provider_session TEXT;
ALTER TABLE orders ADD COLUMN paid_at INTEGER;
ALTER TABLE orders ADD COLUMN refunded_at INTEGER;
ALTER TABLE orders ADD COLUMN amount INTEGER;
ALTER TABLE orders ADD COLUMN currency TEXT DEFAULT 'usd';
