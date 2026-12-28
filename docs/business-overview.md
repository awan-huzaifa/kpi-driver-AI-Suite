# KPI Driver — Business Overview

## What is KPI Driver?

KPI Driver is a SaaS platform built specifically for **real estate wholesaling companies**. It sits on top of GoHighLevel (GHL) as the CRM and adds an AI intelligence, scoring, and analytics layer that wholesaling operations need but GHL doesn't provide out of the box.

The platform is sold as a multi-tool suite — companies unlock the tools they need and pay per usage from a shared wallet.

---

## The Business It Serves — Real Estate Wholesaling

Real estate wholesalers find distressed properties, get them under contract at a discount, and assign or sell those contracts to end buyers (investors/rehabbers) for a profit — without ever owning the property themselves.

A typical wholesaling company operates with several specialized teams:

### Acquisition Team (ACQ)

Responsible for finding sellers and getting properties under contract.

- **FUS (Follow-Up Specialist / Setter)**: makes first contact with leads, qualifies them, and books appointments. Cold calls, follow-up sequences, works the top of the funnel.
- **ACQ (Acquisition Manager / Closer)**: takes qualified leads, runs the appointment, negotiates with the seller, and locks up the contract.

The ACQ pipeline runs through GHL with stages like: New Lead → Responded → Contacted → Appointment Set → No-Show → Offer Made → Under Contract.

### Disposition Team (DISPO)

Once a property is under contract, the DISPO team finds a buyer for it.

- Builds and works a buyers list
- Markets the deal to investors
- Coordinates the closing

### Lead Sources

Wholesaling companies run multiple lead generation channels simultaneously:

| Source | How it works |
|--------|-------------|
| **PPC** (Pay Per Click) | Google/Facebook ads targeting motivated sellers |
| **PPL** (Pay Per Lead) | Buying leads from list providers |
| **SEO** | Organic search — seller landing pages ranking on Google |
| **Direct Mail** | Postcards/letters sent to targeted lists (pre-foreclosure, vacant, absentee owners) |
| **Cold Calling** | Outbound calls to lists — FUS reps work these |
| **SMS** | Text-based outreach campaigns |
| **Listed** | Properties listed on MLS that fit wholesale criteria |

Each lead source has different economics (cost per lead, conversion rates, ROI) — the KPI Dashboard tracks these per source.


```

---

## How KPI Driver Fits In

Each tool in the platform serves a specific part of this operation:

### Sales Coach
Scores every live call made by FUS setters and ACQ closers using AI. Managers get objective scores, coaching notes, and leaderboards instead of relying on gut feeling. Each agent type (FUS vs ACQ) is scored on a different rubric because their jobs are different.

### Training Coach
Reps practice on AI roleplay calls (Assistable AI voice agents) before going live. Each AI agent simulates a different seller persona — skeptical homeowner, burned seller, etc. Reps get scored the same way as on live calls, so they know exactly what to work on.

### Deal Underwriter
When ACQ locks up a deal, the underwriter (or ACQ manager) plugs in the address. The tool pulls comps from RentCast + InvestorBase, runs Claude AI analysis, and spits out an ARV range, repair cost estimate, and max offer price. Prevents overpaying on deals.

### KPI Dashboard
Real-time funnel tracking across all lead sources. Shows lead volume, quality (Qualified/Pending/Disqualified), pipeline stage distribution, Speed to Lead KPIs, and rep performance. Data comes directly from GHL automations firing into the app as leads progress through the pipeline.

### Note Taker
Every call gets auto-transcribed and summarized via Whisper + GPT (runs in n8n). Summaries are searchable in the dashboard. Managers can review what was said on any call without listening to recordings.

### Data Enrichment
When a new contact comes in, GHL runs an enrichment lookup (via Axesso/Zillow data). The app logs the enriched fields (owner info, property details) and bills the company per lookup.

### Skip Tracing
When a lead goes cold or only has an address, skip tracing finds phone numbers and owner info. Three flow types: standard skip trace, advanced (address-based with owner lookup), and APN (parcel number lookup). DNC checks are also logged to keep the dialing team compliant.

---

## Tech Stack Summary

| Layer | Technology |
|-------|-----------|
| CRM | GoHighLevel (GHL) |
| Workflow automation | n8n (self-hosted) |
| Voice AI (training) | Assistable AI |
| App framework | Next.js 15 (App Router), Vercel |
| Database | Supabase Postgres |
| AI scoring/analysis | Anthropic Claude |
| Call transcription/notes | OpenAI Whisper + GPT |
| Skip tracing | Tracerfy API |
| Property data | RentCast + InvestorBase + Axesso (Zillow proxy) |
| Payments | Stripe |

---

## Business Model

- **Per-company**: billing is per company (not per user). Each company has a wallet balance.
- **Pay-per-use**: usage deducts from the wallet — per scored call, per underwritten deal, per note taken, per lookup.
- **Markup**: the platform charges companies a marked-up rate over provider cost (Anthropic, Assistable, Tracerfy, etc.). Markup is configurable per app per company in the super admin panel.
- **Top-up**: companies top up their wallet via Stripe. One-click charge if a card is on file, Stripe Checkout otherwise.
- **Access flags**: each tool is separately unlockable per user (`app_sales_coach`, `app_training_coach`, `app_underwriting`, etc.). Admins set these at invite time.
