'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { DEFAULT_SPEED_KEYS } from '@/lib/kpi/pinned-metrics-config'

export async function getPinnedMetrics(companyId: string, page = 'acq_speed'): Promise<string[]> {
  const admin = createAdminClient()
  const { data } = await admin
    .from('kpi_pinned_metrics')
    .select('metric_key, sort_order')
    .eq('company_id', companyId)
    .eq('page', page)
    .order('sort_order')
  if (!data || data.length === 0) return DEFAULT_SPEED_KEYS
  return data.map(r => r.metric_key)
}

export async function savePinnedMetrics(
  companyId: string,
  metricKeys: string[],
  page = 'acq_speed',
): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const { data: profile } = await supabase
    .from('users')
    .select('company_id, access_role')
    .eq('id', user.id)
    .single()

  if (!profile || !['admin', 'super_admin'].includes(profile.access_role)) {
    return { error: 'Insufficient permissions' }
  }
  if (profile.access_role !== 'super_admin' && profile.company_id !== companyId) {
    return { error: 'Insufficient permissions' }
  }

  const admin = createAdminClient()

  // Delete existing pins for this page, then insert new ones
  await admin.from('kpi_pinned_metrics').delete().eq('company_id', companyId).eq('page', page)

  if (metricKeys.length > 0) {
    const rows = metricKeys.map((metric_key, i) => ({
      company_id: companyId,
      page,
      metric_key,
      sort_order: i,
      updated_at: new Date().toISOString(),
    }))
    const { error } = await admin.from('kpi_pinned_metrics').insert(rows)
    if (error) return { error: error.message }
  }

  revalidatePath('/kpi-dashboard/settings')
  revalidatePath('/kpi-dashboard/acq')
  return {}
}
