'use client'

import { useState, useMemo } from 'react'
import { C } from '@/components/platform/brand'
import DateRangePicker, { periodBounds, type DatePeriod } from '@/components/ui/date-range-picker'

type KpiEvent = {
  id: string
  contact_id: string
  kpi_name: string
  kpi_type: string | null
  occurred_at: string
  contact_name: string | null
  lead_source: string | null
  campaign: string | null
  acq_manager: string | null
  rep_name: string | null
}

interface Props {
  kpiEvents:   KpiEvent[]
  leadSources: string[]
}

const KPI_LABELS: Record<string, string> = {
  lead:                       'Lead',
  lead_assigned:              'Lead Assigned',
  live_transfer_successful:   'Live Transfer ✓',
  live_transfer_unsuccessful: 'Live Transfer ✗',
  appointment_set:            'Appointment Set',
  no_show:                    'No Show',
  appointment_cancelled:      'Appointment Cancelled',
  appointment_held:           'Appointment Held',
  offer_made:                 'Offer Made',
  rejected_offer:             'Offer Rejected',
  contract_sent:              'Contract Sent',
  contract_rejected:          'Contract Rejected',
  contract_signed:            'Contract Signed',
  closed_deal:                'Closed Deal',
  cancelled_deal:             'Cancelled Deal',
}
const KPI_ORDER = Object.keys(KPI_LABELS)

type FilterTab = 'Lead Source' | 'Campaign'

export default function PpcClient({ kpiEvents, leadSources }: Props) {
  const [period,     setPeriod]     = useState<DatePeriod>('30d')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo,   setCustomTo]   = useState('')
  const [filterTab,  setFilterTab]  = useState<FilterTab>('Lead Source')
  const [netKpi,     setNetKpi]     = useState(false)

  const netKpiContactIds = useMemo(() => {
    if (!netKpi) return null
    const { from, to } = periodBounds(period, customFrom, customTo)
    const s = new Set<string>()
    for (const e of kpiEvents) {
      if (e.kpi_name !== 'lead') continue
      const d = new Date(e.occurred_at)
      if (from && d < from) continue
      if (to   && d > to)   continue
      s.add(e.contact_id)
    }
    return s
  }, [netKpi, period, customFrom, customTo, kpiEvents])

  const filtered = useMemo(() => {
    const { from, to } = periodBounds(period, customFrom, customTo)
    return kpiEvents.filter(e => {
      const d = new Date(e.occurred_at)
      if (from && d < from) return false
      if (to   && d > to)   return false
      if (netKpiContactIds && !netKpiContactIds.has(e.contact_id)) return false
      return true
    })
  }, [kpiEvents, period, customFrom, customTo, netKpiContactIds])

  const stats = useMemo(() => {
    const leads   = new Set(filtered.filter(e => e.kpi_name === 'lead').map(e => e.contact_id)).size
    const apptSet = new Set(filtered.filter(e => e.kpi_name === 'appointment_set').map(e => e.contact_id)).size
    const closed  = new Set(filtered.filter(e => e.kpi_name === 'closed_deal').map(e => e.contact_id)).size
    const signed  = new Set(filtered.filter(e => e.kpi_name === 'contract_signed').map(e => e.contact_id)).size
    return { leads, apptSet, closed, signed }
  }, [filtered])

  const trendData = useMemo(() => {
    const { from, to } = periodBounds(period, customFrom, customTo)
    const start  = from ?? new Date(Date.now() - 29 * 86_400_000)
    const end    = to   ?? new Date()
    const dates: string[] = []
    const cur    = new Date(start); cur.setHours(0, 0, 0, 0)
    const endDay = new Date(end);   endDay.setHours(23, 59, 59, 999)
    while (cur <= endDay) { dates.push(cur.toISOString().slice(0, 10)); cur.setDate(cur.getDate() + 1) }
    const leadsMap = new Map<string, number>()
    const apptMap  = new Map<string, number>()
    for (const e of filtered) {
      const d = e.occurred_at.slice(0, 10)
      if (e.kpi_name === 'lead')            leadsMap.set(d, (leadsMap.get(d) ?? 0) + 1)
      if (e.kpi_name === 'appointment_set') apptMap.set(d,  (apptMap.get(d)  ?? 0) + 1)
    }
    return dates.map(date => ({ date, leads: leadsMap.get(date) ?? 0, appts: apptMap.get(date) ?? 0 }))
  }, [filtered, period, customFrom, customTo])

  const filterRows = useMemo(() => {
    const leadEvents = filtered.filter(e => e.kpi_name === 'lead')
    const map = new Map<string, number>()
    for (const e of leadEvents) {
      const key = filterTab === 'Lead Source'
        ? (e.lead_source ?? 'Unknown')
        : (e.campaign    ?? 'Unknown')
      map.set(key, (map.get(key) ?? 0) + 1)
    }
    return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
  }, [filtered, filterTab])

  const kpiRows = useMemo(() => {
    const counts = new Map<string, number>()
    for (const e of filtered) counts.set(e.kpi_name, (counts.get(e.kpi_name) ?? 0) + 1)
    const leadCount = counts.get('lead') ?? 0
    return KPI_ORDER
      .map(k => ({ key: k, label: KPI_LABELS[k] ?? k, count: counts.get(k) ?? 0, leadCount }))
      .filter(r => r.count > 0)
  }, [filtered])

  const leadsPerAgent = useMemo(() => {
    const map = new Map<string, number>()
    for (const e of filtered) {
      if (e.kpi_name !== 'lead') continue
      const name = e.acq_manager ?? e.rep_name ?? 'Unknown'
      map.set(name, (map.get(name) ?? 0) + 1)
    }
    return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
  }, [filtered])

  const sourceBreakdown = useMemo(() => {
    const map = new Map<string, number>()
    for (const e of filtered.filter(ev => ev.kpi_name === 'lead')) {
      const src = e.lead_source ?? 'Unknown'
      map.set(src, (map.get(src) ?? 0) + 1)
    }
    return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
  }, [filtered])

  const bd = C.border

  return (
    <div style={{ padding: '32px 36px', minHeight: '100vh', overflowX: 'hidden' }}>

      {/* ── Header ──────────────────────────────────────────────── */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 24, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: C.white, margin: 0 }}>PPC Source</h1>
          <p style={{ fontSize: 13, color: C.mutedText, margin: '4px 0 0' }}>ACQ pipeline performance for leads sourced via paid search</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 3, background: 'rgba(255,255,255,0.05)', borderRadius: 8, padding: 3 }}>
            {(['KPI', 'Net KPI'] as const).map(mode => {
              const active = (mode === 'Net KPI') === netKpi
              return (
                <button key={mode} onClick={() => setNetKpi(mode === 'Net KPI')} style={{
                  padding: '5px 12px', fontSize: 12, fontWeight: 700, borderRadius: 6,
                  border: 'none', cursor: 'pointer',
                  background: active ? C.blue : 'transparent',
                  color: active ? C.white : C.dimText,
                  transition: 'all 0.15s',
                }}>{mode}</button>
              )
            })}
          </div>
          <DateRangePicker period={period} customFrom={customFrom} customTo={customTo}
            onPeriod={setPeriod} onCustomFrom={setCustomFrom} onCustomTo={setCustomTo} />
        </div>
      </div>

      {/* ── Stat cards ───────────────────────────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14, marginBottom: 24 }}>
        {[
          { label: 'Total Leads',       value: stats.leads.toLocaleString(),   accent: C.blue  },
          { label: 'Appts Set',         value: stats.apptSet.toLocaleString(), accent: C.blue  },
          { label: 'Contracts Signed',  value: stats.signed.toLocaleString(),  accent: C.yellow },
          { label: 'Closed Deals',      value: stats.closed.toLocaleString(),  accent: C.green },
        ].map(card => (
          <div key={card.label} style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 12, padding: '14px 18px' }}>
            <div style={{ fontSize: 10, color: C.mutedText, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 6 }}>{card.label}</div>
            <div style={{ fontSize: 28, fontWeight: 700, color: card.accent, lineHeight: 1 }}>{card.value}</div>
          </div>
        ))}
      </div>

      {/* ── Trend chart ──────────────────────────────────────────── */}
      {trendData.length > 1 && (() => {
        const W = 800, H = 180
        const PAD = { top: 20, right: 44, bottom: 32, left: 44 }
        const innerW = W - PAD.left - PAD.right
        const innerH = H - PAD.top - PAD.bottom
        const base   = PAD.top + innerH
        const maxLeads = Math.max(...trendData.map(d => d.leads), 1)
        const maxAppts = Math.max(...trendData.map(d => d.appts), 1)
        const xStep    = innerW / Math.max(trendData.length - 1, 1)
        const labelEvery = trendData.length <= 7 ? 1 : trendData.length <= 14 ? 2 : trendData.length <= 31 ? 5 : 7
        const yLeft  = [0, 0.5, 1].map(p => ({ val: Math.round(maxLeads * p), y: base - p * innerH }))
        const yRight = [0, 0.5, 1].map(p => ({ val: Math.round(maxAppts * p), y: base - p * innerH }))
        const coords = (key: 'leads' | 'appts') => {
          const max = key === 'leads' ? maxLeads : maxAppts
          return trendData.map((d, i) => ({ x: PAD.left + i * xStep, y: base - (d[key] / max) * innerH }))
        }
        const linePts = (key: 'leads' | 'appts') => coords(key).map(p => `${p.x},${p.y}`).join(' ')
        const areaPts = (key: 'leads' | 'appts') => {
          const c = coords(key)
          return `${c[0].x},${base} ` + c.map(p => `${p.x},${p.y}`).join(' ') + ` ${c[c.length - 1].x},${base}`
        }
        return (
          <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, padding: '20px 24px', marginBottom: 24 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <span style={{ fontSize: 14, fontWeight: 700, color: C.white }}>Daily Activity Trend</span>
                <span style={{ fontSize: 12, color: C.dimText, marginLeft: 10 }}>leads received vs appointments set per day</span>
              </div>
              <div style={{ display: 'flex', gap: 20 }}>
                {[
                  { color: C.blue,  label: 'Leads',         total: trendData.reduce((s, d) => s + d.leads, 0) },
                  { color: C.green, label: 'Appointments',  total: trendData.reduce((s, d) => s + d.appts, 0) },
                ].map(l => (
                  <div key={l.label} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div style={{ width: 28, height: 3, background: l.color, borderRadius: 2 }} />
                    <div>
                      <div style={{ fontSize: 11, color: C.mutedText }}>{l.label}</div>
                      <div style={{ fontSize: 14, fontWeight: 700, color: l.color }}>{l.total.toLocaleString()}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', display: 'block' }}>
              <defs>
                <linearGradient id="ppcLeadsGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%"   stopColor={C.blue}  stopOpacity="0.25" />
                  <stop offset="100%" stopColor={C.blue}  stopOpacity="0.02" />
                </linearGradient>
                <linearGradient id="ppcApptsGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%"   stopColor={C.green} stopOpacity="0.20" />
                  <stop offset="100%" stopColor={C.green} stopOpacity="0.02" />
                </linearGradient>
              </defs>
              {yLeft.map(t => (
                <g key={`pl${t.val}`}>
                  <line x1={PAD.left} y1={t.y} x2={PAD.left + innerW} y2={t.y} stroke="rgba(255,255,255,0.06)" strokeWidth={1} strokeDasharray={t.val === 0 ? undefined : '4 3'} />
                  <text x={PAD.left - 8} y={t.y + 4} textAnchor="end" fontSize={10} fill={C.blue}>{t.val}</text>
                </g>
              ))}
              {yRight.map(t => (
                <text key={`pr${t.val}`} x={PAD.left + innerW + 8} y={t.y + 4} textAnchor="start" fontSize={10} fill={C.green}>{t.val}</text>
              ))}
              <line x1={PAD.left + innerW} y1={PAD.top} x2={PAD.left + innerW} y2={base} stroke="rgba(255,255,255,0.06)" strokeWidth={1} />
              {trendData.map((d, i) => i % labelEvery === 0 && (
                <text key={d.date} x={PAD.left + i * xStep} y={H - 6} textAnchor="middle" fontSize={10} fill={C.dimText}>{d.date.slice(5)}</text>
              ))}
              <polygon points={areaPts('leads')} fill="url(#ppcLeadsGrad)" />
              <polygon points={areaPts('appts')} fill="url(#ppcApptsGrad)" />
              <polyline points={linePts('leads')} fill="none" stroke={C.blue}  strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
              <polyline points={linePts('appts')} fill="none" stroke={C.green} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
              {coords('leads').map((p, i) => trendData[i].leads > 0 && <circle key={`l${i}`} cx={p.x} cy={p.y} r={3.5} fill={C.blue}  stroke={C.card} strokeWidth={1.5} />)}
              {coords('appts').map((p, i) => trendData[i].appts > 0 && <circle key={`a${i}`} cx={p.x} cy={p.y} r={3.5} fill={C.green} stroke={C.card} strokeWidth={1.5} />)}
            </svg>
          </div>
        )
      })()}

      {/* ── Filter table + KPI table ─────────────────────────────── */}
      <div style={{ display: 'flex', gap: 16, marginBottom: 24, alignItems: 'stretch' }}>
        <div style={{ flex: 1, background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', borderBottom: `1px solid ${bd}` }}>
            {(['Lead Source', 'Campaign'] as FilterTab[]).map(tab => {
              const active = filterTab === tab
              return (
                <button key={tab} onClick={() => setFilterTab(tab)} style={{
                  flex: 1, padding: '12px 0', fontSize: 12, fontWeight: 700, border: 'none', cursor: 'pointer', transition: 'all 0.15s',
                  background: active ? 'rgba(48,125,192,0.1)' : 'transparent',
                  color: active ? C.white : C.mutedText,
                  borderBottom: active ? `2px solid ${C.blue}` : '2px solid transparent',
                }}>{tab}</button>
              )
            })}
          </div>
          <div style={{ flex: 1, overflowY: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${bd}` }}>
                  <th style={{ padding: '10px 20px', textAlign: 'left',  fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em' }}>{filterTab === 'Lead Source' ? 'Lead Source' : 'Campaign'}</th>
                  <th style={{ padding: '10px 20px', textAlign: 'right', fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em' }}>Leads</th>
                </tr>
              </thead>
              <tbody>
                {filterRows.map((row, i, arr) => (
                  <tr key={row.name} style={{ borderBottom: i < arr.length - 1 ? `1px solid ${bd}` : undefined }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.025)')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    <td style={{ padding: '11px 20px', fontSize: 14, color: C.text }}>{row.name}</td>
                    <td style={{ padding: '11px 20px', textAlign: 'right', fontSize: 14, fontWeight: 700, color: C.blue }}>{row.count.toLocaleString()}</td>
                  </tr>
                ))}
                {filterRows.length === 0 && (
                  <tr><td colSpan={2} style={{ padding: 24, textAlign: 'center', fontSize: 13, color: C.dimText }}>No data</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div style={{ flex: 2, background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden', minWidth: 0 }}>
          <div style={{ padding: '14px 20px', borderBottom: `1px solid ${bd}` }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: C.white }}>PPC KPI Breakdown</span>
          </div>
          <div style={{ maxHeight: 320, overflowY: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${bd}` }}>
                  <th style={{ padding: '10px 20px', textAlign: 'left',  fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em' }}>KPI</th>
                  <th style={{ padding: '10px 20px', textAlign: 'right', fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em' }}>Count</th>
                  <th style={{ padding: '10px 20px', textAlign: 'right', fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em' }}>% of Leads</th>
                </tr>
              </thead>
              <tbody>
                {kpiRows.length === 0 && (
                  <tr><td colSpan={3} style={{ padding: 24, textAlign: 'center', fontSize: 13, color: C.dimText }}>No data</td></tr>
                )}
                {kpiRows.map((row, i) => {
                  const leadCount = kpiRows.find(r => r.key === 'lead')?.count ?? 0
                  const pct = leadCount > 0 && row.key !== 'lead' ? ((row.count / leadCount) * 100).toFixed(1) + '%' : row.key === 'lead' ? '100%' : '—'
                  return (
                    <tr key={row.key} style={{ borderBottom: i < kpiRows.length - 1 ? `1px solid ${bd}` : undefined }}
                      onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.025)')}
                      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                    >
                      <td style={{ padding: '10px 20px', fontSize: 13, color: row.key === 'lead' ? C.blue : C.text, fontWeight: row.key === 'lead' ? 700 : 400 }}>{row.label}</td>
                      <td style={{ padding: '10px 20px', textAlign: 'right', fontSize: 13, color: C.bodyText }}>{row.count.toLocaleString()}</td>
                      <td style={{ padding: '10px 20px', textAlign: 'right', fontSize: 13, color: C.dimText }}>{pct}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* ── Leads by Source bar chart ─────────────────────────────── */}
      {sourceBreakdown.length > 0 && (
        <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, padding: '20px 24px', marginBottom: 24 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: C.white, marginBottom: 20 }}>Leads by Lead Source</div>
          {(() => {
            const maxCount = Math.max(...sourceBreakdown.map(r => r.count), 1)
            return (
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 16, height: 160 }}>
                {sourceBreakdown.map(r => {
                  const barH = Math.max((r.count / maxCount) * 130, 4)
                  return (
                    <div key={r.name} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: C.blue }}>{r.count}</span>
                      <div style={{ width: '100%', height: barH, background: `linear-gradient(to top, ${C.blue}, rgba(48,125,192,0.4))`, borderRadius: '4px 4px 0 0' }} />
                      <span style={{ fontSize: 11, color: C.mutedText, textAlign: 'center', lineHeight: 1.3 }}>{r.name}</span>
                    </div>
                  )
                })}
              </div>
            )
          })()}
        </div>
      )}

      {/* ── Leads by Agent ──────────────────────────────────────── */}
      <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden', marginBottom: 24 }}>
        <div style={{ padding: '14px 20px', borderBottom: `1px solid ${bd}` }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: C.white }}>Leads by Agent</span>
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: `1px solid ${bd}` }}>
              <th style={{ padding: '10px 20px', textAlign: 'left',  fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em' }}>Agent</th>
              <th style={{ padding: '10px 20px', textAlign: 'right', fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em' }}>Leads Assigned</th>
            </tr>
          </thead>
          <tbody>
            {leadsPerAgent.length === 0 && (
              <tr><td colSpan={2} style={{ padding: 24, textAlign: 'center', fontSize: 13, color: C.dimText }}>No data</td></tr>
            )}
            {leadsPerAgent.map((row, i, arr) => (
              <tr key={row.name} style={{ borderBottom: i < arr.length - 1 ? `1px solid ${bd}` : undefined }}
                onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.025)')}
                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
              >
                <td style={{ padding: '11px 20px', fontSize: 14, color: C.text, fontWeight: 600 }}>{row.name}</td>
                <td style={{ padding: '11px 20px', textAlign: 'right', fontSize: 14, fontWeight: 700, color: C.blue }}>{row.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

    </div>
  )
}
