# Training Coach — Technical Handover Doc

Standalone AI-powered practice call scoring tool. Reps dial an AI voice agent (Assistable AI) to do a mock sales call. Assistable fires a post-call webhook directly to this app, which scores the call with the same Claude rubric used in Sales Coach and stores the result.

**This is a separate app from Sales Coach** — separate access flag, separate sidebar, separate pages. It was split out so it can be sold/unlocked independently.

---

## How Calls Flow In (Assistable AI → App)

```
Rep dials the AI agent's dedicated phone number (registered in Assistable)
       ↓
AI agent conducts the practice call
       ↓
Assistable AI fires post-call webhook directly to:
https://www.kpidriver.ai/api/training-coach/ingest
with header: x-webhook-secret: <WEBHOOK_SECRET>
       ↓
App resolves the rep by their phone number (from user_phones table)
App scores the call with Claude
App saves to training_calls table
```

**No n8n** — Assistable fires directly to the app URL. No GHL involvement either.

**URL must be `www.kpidriver.ai`** — non-www redirects and strips headers.

---

## Access & Auth

- Route prefix: `/training-coach/*`
- Gated by `users.app_training_coach = true` in middleware
- `admin` and `super_admin` always bypass the flag check
- Ingest route (`/api/training-coach/ingest`) is in `PUBLIC_PATHS` — bypasses Supabase session auth
- Auth: `x-webhook-secret` header matching `WEBHOOK_SECRET` env var

---

## Rep Identity — Phone Number Matching

Unlike Sales Coach (which matches by name), Training Coach matches the rep by their **phone number** (`from` field in the Assistable payload = rep's phone that placed the call).

Matching flow:
1. `user_phones.phone = from` → gets `user_id`
2. `users.id = user_id` AND `is_active = true` → gets `agent_type` and `company_id`

If no match → 404, call is **rejected before scoring**. This is intentional — an unidentified rep should never cost an Anthropic token and can't be saved (`training_calls.user_id` is NOT NULL).

Reps register their phone numbers at `/training-coach/my-numbers`. One user can have multiple numbers (`user_phones` table, one-to-many).

---

## AI Agent Resolution

The `to` field in the Assistable payload = the AI agent's dedicated phone number (assigned by Assistable). Used to look up the agent in `training_ai_agents` table by `phone_number`.

This is **best-effort only** — if the number isn't registered, the call is still scored and saved with `ai_agent_id = null`. It just won't display an agent name in the UI.

Admins register AI agents at `/training-coach/agents`. Super admins can create global agents (visible to all companies). Regular admins can only create company-scoped agents.

---

## Ingest Route — `POST /api/training-coach/ingest`

File: `apps/web/app/api/training-coach/ingest/route.ts`

### Payload shape (Assistable AI's native post-call webhook)

| Field | Type | Description |
|-------|------|-------------|
| `call_id` | string | Assistable's call ID — idempotency key |
| `from` | string | Rep's phone number — **used for user lookup** |
| `to` | string | AI agent's dedicated number — used for agent lookup |
| `direction` | string | `"inbound"` or `"outbound"` |
| `full_transcript` | string | Full call transcript — **required** |
| `call_time_seconds` | number | Call duration |
| `call_summary` | string | Assistable's own summary |
| `recording_url` | string | Recording URL |

### Processing steps

1. Verify `x-webhook-secret` header
2. Resolve rep: `user_phones.phone = from` → `user_id` → `users` row (must be active)
3. Fetch company wallet balance (pre-check)
4. Resolve AI agent: `training_ai_agents.phone_number = to` (best-effort)
5. Score call with Claude (`scoreCall(transcript, agent_type, { training_context })`)
6. Fetch billing rates from `billing_config` (app = `'training_coach'`)
7. Compute cost: `(call_minutes × assistable_rate) + (tokens × claude_rates)`
8. Insert into `training_calls` (idempotent on `external_call_id` / `call_id`)
9. Log usage to `ai_usage_logs`, deduct from company wallet

---

## Scoring

Reuses the **exact same** `scoreCall()` function from Sales Coach (`lib/sales-coach/anthropic/scorer.ts`), keyed by the rep's `agent_type`. Same rubric, same V2 scoring formula, same `evaluation` JSONB shape written to `training_calls`.

One difference: `training_context` is passed to Claude if an AI agent was resolved — includes the agent name and description so Claude understands the roleplay scenario.

No system facts (SF1–SF4) are computed for training calls — there's no concept of prior contact history.

---

## Pages

| Route | File | Description |
|-------|------|-------------|
| `/training-coach` | `page.tsx` + `training-coach-client.tsx` | Call list + detail modal (same pattern as SC live-calls) |
| `/training-coach/analytics` | `analytics/page.tsx` + `analytics-client.tsx` | Score trends, rep analytics |
| `/training-coach/agents` | `agents/page.tsx` + `agents-client.tsx` | AI agent registry — card grid showing agent name, description, phone (click to reveal) |
| `/training-coach/my-numbers` | `my-numbers/page.tsx` + `my-numbers-client.tsx` | Rep self-service: add/remove their own phone numbers |
| `/training-coach/admin/user-phones` | `admin/user-phones/page.tsx` | Admin view of all registered phones across the company |

---

## Database Tables

| Table | Purpose |
|-------|---------|
| `training_calls` | One row per practice call. Same shape as `live_calls` — `user_id`, `company_id`, `ai_agent_id`, `external_call_id` (UNIQUE), `from_phone`, `direction`, `duration_sec`, `scorable`, `score`, `call_stage`, `transcript`, `recording_url`, `cost_usd`, `evaluation` JSONB |
| `training_ai_agents` | AI agent registry. Columns: `id`, `company_id` (nullable = global agent), `agent_name`, `description`, `phone_number` (UNIQUE — real Assistable-assigned telecom number), `external_agent_id` (Assistable's reference ID, stored but not used for matching) |
| `user_phones` | Rep phone number registry. Columns: `id`, `user_id`, `phone` (UNIQUE). One-to-many per user. |
| `ai_usage_logs` | Per-call token usage + cost. `entity_type = 'training_call'` |

---

## Billing / Cost

Each practice call has two cost components:

```
deduction = (call_time_seconds / 60) × assistable_charged_per_min   (Assistable voice AI)
          + (input_tokens  / 1M) × claude_input_charged_per_m        (Claude scoring)
          + (output_tokens / 1M) × claude_output_charged_per_m
```

Rates in `billing_config` table (app = `'training_coach'`). Company-level override supported.

Default charged rates:
- Assistable: $0.15/min
- Claude input: $3.00/M tokens
- Claude output: $15.00/M tokens

Provider cost (Assistable's actual rate + Anthropic's actual rate) logged separately for profit tracking.

---

## Assistable AI Setup Notes

- In Assistable, each AI agent has a dedicated phone number assigned by Assistable
- That phone number must be registered in `training_ai_agents.phone_number` for the agent name to show up in the UI
- In Assistable's webhook settings, set the post-call webhook URL to: `https://www.kpidriver.ai/api/training-coach/ingest`
- Add header: `x-webhook-secret: <WEBHOOK_SECRET>`

---

## Key Files

```
apps/web/
  app/
    api/training-coach/ingest/route.ts       -- ingest entry point
    training-coach/
      layout.tsx                             -- sidebar + auth
      page.tsx + training-coach-client.tsx   -- call list + modal
      analytics/                             -- analytics
      agents/                                -- AI agent registry
      my-numbers/                            -- rep phone self-service
      admin/user-phones/                     -- admin phone view
  lib/sales-coach/anthropic/
    scorer.ts                                -- shared scoreCall() (same as Sales Coach)
    rubrics.ts                               -- shared V2 rubric
```
