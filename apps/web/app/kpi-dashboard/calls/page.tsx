import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import CallsClient from './calls-client'

export default async function CallMetricsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('users')
    .select('company_id, access_role')
    .eq('id', user.id)
    .single()

  if (!profile?.company_id) {
    return <CallsClient callLogs={[]} kpiEvents={[]} />
  }

  const admin = createAdminClient()
  const since = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString()

  const [callLogsRes, kpiEventsRes] = await Promise.all([
    admin
      .from('call_logs')
      .select('id, contact_id, direction, status, call_status, duration_sec, occurred_at, user_id, from_number, to_number, users(full_name)')
      .eq('company_id', profile.company_id)
      .eq('archived', false)
      .gte('occurred_at', since)
      .order('occurred_at', { ascending: false }),
    admin
      .from('kpi_events')
      .select('id, contact_id, kpi_name, kpi_type, occurred_at, contact_name, user_id, contact_type, lead_source, users(full_name)')
      .eq('company_id', profile.company_id)
      .eq('archived', false)
      .gte('occurred_at', since)
      .order('occurred_at', { ascending: false }),
  ])

  const callLogs = (callLogsRes.data ?? []).map(r => ({
    id:           r.id,
    contact_id:   r.contact_id,
    direction:    r.direction,
    status:       r.status,
    call_status:  r.call_status ?? null,
    duration_sec: (r.duration_sec as number) ?? 0,
    occurred_at:  r.occurred_at,
    user_id:      r.user_id ?? null,
    from_number:  r.from_number ?? null,
    to_number:    r.to_number ?? null,
    rep_name:     (r.users as any)?.full_name ?? null,
  }))

  const kpiEvents = (kpiEventsRes.data ?? []).map(r => ({
    id:           r.id,
    contact_id:   r.contact_id,
    kpi_name:     r.kpi_name,
    kpi_type:     r.kpi_type,
    occurred_at:  r.occurred_at,
    contact_name: r.contact_name ?? null,
    user_id:      r.user_id ?? null,
    contact_type: r.contact_type ?? null,
    lead_source:  r.lead_source ?? null,
    rep_name:     (r.users as any)?.full_name ?? null,
  }))

  return <CallsClient callLogs={callLogs} kpiEvents={kpiEvents} />
}
