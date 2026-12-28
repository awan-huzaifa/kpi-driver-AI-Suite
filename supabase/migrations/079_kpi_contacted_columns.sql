-- Add contacted tracking columns to kpi_events
ALTER TABLE kpi_events
  ADD COLUMN IF NOT EXISTS contacted       boolean,
  ADD COLUMN IF NOT EXISTS same_day_contact boolean;
