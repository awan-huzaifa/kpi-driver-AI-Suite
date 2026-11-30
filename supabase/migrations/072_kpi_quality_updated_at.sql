-- 072_kpi_quality_updated_at.sql
-- Adds quality_updated_at to kpi_events to track when quality was last changed.

ALTER TABLE public.kpi_events
  ADD COLUMN IF NOT EXISTS quality_updated_at timestamptz;
