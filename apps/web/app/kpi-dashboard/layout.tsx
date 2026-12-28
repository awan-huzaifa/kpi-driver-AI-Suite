import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { Barlow, Barlow_Condensed } from 'next/font/google'
import PlatformSidebar from '@/components/platform/PlatformSidebar'
import ContentShell from '@/components/kpi-dashboard/layout/ContentShell'
import type { Access } from '@/components/platform/app-data'

const barlow = Barlow({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-body',
  display: 'swap',
})
const barlowCondensed = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  variable: '--font-display',
  display: 'swap',
})

export default async function KpiDashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('users')
    .select('full_name, email, access_role, company_id, app_underwriting, app_sales_coach, app_training_coach, app_note_taker, app_data_enrichment, app_skip_tracing, app_kpi_dashboard')
    .eq('id', user.id)
    .single()

  const isAdmin = profile?.access_role === 'admin' || profile?.access_role === 'super_admin'
  const access: Access = {
    underwriting:   isAdmin || (profile?.app_underwriting    ?? false),
    salesCoach:     isAdmin || (profile?.app_sales_coach     ?? false),
    trainingCoach:  isAdmin || (profile?.app_training_coach  ?? false),
    noteTaker:      isAdmin || (profile?.app_note_taker      ?? false),
    dataEnrichment: isAdmin || (profile?.app_data_enrichment ?? false),
    skipTracing:    isAdmin || (profile?.app_skip_tracing    ?? false),
    kpiDashboard:   isAdmin || (profile?.app_kpi_dashboard   ?? false),
  }

  // Fetch distinct lead source categories for sidebar dynamic nav
  let kpiSourcePages: { href: string; label: string }[] = []
  if (profile?.company_id) {
    const admin = createAdminClient()
    const { data: catRows } = await admin
      .from('lead_source_categories')
      .select('category_name')
      .eq('company_id', profile.company_id)
    if (catRows) {
      const cats = [...new Set(catRows.map(r => r.category_name))].sort()
      kpiSourcePages = cats.map(cat => ({
        href:  `/kpi-dashboard/source/${encodeURIComponent(cat)}`,
        label: cat,
      }))
    }
  }

  return (
    <div
      className={`kpi-root ${barlow.variable} ${barlowCondensed.variable}`}
      style={{
        display: 'flex', minHeight: '100vh', width: '100%', maxWidth: '100vw', overflowX: 'hidden',
        background: 'var(--th-bg)',
        fontFamily: 'var(--font-body), "Helvetica Neue", Helvetica, Arial, sans-serif',
      }}
    >
      <style>{`
        .kpi-h1, .kpi-h2 { font-family: var(--font-display), "Arial Narrow", Arial, sans-serif !important; }
        .kpi-root h1, .kpi-root h2 { font-family: var(--font-display), "Arial Narrow", Arial, sans-serif; }
        .kpi-root * { font-family: var(--font-body), "Helvetica Neue", Arial, sans-serif; }
      `}</style>
      <PlatformSidebar
        user={{ email: profile?.email ?? user.email ?? '', fullName: profile?.full_name ?? null }}
        access={access}
        accessRole={profile?.access_role}
        kpiSourcePages={kpiSourcePages}
      />
      <ContentShell>{children}</ContentShell>
    </div>
  )
}
