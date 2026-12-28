import { redirect, notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import SourceClient from './source-client'

interface Props {
  params: Promise<{ slug: string }>
}

export default async function SourceKpiPage({ params }: Props) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('users')
    .select('company_id, access_role')
    .eq('id', user.id)
    .single()

  if (!profile?.company_id) return <SourceClient categoryName="" kpiEvents={[]} leadSources={[]} salesRepNames={[]} />

  const { slug } = await params
  const categoryName = decodeURIComponent(slug)

  const admin = createAdminClient()
  const since = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString()

  // Get all lead_source patterns for this category
  const { data: catRows } = await admin
    .from('lead_source_categories')
    .select('lead_source')
    .eq('company_id', profile.company_id)
    .eq('category_name', categoryName)

  if (!catRows || catRows.length === 0) return notFound()

  const leadSources = catRows.map(r => r.lead_source)

  // Fetch ACQ + FUS rep names for this company
  const { data: salesReps } = await admin
    .from('users')
    .select('full_name')
    .eq('company_id', profile.company_id)
    .in('agent_type', ['acq', 'fus'])
    .eq('is_active', true)

  const salesRepNames = (salesReps ?? []).map(r => r.full_name as string).filter(Boolean)

  const { data: rawEvents } = await admin
    .from('kpi_events')
    .select('id, contact_id, kpi_name, kpi_type, occurred_at, contact_name, user_id, contact_type, lead_source, quality, acq_manager, agent_name, ghl_user_name, users(full_name)')
    .eq('company_id', profile.company_id)
    .eq('archived', false)
    .in('lead_source', leadSources)
    .gte('occurred_at', since)
    .order('occurred_at', { ascending: false })

  const kpiEvents = (rawEvents ?? []).map(r => ({
    id:            r.id,
    contact_id:    r.contact_id,
    kpi_name:      (r.kpi_name as string).toLowerCase().replace(/[\s-]+/g, '_'),
    kpi_type:      r.kpi_type,
    occurred_at:   r.occurred_at,
    contact_name:  r.contact_name  ?? null,
    user_id:       r.user_id       ?? null,
    contact_type:  r.contact_type  ?? null,
    lead_source:   r.lead_source   ?? null,
    quality:       r.quality       ?? null,
    acq_manager:   r.acq_manager   ?? null,
    agent_name:    r.agent_name    ?? null,
    ghl_user_name: r.ghl_user_name ?? null,
    rep_name:      (r.users as any)?.full_name ?? null,
  }))

  return <SourceClient categoryName={categoryName} kpiEvents={kpiEvents} leadSources={leadSources} salesRepNames={salesRepNames} />
}
