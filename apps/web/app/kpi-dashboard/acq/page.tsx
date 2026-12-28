import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getSpeedGoals } from '@/app/actions/kpi/speed-goals'
import { getPinnedMetrics } from '@/app/actions/kpi/pinned-metrics'
import { getRepTargets } from '@/app/actions/kpi/rep-targets'
import AcqFunnelClient from './acq-funnel-client'

export default async function AcqFunnelPage({
  searchParams,
}: {
  searchParams: Promise<{ company?: string }>
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('users')
    .select('company_id, access_role')
    .eq('id', user.id)
    .single()

  if (!profile) redirect('/login')

  const params = await searchParams
  const isSuperAdmin = profile.access_role === 'super_admin'

  let companyId = profile.company_id
  if (isSuperAdmin && params.company) companyId = params.company
  if (!companyId) redirect('/kpi-dashboard')

  const admin = createAdminClient()

  const [kpiRes, callRes, smsRes, repsRes, speedGoals, pinnedMetrics, repTargets] = await Promise.all([
    admin
      .from('kpi_events')
      .select('id, contact_id, kpi_name, occurred_at, lead_source, quality, stage, acq_manager, acq_lead_manager, agent_name, ghl_user_name, fus, user_id, potential_profit, appt_set_by, appt_set_for')
      .eq('company_id', companyId)
      .eq('kpi_type', 'ACQ')
      .eq('archived', false)
      .order('occurred_at', { ascending: false })
      .limit(10000),
    admin
      .from('call_logs')
      .select('id, occurred_at, direction, status, duration_sec, user_id, ghl_user_name, contact_id, from_number, to_number, message_type_string, attachments')
      .eq('company_id', companyId)
      .eq('archived', false),
    admin
      .from('sms_logs')
      .select('id, occurred_at, direction, contact_id, contact_name, from_number, to_number, body, status')
      .eq('company_id', companyId)
      .order('occurred_at', { ascending: false }),
    admin
      .from('users')
      .select('id, full_name, agent_type')
      .eq('company_id', companyId)
      .eq('is_active', true),
    getSpeedGoals(companyId),
    getPinnedMetrics(companyId),
    getRepTargets(companyId),
  ])

  const kpiEvents = (kpiRes.data ?? []).map(e => ({
    ...e,
    kpi_name: e.kpi_name.toLowerCase().replace(/[\s-]+/g, '_'),
  }))

  return (
    <AcqFunnelClient
      kpiEvents={kpiEvents}
      callLogs={callRes.data ?? []}
      smsLogs={smsRes.data ?? []}
      reps={repsRes.data ?? []}
      speedGoals={speedGoals}
      repTargets={repTargets}
      pinnedSpeedKeys={pinnedMetrics}
    />
  )
}
