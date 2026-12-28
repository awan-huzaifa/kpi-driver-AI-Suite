# Deal Underwriter — Technical Handover Doc

Standalone AI-powered real estate deal analysis tool. No GHL, no n8n, no webhooks — it is entirely user-driven from the browser. A user enters a property address and the system runs a multi-step pipeline to return an ARV range, repair cost estimate, max offer price, and a full underwriting report.

---

## Access & Auth

- Route prefix: `/underwriting/*`
- Gated by `users.app_underwriting = true` in middleware (`apps/web/middleware.ts`)
- `admin` and `super_admin` always bypass the flag check
- Per-company wallet balance is checked before the pipeline starts — if the company wallet is at $0 the request is rejected with a 402

---

## Pages

| Route | File | Description |
|-------|------|-------------|
| `/underwriting` | `app/underwriting/page.tsx` + `uw-dashboard.tsx` | Dashboard — form to submit a new deal, recent deals list |
| `/underwriting/deals` | `app/underwriting/deals/page.tsx` | Full deals list for the company |
| `/underwriting/deals/[id]` | `app/underwriting/deals/[id]/page.tsx` | Deal detail view — full report, comps, financials, PDF export |
| `/underwriting/analytics` | `app/underwriting/analytics/page.tsx` + `analytics-client.tsx` | Aggregate stats across all deals |

---

## Pipeline — `POST /api/underwrite`

File: `apps/web/app/api/underwrite/route.ts`

The entire pipeline runs server-side in a single HTTP request triggered by the user submitting the deal form. It runs 4 external APIs and 4 Claude AI calls sequentially.

### Step-by-step

| Step | What happens |
|------|-------------|
| **1** | Create a `deals` row (status = `pending`). On re-run, reset the existing row and delete its old report. |
| **2** | **Axesso** — `searchProperty(address)`: fetches subject property details (beds, baths, sqft, year built, photos, Zestimate, price history, lat/lng, foreclosure flags). User overrides for beds/baths/sqft applied here. |
| **3** | **RentCast** — `searchComps(address, 5)`: fetches the AVM estimate (value/low/high) and up to 5 nearby comparable listings. Note: RentCast returns active/inactive listings, not confirmed closed sales. |
| **4** | **InvestorBase** (parallel) — `fetchRetailComps()` and `fetchInvestorComps()`: fetches retail and investor-side comps filtered by radius (2 mi), recency (180 days), and bed/sqft ranges. Both calls run in parallel. |
| **5** | **Comp selection**: merges InvestorBase and RentCast comps. Prefers comps that appear in both sources ("commons"). Falls back to InvestorBase-only or RentCast-only. Max 6 comps selected. |
| **5b** | **Axesso** — `fetchPhotosByAddress()`: fetches photos for each selected comp (one API call per comp). |
| **6** | **Manual comps** resolution: comps entered by the user. If a manual comp has address only (no price/sqft), Axesso `searchProperty` fills in the missing data. |
| **7** | Merge all comps. Split into `lockedComps` (user pre-assigned category) and `compsForClaude` (need categorization). |
| **8** | **Claude Call 1 — `assessPropertyCondition`**: sends property details + user-uploaded photos. Returns a condition score (1–10), summary, and line-item breakdown by category. |
| **9** | **Repair costs**: deterministic calculation in `lib/underwriting/calculations.ts`. Three modes: `standard` (per-sqft × condition × market multiplier), `scope_known` (known scope, calculate from that), `known_cost` (user enters a fixed dollar amount). Extra checklist items added on top. |
| **10** | **Claude Call 2 — `validateAndCategorizeComps`**: sends comps + property details. Claude assigns each comp a category: `arv` (used in ARV calc), `turnkey` (reference only), `as_is` (reference only), or rejects it with a reason. Skipped if all comps are user-locked. |
| **11** | **Claude Call 3 — `synthesizeARV`**: sends property + RentCast AVM + Claude-validated ARV comps. Claude produces a reconciled ARV, low, and high. Falls back to Zestimate if RentCast AVM is unavailable. Falls back to "unavailable" if neither exists. User can override ARV entirely (fixed $ or $/sqft). |
| **12** | **Max offer calc**: `calcMaxOffer(arv, repairCosts, investorProfitPct, assignmentFee)` — deterministic. Formula: `maxOffer = ARV × 0.92 − repairCosts − investorProfit − assignmentFee`. |
| **13** | **Claude Call 4 — `generateUnderwritingReport`**: sends all data assembled above. Returns executive summary, property narrative, market narrative, red flags, green flags, recommendation (`pursue`/`negotiate`/`pass`), confidence score (1–10). |
| **14** | Save completed report to `underwriting_reports` table. |
| **15** | Update `deals` row status to `completed`. |
| **16** | Log AI usage to `ai_usage_logs`, deduct cost from company wallet via `deduct_wallet_balance` RPC. Auto-topup check runs if balance drops low. |
| **17** | Return `{ dealId, report, usageSummary }` to the browser. |

If any step throws, the deal is marked `failed` and the error is returned to the browser.

---

## External APIs

### Axesso (Zillow data via Axesso proxy)
- **Used for**: subject property details, manual comp address resolution, comp photos
- **Env var**: `AXESSO_API_KEY`
- **File**: `apps/web/lib/underwriting/axesso.ts`
- **Functions**:
  - `searchProperty(address)` — returns `PropertyDetails` (beds, baths, sqft, photos, Zestimate, lat/lng, etc.)
  - `fetchPhotosByAddress(address)` — returns array of photo URLs for a given address
  - `searchProperty` is also used for manual comp address-only resolution

### RentCast
- **Used for**: AVM estimate + comparable listings
- **Env var**: `RENTCAST_API_KEY`
- **File**: `apps/web/lib/underwriting/rentcast.ts`
- **Functions**:
  - `searchComps(address, count)` — hits `GET /v1/avm/value?address=...&compCount=N`. Returns `{ avm: { value, low, high }, comps: NormalizedComp[] }`.
  - Important: RentCast's "comps" are active/inactive listings, not closed sales. The `salePrice` field holds a list price. Claude's ARV synthesis accounts for this.

### InvestorBase
- **Used for**: retail comps + investor comps (closed-sale oriented)
- **File**: `apps/web/lib/underwriting/investorbase.ts`
- **Functions**:
  - `fetchRetailComps(address, filters)` — radius/recency/bed/sqft filtered
  - `fetchInvestorComps(lat, lng, propertySpecs)` — coordinate-based investor comp search
  - Both run in parallel (Step 4). Either can fail non-fatally.

### Claude (Anthropic)
- **Model**: claude-opus (all 4 calls)
- **Env var**: `ANTHROPIC_API_KEY_DEAL_UNDERWRITER`
- **File**: `apps/web/lib/underwriting/claude.ts`
- **4 functions**: `assessPropertyCondition`, `validateAndCategorizeComps`, `synthesizeARV`, `generateUnderwritingReport`

---

## Repair Mode Options

The user picks one of three modes when submitting a deal:

| Mode | What it means |
|------|--------------|
| `standard` | System calculates per-sqft cost range based on condition grade + market multiplier + extra items |
| `scope_known` | User knows the scope; system calculates cost from condition + extra items only (no sqft multiplier) |
| `known_cost` | User enters an exact dollar amount. Condition grade is derived from Claude's visual score, not user input. |

---

## Re-run Logic

A "re-run" is when the user edits comps/settings on an existing deal and re-submits. The request includes `dealId` and `baseComps` (the comps the user kept after editing).

On re-run:
- The existing `underwriting_reports` row is deleted and recreated
- The `deals` row is reset to `pending`
- Steps 3–5 (InvestorBase + RentCast comps + photo fetch) are **skipped** — `baseComps` is used directly
- RentCast AVM is still refreshed (cheap, and needed for Claude's ARV synthesis)
- All 4 Claude calls run again on the new settings

---

## Database Tables

| Table | Purpose |
|-------|---------|
| `deals` | One row per deal attempt. Status: `pending` → `completed` or `failed`. Stores `arv_low`, `arv_high`, `max_offer`, `recommendation`. |
| `underwriting_reports` | Full report output — property data, comps, calculations, AI assessment, flags, recommendation. FK to `deals`. |
| `ai_usage_logs` | Per-run token usage + cost. `entity_type = 'deal'`, `entity_id = deals.id`. |

---

## PDF Export

- Route: `GET /api/deals/[id]/pdf`
- File: `apps/web/lib/underwriting/pdf/deal-pdf.tsx` + `apps/web/app/api/deals/[id]/pdf/route.tsx`
- Uses `@react-pdf/renderer` to generate a PDF server-side from the stored `underwriting_reports` row
- Auth: Supabase session required (same user or admin)

---

## Billing / Cost

Each underwriting run deducts from the company's wallet. Cost is computed as:

```
total_deduction = claude_charged + rentcast_charged + axesso_charged + investorbase_charged
```

Rates are stored in `billing_config` table (app = `'underwriting'`), editable by super admin at `/super-admin/billing-config`. Company-level overrides are supported (a row with `company_id` takes precedence over the global `company_id IS NULL` row).

Default rates (at time of writing):
- RentCast: `rentcast_charged_usd` (default $0.074/call)
- Axesso: `axesso_charged_usd` (default $0.0018/call)
- InvestorBase: $0.02/call pair (hardcoded estimate)
- Claude: `claude_input_charged_per_m` / `claude_output_charged_per_m` (default $5/$25 per million tokens)

Provider cost (Anthropic's actual rate) is also logged separately to `ai_usage_logs.provider_cost_usd` for profit tracking.

---

## Key Files

```
apps/web/
  app/
    api/underwrite/route.ts          -- main pipeline (all 17 steps)
    api/deals/[id]/pdf/route.tsx     -- PDF export endpoint
    underwriting/
      layout.tsx                     -- sidebar + auth
      page.tsx / uw-dashboard.tsx    -- new deal form + recent deals
      deals/page.tsx                 -- deals list
      deals/[id]/page.tsx            -- deal detail
      analytics/page.tsx             -- analytics
  lib/underwriting/
    types.ts                         -- all TypeScript interfaces
    axesso.ts                        -- Axesso API client
    rentcast.ts                      -- RentCast API client
    investorbase.ts                  -- InvestorBase API client
    claude.ts                        -- 4 Claude AI functions
    calculations.ts                  -- deterministic repair cost + max offer math
    pdf/deal-pdf.tsx                 -- PDF layout component
```
