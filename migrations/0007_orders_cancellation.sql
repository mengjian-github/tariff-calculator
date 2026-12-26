-- Cancellation bookkeeping: customer.subscription.deleted records when the
-- buyer cancelled. Access keeps until the end of the paid period (the FAQ's
-- promise), so the tier is not revoked here; the column only deduplicates
-- repeated cancellation events for the same order.
ALTER TABLE orders ADD COLUMN cancelled_at INTEGER;
