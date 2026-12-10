import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

// ── Auth ───────────────────────────────────────────────────────────────────────
// GHL signs webhook bodies with their private key.
// We verify using GHL's published public keys — no env vars needed.
//
// X-GHL-Signature  → Ed25519 (current)
// X-WH-Signature   → RSA-SHA256 (legacy, deprecated Sep 1 2026)

const GHL_ED25519_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAi2HR1srL4o18O8BRa7gVJY7G7bupbN3H9AwJrHCDiOg=
-----END PUBLIC KEY-----`;

const GHL_ED25519_PUBLIC_KEY_NEW = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAzhX2Zu2n99HuGVhwjXS13e9gkypdaI/p6YN8XLpFLOY=
-----END PUBLIC KEY-----`;

const GHL_RSA_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEAokvo/r9tVgcfZ5DysOSC
Frm602qYV0MaAiNnX9O8KxMbiyRKWeL9JpCpVpt4XHIcBOK4u3cLSqJGOLaPuXw6
dO0t6Q/ZVdAV5Phz+ZtzPL16iCGeK9po6D6JHBpbi989mmzMryUnQJezlYJ3DVfB
csedpinheNnyYeFXolrJvcsjDtfAeRx5ByHQmTnSdFUzuAnC9/GepgLT9SM4nCpv
uxmZMxrJt5Rw+VUaQ9B8JSvbMPpez4peKaJPZHBbU3OdeCVx5klVXXZQGNHOs8gF
3kvoV5rTnXV0IknLBXlcKKAQLZcY/Q9rG6Ifi9c+5vqlvHPCUJFT5XUGG5RKgOKU
J062fRtN+rLYZUV+BjafxQauvC8wSWeYja63VSUruvmNj8xkx2zE/Juc+yjLjTXp
IocmaiFeAO6fUtNjDeFVkhf5LNb59vECyrHD2SQIrhgXpO4Q3dVNA5rw576PwTzN
h/AMfHKIjE4xQA1SZuYJmNnmVZLIZBlQAF9Ntd03rfadZ+yDiOXCCs9FkHibELhC
HULgCsnuDJHcrGNd5/Ddm5hxGQ0ASitgHeMZ0kcIOwKDOzOU53lDza6/Y09T7sYJ
PQe7z0cvj7aE4B+Ax1ZoZGPzpJlZtGXCsu9aTEGEnKzmsFqwcSsnw3JB31IGKAyk
T1hhTiaCeIY/OwwwNUY2yvcCAwEAAQ==
-----END PUBLIC KEY-----`;

function verifySignature(rawBody: string, headers: { ghl: string | null; legacy: string | null }): boolean {
  try {
    if (headers.ghl && headers.ghl !== "N/A") {
      const sig = Buffer.from(headers.ghl, "base64");
      const body = Buffer.from(rawBody, "utf8");
      const okOld = crypto.verify(null, body, GHL_ED25519_PUBLIC_KEY, sig);
      if (okOld) return true;
      const okNew = crypto.verify(null, body, GHL_ED25519_PUBLIC_KEY_NEW, sig);
      return okNew;
    }
    if (headers.legacy && headers.legacy !== "N/A") {
      const verifier = crypto.createVerify("SHA256");
      verifier.update(rawBody);
      return verifier.verify(GHL_RSA_PUBLIC_KEY, headers.legacy, "base64");
    }
    return false;
  } catch {
    return false;
  }
}

// ── Types ──────────────────────────────────────────────────────────────────────
interface GhlMessagePayload {
  type:                    string;
  locationId:              string;
  id?:                     string;  // ContactDelete: the contact's GHL id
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

  if (!verifySignature(rawBody, {
    ghl:    req.headers.get("x-ghl-signature"),
    legacy: req.headers.get("x-wh-signature"),
  })) {
    console.warn("[ghl:webhook] unauthorized — signature verification failed");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let payload: GhlMessagePayload;
  try {
    payload = JSON.parse(rawBody) as GhlMessagePayload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!payload.locationId) {
    return NextResponse.json({ error: "Missing locationId" }, { status: 400 });
  }

  const admin = createAdminClient();

  // Resolve company (needed for all handlers)
  const { data: company } = await admin
    .from("companies")
    .select("id")
    .eq("ghl_sub_account_id", payload.locationId)
    .maybeSingle();

  if (!company) {
    console.warn(`[ghl:webhook] no company for locationId=${payload.locationId}`);
    return NextResponse.json({ received: true, handled: false, reason: "company_not_found" });
  }

  // Handle contact deletion — archive all rows for this contact
  if (payload.type === "ContactDelete") {
    return handleContactDelete(payload, company.id, admin);
  }

  // Only handle InboundMessage and OutboundMessage beyond this point
  if (payload.type !== "InboundMessage" && payload.type !== "OutboundMessage") {
    return NextResponse.json({ received: true, handled: false, reason: "unhandled_type" });
  }

  const msgTypeStr = (payload.messageTypeString ?? "").toUpperCase();
  const msgType    = (payload.messageType       ?? "").toUpperCase();

  // messageTypeString is the most reliable signal — it's present even when messageType is absent
  // (e.g. TYPE_IVR_CALL and TYPE_CUSTOM_CALL arrive with no messageType field at all)
  const isCall = msgTypeStr.includes("CALL") || msgTypeStr.includes("VOICEMAIL") || msgType === "CALL";
  const isSms  = msgTypeStr.includes("SMS")  || msgType === "SMS" || msgType === "CUSTOM";

  if (!isCall && !isSms) {
    console.log(`[ghl:webhook] unhandled_channel — messageType=${msgType || "absent"} messageTypeString=${msgTypeStr || "absent"}`);
    return NextResponse.json({ received: true, handled: false, reason: "unhandled_channel" });
  }

  if (!payload.contactId) {
    return NextResponse.json({ error: "Missing contactId" }, { status: 400 });
  }

  // Resolve user_id — try ghl_user_id first, fall back to phone number matching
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

  if (!user_id) {
    // For outbound: rep's number is in `from`. For inbound: rep's number is in `to`.
    const repPhone = payload.direction?.toLowerCase() === "outbound" ? payload.from : payload.to;
    if (repPhone) {
      const { data: phoneMatch } = await admin
        .from("user_phones")
        .select("user_id")
        .eq("phone", repPhone)
        .maybeSingle();
      if (phoneMatch?.user_id) {
        // Verify the user belongs to this company
        const { data: userRow } = await admin
          .from("users")
          .select("id")
          .eq("id", phoneMatch.user_id)
          .eq("company_id", company.id)
          .maybeSingle();
        user_id = userRow?.id ?? null;
      }
    }
  }

  const occurred_at = payload.dateAdded
    ? new Date(payload.dateAdded).toISOString()
    : new Date().toISOString();

  if (isCall) {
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
    rawStatus === "ringing"    ? "no_answer"   :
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

// ── Contact delete handler ─────────────────────────────────────────────────────
async function handleContactDelete(
  p:          GhlMessagePayload,
  company_id: string,
  admin:      ReturnType<typeof createAdminClient>,
) {
  const contact_id = p.id;
  if (!contact_id) {
    console.warn("[ghl:webhook] ContactDelete missing id field");
    return NextResponse.json({ received: true, handled: false, reason: "missing_contact_id" });
  }

  const [kpiRes, callRes, smsRes] = await Promise.all([
    admin.from("kpi_events").update({ archived: true }).eq("contact_id", contact_id).eq("company_id", company_id),
    admin.from("call_logs").update({ archived: true }).eq("contact_id", contact_id).eq("company_id", company_id),
    admin.from("sms_logs").update({ archived: true }).eq("contact_id", contact_id).eq("company_id", company_id),
  ]);

  const errors = [kpiRes.error, callRes.error, smsRes.error].filter(Boolean);
  if (errors.length) {
    console.error("[ghl:webhook] ContactDelete archive errors:", errors.map(e => e!.message));
    return NextResponse.json({ error: "Partial archive failure" }, { status: 500 });
  }

  console.log(`[ghl:webhook] contact archived — contact_id=${contact_id} company_id=${company_id}`);
  return NextResponse.json({ received: true, archived: true, contact_id });
}
