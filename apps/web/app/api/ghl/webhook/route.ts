import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

// ── Auth ───────────────────────────────────────────────────────────────────────
// GHL Marketplace webhooks sign the raw body with HMAC-SHA256 using the
// app's client secret. Signature arrives in x-ghl-signature header.
function verifySignature(rawBody: string, header: string | null): boolean {
  const secret = process.env.GHL_CLIENT_SECRET;
  if (!secret) {
    // Fall back to simple secret check if HMAC not configured yet
    return header === process.env.GHL_WEBHOOK_SECRET;
  }
  if (!header) return false;
  try {
    const expected = crypto
      .createHmac("sha256", secret)
      .update(rawBody)
      .digest("hex");
    return crypto.timingSafeEqual(Buffer.from(header), Buffer.from(expected));
  } catch {
    return false;
  }
}

// ── Types ──────────────────────────────────────────────────────────────────────
interface GhlMessagePayload {
  type:                    string;
  locationId:              string;
  contactId:               string;
  conversationId?:         string;
  messageId?:              string;
  originalMessageId?:      string;  // present on retried outbound messages
  dateAdded:               string;
  direction:               string;
  messageType:             string;
  messageTypeId?:          number;
  messageTypeString?:      string;
  status?:                 string;
  body?:                   string;
  contentType?:            string;
  attachments?:            string[];
  from?:                   string;
  to?:                     string;
  userId?:                 string;
  source?:                 string;  // app | workflow | etc.
  conversationProviderId?: string;
  // Call-specific
  callDuration?:           number;
  callStatus?:             string;
}

// ── Handler ────────────────────────────────────────────────────────────────────
export async function POST(req: NextRequest) {
  const rawBody = await req.text();

  if (!verifySignature(rawBody, req.headers.get("x-ghl-signature"))) {
    console.warn("[ghl:webhook] unauthorized — bad or missing signature");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let payload: GhlMessagePayload;
  try {
    payload = JSON.parse(rawBody) as GhlMessagePayload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // Only handle InboundMessage and OutboundMessage
  if (payload.type !== "InboundMessage" && payload.type !== "OutboundMessage") {
    return NextResponse.json({ received: true, handled: false, reason: "unhandled_type" });
  }

  const msgType = (payload.messageType ?? "").toUpperCase();

  // Only handle CALL and SMS channels
  if (msgType !== "CALL" && msgType !== "SMS") {
    return NextResponse.json({ received: true, handled: false, reason: "unhandled_channel" });
  }

  if (!payload.locationId || !payload.contactId) {
    return NextResponse.json({ error: "Missing locationId or contactId" }, { status: 400 });
  }

  const admin = createAdminClient();

  // Resolve company
  const { data: company } = await admin
    .from("companies")
    .select("id")
    .eq("ghl_sub_account_id", payload.locationId)
    .maybeSingle();

  if (!company) {
    console.warn(`[ghl:webhook] no company for locationId=${payload.locationId}`);
    return NextResponse.json({ error: "Company not found" }, { status: 404 });
  }

  // Resolve user_id from ghl_user_id
  let user_id: string | null = null;
  if (payload.userId) {
    const { data: matched } = await admin
      .from("users")
      .select("id")
      .eq("ghl_user_id", payload.userId)
      .eq("company_id", company.id)
      .maybeSingle();
    user_id = matched?.id ?? null;
  }

  const occurred_at = payload.dateAdded
    ? new Date(payload.dateAdded).toISOString()
    : new Date().toISOString();

  if (msgType === "CALL") {
    return handleCall(payload, company.id, user_id, occurred_at, rawBody, admin);
  }

  return handleSms(payload, company.id, user_id, occurred_at, rawBody, admin);
}

// ── Call handler ──────────────────────────────────────────────────────────────
async function handleCall(
  p:           GhlMessagePayload,
  company_id:  string,
  user_id:     string | null,
  occurred_at: string,
  rawBody:     string,
  admin:       ReturnType<typeof createAdminClient>,
) {
  // Normalize status to match call_logs CHECK constraint
  const rawStatus = (p.callStatus ?? p.status ?? "").toLowerCase();
  const status =
    rawStatus === "completed"  ? "completed"  :
    rawStatus === "voicemail"  ? "voicemail"  :
    rawStatus === "busy"       ? "busy"        :
    rawStatus === "no_answer"  ? "no_answer"   :
    rawStatus === "missed"     ? "missed"      :
    rawStatus === "cancelled"  ? "cancelled"   :
    "no_answer";

  const direction = (p.direction ?? "inbound").toLowerCase() as "inbound" | "outbound";

  const row = {
    company_id,
    location_id:         p.locationId,
    contact_id:          p.contactId,
    conversation_id:     p.conversationId   ?? null,
    message_id:          p.messageId        ?? null,
    direction,
    status,
    call_status:         p.callStatus       ?? null,
    duration_sec:        p.callDuration     ?? 0,
    from_number:         p.from             ?? null,
    to_number:           p.to               ?? null,
    occurred_at,
    ghl_user_id:          p.userId            ?? null,
    user_id,
    attachments:          p.attachments       ?? [],
    message_type:         p.messageType       ?? null,
    message_type_string:  p.messageTypeString  ?? null,
    source:               p.source            ?? null,
    original_message_id:  p.originalMessageId ?? null,
    lead_source:          null,
    metadata:             JSON.parse(rawBody) as Record<string, unknown>,
  };

  const { data: inserted, error } = await admin
    .from("call_logs")
    .insert(row)
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({ received: true, duplicate: true });
    }
    console.error("[ghl:webhook] call_logs insert error:", error.message);
    return NextResponse.json({ error: "Failed to save call" }, { status: 500 });
  }

  console.log(`[ghl:webhook] call saved — id=${inserted.id} dir=${direction} status=${status} dur=${p.callDuration ?? 0}s`);
  return NextResponse.json({ received: true, id: inserted.id });
}

// ── SMS handler ───────────────────────────────────────────────────────────────
async function handleSms(
  p:           GhlMessagePayload,
  company_id:  string,
  user_id:     string | null,
  occurred_at: string,
  rawBody:     string,
  admin:       ReturnType<typeof createAdminClient>,
) {
  const direction = (p.direction ?? "inbound").toLowerCase() as "inbound" | "outbound";

  const row = {
    company_id,
    location_id:              p.locationId,
    contact_id:               p.contactId,
    conversation_id:          p.conversationId          ?? null,
    message_id:               p.messageId               ?? null,
    direction,
    status:                   p.status                  ?? null,
    content_type:             p.contentType             ?? null,
    body:                     p.body                    ?? null,
    attachments:              p.attachments             ?? [],
    conversation_provider_id: p.conversationProviderId  ?? null,
    message_type_string:      p.messageTypeString        ?? null,
    from_number:              p.from                    ?? null,
    to_number:                p.to                      ?? null,
    occurred_at,
    ghl_user_id:              p.userId                  ?? null,
    user_id,
    source:                   p.source                  ?? null,
    original_message_id:      p.originalMessageId       ?? null,
    metadata:                 JSON.parse(rawBody) as Record<string, unknown>,
  };

  const { data: inserted, error } = await admin
    .from("sms_logs")
    .insert(row)
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({ received: true, duplicate: true });
    }
    console.error("[ghl:webhook] sms_logs insert error:", error.message);
    return NextResponse.json({ error: "Failed to save SMS" }, { status: 500 });
  }

  console.log(`[ghl:webhook] SMS saved — id=${inserted.id} dir=${direction} status=${p.status ?? "?"}`);
  return NextResponse.json({ received: true, id: inserted.id });
}
