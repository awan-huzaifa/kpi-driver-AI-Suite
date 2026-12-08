'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

async function getCallerProfile() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')
  const { data: profile } = await supabase
    .from('users')
    .select('company_id, access_role')
    .eq('id', user.id)
    .single()
  if (!profile) throw new Error('Profile not found')
  if (profile.access_role !== 'admin' && profile.access_role !== 'super_admin') throw new Error('Forbidden')
  return profile
}

export async function getMappings(companyId: string) {
  const profile = await getCallerProfile()
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('lead_source_categories')
    .select('id, category_name, lead_source')
    .eq('company_id', companyId)
    .order('category_name')
    .order('lead_source')
  if (error) throw new Error(error.message)
  return data ?? []
}

export async function getUnmappedLeadSources(companyId: string) {
  const profile = await getCallerProfile()
  const admin = createAdminClient()

  // All distinct lead_sources in kpi_events for this company
  const { data: allSources } = await admin
    .from('kpi_events')
    .select('lead_source')
    .eq('company_id', companyId)
    .not('lead_source', 'is', null)

  // Already mapped ones
  const { data: mapped } = await admin
    .from('lead_source_categories')
    .select('lead_source')
    .eq('company_id', companyId)

  const mappedSet = new Set((mapped ?? []).map(r => r.lead_source))
  const all = [...new Set((allSources ?? []).map(r => r.lead_source).filter(Boolean))] as string[]
  return all.filter(s => !mappedSet.has(s)).sort()
}

export async function saveMapping(companyId: string, leadSource: string, categoryName: string) {
  await getCallerProfile()
  const admin = createAdminClient()
  const { error } = await admin
    .from('lead_source_categories')
    .upsert({ company_id: companyId, lead_source: leadSource, category_name: categoryName.trim() }, { onConflict: 'company_id,lead_source' })
  if (error) throw new Error(error.message)
}

export async function deleteMapping(id: string) {
  await getCallerProfile()
  const admin = createAdminClient()
  const { error } = await admin.from('lead_source_categories').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

export async function getCategories(companyId: string): Promise<string[]> {
  const admin = createAdminClient()
  const { data } = await admin
    .from('lead_source_categories')
    .select('category_name')
    .eq('company_id', companyId)
  const cats = [...new Set((data ?? []).map(r => r.category_name))].sort()
  return cats
}

export async function renameCategory(companyId: string, oldName: string, newName: string) {
  await getCallerProfile()
  const admin = createAdminClient()
  const { error } = await admin
    .from('lead_source_categories')
    .update({ category_name: newName.trim() })
    .eq('company_id', companyId)
    .eq('category_name', oldName)
  if (error) throw new Error(error.message)
}

export async function getAllCompanies() {
  const profile = await getCallerProfile()
  if (profile.access_role !== 'super_admin') throw new Error('Forbidden')
  const admin = createAdminClient()
  const { data } = await admin.from('companies').select('id, name').order('name')
  return data ?? []
}
