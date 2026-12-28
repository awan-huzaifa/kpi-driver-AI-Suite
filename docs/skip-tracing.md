# Skip Tracing — Technical Handover Doc

Skip tracing, APN lookup, and DNC check logging tool powered by Tracerfy API (routed via n8n). No AI involved. The app receives results from n8n and stores them with per-flow billing.

---

## How It Works

```
GHL contact triggers skip tracing / APN / DNC workflow
       ↓
n8n calls Tracerfy API for the lookup
n8n sends POST to https://www.kpidriver.ai/api/skip-tracing/ingest
with header: x-webhook-secret: <WEBHOOK_SECRET>
Payload includes: flow type, hit/miss result, contact info, lookup-specific data
       ↓
App stores the log in skip_tracing_logs table
App deducts per-flow rate from company wallet
```

---

## Access & Auth

- Route prefix: `/skip-tracing/*`
- Gated by `users.app_skip_tracing = true` in middleware
- `admin` and `super_admin` always bypass the flag check
- Ingest route (`/api/skip-tracing/ingest`) is in `PUBLIC_PATHS`
- Auth: `x-webhook-secret` header matching `WEBHOOK_SECRET` env var
- **URL must be `www.kpidriver.ai`** — non-www redirects and strips headers

---

## Flow Types

Three distinct lookup types, detected from the `type` field in the payload:

| `type` value | Flow | What it does |
|-------------|------|-------------|
| `skiptrace` | Normal skiptrace | Address-based person lookup |
| `address_skiptrace` | Advanced skiptrace | Address-based lookup with owner identification (`find_owner = true`) |
| `apn` | APN lookup | Parcel number lookup (has `parcel_id` in payload) |
| `dnc` | DNC check | Do-not-call registry check (has `national_dnc` in payload) |

---

## Ingest Route — `POST /api/skip-tracing/ingest`

File: `apps/web/app/api/skip-tracing/ingest/route.ts`

### Required payload fields

| Field | Type | Description |
|-------|------|-------------|
| `location_id` | string | GHL sub-account ID |
| `type` | string | Flow type discriminator: `apn`, `dnc`, `skiptrace`, or `address_skiptrace` |

### Common optional fields

| Field | Type | Description |
|-------|------|-------------|
| `contact_id` | string | GHL contact ID |
| `contact_name` | string | Contact name |
| `lead_source` | string | Lead source |
| `crmLink` | string | URL to GHL contact |
| `hit` | boolean | Whether the lookup returned a result |
| `credits_deducted` | number | Credits Tracerfy deducted |
| `persons_count` | number | Number of persons returned |

### Flow-specific fields saved to indexed columns

**APN flow** (`type = "apn"`):
- `parcel_id`, `county`, `state`

**DNC flow** (`type = "dnc"`):
- `phone`, `is_clean`, `national_dnc`, `state_dnc`, `dma`, `litigator`, `phone_type`

**Skiptrace flows** (`type = "skiptrace"` or `"address_skiptrace"`):
- `address`, `city`, `state`, `zip`, `find_owner`

Full raw payload is always stored in `skip_tracing_logs.payload` JSONB regardless of flow type.

### Processing steps

1. Verify `x-webhook-secret` header
2. Detect flow type from `type` field
3. Resolve company: `companies.ghl_sub_account_id = location_id`
4. Fetch per-flow billing rates from `billing_config` (app = `'skip_tracing'`)
5. Wallet pre-check (only when `credits_deducted > 0`)
6. Insert into `skip_tracing_logs` with flow-specific indexed columns + full `payload` JSONB
7. Deduct from company wallet
8. Auto-topup check

---

## Pages

| Route | File | Description |
|-------|------|-------------|
| `/skip-tracing` | `page.tsx` + `skip-tracing-client.tsx` | Full log list with filters + detail modal |

Single page. The detail modal varies by flow type:
- **APN + Skiptrace**: collapsible PersonCards showing phones and emails
- **DNC**: DNC flag chips (national DNC, state DNC, litigator, phone type)

### Filter options
- Flow type (All / APN / DNC / Skiptrace)
- Result (All / Hit / Miss)
- Date range (DateRangePicker)
- Search (contact name)
- Company filter (super_admin only)

---

## Database Table

### `skip_tracing_logs`

| Column | Type | Description |
|--------|------|-------------|
| `id` | uuid | Primary key |
| `company_id` | uuid | FK to companies |
| `contact_id` | text | GHL contact ID |
| `contact_name` | text | |
| `flow_type` | text | `apn`, `dnc`, or `skiptrace` |
| `hit` | boolean | Whether lookup returned a result |
| `credits_deducted` | int | Tracerfy credits used |
| `persons_count` | int | Number of persons returned |
| `cost_usd` | numeric | Amount charged |
| `provider_cost_usd` | numeric | Tracerfy's actual cost |
| `lead_source` | text | |
| `crm_link` | text | |
| `payload` | jsonb | Full raw webhook payload |
| **APN columns** | | `parcel_id`, `county`, `state` |
| **DNC columns** | | `phone`, `is_clean`, `national_dnc`, `state_dnc`, `dma`, `litigator`, `phone_type` |
| **Skiptrace columns** | | `address`, `city`, `state`, `zip`, `find_owner` |
| `created_at` | timestamptz | |

---

## Billing / Cost

Per-webhook, per-flow-type flat rate. One webhook = one deduction:

```
deduction = rate based on flow type (from billing_config)
```

Rates in `billing_config` table (app = `'skip_tracing'`). Company-level override supported.

Default charged rates:
| Flow | Rate |
|------|------|
| Normal skiptrace | `st_charged_normal_usd` — $0.02 |
| Advanced skiptrace (address_skiptrace) | `st_charged_advanced_usd` — $0.04 |
| APN lookup | `st_charged_apn_usd` — $0.10 |
| DNC check | `st_charged_dnc_usd` — $0.02 |

Provider cost rates (`st_normal_rate_usd`, `st_advanced_rate_usd`, etc.) logged separately for profit tracking.

---

## n8n Setup Notes

- n8n calls Tracerfy API and assembles the payload
- Must include `type` field to identify the flow: `apn`, `dnc`, `skiptrace`, or `address_skiptrace`
- Must send `x-webhook-secret` header matching `WEBHOOK_SECRET` env var
- Must POST to `https://www.kpidriver.ai/api/skip-tracing/ingest` (with www)
- `location_id` must match `companies.ghl_sub_account_id` exactly

---

## Key Files

```
apps/web/
  app/
    api/skip-tracing/ingest/route.ts       -- ingest entry point
    skip-tracing/
      layout.tsx                           -- sidebar + auth
      page.tsx                             -- server: data fetch
      skip-tracing-client.tsx              -- client: filter, table, detail modal
```
