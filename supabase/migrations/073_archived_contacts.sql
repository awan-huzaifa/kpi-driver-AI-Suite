-- Add archived flag to all three tables so deleted GHL contacts
-- are hidden from analytics without being removed from the DB.

ALTER TABLE public.kpi_events  ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;
ALTER TABLE public.call_logs   ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;
ALTER TABLE public.sms_logs    ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS kpi_events_archived_idx  ON public.kpi_events (company_id, archived);
CREATE INDEX IF NOT EXISTS call_logs_archived_idx   ON public.call_logs  (company_id, archived);
CREATE INDEX IF NOT EXISTS sms_logs_archived_idx    ON public.sms_logs   (company_id, archived);
