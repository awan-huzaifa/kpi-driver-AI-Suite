'use client'

import { useState, useMemo } from 'react'
import { C } from '@/components/platform/brand'
import DateRangePicker, { periodBounds, type DatePeriod } from '@/components/ui/date-range-picker'

interface KpiEventRow {
  id: string
  contact_id: string
  kpi_name: string
  kpi_type: string
  occurred_at: string
  contact_name: string | null
  user_id: string | null
  contact_type: string | null
  lead_source: string | null
  rep_name: string | null
}

interface Props {
  categoryName: string
  kpiEvents:    KpiEventRow[]
  leadSources:  string[]
}

export default function SourceClient({ categoryName, kpiEvents, leadSources }: Props) {
  const [period,       setPeriod]       = useState<DatePeriod>('30d')
  const [customFrom,   setCustomFrom]   = useState('')
  const [customTo,     setCustomTo]     = useState('')
  const [agentTypeTab, setAgentTypeTab] = useState<'Agent' | 'Type' | 'Campaign'>('Agent')
  const [netKpi,       setNetKpi]       = useState(false)

  // ── Net KPI contact set ───────────────────────────────────────────────────

  const netKpiContactIds = useMemo(() => {
    if (!netKpi) return null
    const { from, to } = periodBounds(period, customFrom, customTo)
    const s = new Set<string>()
    for (const e of kpiEvents) {
      if (e.kpi_name !== 'Lead') continue
      const d = new Date(e.occurred_at)
      if (from && d < from) continue
      if (to   && d > to)   continue
      s.add(e.contact_id)
    }
    return s
  }, [netKpi, period, customFrom, customTo, kpiEvents])

  // ── Filtered events ───────────────────────────────────────────────────────

  const filtered = useMemo(() => {
    const { from, to } = periodBounds(period, customFrom, customTo)
    return kpiEvents.filter(e => {
      const d = new Date(e.occurred_at)
      if (from && d < from) return false
      if (to   && d > to)   return false
      if (netKpiContactIds && !netKpiContactIds.has(e.contact_id)) return false
      return true
    })
  }, [period, customFrom, customTo, netKpiContactIds, kpiEvents])

  // ── Stat cards ────────────────────────────────────────────────────────────

  const stats = useMemo(() => {
    const leads   = filtered.filter(e => e.kpi_name === 'Lead').length
    const apptSet = new Set(filtered.filter(e => e.kpi_name === 'Appointment Set').map(e => e.contact_id)).size
    const closed  = new Set(filtered.filter(e => e.kpi_name === 'Closed Deal').map(e => e.contact_id)).size
    return { leads, apptSet, closed }
  }, [filtered])

  // ── Trend chart ───────────────────────────────────────────────────────────

  const trendData = useMemo(() => {
    const { from, to } = periodBounds(period, customFrom, customTo)
    const start = from ?? new Date(Date.now() - 29 * 86_400_000)
    const end   = to   ?? new Date()
    const dates: string[] = []
    const cur = new Date(start); cur.setHours(0, 0, 0, 0)
    const endDay = new Date(end); endDay.setHours(23, 59, 59, 999)
    while (cur <= endDay) { dates.push(cur.toISOString().slice(0, 10)); cur.setDate(cur.getDate() + 1) }
    const leadsMap = new Map<string, number>()
    for (const e of filtered) {
      if (e.kpi_name !== 'Lead') continue
      const d = e.occurred_at.slice(0, 10)
      leadsMap.set(d, (leadsMap.get(d) ?? 0) + 1)
    }
    return dates.map(date => ({ date, leads: leadsMap.get(date) ?? 0 }))
  }, [period, customFrom, customTo, filtered])

  // ── CRM KPI funnel (dynamic) ──────────────────────────────────────────────

  const kpiRows = useMemo(() => {
    const counts = new Map<string, number>()
    for (const e of filtered) counts.set(e.kpi_name, (counts.get(e.kpi_name) ?? 0) + 1)
    const leadCount = counts.get('Lead') ?? 0
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([key, count]) => ({
        key, count,
        ratio: (key !== 'Lead' && count > 0) ? (leadCount / count).toFixed(2) : '—',
      }))
  }, [filtered])

  // ── Breakdown rows ────────────────────────────────────────────────────────

  const agentRows = useMemo(() => {
    const map = new Map<string, number>()
    for (const e of filtered.filter(ev => ev.kpi_name === 'Lead'))
      map.set(e.rep_name ?? 'Unattributed', (map.get(e.rep_name ?? 'Unattributed') ?? 0) + 1)
    return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
  }, [filtered])

  const typeRows = useMemo(() => {
    const map = new Map<string, number>()
    for (const e of filtered.filter(ev => ev.kpi_name === 'Lead')) {
      const t = e.contact_type ?? 'Unknown'
      map.set(t, (map.get(t) ?? 0) + 1)
    }
    return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
  }, [filtered])

  const campaignRows = useMemo(() => {
    const map = new Map<string, number>()
    for (const e of filtered.filter(ev => ev.kpi_name === 'Lead')) {
      const c = e.lead_source ?? 'Unknown'
      map.set(c, (map.get(c) ?? 0) + 1)
    }
    return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
  }, [filtered])

  const bd = C.border

  return (
    <div style={{ padding: '32px 36px', minHeight: '100vh' }}>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 24, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: C.white, margin: 0 }}>{categoryName} KPIs</h1>
          <p style={{ fontSize: 13, color: C.mutedText, margin: '4px 0 0' }}>
            {leadSources.length === 1
              ? `Lead source: ${leadSources[0]}`
              : `${leadSources.length} lead source variants · ${leadSources.join(', ')}`}
          </p>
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
          <DateRangePicker
            period={period} customFrom={customFrom} customTo={customTo}
            onPeriod={setPeriod} onCustomFrom={setCustomFrom} onCustomTo={setCustomTo}
          />
        </div>
      </div>

      {/* Stat cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14, marginBottom: 24 }}>
        {[
          { label: 'Total Leads',  value: stats.leads.toLocaleString(),   accent: C.blue  },
          { label: 'Appts Set',    value: stats.apptSet.toLocaleString(), accent: C.blue  },
          { label: 'Closed Deals', value: stats.closed.toLocaleString(),  accent: C.green },
        ].map(card => (
          <div key={card.label} style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 12, padding: '14px 18px' }}>
            <div style={{ fontSize: 10, color: C.mutedText, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 6 }}>{card.label}</div>
            <div style={{ fontSize: 32, fontWeight: 700, color: card.accent, lineHeight: 1 }}>{card.value}</div>
          </div>
        ))}
      </div>

      {/* Trend chart */}
      {trendData.length > 1 && (() => {
        const W = 800, H = 160
        const PAD = { top: 16, right: 20, bottom: 28, left: 40 }
        const innerW = W - PAD.left - PAD.right
        const innerH = H - PAD.top  - PAD.bottom
        const base   = PAD.top + innerH
        const maxL   = Math.max(...trendData.map(d => d.leads), 1)
        const xStep  = innerW / Math.max(trendData.length - 1, 1)
        const labelEvery = trendData.length <= 7 ? 1 : trendData.length <= 14 ? 2 : trendData.length <= 31 ? 5 : 7
        const yTicks = [0, 0.5, 1].map(p => ({ val: Math.round(maxL * p), y: base - p * innerH }))
        const pts = trendData.map((d, i) => ({ x: PAD.left + i * xStep, y: base - (d.leads / maxL) * innerH }))
        const linePts = pts.map(p => `${p.x},${p.y}`).join(' ')
        const areaPts = `${pts[0].x},${base} ` + pts.map(p => `${p.x},${p.y}`).join(' ') + ` ${pts[pts.length - 1].x},${base}`
        return (
          <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, padding: '20px 24px', marginBottom: 24 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.white, marginBottom: 10 }}>
              Daily Leads — <span style={{ color: C.dimText, fontWeight: 400 }}>{trendData.reduce((s, d) => s + d.leads, 0).toLocaleString()} total</span>
            </div>
            <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', display: 'block' }}>
              <defs>
                <linearGradient id="srcGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%"   stopColor={C.blue} stopOpacity="0.25" />
                  <stop offset="100%" stopColor={C.blue} stopOpacity="0.02" />
                </linearGradient>
              </defs>
              {yTicks.map(t => (
                <g key={t.val}>
                  <line x1={PAD.left} y1={t.y} x2={PAD.left + innerW} y2={t.y} stroke="rgba(255,255,255,0.06)" strokeWidth={1} strokeDasharray={t.val === 0 ? undefined : '4 3'} />
                  <text x={PAD.left - 8} y={t.y + 4} textAnchor="end" fontSize={10} fill={C.dimText}>{t.val}</text>
                </g>
              ))}
              {trendData.map((d, i) => i % labelEvery === 0 && (
                <text key={d.date} x={PAD.left + i * xStep} y={H - 4} textAnchor="middle" fontSize={10} fill={C.dimText}>{d.date.slice(5)}</text>
              ))}
              <polygon points={areaPts} fill="url(#srcGrad)" />
              <polyline points={linePts} fill="none" stroke={C.blue} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
              {pts.map((p, i) => trendData[i].leads > 0 && <circle key={i} cx={p.x} cy={p.y} r={3.5} fill={C.blue} stroke={C.card} strokeWidth={1.5} />)}
            </svg>
          </div>
        )
      })()}

      {/* CRM KPI funnel */}
      <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden', marginBottom: 24 }}>
        <div style={{ padding: '14px 20px', borderBottom: `1px solid ${bd}` }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: C.white }}>CRM KPI Funnel</span>
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: `1px solid ${bd}` }}>
              <th style={{ padding: '10px 20px', textAlign: 'left',  fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em' }}>KPI</th>
              <th style={{ padding: '10px 20px', textAlign: 'right', fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em' }}>Count</th>
              <th style={{ padding: '10px 20px', textAlign: 'right', fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em' }}>Leads / KPI</th>
            </tr>
          </thead>
          <tbody>
            {kpiRows.length === 0 && (
              <tr><td colSpan={3} style={{ padding: 24, textAlign: 'center', fontSize: 13, color: C.dimText }}>No KPI events for this period</td></tr>
            )}
            {kpiRows.map((row, i, arr) => (
              <tr key={row.key}
                style={{ borderBottom: i < arr.length - 1 ? `1px solid ${bd}` : undefined }}
                onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.025)')}
                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
              >
                <td style={{ padding: '10px 20px', fontSize: 13, color: row.key === 'Lead' ? C.blue : C.text, fontWeight: row.key === 'Lead' ? 700 : 400 }}>{row.key}</td>
                <td style={{ padding: '10px 20px', textAlign: 'right', fontSize: 13, fontWeight: 700, color: C.blue }}>{row.count.toLocaleString()}</td>
                <td style={{ padding: '10px 20px', textAlign: 'right', fontSize: 13, color: row.ratio !== '—' ? C.green : C.dimText }}>{row.ratio}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Agent / Type / Campaign breakdown */}
      <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden' }}>
        <div style={{ display: 'flex', borderBottom: `1px solid ${bd}` }}>
          {(['Agent', 'Type', 'Campaign'] as const).map(tab => {
            const active = agentTypeTab === tab
            return (
              <button key={tab} onClick={() => setAgentTypeTab(tab)} style={{
                padding: '12px 24px', fontSize: 13, fontWeight: 700,
                border: 'none', cursor: 'pointer', transition: 'all 0.15s',
                background: active ? 'rgba(48,125,192,0.1)' : 'transparent',
                color:      active ? C.white : C.mutedText,
                borderBottom: active ? `2px solid ${C.blue}` : '2px solid transparent',
              }}>{tab}</button>
            )
          })}
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: `1px solid ${bd}` }}>
              <th style={{ padding: '10px 20px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em' }}>
                {agentTypeTab}
              </th>
              <th style={{ padding: '10px 20px', textAlign: 'right', fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em' }}>Leads</th>
            </tr>
          </thead>
          <tbody>
            {(agentTypeTab === 'Agent' ? agentRows : agentTypeTab === 'Type' ? typeRows : campaignRows).map((row, i, arr) => (
              <tr key={row.name}
                style={{ borderBottom: i < arr.length - 1 ? `1px solid ${bd}` : undefined }}
                onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.025)')}
                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
              >
                <td style={{ padding: '11px 20px', fontSize: 14, color: C.text }}>{row.name}</td>
                <td style={{ padding: '11px 20px', textAlign: 'right', fontSize: 14, fontWeight: 700, color: C.blue }}>{row.count.toLocaleString()}</td>
              </tr>
            ))}
            {(agentTypeTab === 'Agent' ? agentRows : agentTypeTab === 'Type' ? typeRows : campaignRows).length === 0 && (
              <tr><td colSpan={2} style={{ padding: 24, textAlign: 'center', fontSize: 13, color: C.dimText }}>No data</td></tr>
            )}
          </tbody>
        </table>
      </div>

    </div>
  )
}
