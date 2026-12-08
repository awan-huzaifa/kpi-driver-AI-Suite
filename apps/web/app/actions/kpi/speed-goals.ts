'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'

export type SpeedGoals = Record<string, number> // step_key → goal_hours

export async function getSpeedGoals(companyId: string): Promise<SpeedGoals> {
  const admin = createAdminClient()
  const { data } = await admin
    .from('kpi_speed_goals')
    .select('step_key, goal_hours')
    .eq('company_id', companyId)
  if (!data) return {}
  return Object.fromEntries(data.map(r => [r.step_key, Number(r.goal_hours)]))
}

export async function saveSpeedGoals(
  companyId: string,
  goals: SpeedGoals,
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
  const rows = Object.entries(goals)
    .filter(([, h]) => h > 0)
    .map(([step_key, goal_hours]) => ({
      company_id: companyId,
      step_key,
      goal_hours,
      updated_at: new Date().toISOString(),
    }))

  if (rows.length === 0) return {}

  const { error } = await admin
    .from('kpi_speed_goals')
    .upsert(rows, { onConflict: 'company_id,step_key' })

  if (error) return { error: error.message }

  revalidatePath('/kpi-dashboard/settings')
  revalidatePath('/kpi-dashboard/acq')
  return {}
}
