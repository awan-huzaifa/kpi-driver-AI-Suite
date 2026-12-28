# Data Enrichment — Technical Handover Doc

Simple data logging and billing tool. When GHL runs a data enrichment lookup (via an external provider like Axesso), n8n captures the result and sends it to this app. The app stores the enriched fields and bills the company per lookup.

No AI involved. The app is purely a receiver — it stores what n8n sends and deducts a flat per-call rate from the company wallet.

---

## How It Works

```
GHL contact triggers data enrichment workflow
       ↓
n8n calls the enrichment provider (e.g. Axesso)
n8n sends POST to https://www.kpidriver.ai/api/data-enrichment/ingest
with header: x-webhook-secret: <WEBHOOK_SECRET>
Payload includes: contact info + array of enriched key/value fields
       ↓
App stores the log in data_enrichment_logs table
App deducts flat per-call rate from company wallet
```

---

## Access & Auth

- Route prefix: `/data-enrichment/*`
- Gated by `users.app_data_enrichment = true` in middleware
- `admin` and `super_admin` always bypass the flag check
- Ingest route (`/api/data-enrichment/ingest`) is in `PUBLIC_PATHS`
- Auth: `x-webhook-secret` header matching `WEBHOOK_SECRET` env var
- **URL must be `www.kpidriver.ai`** — non-www redirects and strips headers

---

## Ingest Route — `POST /api/data-enrichment/ingest`

File: `apps/web/app/api/data-enrichment/ingest/route.ts`

### Required payload fields

| Field | Type | Description |
|-------|------|-------------|
| `location_id` | string | GHL sub-account ID — matched against `companies.ghl_sub_account_id` |
| `fields` | array | `[{ key: string, value: unknown }]` — enriched data key/value pairs |

### Optional payload fields

| Field | Type | Description |
|-------|------|-------------|
| `record_id` | string | GHL contact ID — idempotency key |
| `name` | string | Contact name |
| `CRM Link` | string | URL to contact in GHL |
| `contact_Phone` | string | Contact phone number |
| `lead_source` | string | Lead source label |

### Processing steps

1. Verify `x-webhook-secret` header
2. Resolve company: `companies.ghl_sub_account_id = location_id`
3. Wallet balance pre-check — rejects if balance ≤ 0
4. Fetch per-call charged rate from `billing_config` (app = `'data_enrichment'`)
5. Insert into `data_enrichment_logs` (idempotent on `external_id` / `record_id`)
6. Deduct from company wallet
7. Log usage to `ai_usage_logs`

---

## Pages

| Route | File | Description |
|-------|------|-------------|
| `/data-enrichment` | `page.tsx` + `data-enrichment-client.tsx` | Full log list with filter bar + detail modal showing all enriched fields |

Single page — no sub-pages. The detail modal shows all `fields` as a key/value table, plus contact info, CRM link, lead source, and cost.

### Filter options
- Direction (not applicable — all enrichments)
- Date range (DateRangePicker)
- Search (contact name, phone)
- Company filter (super_admin only)

---

## Database Table

### `data_enrichment_logs`

| Column | Type | Description |
|--------|------|-------------|
| `id` | uuid | Primary key |
| `company_id` | uuid | FK to companies |
| `external_id` | text | GHL contact ID — UNIQUE constraint for idempotency |
| `contact_name` | text | |
| `contact_phone` | text | |
| `crm_link` | text | URL to contact in GHL |
| `lead_source` | text | |
| `fields` | jsonb | `[{ key, value }]` — all enriched data |
| `cost_usd` | numeric | Amount charged for this lookup |
| `created_at` | timestamptz | |

---

## Billing / Cost

Flat per-call rate — no tokens, no AI:

```
deduction = de_charged_per_call_usd   (one webhook = one call = one deduction)
```

Rate in `billing_config` table (app = `'data_enrichment'`). Company-level override supported.

Default charged rate: `$0.0018/call` (matches Axesso's per-call cost by default — no markup built in unless configured).

Provider cost rate (`de_cost_per_call_usd`) logged separately for profit tracking.

---

## n8n Setup Notes

- n8n calls the enrichment provider and assembles `fields` as an array of `{ key, value }` pairs
- Must send `x-webhook-secret` header matching `WEBHOOK_SECRET` env var
- Must POST to `https://www.kpidriver.ai/api/data-enrichment/ingest` (with www)
- `record_id` should be the GHL contact ID — acts as idempotency key
- `location_id` must match `companies.ghl_sub_account_id` exactly

---

## Key Files

```
apps/web/
  app/
    api/data-enrichment/ingest/route.ts        -- ingest entry point
    data-enrichment/
      layout.tsx                               -- sidebar + auth
      page.tsx                                 -- server: data fetch
      data-enrichment-client.tsx               -- client: filter, table, detail modal
```
