-- Attendance, payroll and workload queries deliberately select PUBLISHED only.
ALTER TABLE schedules
  DROP CONSTRAINT schedules_status_check,
  ADD CONSTRAINT schedules_status_check
    CHECK (status IN ('DRAFT', 'PUBLISHED', 'DRAFT_RESERVE', 'RESERVE')),
  ADD CONSTRAINT schedules_reserve_role_check
    CHECK (status NOT IN ('DRAFT_RESERVE', 'RESERVE') OR role_id IS NULL);

ALTER TABLE draft_schedule_items ADD COLUMN is_reserve boolean NOT NULL DEFAULT false;
ALTER TABLE schedule_settings ADD COLUMN reserve_count integer NOT NULL DEFAULT 0 CHECK (reserve_count >= 0);
