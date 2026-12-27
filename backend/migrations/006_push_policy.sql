-- NULL disables a category. Re-enabling starts a new window so muted messages stay muted.
CREATE TABLE push_policy (
  category text PRIMARY KEY,
  enabled_from timestamptz DEFAULT now()
);
INSERT INTO push_policy(category) VALUES
  ('availability'), ('schedule'), ('swap'), ('reminder'), ('attendance'), ('payroll'), ('other');
CREATE INDEX notifications_push_unread ON notifications(user_id, created_at) WHERE NOT is_read;
