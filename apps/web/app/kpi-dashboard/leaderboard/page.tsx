import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import LeaderboardClient from './leaderboard-client'

export default async function KpiLeaderboardPage({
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
  const since = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString()

  const [kpiRes, repsRes] = await Promise.all([
    admin
      .from('kpi_events')
      .select('id, contact_id, kpi_name, kpi_type, occurred_at, lead_source, user_id, agent_name, ghl_user_name, acq_manager, potential_profit')
      .eq('company_id', companyId)
      .eq('archived', false)
      .gte('occurred_at', since)
      .order('occurred_at', { ascending: false })
      .limit(10000),
    admin
      .from('users')
      .select('id, full_name, agent_type')
      .eq('company_id', companyId)
      .eq('is_active', true),
  ])

  return (
    <LeaderboardClient
      kpiEvents={(kpiRes.data ?? []).map(e => ({
        ...e,
        kpi_name: (e.kpi_name as string).toLowerCase().replace(/[\s-]+/g, '_'),
      }))}
      reps={repsRes.data ?? []}
    />
  )
}
