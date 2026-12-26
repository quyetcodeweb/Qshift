CREATE TABLE personal_calendars (
  user_id int PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  digest text UNIQUE NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE shift_offers (
  offer_id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  schedule_id int UNIQUE NOT NULL REFERENCES schedules ON DELETE CASCADE,
  claimant_id int REFERENCES employees ON DELETE SET NULL,
  owner_id int NOT NULL REFERENCES employees ON DELETE CASCADE,
  shift_id int NOT NULL REFERENCES shifts ON DELETE CASCADE,
  work_date date NOT NULL,
  role_id int REFERENCES roles ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- An edit or swap cancels the offer, even if the original owner later gets the shift back.
CREATE FUNCTION withdraw_shift_offer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM shift_offers WHERE schedule_id = OLD.schedule_id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER withdraw_changed_offer AFTER UPDATE ON schedules
FOR EACH ROW WHEN (OLD IS DISTINCT FROM NEW) EXECUTE FUNCTION withdraw_shift_offer();

CREATE TABLE push_devices (
  device_id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  endpoint text UNIQUE NOT NULL,
  keys jsonb NOT NULL,
  minutes int NOT NULL CHECK (minutes IN (10,15,30,60)),
  subscribed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE push_deliveries (
  device_id int NOT NULL REFERENCES push_devices ON DELETE CASCADE,
  event_key text NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(device_id,event_key)
);

CREATE TABLE market_policy (
  singleton boolean PRIMARY KEY DEFAULT TRUE CHECK(singleton),
  require_review boolean NOT NULL DEFAULT TRUE
);
INSERT INTO market_policy DEFAULT VALUES;
