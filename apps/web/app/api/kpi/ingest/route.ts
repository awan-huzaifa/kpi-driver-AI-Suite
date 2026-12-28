import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { lookupEvent } from "@/lib/kpi/webhook-registry";

// -- Auth -----------------------------------------------------------------------

function verifySecret(header: string | null): boolean {
  const secret = process.env.KPI_WEBHOOK_SECRET;
  if (!secret || !header) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(header), Buffer.from(secret));
  } catch {
    return false;
  }
}

// -- Standard field helpers -----------------------------------------------------

interface StandardFields {
  full_name:    string | null;
  email:        string | null;
  date_created: string | null;
  contact_type: string | null;
  tags:         string[] | null;
}

// -- Location ID aliases --------------------------------------------------------
// Exceptional cases where one company has multiple GHL sub-account IDs.
// Map alias → canonical (the one stored in companies.ghl_sub_account_id).

const LOCATION_ALIASES: Record<string, string> = {
  'gTBDx1hEpgCEloLJqn7M': 'eMWCCUy0PwV2TR0rzxiH',
}

// -- Handler --------------------------------------------------------------------

export async function POST(req: NextRequest) {
  const incomingSecret = req.headers.get("x-webhook-secret");
  if (!verifySecret(incomingSecret)) {
    if (!incomingSecret) {
      console.warn("[kpi:ingest] unauthorized -- x-webhook-secret header is missing entirely");
    } else {
      console.warn(`[kpi:ingest] unauthorized -- header present but value mismatch (incoming length=${incomingSecret.length}, env length=${process.env.KPI_WEBHOOK_SECRET?.length ?? 0})`);
    }
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // Standard webhook: location and contact come from top-level body fields
  const location   = body.location as Record<string, unknown> | undefined;
  const raw_location_id = location?.id as string | undefined;
  const location_id = raw_location_id ? (LOCATION_ALIASES[raw_location_id] ?? raw_location_id) : undefined;
  const contact_id  = body.contact_id as string | undefined;

  // All custom fields (including the type discriminator) live in customData
  const customData = (body.customData ?? {}) as Record<string, unknown>;
  const eventType  = customData.type as string | undefined;

  // Standard fields available to all handlers
  const rawTags = body.tags as string | null | undefined;
  const parsedTags = rawTags
    ? rawTags.split(',').map(t => t.trim()).filter(Boolean)
    : null;

  const std: StandardFields = {
    full_name:    (body.full_name    as string | null | undefined) ?? null,
    email:        (body.email        as string | null | undefined) ?? null,
    date_created: (body.date_created as string | null | undefined) ?? null,
    contact_type: (body.contact_type as string | null | undefined) ?? null,
    tags:         parsedTags?.length ? parsedTags : null,
  };

  console.log(`[kpi:ingest] type=${eventType ?? "(missing)"} location=${location_id ?? "(missing)"} contact=${contact_id ?? "(missing)"}`);

  if (!eventType) {
    return NextResponse.json({ error: "Missing required field: customData.type" }, { status: 400 });
  }
  if (!location_id) {
    return NextResponse.json({ error: "Missing required field: location.id" }, { status: 400 });
  }
  if (!contact_id) {
    return NextResponse.json({ error: "Missing required field: contact_id" }, { status: 400 });
  }

  // Unknown types are saved for visibility -- never silently dropped
  const registryEntry = lookupEvent(eventType);
  if (!registryEntry) {
    console.warn(`[kpi:ingest] unrecognised type "${eventType}" -- saving to kpi_unknown_events`);
    const admin = createAdminClient();
    await admin.from("kpi_unknown_events").insert({
      location_id,
      event_type: eventType,
      payload:    body,
    });
    return NextResponse.json({ received: true, handled: false, reason: "unknown_type" }, { status: 200 });
  }

  const admin = createAdminClient();

  // Resolve company
  const { data: company } = await admin
    .from("companies")
    .select("id")
    .eq("ghl_sub_account_id", location_id)
    .maybeSingle();

  if (!company) {
    console.warn(`[kpi:ingest] no company for location_id=${location_id}`);
    return NextResponse.json({ error: `No company found for location_id ${location_id}` }, { status: 404 });
  }

  if (eventType === "acq_leads") {
    return handleAcqLead(customData, std, company.id, location_id, contact_id, eventType, admin);
  }

  if (eventType === "dispo_leads") {
    return handleDispoLead(customData, std, company.id, location_id, contact_id, admin);
  }

  if (eventType === "quality_update") {
    return handleQualityUpdate(customData, company.id, contact_id, admin);
  }

  if (eventType === "stage_update") {
    return handleStageUpdate(customData, company.id, contact_id, admin);
  }

  if (eventType === "score_update") {
    return handleScoreUpdate(customData, company.id, contact_id, admin);
  }

  if (eventType === "assignment_update") {
    return handleAssignmentUpdate(customData, company.id, contact_id, admin);
  }

  return NextResponse.json({ error: "No handler for this event type" }, { status: 500 });
}

// -- ACQ Lead handler (08.1 Lead Submission Form + 08.2 CSV Lead Submission) ---

async function handleAcqLead(
  cd:          Record<string, unknown>,   // customData
  std:         StandardFields,
  company_id:  string,
  location_id: string,
  contact_id:  string,
  event_type:  string,
  admin:       ReturnType<typeof createAdminClient>,
) {
  // Sanitize raw value -- GHL sends '""' for unset custom fields (not yet created),
  // which arrives as the literal string '""'. Treat those as null.
  const clean = (v: unknown): string | null => {
    if (v === null || v === undefined || v === "" || v === '""') return null;
    const str = String(v).trim();
    return str === "" || str === '""' ? null : str;
  };
  const s = (k: string) => clean(cd[k]);
  const n = (k: string): number | null => {
    const v = clean(cd[k]);
    if (v === null) return null;
    const num = Number(v);
    return isNaN(num) ? null : num;
  };
  const d = (k: string, fallback?: string): string | null => {
    const v = clean(cd[k]) ?? (fallback ? clean(fallback) : null);
    if (!v) return null;
    const parsed = new Date(v);
    return isNaN(parsed.getTime()) ? null : parsed.toISOString();
  };

  const occurred_at = d("datekpi") ?? new Date().toISOString();
  const kpiName = (s("kpi") ?? "lead").toLowerCase().replace(/[\s-]+/g, '_');

  const INITIAL_EXIT_KPIS = ['offer_made','offer_rejected','cancelled_deal','closed_deal','contract_rejected','contract_sent','contract_signed'];

  // Resolve user_id from acq manager name (best-effort)
  const acqName = s("acqmanager");
  let user_id: string | null = null;
  if (acqName) {
    const { data: matched } = await admin
      .from("users")
      .select("id")
      .eq("company_id", company_id)
      .ilike("full_name", acqName)
      .maybeSingle();
    user_id = matched?.id ?? null;
  }

  const row = {
    company_id,
    location_id,
    contact_id,
    kpi_name:    s("kpi") ?? "lead",
    kpi_type:    "ACQ",
    occurred_at,

    // Standard fields
    contact_name:  std.full_name,
    contact_email: std.email,
    contact_type:  std.contact_type,
    tags:          ['contract_signed','closed_deal','cancelled_deal'].includes(kpiName) ? std.tags : null,

    // customData fields -> dedicated columns
    crm_link:               s("crmlink"),
    contact_phone:          s("phone"),
    contact_address:        s("address"),
    lead_source:            s("leadsource"),
    campaign:               s("campaign"),
    call_count:             n("callcount"),
    stage:                  s("stage"),
    pipeline:               s("pipeline"),
    quality:                s("quality"),
    score:                  s("score"),
    feedback:               s("feedback"),
    agent_name:             s("agent"),
    ghl_user_name:          s("user"),
    acq_manager:            s("acqmanager"),
    acq_lead_manager:       s("acqleadmanager"),
    dispo_manager:          s("dispomanager"),
    dispo_lead_manager:     s("dispoleadmanager"),
    transaction_coordinator: s("transactioncoordinator"),
    underwriter:            s("underwriter"),
    fus:                    s("fus"),
    initial_exit_strategy:  INITIAL_EXIT_KPIS.includes(kpiName) ? s("initialexitstrategy") : null,
    final_exit_strategy:    ['cancelled_deal','closed_deal'].includes(kpiName) ? s("finalexitstrategy") : null,
    temperature:            s("temperature"),
    appointment_at:         ['appointment_set','appointment_held','appointment_cancelled','no_show'].includes(kpiName) ? d("appointmentdateandtime") : null,
    reduction:              ['closed_deal','contract_signed'].includes(kpiName) ? n("reduction") : null,
    actual_profit:          kpiName === 'closed_deal' ? n("actualprofit") : null,
    potential_profit:       ['closed_deal','contract_rejected','contract_sent','contract_signed','offer_made','offer_rejected'].includes(kpiName) ? n("potentialprofit") : null,
    marketing_price:        ['closed_deal','contract_signed'].includes(kpiName) ? n("marketingprice") : null,
    appt_set_by:            s("apptsetby"),
    appt_set_for:           s("apptsetfor"),
    street_address:         s("streetaddress"),
    city:                   s("city"),
    state:                  s("state"),
    zip:                    s("zip"),

    user_id,

    metadata: {
      source_automation: event_type,
      kpi_raw:           s("kpi"),
      date_created:      std.date_created,
    },
  };

  const { data: inserted, error } = await admin
    .from("kpi_events")
    .insert(row)
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({ received: true, duplicate: true }, { status: 200 });
    }
    console.error("[kpi:ingest] acq_leads insert error:", error.message);
    return NextResponse.json({ error: "Failed to save event" }, { status: 500 });
  }

  console.log(`[kpi:ingest] saved kpi_event ${inserted.id} -- type=acq_leads contact=${contact_id} company=${company_id}`);

  // ── Backfill lead row when this is a "Lead Assigned" event ──────────────
  // kpiName is already normalised to snake_case lowercase above
  if (kpiName === "lead_assigned") {
    const backfill: Record<string, string> = {};
    if (s("acqmanager"))            backfill.acq_manager             = s("acqmanager")!;
    if (s("acqleadmanager"))        backfill.acq_lead_manager        = s("acqleadmanager")!;
    if (s("fus"))                   backfill.fus                     = s("fus")!;
    if (s("dispomanager"))          backfill.dispo_manager           = s("dispomanager")!;
    if (s("dispoleadmanager"))      backfill.dispo_lead_manager      = s("dispoleadmanager")!;
    if (s("transactioncoordinator"))backfill.transaction_coordinator = s("transactioncoordinator")!;
    if (s("underwriter"))           backfill.underwriter             = s("underwriter")!;
    if (s("user"))                  backfill.ghl_user_name           = s("user")!;
    if (s("agent"))                 backfill.agent_name              = s("agent")!;
    if (user_id)                    (backfill as Record<string, string | null>).user_id = user_id;

    if (Object.keys(backfill).length > 0) {
      const { data: patched, error: patchErr } = await admin
        .from("kpi_events")
        .update(backfill)
        .eq("company_id", company_id)
        .eq("contact_id", contact_id)
        .ilike("kpi_name", "lead")
        .select("id");

      if (patchErr) {
        console.error("[kpi:ingest] lead_assigned backfill error:", patchErr.message);
      } else if (patched?.length) {
        console.log(`[kpi:ingest] lead_assigned backfill -- patched ${patched.length} lead row(s) for contact=${contact_id} fields=${Object.keys(backfill).join(",")}`);
      } else {
        console.warn(`[kpi:ingest] lead_assigned backfill -- no lead row found for contact=${contact_id}`);
      }
    }
  }

  return NextResponse.json({ received: true, event_id: inserted.id }, { status: 200 });
}

// -- Quality update handler ----------------------------------------------------

async function handleQualityUpdate(
  cd:          Record<string, unknown>,
  company_id:  string,
  contact_id:  string,
  admin:       ReturnType<typeof createAdminClient>,
) {
  const clean = (v: unknown): string | null => {
    if (v === null || v === undefined || v === "" || v === '""') return null;
    const str = String(v).trim();
    return str === "" || str === '""' ? null : str;
  };

  const quality = clean(cd["quality"]);
  if (!quality) {
    return NextResponse.json({ error: "Missing required field: customData.quality" }, { status: 400 });
  }

  const { data, error } = await admin
    .from("kpi_events")
    .update({ quality, quality_updated_at: new Date().toISOString() })
    .eq("company_id", company_id)
    .eq("contact_id", contact_id)
    .ilike("kpi_name", "lead")
    .select("id");

  if (error) {
    console.error("[kpi:ingest] quality_update error:", error.message);
    return NextResponse.json({ error: "Failed to update quality" }, { status: 500 });
  }

  if (!data?.length) {
    console.warn(`[kpi:ingest] quality_update -- no lead row found for contact=${contact_id}`);
    return NextResponse.json({ received: true, updated: false, reason: "lead_not_found" });
  }

  console.log(`[kpi:ingest] quality updated -- contact=${contact_id} quality=${quality} company=${company_id}`);
  return NextResponse.json({ received: true, updated: true }, { status: 200 });
}

// -- Assignment update handler -------------------------------------------------
// Fired by GHL when a lead is assigned to an ACQ manager.
// Updates acq_manager on the existing lead row so agent quality tables are accurate.

async function handleAssignmentUpdate(
  cd:          Record<string, unknown>,
  company_id:  string,
  contact_id:  string,
  admin:       ReturnType<typeof createAdminClient>,
) {
  const clean = (v: unknown): string | null => {
    if (v === null || v === undefined || v === "" || v === '""') return null;
    const str = String(v).trim();
    return str === "" || str === '""' ? null : str;
  };

  const acq_manager = clean(cd["acqmanager"]) ?? clean(cd["acq_manager"]) ?? clean(cd["agent"]) ?? clean(cd["user"]);
  if (!acq_manager) {
    return NextResponse.json({ error: "Missing required field: customData.acqmanager (or acq_manager / agent / user)" }, { status: 400 });
  }

  const { data, error } = await admin
    .from("kpi_events")
    .update({ acq_manager })
    .eq("company_id", company_id)
    .eq("contact_id", contact_id)
    .ilike("kpi_name", "lead")
    .select("id");

  if (error) {
    console.error("[kpi:ingest] assignment_update error:", error.message);
    return NextResponse.json({ error: "Failed to update assignment" }, { status: 500 });
  }

  if (!data?.length) {
    console.warn(`[kpi:ingest] assignment_update -- no lead row found for contact=${contact_id}`);
    return NextResponse.json({ received: true, updated: false, reason: "lead_not_found" });
  }

  console.log(`[kpi:ingest] assignment updated -- contact=${contact_id} acq_manager=${acq_manager} company=${company_id}`);
  return NextResponse.json({ received: true, updated: true }, { status: 200 });
}

// -- Score update handler ------------------------------------------------------

async function handleScoreUpdate(
  cd:          Record<string, unknown>,
  company_id:  string,
  contact_id:  string,
  admin:       ReturnType<typeof createAdminClient>,
) {
  const raw = cd["score"];
  if (raw === null || raw === undefined || raw === "" || raw === '""') {
    console.warn(`[kpi:ingest] score_update -- missing score value, skipping`);
    return NextResponse.json({ received: true, updated: false, reason: "missing_score" });
  }
  const score = String(raw).trim();

  const { data, error } = await admin
    .from("kpi_events")
    .update({ score })
    .eq("company_id", company_id)
    .eq("contact_id", contact_id)
    .ilike("kpi_name", "lead")
    .select("id");

  if (error) {
    console.error("[kpi:ingest] score_update error:", error.message);
    return NextResponse.json({ error: "Failed to update score" }, { status: 500 });
  }

  if (!data?.length) {
    console.warn(`[kpi:ingest] score_update -- no lead row found for contact=${contact_id}`);
    return NextResponse.json({ received: true, updated: false, reason: "lead_not_found" });
  }

  console.log(`[kpi:ingest] score updated -- contact=${contact_id} score=${score} company=${company_id}`);
  return NextResponse.json({ received: true, updated: true }, { status: 200 });
}

// -- Stage update handler ------------------------------------------------------

async function handleStageUpdate(
  cd:          Record<string, unknown>,
  company_id:  string,
  contact_id:  string,
  admin:       ReturnType<typeof createAdminClient>,
) {
  const clean = (v: unknown): string | null => {
    if (v === null || v === undefined || v === "" || v === '""') return null;
    const str = String(v).trim();
    return str === "" || str === '""' ? null : str;
  };

  const stage = clean(cd["stage"]);
  if (!stage) {
    return NextResponse.json({ error: "Missing required field: customData.stage" }, { status: 400 });
  }

  const { data, error } = await admin
    .from("kpi_events")
    .update({ stage })
    .eq("company_id", company_id)
    .eq("contact_id", contact_id)
    .ilike("kpi_name", "lead")
    .select("id");

  if (error) {
    console.error("[kpi:ingest] stage_update error:", error.message);
    return NextResponse.json({ error: "Failed to update stage" }, { status: 500 });
  }

  if (!data?.length) {
    console.warn(`[kpi:ingest] stage_update -- no lead row found for contact=${contact_id}`);
    return NextResponse.json({ received: true, updated: false, reason: "lead_not_found" });
  }

  console.log(`[kpi:ingest] stage updated -- contact=${contact_id} stage=${stage} company=${company_id}`);
  return NextResponse.json({ received: true, updated: true }, { status: 200 });
}

// -- DISPO lead handler (00.0 - Potential Buyer Created) -----------------------

async function handleDispoLead(
  cd:          Record<string, unknown>,
  std:         StandardFields,
  company_id:  string,
  location_id: string,
  contact_id:  string,
  admin:       ReturnType<typeof createAdminClient>,
) {
  const clean = (v: unknown): string | null => {
    if (v === null || v === undefined || v === "" || v === '""') return null;
    const str = String(v).trim();
    return str === "" || str === '""' ? null : str;
  };
  const s = (k: string) => clean(cd[k]);
  const n = (k: string): number | null => {
    const v = clean(cd[k]);
    if (v === null) return null;
    const num = Number(v);
    return isNaN(num) ? null : num;
  };
  const d = (k: string): string | null => {
    const v = clean(cd[k]);
    if (!v) return null;
    const parsed = new Date(v);
    return isNaN(parsed.getTime()) ? null : parsed.toISOString();
  };

  const occurred_at = d("datekpi") ?? new Date().toISOString();

  // Resolve user_id from dispo manager name (best-effort)
  const dispoName = s("dispomanager");
  let user_id: string | null = null;
  if (dispoName) {
    const { data: matched } = await admin
      .from("users")
      .select("id")
      .eq("company_id", company_id)
      .ilike("full_name", dispoName)
      .maybeSingle();
    user_id = matched?.id ?? null;
  }

  const row = {
    company_id,
    location_id,
    contact_id,
    kpi_name:    s("kpi") ?? "lead",
    kpi_type:    "DISPO",
    occurred_at,

    // Standard fields
    contact_name:  std.full_name,
    contact_email: std.email,
    contact_type:  std.contact_type,

    // Shared customData fields (same keys as acq_leads)
    crm_link:               s("crmlink"),
    contact_phone:          s("phone"),
    contact_address:        s("address"),
    lead_source:            s("leadsource"),
    campaign:               s("campaign"),
    call_count:             n("callcount"),
    stage:                  s("stage"),
    pipeline:               s("pipeline"),
    quality:                s("quality"),
    score:                  s("score"),
    feedback:               s("feedback"),
    agent_name:             s("agent"),
    ghl_user_name:          s("user"),
    acq_manager:            s("acqmanager"),
    acq_lead_manager:       s("acqleadmanager"),
    dispo_manager:          s("dispomanager"),
    dispo_lead_manager:     s("dispoleadmanager"),
    transaction_coordinator: s("transactioncoordinator"),
    underwriter:            s("underwriter"),
    fus:                    s("fus"),
    initial_exit_strategy:  s("initialexitstrategy"),
    final_exit_strategy:    s("finalexitstrategy"),
    temperature:            s("temperature"),
    appointment_at:         d("appointmentdateandtime"),
    reduction:              n("reduction"),
    actual_profit:          n("actualprofit"),
    potential_profit:       n("potentialprofit"),
    marketing_price:        n("marketingprice"),

    street_address:           s("streetaddress"),
    city:                     s("city"),
    state:                    s("state"),
    zip:                      s("zip"),

    showing_set_by:           s("showingsetby"),

    // DISPO-specific fields
    address_interested_in:    s("addressinterested"),
    potential_buyer_city:     s("potentialbuyercity"),
    potential_buyer_state:    s("potentialbuyerstate"),
    current_showing_address:  s("currentshowingaddress"),
    current_showing_phone:    s("currentshowingphonenumber"),

    user_id,

    metadata: {
      source_automation: "dispo_leads",
      kpi_raw:           s("kpi"),
      date_created:      std.date_created,
    },
  };

  const { data: inserted, error } = await admin
    .from("kpi_events")
    .insert(row)
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({ received: true, duplicate: true }, { status: 200 });
    }
    console.error("[kpi:ingest] dispo_leads insert error:", error.message);
    return NextResponse.json({ error: "Failed to save event" }, { status: 500 });
  }

  console.log(`[kpi:ingest] saved kpi_event ${inserted.id} -- type=dispo_leads contact=${contact_id} company=${company_id}`);
  return NextResponse.json({ received: true, event_id: inserted.id }, { status: 200 });
}


