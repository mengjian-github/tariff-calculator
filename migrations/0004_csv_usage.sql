-- Monthly CSV export usage counter per account. Stores nothing but the
-- month and a count; no cargo, amounts or files.
CREATE TABLE IF NOT EXISTS csv_export_usage (
  email TEXT NOT NULL,
  month TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (email, month)
);
