-- Some installations recorded version 3 before the review workflow was added.
ALTER TABLE shift_offers
  ADD COLUMN IF NOT EXISTS claimant_id int REFERENCES employees(employee_id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS market_policy (
  singleton boolean PRIMARY KEY DEFAULT TRUE CHECK (singleton),
  require_review boolean NOT NULL DEFAULT TRUE
);
INSERT INTO market_policy (singleton, require_review)
VALUES (TRUE, TRUE) ON CONFLICT (singleton) DO NOTHING;
