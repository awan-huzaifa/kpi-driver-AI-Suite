import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import LiveCallsClient from "./live-calls-client";
import { getMyDisputeMap } from "@/app/actions/sales-coach/disputes";

export const PAGE_SIZE = 15;

// ── Date helpers (mirrors client periodBounds) ──────────────────────────────

function parseDateRange(period: string, customFrom: string, customTo: string): { from: Date | null; to: Date | null } {
  const now = new Date();
  const startOfDay = (d: Date) => { const r = new Date(d); r.setHours(0, 0, 0, 0); return r; };
  const endOfDay   = (d: Date) => { const r = new Date(d); r.setHours(23, 59, 59, 999); return r; };

  switch (period) {
    case "today":     return { from: startOfDay(now), to: endOfDay(now) };
    case "yesterday": { const y = new Date(now); y.setDate(y.getDate() - 1); return { from: startOfDay(y), to: endOfDay(y) }; }
    case "7d":        { const f = new Date(now); f.setDate(f.getDate() - 6); return { from: startOfDay(f), to: endOfDay(now) }; }
    case "30d":       { const f = new Date(now); f.setDate(f.getDate() - 29); return { from: startOfDay(f), to: endOfDay(now) }; }
    case "month":     return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: endOfDay(now) };
    case "all":       return { from: null, to: null };
    case "custom":    return {
      from: customFrom ? startOfDay(new Date(customFrom)) : null,
      to:   customTo   ? endOfDay(new Date(customTo))     : null,
    };
    default: return { from: startOfDay(now), to: endOfDay(now) };
  }
}

function minDurationSec(d: string): number {
  return ({ "1": 60, "2": 120, "5": 300, "10": 600, "15": 900 } as Record<string, number>)[d] ?? 0;
}

// ── Page ────────────────────────────────────────────────────────────────────

export default async function LiveCallsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[]>>;
}) {
  const sp = await searchParams;
  const str = (k: string, def = "") => (typeof sp[k] === "string" ? sp[k] : def) as string;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("users")
    .select("id, access_role, company_id, notify_billing")
    .eq("id", user.id)
    .single();

  const role      = (profile?.access_role ?? "user") as string;
  const companyId = profile?.company_id as string | null;

  // ── Parse URL params ──────────────────────────────────────────────────────
  const page          = Math.max(1, parseInt(str("page", "1"), 10));
  const period        = str("period", "today");
  const customFrom    = str("from");
  const customTo      = str("to");
  const direction     = str("direction", "all");
  const duration      = str("duration", "2");
  const agentType     = str("role", "all");
  const scorable      = str("scorable", "scorable");
  const companyFilter = str("company", "all");
  const agentIds      = str("agents") ? str("agents").split(",").filter(Boolean) : [];
  const search        = str("search");

  const { from: dateFrom, to: dateTo } = parseDateRange(period, customFrom, customTo);
  const offset = (page - 1) * PAGE_SIZE;

  // ── Scope helper ──────────────────────────────────────────────────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const scopeBase = (q: any) => {
    if (role === "admin"       && companyId) return q.eq("company_id", companyId);
    if (role === "user"        && companyId) return q.eq("company_id", companyId);
    if (role === "user")                     return q.eq("user_id", profile?.id);
    return q; // super_admin: unscoped unless companyFilter applied below
  };

  // ── Role → user_ids (agent_type filter requires a pre-query) ─────────────
  let agentTypeUserIds: string[] | null = null;
  if (agentType !== "all") {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let uq: any = supabase.from("users").select("id").eq("agent_type", agentType).eq("is_active", true);
    if (role !== "super_admin" && companyId) uq = uq.eq("company_id", companyId);
    else if (companyFilter !== "all")        uq = uq.eq("company_id", companyFilter);
    const { data: uRows } = await uq;
    agentTypeUserIds = (uRows ?? []).map((r: { id: string }) => r.id);
  }

  // ── Apply all filters to a base query ─────────────────────────────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const applyFilters = (q: any) => {
    q = scopeBase(q);
    if (role === "super_admin" && companyFilter !== "all") q = q.eq("company_id", companyFilter);
    if (direction !== "all")  q = q.eq("direction", direction);
    if (duration  !== "all")  q = q.gte("duration_sec", minDurationSec(duration));
    if (scorable  === "scorable") q = q.eq("scorable", true);
    if (dateFrom) q = q.gte("created_at", dateFrom.toISOString());
    if (dateTo)   q = q.lte("created_at", dateTo.toISOString());
    if (agentIds.length > 0)  q = q.in("user_id", agentIds);
    if (agentTypeUserIds !== null) {
      q = agentTypeUserIds.length > 0
        ? q.in("user_id", agentTypeUserIds)
        : q.eq("user_id", "no-match-intentional");
    }
    if (search) q = q.or(`contact_name.ilike.%${search}%,contact_phone.ilike.%${search}%`);
    return q;
  };

  // ── Agents list for dropdown ───────────────────────────────────────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let agentsQuery: any = supabase.from("users").select("id, full_name, agent_type").eq("is_active", true).order("full_name");
  if (role !== "super_admin" && companyId) agentsQuery = agentsQuery.eq("company_id", companyId);
  else if (companyFilter !== "all")        agentsQuery = agentsQuery.eq("company_id", companyFilter);

  // ── Run all queries in parallel ───────────────────────────────────────────
  const [
    { data: calls },
    { count: filteredCount },
    { count: totalCalls },
    { count: scorableCount },
    { data: avgScoreRows },
    { data: agentRows },
  ] = await Promise.all([
    // 1. Paginated page of calls
    applyFilters(
      supabase.from("live_calls").select(
        "id, user_id, company_id, contact_name, contact_phone, agent_phone, direction, duration_sec, call_stage, scorable, score, call_result, recording_url, crm_link, cost_usd, evaluation, created_at, agent:users(full_name, agent_type, access_role)"
      )
    ).order("created_at", { ascending: false }).range(offset, offset + PAGE_SIZE - 1),

    // 2. Filtered row count (for pagination)
    applyFilters(supabase.from("live_calls").select("id", { count: "exact", head: true })),

    // 3. All-time total (for stat card)
    scopeBase(supabase.from("live_calls").select("id", { count: "exact", head: true })),

    // 4. All-time scorable count (for stat card)
    scopeBase(supabase.from("live_calls").select("id", { count: "exact", head: true })).eq("scorable", true),

    // 5. All-time avg score (for stat card) — scores only, no evaluation JSONB
    scopeBase(supabase.from("live_calls").select("score").not("score", "is", null).eq("scorable", true).limit(5000)),

    // 6. Agents for dropdown
    agentsQuery,
  ]);

  const avgScore = avgScoreRows?.length
    ? Math.round(avgScoreRows.reduce((s: number, r: { score: number | null }) => s + (r.score ?? 0), 0) / avgScoreRows.length)
    : null;

  let companies: { id: string; name: string }[] = [];
  if (role === "super_admin") {
    const admin = createAdminClient();
    const { data: cos } = await admin.from("companies").select("id, name").order("name");
    companies = cos ?? [];
  }

  const disputedCallMap = await getMyDisputeMap(user.id);

  return (
    <LiveCallsClient
      calls={(calls ?? []) as any}
      totalCalls={totalCalls ?? 0}
      filteredCount={filteredCount ?? 0}
      scorableCount={scorableCount ?? 0}
      avgScore={avgScore}
      page={page}
      pageSize={PAGE_SIZE}
      companies={companies}
      agents={(agentRows ?? []).map((r: any) => ({ value: r.id, label: r.full_name, agentType: r.agent_type }))}
      accessRole={role as any}
      showCost={role === "super_admin" || (role === "admin" && (profile?.notify_billing ?? false))}
      currentUserId={user.id}
      disputedCallMap={disputedCallMap}
      initialFilters={{ period, customFrom, customTo, direction, duration, role: agentType, scorable, company: companyFilter, agentIds, search }}
    />
  );
}
