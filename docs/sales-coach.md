# Sales Coach — Technical Handover Doc

AI-powered call scoring tool for real estate sales reps. Calls are recorded in GHL, routed through n8n, and sent to this app for scoring via Claude AI. Reps and managers see scores, coaching notes, and analytics in the dashboard.

---

## How Calls Flow In (GHL → n8n → App)

```
GHL records call
       ↓
GHL workflow fires post-call automation
       ↓
n8n receives the webhook, assembles the payload
(transcript, rep name, contact info, stage, direction, etc.)
       ↓
n8n sends POST to https://www.kpidriver.ai/api/calls/ingest
with header: x-webhook-secret: <WEBHOOK_SECRET>
       ↓
App scores the call with Claude, saves to live_calls table
```


---

## Access & Auth

- Route prefix: `/sales-coach/*`
- Gated by `users.app_sales_coach = true` in middleware (`apps/web/middleware.ts`)
- `admin` and `super_admin` always bypass the flag check
- Ingest route (`/api/calls/ingest`) is in `PUBLIC_PATHS` — bypasses Supabase session auth, uses `x-webhook-secret` header instead
- Env var for ingest auth: `WEBHOOK_SECRET`

---

## Roles & Agent Types

Two independent concepts on every user:

### `users.access_role`
Controls what data the user can see in the dashboard:

| Role | Sees |
|------|------|
| `user` | Own calls only |
| `admin` | All calls in their company |
| `super_admin` | All calls across all companies |

### `users.agent_type`
Controls which scoring rubric is applied and is used as a UI filter:

| Type | Meaning |
|------|---------|
| `fus` | Setter (Follow-Up Specialist) |
| `acq` | Closer (Acquisition) |
| `tc` | Transaction Coordinator |
| `cc` | Client Care |
| `none` | Not a rep — calls are saved but not scored |

Only `fus` and `acq` calls with `app_sales_coach = true` are scored and billed. All other agent types are saved to `live_calls` as `scorable = false`.

---

## Ingest Route — `POST /api/calls/ingest`

File: `apps/web/app/api/calls/ingest/route.ts`

### Required payload fields

| Field | Type | Description |
|-------|------|-------------|
| `agent_name` | string | Rep's full name — matched case-insensitively against `users.full_name` |
| `location_id` | string | GHL sub-account ID — matched against `companies.ghl_sub_account_id` |
| `transcript` | string | Full call transcript text |
| `direction` | `"inbound"` \| `"outbound"` | Call direction |

### Optional payload fields

| Field | Type | Description |
|-------|------|-------------|
| `contact_id` | string | GHL contact ID — used to look up call history for system facts |
| `contact_name` | string | Stored on the row |
| `contact_phone` | string | Stored on the row |
| `agent_phone` | string | Stored for reference only — not used for matching |
| `direction` | string | Inbound/outbound |
| `duration_sec` | number | Call duration |
| `recording_url` | string | Link to call recording |
| `crm_link` | string | Link to GHL contact |
| `stage` | string | GHL opportunity stage at time of call — drives FROM block selection |
| `call_id` | string | GHL call ID |
| `lead_id` | string | GHL lead/opportunity ID |
| `call_date` | string | ISO date |
| `lead_source` | string | Lead source label |
| `known_outcome` | string | Known result of the call |
| `disposition` | string | Rep's stated outcome — used for DISPOSITION_MISMATCH flag |

### Processing steps

1. Verify `x-webhook-secret` header against `WEBHOOK_SECRET` env var
2. Resolve company: `companies.ghl_sub_account_id = location_id`
3. Resolve user: `users.full_name ilike agent_name` scoped to that company + `is_active = true`
4. Wallet balance pre-check (fus/acq with `app_sales_coach = true` only)
5. Compute system facts (SF1–SF4) from prior call history for this `contact_id`
6. Score the call with Claude (`scoreCall(transcript, agent_type, context)`)
7. Insert into `live_calls` with full evaluation JSONB
8. Log usage to `ai_usage_logs` and deduct from company wallet

---

## Scoring — V2 Rubric

Files:
- `apps/web/lib/sales-coach/anthropic/scorer.ts` — `scoreCall()` function
- `apps/web/lib/sales-coach/anthropic/rubrics.ts` — rubric anchors + FROM block logic
- Env var: `ANTHROPIC_API_KEY_SALES_COACH`

### Score formula

```
SCORE = AGENT CORE (60 pts) + FROM block (20 pts) + TO block (20 pts)
      = max 100

Special case — TW (Talk With) calls: FROM + TO replaced by TW block (40 pts total)
Cap: Critical Miss caps score at 70
Penalties: P1–P4 (various deductions)
Auto-fails: AF1–AF5 (score = 0, call marked auto-fail)
```

### FROM block (where the call started)

Determined deterministically by `selectFromBlock(stage, systemFacts, agentType)` before Claude runs. Maps the GHL opportunity stage + system facts to a rubric stage code (S01–S16). This tells Claude what the rep was supposed to do at the start of the call.

### TO block (where the call ended)

Determined by Claude from the transcript. T1–T8 for FUS, T1–T9 for ACQ.

### System Facts (SF1–SF4)

Computed from prior `live_calls` for the same `contact_id` before scoring:

| Fact | Meaning |
|------|---------|
| SF1 | A prior connected call exists for this contact |
| SF2 | A prior ACQ call exists for this contact |
| SF3 | An offer was made in a prior call (TO block was T5/T6/T7) |
| SF4 | An AI agent conversation exists (not yet wired) |

### Non-scorable calls (NS codes)

If Claude determines the call shouldn't be scored, it returns a `scorable: false` result with an NS code:

| Code | Reason |
|------|--------|
| NS-1 | Too short / no real conversation |
| NS-2 | Wrong party / misdial |
| NS-3 | Language barrier |
| NS-4 | Voicemail only |
| NS-5 | Scoring error (fallback) |

---

## Pages

| Route | File | Description |
|-------|------|-------------|
| `/sales-coach` | `app/sales-coach/page.tsx` | Dashboard home |
| `/sales-coach/analytics` | `analytics/page.tsx` + `analytics-client.tsx` | Charts: call volume, avg score, score distribution by rep. Filters: period, duration, direction, role, scorable, lead source, agent multi-select |
| `/sales-coach/live-calls` | `live-calls/page.tsx` + `live-calls-client.tsx` | Full call list + detail modal. Same filter set. Modal shows full V2 score breakdown: FROM/TO blocks, core/from/to score bars, criteria list, coaching (Worked / Fix / Try This Line), penalties, auto-fail badges |
| `/sales-coach/leaderboard` | `leaderboard/page.tsx` + `leaderboard-client.tsx` | Rep ranking. V2 calls ranked on `core_score/60*100` (normalized); V1 calls on raw `score` |
| `/sales-coach/reports` | `reports/page.tsx` + `reports-client.tsx` | Report views |
| `/sales-coach/admin/users` | `admin/users/page.tsx` + `users-client.tsx` | Company user management (admin+ only) |
| `/sales-coach/admin/disputes` | `admin/disputes/page.tsx` + `disputes-client.tsx` | Score disputes |
| `/sales-coach/settings` | `settings/page.tsx` + `settings-client.tsx` | Settings |

### Filter defaults (important for UX consistency)

- **Duration**: default 2+ minutes (filters out very short calls)
- **Scorable**: default "Scorable Only"
- **Role filter**: defaults to the viewing user's own `agent_type`
- **Period**: default "Today"
- **Agent multi-select**: defaults to `[currentUserId]` for `role: user`

---

## Database Tables

| Table | Purpose |
|-------|---------|
| `live_calls` | One row per call. Key columns: `user_id`, `company_id`, `contact_id`, `direction`, `duration_sec`, `scorable`, `score`, `call_stage`, `transcript`, `recording_url`, `crm_link`, `evaluation` (JSONB — full V2 shape), `cost_usd` |
| `ai_usage_logs` | Per-call token usage + cost. `entity_type = 'live_call'`, `entity_id = live_calls.id` |

### `evaluation` JSONB shape (V2 calls)

```json
{
  "rubric_version": "v2",
  "from_block": "S04",
  "to_block": "T3",
  "tw_applied": false,
  "disposition_match": true,
  "score_band": "good",
  "core_score": 48,
  "from_score": 16,
  "to_score": 14,
  "raw_score": 78,
  "critical_miss": { "applied": false, "block": null, "deduction": 0 },
  "penalties": [],
  "auto_fail": null,
  "flags": [],
  "criteria": [ { "id": "opener", "weight": 10, "band": "proficient", "earned": 7, "na": false, "na_reason": null, "evidence": [...] } ],
  "metrics": { "talk_ratio": 0.42, "longest_monologue_s": 45, "open_questions": 3, "interruptions": 1, "silence_after_number_s": 2, "known_info_reasked": 0 },
  "coaching": { "worked": "...", "fix": "...", "try_this_line": "..." },
  "meta": { "call_id": "...", "lead_id": "...", "call_date": "...", "lead_source": "...", "known_outcome": "..." }
}
```

---

## Billing / Cost

Each scored call (fus/acq only) deducts from the company wallet. Cost computed from Claude token usage:

```
deduction = (input_tokens / 1M) × claude_input_charged_per_m
          + (output_tokens / 1M) × claude_output_charged_per_m
```

Rates in `billing_config` table (app = `'sales_coach'`). Company-level override supported. Default charged rate: $3/M input, $15/M output.

---

## n8n Setup Notes

- n8n receives the GHL post-call webhook and assembles the payload
- Must send `x-webhook-secret` header with value matching `WEBHOOK_SECRET` env var
- Must POST to `https://www.kpidriver.ai/api/calls/ingest` (with www — no-www redirects and strips headers)
- `location_id` must match `companies.ghl_sub_account_id` exactly
- `agent_name` is matched case-insensitively — "John Smith" and "john smith" both resolve

---

## GHL Setup Notes

- Each GHL sub-account needs its `ghl_sub_account_id` saved in the `companies` table (super admin editable at `/super-admin/companies`)
- Each rep's name in GHL must match (case-insensitive) their `full_name` in the `users` table
- The GHL opportunity stage at the time of the call should be passed as `stage` — this is what drives FROM block selection

---

## Key Files

```
apps/web/
  app/
    api/calls/ingest/route.ts                    -- ingest + scoring entry point
    sales-coach/
      layout.tsx                                 -- sidebar + auth (do NOT re-render in nested layouts)
      page.tsx                                   -- dashboard home
      analytics/page.tsx + analytics-client.tsx  -- analytics
      live-calls/page.tsx + live-calls-client.tsx -- call list + detail modal
      leaderboard/page.tsx + leaderboard-client.tsx -- leaderboard
      admin/layout.tsx                           -- admin auth check only, returns children directly
      admin/users/                               -- user management
      admin/disputes/                            -- disputes
  lib/sales-coach/anthropic/
    scorer.ts                                    -- scoreCall() + ScoreResult interface
    rubrics.ts                                   -- V2 rubric, selectFromBlock(), SCORER_SYSTEM_PROMPT
```

---

## V1 vs V2 Calls

The app supports two rubric versions. V2 was introduced Nov 2026. Both versions are stored in `live_calls.evaluation`.

| Field | V1 | V2 |
|-------|----|----|
| `rubric_version` | `null` or `"v1"` | `"v2"` |
| Score breakdown | category scores, strengths/missed, coaching actions | FROM/TO blocks, core/from/to scores, criteria list, coaching (Worked/Fix/Try) |
| Leaderboard ranking | raw `score` | `core_score / 60 * 100` (normalized) |

The live-calls detail modal detects the version and renders the appropriate UI.
