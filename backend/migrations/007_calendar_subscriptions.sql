-- A private subscription can change its time window without changing its URL.
-- Shared URLs are rotated whenever the owner changes the exposed range.
CREATE TABLE calendar_subscriptions (
  user_id integer NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('personal', 'share')),
  token_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  start_date date NOT NULL,
  end_date date NOT NULL CHECK (end_date >= start_date),
  PRIMARY KEY (user_id, purpose)
);
