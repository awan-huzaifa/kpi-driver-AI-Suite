import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import SmsClient from './sms-client'

export default async function SmsSourcePage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('users')
    .select('company_id, access_role')
    .eq('id', user.id)
    .single()

  if (!profile?.company_id) {
    return <SmsClient smsLogs={[]} kpiEvents={[]} />
  }

  const admin = createAdminClient()
  const since = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString()

  const [smsLogsRes, kpiEventsRes] = await Promise.all([
    admin
      .from('sms_logs')
      .select('id, contact_id, direction, status, occurred_at, user_id, from_number, to_number, body, users(full_name)')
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

  const smsLogs = (smsLogsRes.data ?? []).map(r => ({
    id:          r.id,
    contact_id:  r.contact_id,
    direction:   r.direction,
    status:      r.status ?? null,
    occurred_at: r.occurred_at,
    user_id:     r.user_id ?? null,
    from_number: r.from_number ?? null,
    to_number:   r.to_number ?? null,
    body:        r.body ?? null,
    rep_name:    (r.users as any)?.full_name ?? null,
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

  return <SmsClient smsLogs={smsLogs} kpiEvents={kpiEvents} />
}
