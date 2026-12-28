import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getMappings, getUnmappedLeadSources, getAllCompanies } from '@/app/actions/kpi/lead-source-categories'
import { getSpeedGoals } from '@/app/actions/kpi/speed-goals'
import { getRepTargets } from '@/app/actions/kpi/rep-targets'
import { getPinnedMetrics } from '@/app/actions/kpi/pinned-metrics'
import SettingsClient from './settings-client'

interface Props {
  searchParams: Promise<{ company?: string }>
}

export default async function KpiSettingsPage({ searchParams }: Props) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('users')
    .select('company_id, access_role')
    .eq('id', user.id)
    .single()

  if (!profile || (profile.access_role !== 'admin' && profile.access_role !== 'super_admin')) {
    redirect('/kpi-dashboard')
  }

  const isSuperAdmin = profile.access_role === 'super_admin'
  const params = await searchParams
  const companyId = isSuperAdmin
    ? (params.company ?? null)
    : profile.company_id

  const [companies, mappings, unmapped, speedGoals, repTargets, pinnedMetrics] = await Promise.all([
    isSuperAdmin ? getAllCompanies() : Promise.resolve([]),
    companyId ? getMappings(companyId) : Promise.resolve([]),
    companyId ? getUnmappedLeadSources(companyId) : Promise.resolve([]),
    companyId ? getSpeedGoals(companyId) : Promise.resolve({}),
    companyId ? getRepTargets(companyId) : Promise.resolve({}),
    companyId ? getPinnedMetrics(companyId) : Promise.resolve([]),
  ])

  return (
    <SettingsClient
      companyId={companyId}
      isSuperAdmin={isSuperAdmin}
      companies={companies}
      mappings={mappings}
      unmapped={unmapped}
      speedGoals={speedGoals}
      repTargets={repTargets}
      pinnedMetrics={pinnedMetrics}
    />
  )
}
