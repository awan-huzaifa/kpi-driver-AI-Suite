# Note Taker — Technical Handover Doc

AI-powered call note-taking tool. GHL records a call, an n8n workflow transcribes it via Whisper and summarizes it via GPT, then sends the result to this app for storage and display. No Claude involved — the AI work happens entirely inside n8n before the payload reaches the app.

---

## How It Works

```
GHL records call
       ↓
GHL post-call workflow fires
       ↓
n8n receives the webhook
n8n transcribes audio → Whisper (OpenAI)
n8n summarizes transcript → GPT-5.4 Mini (OpenAI)
n8n sends POST to https://www.kpidriver.ai/api/note-taker/ingest
with header: x-webhook-secret: <WEBHOOK_SECRET>
Payload includes: summary, token counts, duration, rep name, contact info, transcript
       ↓
App stores the note in note_taker_calls table
App bills the company based on token counts + duration passed in the payload
```

**Key difference from Sales Coach**: the AI processing (Whisper + GPT) happens inside n8n, not in the app. The app is a dumb receiver — it just stores what n8n sends and deducts the cost from the company wallet based on the token counts n8n reports.

---

## Access & Auth

- Route prefix: `/note-taker/*`
- Gated by `users.app_note_taker = true` in middleware
- `admin` and `super_admin` always bypass the flag check
- Ingest route (`/api/note-taker/ingest`) is in `PUBLIC_PATHS` — bypasses Supabase session auth
- Auth: `x-webhook-secret` header matching `WEBHOOK_SECRET` env var
- **URL must be `www.kpidriver.ai`** — non-www redirects and strips headers

---

## Ingest Route — `POST /api/note-taker/ingest`

File: `apps/web/app/api/note-taker/ingest/route.ts`

### Required payload fields

| Field | Type | Description |
|-------|------|-------------|
| `location_id` | string | GHL sub-account ID — matched against `companies.ghl_sub_account_id` |

### Optional payload fields

| Field | Type | Description |
|-------|------|-------------|
| `call_direction` | string | `"inbound"` or `"outbound"` |
| `to` | string | To number |
| `from` | string | From number |
| `summary` | string | AI-generated summary (from GPT in n8n) |
| `normal_summary` | string | Plain/non-AI summary |
| `input_tokens` | number | GPT input tokens used — drives billing |
| `output_tokens` | number | GPT output tokens used — drives billing |
| `duration_sec` | number | Call duration in seconds — drives Whisper billing |
| `agent_name` | string | Rep name — used to look up `agent_type` from `users` table |
| `contact_name` | string | Contact name from GHL |
| `call_id` | string | External call ID — used as idempotency key to prevent duplicate inserts |
| `lead_source` | string | Lead source label |
| `contact_Phone` | string | Contact phone number |
| `agent_phone` | string | Agent phone number |
| `crm_link` | string | URL to contact in GHL |
| `stage` | string | GHL opportunity stage |
| `customFields` | array | `[{ key, value }]` — arbitrary GHL custom fields |
| `transcript` | string | Full call transcript |
| `recording_url` | string | URL to call recording |

### Processing steps

1. Verify `x-webhook-secret` header
2. Resolve company: `companies.ghl_sub_account_id = location_id`
3. Best-effort user lookup by `agent_name` to get `agent_type` (not required, doesn't block)
4. Wallet balance pre-check — rejects if balance ≤ 0
5. Fetch billing rates from `billing_config` (app = `'note_taker'`)
6. Compute cost: `(duration_sec / 60) × whisper_rate + tokens × gpt_rates`
7. Insert into `note_taker_calls` (idempotent on `external_call_id` / `call_id`)
8. Log usage to `ai_usage_logs`, deduct from company wallet

---

## Pages

| Route | File | Description |
|-------|------|-------------|
| `/note-taker` | `app/note-taker/page.tsx` + `note-taker-client.tsx` | Full call list with filter bar + detail modal |

The page is a single view — there are no sub-pages. The detail modal shows:
- AI summary and plain summary
- Full transcript (collapsible)
- Audio player for the recording
- Call metadata: direction, duration, rep, contact, stage, lead source, CRM link
- Custom fields from GHL
- Token/cost breakdown (admin+ only)

### Filter options
- Direction (All / Inbound / Outbound)
- Date range (DateRangePicker — Today / Last 7 Days / Last 30 Days / This Month / All Time / Custom)
- Search (contact name, agent name, phone)
- Company filter (super_admin only)

---

## Database Table

### `note_taker_calls`

| Column | Type | Description |
|--------|------|-------------|
| `id` | uuid | Primary key |
| `company_id` | uuid | FK to companies |
| `external_call_id` | text | GHL call ID — UNIQUE constraint for idempotency |
| `call_direction` | text | inbound / outbound |
| `to_number` | text | |
| `from_number` | text | |
| `contact_name` | text | |
| `contact_phone` | text | |
| `agent_name` | text | |
| `agent_phone` | text | |
| `agent_type` | text | Looked up from users table at ingest time |
| `duration_sec` | int | Used for Whisper cost calc |
| `lead_source` | text | |
| `stage` | text | GHL opportunity stage |
| `crm_link` | text | |
| `custom_fields` | jsonb | `[{ key, value }]` |
| `ai_summary` | text | GPT-generated summary |
| `normal_summary` | text | Plain summary |
| `transcript` | text | Full transcript |
| `recording_url` | text | |
| `input_tokens` | int | GPT input tokens (reported by n8n) |
| `output_tokens` | int | GPT output tokens (reported by n8n) |
| `cost_usd` | numeric | Total charged amount for this call |
| `created_at` | timestamptz | |

---

## Billing / Cost

Cost is computed from what n8n reports in the payload — the app does not call any AI itself:

```
deduction = (duration_sec / 60) × nt_whisper_charged_per_min   (Whisper transcription)
          + (input_tokens  / 1M) × nt_gpt_input_charged_per_m   (GPT input)
          + (output_tokens / 1M) × nt_gpt_output_charged_per_m  (GPT output)
```

Rates in `billing_config` table (app = `'note_taker'`). Company-level override supported.

Default rates:
- Whisper: $0.006/min
- GPT input: $0.75/M tokens
- GPT output: $4.50/M tokens

Both charged rates (what the company pays) and provider cost rates (what OpenAI charges) are stored separately for profit tracking.

---

## n8n Setup Notes

- n8n receives GHL post-call webhook and does the actual AI work (Whisper + GPT)
- n8n must pass `input_tokens`, `output_tokens`, and `duration_sec` in the payload for billing to work correctly
- Must send `x-webhook-secret` header matching `WEBHOOK_SECRET` env var
- Must POST to `https://www.kpidriver.ai/api/note-taker/ingest` (with www)
- `location_id` must match `companies.ghl_sub_account_id` exactly
- `call_id` should be the GHL call ID — acts as idempotency key to prevent double-inserts on n8n retries

---

## Key Files

```
apps/web/
  app/
    api/note-taker/ingest/route.ts       -- ingest entry point
    note-taker/
      layout.tsx                         -- sidebar + auth
      page.tsx                           -- server: data fetch
      note-taker-client.tsx              -- client: filter, table, detail modal
```
