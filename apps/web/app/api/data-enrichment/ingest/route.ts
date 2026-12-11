import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { logUsage } from "@/lib/ai-usage";
import { autoTopupIfNeeded } from "@/lib/wallet";

function verifySecret(header: string | null): boolean {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret || !header) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(header), Buffer.from(secret));
  } catch {
    return false;
  }
}

interface EnrichmentField {
  key:   string;
  value: unknown;
}

interface EnrichmentPayload {
  location_id:    string | null;
  record_id?:     string | null;   // contact ID + idempotency key
  name?:          string | null;   // contact name
  fields:         EnrichmentField[];
  "CRM Link"?:   string | null;   // GHL contact URL
  contact_Phone?: string | null;  // contact phone from GHL
  lead_source?:   string | null;  // lead source from GHL
}

export async function POST(req: NextRequest) {
  console.log("[data-enrichment:ingest] â”€â”€ incoming request â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€");

  if (!verifySecret(req.headers.get("x-webhook-secret"))) {
    console.warn("[data-enrichment:ingest] unauthorized");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: EnrichmentPayload;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { location_id, record_id, name, fields } = body;
  const crm_link      = body["CRM Link"]    ?? null;
  const contact_phone = body.contact_Phone  ?? null;
  const lead_source   = body.lead_source    ?? null;

  if (!location_id) {
    return NextResponse.json({ error: "Missing required field: location_id" }, { status: 400 });
  }

  const admin = createAdminClient();

  // Resolve company
  const { data: company, error: companyErr } = await admin
    .from("companies")
    .select("id, wallet_balance")
    .eq("ghl_sub_account_id", location_id)
    .maybeSingle();

  if (companyErr) {
    console.error("[data-enrichment:ingest] company lookup error:", companyErr.message);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
  if (!company) {
    return NextResponse.json({ error: `No company found for location_id ${location_id}` }, { status: 404 });
  }

  // Wallet pre-check
  if ((company.wallet_balance ?? 0) <= 0) {
    console.warn("[data-enrichment:ingest] insufficient wallet balance for company:", company.id);
    return NextResponse.json({ error: "Insufficient wallet balance" }, { status: 402 });
  }

  // Fetch charged + provider cost per call â€” prefer company override, fall back to global
  const { data: cfgRows } = await admin
    .from("billing_config")
    .select("de_charged_per_call_usd, de_cost_per_call_usd, company_id")
    .eq("app", "data_enrichment")
    .or(`company_id.eq.${company.id},company_id.is.null`);
  const pricingRow = (cfgRows?.find(r => r.company_id === company.id) ?? cfgRows?.find(r => r.company_id === null)) as Record<string, unknown> | null;

  const deductionUsd    = Number(pricingRow?.de_charged_per_call_usd ?? 0.0018);
  const providerCostUsd = Number(pricingRow?.de_cost_per_call_usd    ?? 0.0018);

  console.log(`[data-enrichment:billing] charged=$${deductionUsd.toFixed(6)} cost=$${providerCostUsd.toFixed(6)}/call`);

  // Insert â€” idempotent on external_id
  const { data: log, error: insertErr } = await admin
    .from("data_enrichment_logs")
    .insert({
      company_id:    company.id,
      external_id:   record_id ?? null,
      contact_name:  name ?? null,
      contact_phone: contact_phone,
      crm_link:      crm_link,
      lead_source:   lead_source,
      fields:        fields ?? [],
      cost_usd:      deductionUsd,
    })
    .select("id")
    .single();

  if (insertErr) {
    if (insertErr.code === "23505") {
      return NextResponse.json({ success: true, duplicate: true }, { status: 200 });
    }
    console.error("[data-enrichment:ingest] insert error:", insertErr.message);
    return NextResponse.json({ error: "Failed to save enrichment log" }, { status: 500 });
  }

  // Deduct from wallet
  const { data: newBalance, error: deductErr } = await admin.rpc("deduct_wallet_balance", {
    p_company_id:  company.id,
    p_amount_usd:  deductionUsd,
    p_description: "Data enrichment lookup",
    p_app:         "data_enrichment",
  });
  if (deductErr) console.error("[data-enrichment:ingest] wallet deduction failed:", deductErr.message);
  else void autoTopupIfNeeded(company.id, Number(newBalance));

  await logUsage({
    company_id:        company.id,
    app:               "data_enrichment",
    entity_id:         log.id,
    entity_type:       "data_enrichment_log",
    input_tokens:      0,
    output_tokens:     0,
    cost_usd:          deductionUsd,
    model:             "axesso",
    provider_cost_usd: providerCostUsd,
  });

  console.log(`[data-enrichment:ingest] saved log ${log.id}, ${fields?.length ?? 0} fields, cost $${deductionUsd.toFixed(6)}`);
  return NextResponse.json({ success: true, log_id: log.id }, { status: 200 });
}


