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

  if (!profile?.company_id) return <SourceClient categoryName="" kpiEvents={[]} leadSources={[]} />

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

  const { data: rawEvents } = await admin
    .from('kpi_events')
    .select('id, contact_id, kpi_name, kpi_type, occurred_at, contact_name, user_id, contact_type, lead_source, users(full_name)')
    .eq('company_id', profile.company_id)
    .eq('archived', false)
    .in('lead_source', leadSources)
    .gte('occurred_at', since)
    .order('occurred_at', { ascending: false })

  const kpiEvents = (rawEvents ?? []).map(r => ({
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

  return <SourceClient categoryName={categoryName} kpiEvents={kpiEvents} leadSources={leadSources} />
}
