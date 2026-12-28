import { redirect, notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import PpcClient from './ppc-client'

export default async function PpcSourcePage({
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

  const { data: catRows } = await admin
    .from('lead_source_categories')
    .select('lead_source')
    .eq('company_id', companyId)
    .eq('category_name', 'PPC')

  if (!catRows || catRows.length === 0) return notFound()

  const leadSources = catRows.map(r => r.lead_source)

  const { data: rawEvents } = await admin
    .from('kpi_events')
    .select('id, contact_id, kpi_name, kpi_type, occurred_at, contact_name, user_id, lead_source, campaign, acq_manager, agent_name, ghl_user_name, users(full_name)')
    .eq('company_id', companyId)
    .eq('archived', false)
    .in('lead_source', leadSources)
    .gte('occurred_at', since)
    .order('occurred_at', { ascending: false })

  const kpiEvents = (rawEvents ?? []).map(e => ({
    id:           e.id,
    contact_id:   e.contact_id,
    kpi_name:     e.kpi_name.toLowerCase().replace(/[\s-]+/g, '_'),
    kpi_type:     e.kpi_type ?? null,
    occurred_at:  e.occurred_at,
    contact_name: e.contact_name ?? null,
    lead_source:  e.lead_source ?? null,
    campaign:     e.campaign ?? null,
    acq_manager:  e.acq_manager ?? null,
    rep_name:     (e.users as any)?.full_name ?? e.ghl_user_name ?? e.agent_name ?? null,
  }))

  return <PpcClient kpiEvents={kpiEvents} leadSources={leadSources} />
}
