# KPI Dashboard — Technical Handover Doc

Real-time business KPI tracking dashboard. GHL automations fire webhooks directly to this app when key business events happen (lead submissions, stage changes, quality updates, etc.). The app stores the events and displays them in source-specific funnel views and leaderboards.

No AI, no n8n for core data — GHL standard webhooks post directly to the app.

---

## How Data Flows In (GHL → App)

```
GHL automation fires (e.g. lead submitted, stage changed, quality updated)
       ↓
GHL standard webhook sends POST to https://www.kpidriver.ai/api/kpi/ingest
with header: x-webhook-secret: <KPI_WEBHOOK_SECRET>
Payload: standard GHL fields + customData object with type discriminator
       ↓
App dispatches by customData.type to the right handler
Handler inserts/updates rows in kpi_events table
```

**Important**: uses `KPI_WEBHOOK_SECRET` env var — different from `WEBHOOK_SECRET` used by all other ingest routes.

**URL must be `www.kpidriver.ai`** — non-www redirects and strips headers.

---

## Access & Auth

- Route prefix: `/kpi-dashboard/*`
- Access gating: currently open to users with platform access (no dedicated `app_kpi_dashboard` flag yet)
- Ingest route (`/api/kpi/ingest`) is in `PUBLIC_PATHS`
- Auth: `x-webhook-secret` header matching `KPI_WEBHOOK_SECRET` env var (separate secret from other ingest routes)

---

## Ingest Route — `POST /api/kpi/ingest`

File: `apps/web/app/api/kpi/ingest/route.ts`

### Payload structure

GHL standard webhook format:

```json
{
  "contact_id": "...",
  "full_name": "...",
  "email": "...",
  "date_created": "...",
  "contact_type": "...",
  "location": { "id": "GHL_SUB_ACCOUNT_ID" },
  "customData": {
    "type": "acq_leads",   // discriminator — dispatches to the right handler
    "kpi": "Lead",
    "acqmanager": "John Smith",
    ... other custom fields
  }
}
```

### Event types (customData.type)

| Type | Handler | What it does |
|------|---------|-------------|
| `acq_leads` | `handleAcqLead` | Inserts a new ACQ lead row in `kpi_events` |
| `dispo_leads` | `handleDispoLead` | Inserts a new DISPO lead row in `kpi_events` |
| `quality_update` | `handleQualityUpdate` | Updates `quality` on an existing lead row |
| `stage_update` | `handleStageUpdate` | Updates `stage` on an existing lead row |
| `score_update` | `handleScoreUpdate` | Updates `score` on an existing lead row |
| Unknown | Catch-all | Saved to `kpi_unknown_events` table (never silently dropped) |

### Update handler matching

All three update handlers (`quality_update`, `stage_update`, `score_update`) find the row to update by:
```
company_id = resolved company
contact_id = body.contact_id
kpi_name ILIKE 'lead'   ← case-insensitive match
```

If no row is found, the response includes `updated: false, reason: "lead_not_found"` — the lead row must exist first (created by `acq_leads` or `dispo_leads`).

---

## GHL Automations Registered

Defined in `apps/web/lib/kpi/webhook-registry.ts` — single source of truth for all automations sending to this endpoint.

### Currently built/live

| GHL Folder | Automation Name | Type | What it fires on |
|-----------|----------------|------|-----------------|
| 00 - Notifications & Contact/Opps / 02 - Lead Contacts | 08.1 - Lead Submission Form | `acq_leads` | New ACQ lead submitted via form |
| 00 - Notifications & Contact/Opps / 02 - Lead Contacts | 08.2 - CSV Lead Submission | `acq_leads` | Bulk CSV lead import |
| *(to be added)* | Quality update automation | `quality_update` | Contact quality field changes |
| *(to be added)* | Stage update automation | `stage_update` | Pipeline stage changes |
| *(to be added)* | Score update automation | `score_update` | Lead score field changes |
| *(to be added)* | 00.0 - Potential Buyer Created | `dispo_leads` | New DISPO lead created |

To add a new automation: add an entry in `webhook-registry.ts`, add a handler case in `route.ts`, update status to `"live"` once tested.

---

## customData Fields (ACQ + DISPO leads)

Both `acq_leads` and `dispo_leads` share the same field set. All map from GHL custom variables:

| GHL Variable | Column | Type |
|-------------|--------|------|
| `kpi` | `kpi_name` | string |
| `datekpi` | `occurred_at` | date |
| `crmlink` | `crm_link` | string |
| `phone` | `contact_phone` | string |
| `address` | `contact_address` | string |
| `leadsource` | `lead_source` | string |
| `campaign` | `campaign` | string |
| `callcount` | `call_count` | number |
| `stage` | `stage` | string |
| `pipeline` | `pipeline` | string |
| `quality` | `quality` | string |
| `score` | `score` | text |
| `feedback` | `feedback` | string |
| `agent` | `agent_name` | string |
| `user` | `ghl_user_name` | string |
| `acqmanager` | `acq_manager` | string |
| `acqleadmanager` | `acq_lead_manager` | string |
| `dispomanager` | `dispo_manager` | string |
| `dispoleadmanager` | `dispo_lead_manager` | string |
| `transactioncoordinator` | `transaction_coordinator` | string |
| `underwriter` | `underwriter` | string |
| `fus` | `fus` | string |
| `initialexitstrategy` | `initial_exit_strategy` | string |
| `finalexitstrategy` | `final_exit_strategy` | string |
| `temperature` | `temperature` | string |
| `appointmentdateandtime` | `appointment_at` | date |
| `reduction` | `reduction` | number |
| `actualprofit` | `actual_profit` | number |
| `potentialprofit` | `potential_profit` | number |
| `marketingprice` | `marketing_price` | number |

DISPO-only additional fields: `addressinterested`, `potentialbuyercity`, `potentialbuyerstate`, `currentshowingaddress`, `currentshowingphonenumber`.

**Note**: GHL sends `""` (literal two double-quotes) for unset custom fields. The route sanitizes these to `null`.

---

## Pages

| Route | File | Description |
|-------|------|-------------|
| `/kpi-dashboard` | `page.tsx` + `overview-client.tsx` | Overview dashboard |
| `/kpi-dashboard/acq` | `acq/page.tsx` + `acq-funnel-client.tsx` | ACQ funnel: Speed to Lead KPIs, pipeline stats, rep leaderboard |
| `/kpi-dashboard/dispo` | `dispo/page.tsx` + `dispo-funnel-client.tsx` | DISPO funnel |
| `/kpi-dashboard/leaderboard` | `leaderboard/page.tsx` + `leaderboard-client.tsx` | Rep leaderboard |
| `/kpi-dashboard/source/[slug]` | `source/[slug]/page.tsx` + `source-client.tsx` | Per-source funnel (dynamic route) |
| `/kpi-dashboard/ppc` | `ppc/page.tsx` + `ppc-client.tsx` | PPC source view |
| `/kpi-dashboard/ppl` | `ppl/page.tsx` + `ppl-client.tsx` | PPL source view |
| `/kpi-dashboard/seo` | `seo/page.tsx` + `seo-client.tsx` | SEO source view |
| `/kpi-dashboard/dm` | `dm/page.tsx` + `dm-client.tsx` | Direct Mail source view |
| `/kpi-dashboard/listed` | `listed/page.tsx` + `listed-client.tsx` | Listed source view |
| `/kpi-dashboard/calls` | `calls/page.tsx` + `calls-client.tsx` | Calls view |
| `/kpi-dashboard/sms` | `sms/page.tsx` + `sms-client.tsx` | SMS view |
| `/kpi-dashboard/ceo` | `ceo/page.tsx` + `ceo-client.tsx` | CEO summary view |
| `/kpi-dashboard/finances` | `finances/page.tsx` + `finances-client.tsx` | Finances view |
| `/kpi-dashboard/settings` | `settings/page.tsx` + `settings-client.tsx` | Dashboard settings |

---

## Database Tables

| Table | Purpose |
|-------|---------|
| `kpi_events` | Main events table. One row per lead event. `kpi_type = 'ACQ'` or `'DISPO'`. All customData fields stored as dedicated columns plus `metadata` JSONB for overflow. |
| `kpi_unknown_events` | Catch-all for unrecognized `customData.type` values. Super admin SELECT only. Columns: `location_id`, `event_type`, `payload` JSONB. Never silently dropped. |

---

## GHL Setup Notes

- Each GHL automation must send to `https://www.kpidriver.ai/api/kpi/ingest` (with www)
- Must include header `x-webhook-secret` with value from `KPI_WEBHOOK_SECRET` env var
- Must use GHL **standard webhook** (not custom HTTP request) — the route reads `body.location.id` for the sub-account ID
- `customData.type` is the required discriminator — without it, the request is rejected
- `body.contact_id` is required — used for update handlers to find the existing row
- `body.location.id` must match `companies.ghl_sub_account_id` exactly

---

## Key Files

```
apps/web/
  app/
    api/kpi/ingest/route.ts              -- main ingest + all handlers
    api/kpi/native-ingest/route.ts       -- future stub (no handlers yet)
    kpi-dashboard/
      layout.tsx                         -- sidebar + auth
      page.tsx + overview-client.tsx     -- overview
      acq/page.tsx + acq-funnel-client.tsx -- ACQ funnel (main active view)
      dispo/                             -- DISPO funnel
      leaderboard/                       -- rep leaderboard
      source/[slug]/                     -- per-source dynamic pages
      ... (other source-specific pages)
  lib/kpi/
    webhook-registry.ts                  -- living registry of all GHL automations
```
