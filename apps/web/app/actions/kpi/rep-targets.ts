'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'

export type RepTargets = Record<string, number> // `${rep_type}:${stage_key}` → monthly_target

export async function getRepTargets(companyId: string): Promise<RepTargets> {
  const admin = createAdminClient()
  const { data } = await admin
    .from('kpi_rep_targets')
    .select('rep_type, stage_key, monthly_target')
    .eq('company_id', companyId)
  if (!data) return {}
  return Object.fromEntries(data.map(r => [`${r.rep_type}:${r.stage_key}`, Number(r.monthly_target)]))
}

export async function saveRepTarget(
  companyId: string,
  repType: 'fus' | 'acq' | 'dispo' | 'dispo_lm',
  stageKey: string,
  monthlyTarget: number | null,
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

  if (!monthlyTarget || monthlyTarget <= 0) {
    await admin
      .from('kpi_rep_targets')
      .delete()
      .eq('company_id', companyId)
      .eq('rep_type', repType)
      .eq('stage_key', stageKey)
  } else {
    const { error } = await admin
      .from('kpi_rep_targets')
      .upsert(
        { company_id: companyId, rep_type: repType, stage_key: stageKey, monthly_target: monthlyTarget, updated_at: new Date().toISOString() },
        { onConflict: 'company_id,rep_type,stage_key' },
      )
    if (error) return { error: error.message }
  }

  revalidatePath('/kpi-dashboard/settings')
  return {}
}
