-- ─────────────────────────────────────────────────────────────────────────────
-- 071_ghl_message_logs.sql
-- GHL Marketplace webhook storage for inbound/outbound calls and SMS.
--
-- Changes:
--   1. Add ghl_user_id to users table (populated manually per rep)
--   2. Extend call_logs with missing columns from InboundMessage schema
--   3. Create sms_logs table (mirrors call_logs structure for SMS channel)
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 1. ghl_user_id on users ───────────────────────────────────────────────────
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS ghl_user_id text;

CREATE UNIQUE INDEX IF NOT EXISTS users_ghl_user_id_idx
  ON public.users (ghl_user_id)
  WHERE ghl_user_id IS NOT NULL;

-- ── 2. Extend call_logs ───────────────────────────────────────────────────────
-- Drop old CHECK constraints that are too narrow, re-add wider ones
ALTER TABLE public.call_logs
  DROP CONSTRAINT IF EXISTS call_logs_direction_check,
  DROP CONSTRAINT IF EXISTS call_logs_status_check;

ALTER TABLE public.call_logs
  ADD CONSTRAINT call_logs_direction_check
    CHECK (direction IN ('inbound', 'outbound')),
  ADD CONSTRAINT call_logs_status_check
    CHECK (status IN ('completed', 'busy', 'voicemail', 'no_answer', 'missed', 'cancelled'));

ALTER TABLE public.call_logs
  ADD COLUMN IF NOT EXISTS conversation_id      text,
  ADD COLUMN IF NOT EXISTS message_id           text,
  ADD COLUMN IF NOT EXISTS call_status          text,
  ADD COLUMN IF NOT EXISTS attachments          text[]   NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS message_type         text,
  ADD COLUMN IF NOT EXISTS message_type_string  text,
  ADD COLUMN IF NOT EXISTS ghl_user_id          text,
  ADD COLUMN IF NOT EXISTS contact_name         text,
  ADD COLUMN IF NOT EXISTS source               text,
  ADD COLUMN IF NOT EXISTS original_message_id  text;

-- Idempotency on message_id (GHL retries delivery)
CREATE UNIQUE INDEX IF NOT EXISTS call_logs_message_id_idx
  ON public.call_logs (company_id, message_id)
  WHERE message_id IS NOT NULL;

-- ── 3. sms_logs ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.sms_logs (
  id                       uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id               uuid        NOT NULL REFERENCES companies(id) ON DELETE CASCADE,

  -- GHL identifiers
  location_id              text,
  contact_id               text        NOT NULL,
  contact_name             text,
  conversation_id          text,
  message_id               text,

  -- Message classification
  direction                text        NOT NULL
                           CHECK (direction IN ('inbound', 'outbound')),
  status                   text,
  content_type             text,
  body                     text,
  attachments              text[]      NOT NULL DEFAULT '{}',
  conversation_provider_id text,
  message_type_string      text,
  source                   text,
  original_message_id      text,

  -- Numbers
  from_number              text,
  to_number                text,

  -- Timing
  occurred_at              timestamptz NOT NULL,
  created_at               timestamptz NOT NULL DEFAULT now(),

  -- Rep attribution
  ghl_user_id              text,
  user_id                  uuid        REFERENCES users(id) ON DELETE SET NULL,

  -- Idempotency
  UNIQUE (company_id, message_id),

  -- Full raw payload
  metadata                 jsonb       NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS sms_logs_company_occurred  ON public.sms_logs (company_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS sms_logs_company_contact   ON public.sms_logs (company_id, contact_id);
CREATE INDEX IF NOT EXISTS sms_logs_user_occurred     ON public.sms_logs (user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS sms_logs_direction         ON public.sms_logs (company_id, direction);

-- ── RLS ───────────────────────────────────────────────────────────────────────
ALTER TABLE public.sms_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY sms_logs_select_super_admin ON public.sms_logs
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM users u WHERE u.id = auth.uid() AND u.access_role = 'super_admin')
  );

CREATE POLICY sms_logs_select_admin ON public.sms_logs
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.access_role = 'admin' AND u.company_id = sms_logs.company_id
    )
  );

CREATE POLICY sms_logs_select_user ON public.sms_logs
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.access_role = 'user' AND u.company_id = sms_logs.company_id
    )
    AND user_id = auth.uid()
  );
