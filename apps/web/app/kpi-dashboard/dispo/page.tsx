import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import DispoFunnelClient from './dispo-funnel-client'
import { getRepTargets } from '@/app/actions/kpi/rep-targets'

export default async function DispoFunnelPage({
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

  const [kpiRes, repsRes, repTargets] = await Promise.all([
    admin
      .from('kpi_events')
      .select('id, contact_id, kpi_name, occurred_at, lead_source, quality, stage, dispo_manager, dispo_lead_manager, ghl_user_name, user_id, potential_profit, contact_name')
      .eq('company_id', companyId)
      .eq('kpi_type', 'DISPO')
      .eq('archived', false)
      .order('occurred_at', { ascending: false })
      .limit(10000),
    admin
      .from('users')
      .select('id, full_name, agent_type')
      .eq('company_id', companyId)
      .eq('is_active', true),
    getRepTargets(companyId),
  ])

  const kpiEvents = (kpiRes.data ?? []).map(e => ({
    ...e,
    kpi_name: e.kpi_name.toLowerCase().replace(/[\s-]+/g, '_'),
  }))

  return (
    <DispoFunnelClient
      kpiEvents={kpiEvents}
      reps={repsRes.data ?? []}
      repTargets={repTargets}
    />
  )
}
