'use client'

import { useState, useMemo } from 'react'
import { ChevronUp, ChevronDown } from 'lucide-react'
import { C } from '@/components/platform/brand'
import DateRangePicker, { periodBounds, type DatePeriod } from '@/components/ui/date-range-picker'

// ── Types ─────────────────────────────────────────────────────────────────────

interface SmsLogRow {
  id: string
  contact_id: string
  direction: string
  status: string | null
  occurred_at: string
  user_id: string | null
  rep_name: string | null
  from_number: string | null
  to_number: string | null
  body: string | null
}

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

interface SmsClientProps {
  smsLogs:   SmsLogRow[]
  kpiEvents: KpiEventRow[]
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtSpeed(minutes: number): string {
  if (minutes < 1) return '<1m'
  if (minutes < 60) return `${Math.round(minutes)}m`
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return m > 0 ? `${h}h ${m}m` : `${h}h`
}


type RepSortKey = 'rep_name' | 'sent' | 'received' | 'response_rate' | 'leads_submitted' | 'avg_speed_min'

// ── Component ─────────────────────────────────────────────────────────────────

export default function SmsClient({ smsLogs, kpiEvents }: SmsClientProps) {
  const [period,       setPeriod]       = useState<DatePeriod>('30d')
  const [customFrom,   setCustomFrom]   = useState('')
  const [customTo,     setCustomTo]     = useState('')
  const [agentTypeTab, setAgentTypeTab] = useState<'Agent' | 'Type'>('Agent')
  const [repSort,      setRepSort]      = useState<RepSortKey>('leads_submitted')
  const [repDir,       setRepDir]       = useState<'asc' | 'desc'>('desc')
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

  // ── Filtered KPI events (SMS source, ACQ) ─────────────────────────────────

  const smsKpiEvents = useMemo(() => {
    const { from, to } = periodBounds(period, customFrom, customTo)
    return kpiEvents.filter(e => {
      if (e.kpi_type !== 'ACQ') return false
      if (!e.lead_source?.toLowerCase().includes('sms')) return false
      const d = new Date(e.occurred_at)
      if (from && d < from) return false
      if (to   && d > to)   return false
      if (netKpiContactIds && !netKpiContactIds.has(e.contact_id)) return false
      return true
    })
  }, [period, customFrom, customTo, netKpiContactIds, kpiEvents])

  // ── Filtered SMS logs ─────────────────────────────────────────────────────

  const filteredSmsLogs = useMemo(() => {
    const { from, to } = periodBounds(period, customFrom, customTo)
    return smsLogs.filter(s => {
      const d = new Date(s.occurred_at)
      if (from && d < from) return false
      if (to   && d > to)   return false
      return true
    })
  }, [period, customFrom, customTo, smsLogs])

  // ── Speed to first response (first inbound sms per contact after lead) ────

  const speedStats = useMemo(() => {
    const leadTimes = new Map<string, number>()
    for (const e of smsKpiEvents) {
      if (e.kpi_name !== 'Lead') continue
      const t = new Date(e.occurred_at).getTime()
      if (!leadTimes.has(e.contact_id) || t < leadTimes.get(e.contact_id)!) leadTimes.set(e.contact_id, t)
    }
    // First outbound SMS per contact (rep reaching out first)
    const firstOutbound = new Map<string, number>()
    for (const s of filteredSmsLogs) {
      if (s.direction !== 'outbound') continue
      const t = new Date(s.occurred_at).getTime()
      if (!firstOutbound.has(s.contact_id) || t < firstOutbound.get(s.contact_id)!) firstOutbound.set(s.contact_id, t)
    }
    const diffs: number[] = []
    for (const [cid, leadAt] of leadTimes) {
      const smsAt = firstOutbound.get(cid)
      if (smsAt == null) continue
      const diff = (smsAt - leadAt) / 60000
      if (diff >= 0) diffs.push(diff)
    }
    if (!diffs.length) return null
    const avg = diffs.reduce((a, b) => a + b, 0) / diffs.length
    return { avg, count: diffs.length }
  }, [smsKpiEvents, filteredSmsLogs])

  // ── Stat cards ────────────────────────────────────────────────────────────

  const stats = useMemo(() => {
    const leads    = smsKpiEvents.filter(e => e.kpi_name === 'Lead').length
    const apptSet  = new Set(smsKpiEvents.filter(e => e.kpi_name === 'Appointment Set').map(e => e.contact_id)).size
    const closed   = new Set(smsKpiEvents.filter(e => e.kpi_name === 'Closed Deal').map(e => e.contact_id)).size
    const sent     = filteredSmsLogs.filter(s => s.direction === 'outbound').length
    const received = filteredSmsLogs.filter(s => s.direction === 'inbound').length
    return { leads, apptSet, closed, sent, received }
  }, [smsKpiEvents, filteredSmsLogs])

  // ── Trend chart ───────────────────────────────────────────────────────────

  const trendData = useMemo(() => {
    const { from, to } = periodBounds(period, customFrom, customTo)
    const start = from ?? new Date(Date.now() - 29 * 86_400_000)
    const end   = to   ?? new Date()
    const dates: string[] = []
    const cur = new Date(start); cur.setHours(0, 0, 0, 0)
    const endDay = new Date(end); endDay.setHours(23, 59, 59, 999)
    while (cur <= endDay) { dates.push(cur.toISOString().slice(0, 10)); cur.setDate(cur.getDate() + 1) }
    const sentMap = new Map<string, number>()
    const rcvdMap = new Map<string, number>()
    for (const s of filteredSmsLogs) {
      const d = s.occurred_at.slice(0, 10)
      if (s.direction === 'outbound') sentMap.set(d, (sentMap.get(d) ?? 0) + 1)
      else rcvdMap.set(d, (rcvdMap.get(d) ?? 0) + 1)
    }
    const leadsMap = new Map<string, number>()
    for (const e of smsKpiEvents) {
      if (e.kpi_name !== 'Lead') continue
      const d = e.occurred_at.slice(0, 10)
      leadsMap.set(d, (leadsMap.get(d) ?? 0) + 1)
    }
    return dates.map(date => ({ date, sent: sentMap.get(date) ?? 0, received: rcvdMap.get(date) ?? 0, leads: leadsMap.get(date) ?? 0 }))
  }, [period, customFrom, customTo, filteredSmsLogs, smsKpiEvents])

  // ── Agent / Type breakdown ────────────────────────────────────────────────

  const agentRows = useMemo(() => {
    const map = new Map<string, number>()
    for (const e of smsKpiEvents.filter(ev => ev.kpi_name === 'Lead'))
      map.set(e.rep_name ?? 'Unattributed', (map.get(e.rep_name ?? 'Unattributed') ?? 0) + 1)
    return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
  }, [smsKpiEvents])

  const typeRows = useMemo(() => {
    const map = new Map<string, number>()
    for (const e of smsKpiEvents.filter(ev => ev.kpi_name === 'Lead')) {
      const t = e.contact_type ?? 'Lead'
      map.set(t, (map.get(t) ?? 0) + 1)
    }
    return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
  }, [smsKpiEvents])

  // ── CRM KPI funnel ────────────────────────────────────────────────────────

  const kpiRows = useMemo(() => {
    const counts = new Map<string, number>()
    for (const e of smsKpiEvents) counts.set(e.kpi_name, (counts.get(e.kpi_name) ?? 0) + 1)
    const leadCount = counts.get('Lead') ?? 0
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([key, count]) => ({
        key,
        count,
        ratio: (key !== 'Lead' && count > 0) ? (leadCount / count).toFixed(2) : '—',
      }))
  }, [smsKpiEvents])

  // ── Per-rep SMS metrics ───────────────────────────────────────────────────

  const repRows = useMemo(() => {
    const leadTimes = new Map<string, number>()
    for (const e of smsKpiEvents) {
      if (e.kpi_name !== 'Lead') continue
      const t = new Date(e.occurred_at).getTime()
      if (!leadTimes.has(e.contact_id) || t < leadTimes.get(e.contact_id)!) leadTimes.set(e.contact_id, t)
    }
    type R = { sent: number; received: number; speed_diffs: number[]; contacts_replied: Set<string> }
    const map = new Map<string, R>()
    for (const s of filteredSmsLogs) {
      const name = s.rep_name ?? 'Unattributed'
      if (!map.has(name)) map.set(name, { sent: 0, received: 0, speed_diffs: [], contacts_replied: new Set() })
      const r = map.get(name)!
      if (s.direction === 'outbound') {
        r.sent++
        const leadAt = leadTimes.get(s.contact_id)
        if (leadAt != null) {
          const diff = (new Date(s.occurred_at).getTime() - leadAt) / 60000
          if (diff >= 0) r.speed_diffs.push(diff)
        }
      } else {
        r.received++
        r.contacts_replied.add(s.contact_id)
      }
    }
    const crmLeads = new Map<string, number>()
    for (const e of smsKpiEvents) if (e.kpi_name === 'Lead') {
      const name = e.rep_name ?? 'Unattributed'
      crmLeads.set(name, (crmLeads.get(name) ?? 0) + 1)
    }
    return [...map.entries()].map(([rep_name, d]) => ({
      rep_name,
      sent:            d.sent,
      received:        d.received,
      response_rate:   d.sent > 0 ? Math.round((d.contacts_replied.size / d.sent) * 100) : 0,
      leads_submitted: crmLeads.get(rep_name) ?? 0,
      avg_speed_min:   d.speed_diffs.length ? d.speed_diffs.reduce((a, b) => a + b, 0) / d.speed_diffs.length : null,
    }))
  }, [filteredSmsLogs, smsKpiEvents])

  const sortedRepRows = useMemo(() => {
    return [...repRows].sort((a, b) => {
      if (repSort === 'rep_name') {
        const diff = a.rep_name.localeCompare(b.rep_name)
        return repDir === 'asc' ? diff : -diff
      }
      const aVal = repSort === 'avg_speed_min' ? (a.avg_speed_min ?? (repDir === 'asc' ? Infinity : -Infinity)) : (a[repSort] as number)
      const bVal = repSort === 'avg_speed_min' ? (b.avg_speed_min ?? (repDir === 'asc' ? Infinity : -Infinity)) : (b[repSort] as number)
      return repDir === 'asc' ? aVal - bVal : bVal - aVal
    })
  }, [repRows, repSort, repDir])

  function handleRepSort(key: RepSortKey) {
    if (repSort === key) setRepDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setRepSort(key); setRepDir('desc') }
  }

  const bd = C.border

  return (
    <div style={{ padding: '32px 36px', minHeight: '100vh' }}>

      {/* ── Header ──────────────────────────────────────────────── */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 24, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: C.white, margin: 0 }}>SMS Source</h1>
          <p style={{ fontSize: 13, color: C.mutedText, margin: '4px 0 0' }}>ACQ pipeline performance for leads sourced via SMS outreach</p>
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

      {/* ── Stat cards ───────────────────────────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 14, marginBottom: 24 }}>
        {[
          { label: 'Total Leads',              value: stats.leads.toLocaleString(),    accent: C.blue   },
          { label: 'Appts Set',                value: stats.apptSet.toLocaleString(),  accent: C.blue   },
          { label: 'Closed Deals',             value: stats.closed.toLocaleString(),   accent: C.green  },
          { label: 'SMS Sent',                 value: stats.sent.toLocaleString(),     accent: C.yellow },
          { label: 'SMS Received',             value: stats.received.toLocaleString(), accent: C.yellow },
          { label: 'Avg Speed to First SMS',   value: speedStats ? fmtSpeed(speedStats.avg) : '—', accent: speedStats ? C.green : C.dimText },
        ].map(card => (
          <div key={card.label} style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 12, padding: '14px 18px' }}>
            <div style={{ fontSize: 10, color: C.mutedText, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 6 }}>{card.label}</div>
            <div style={{ fontSize: 24, fontWeight: 700, color: card.accent, lineHeight: 1 }}>{card.value}</div>
          </div>
        ))}
      </div>

      {/* ── Trend Line Chart ─────────────────────────────────────── */}
      {trendData.length > 1 && (() => {
        const W = 800, H = 180
        const PAD = { top: 20, right: 20, bottom: 32, left: 44 }
        const innerW = W - PAD.left - PAD.right
        const innerH = H - PAD.top  - PAD.bottom
        const base   = PAD.top + innerH
        const maxSent  = Math.max(...trendData.map(d => d.sent),  1)
        const maxLeads = Math.max(...trendData.map(d => d.leads), 1)
        const xStep    = innerW / Math.max(trendData.length - 1, 1)
        const labelEvery = trendData.length <= 7 ? 1 : trendData.length <= 14 ? 2 : trendData.length <= 31 ? 5 : 7
        const yLeft  = [0, 0.5, 1].map(p => ({ val: Math.round(maxSent  * p), y: base - p * innerH }))
        const yRight = [0, 0.5, 1].map(p => ({ val: Math.round(maxLeads * p), y: base - p * innerH }))
        const coords = (key: 'sent' | 'leads') => {
          const max = key === 'sent' ? maxSent : maxLeads
          return trendData.map((d, i) => ({ x: PAD.left + i * xStep, y: base - (d[key] / max) * innerH }))
        }
        const linePts = (key: 'sent' | 'leads') => coords(key).map(p => `${p.x},${p.y}`).join(' ')
        const areaPts = (key: 'sent' | 'leads') => {
          const c = coords(key)
          return `${c[0].x},${base} ` + c.map(p => `${p.x},${p.y}`).join(' ') + ` ${c[c.length - 1].x},${base}`
        }
        return (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: '20px 24px', marginBottom: 24 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <span style={{ fontSize: 14, fontWeight: 700, color: C.white }}>Daily Activity Trend</span>
                <span style={{ fontSize: 12, color: C.dimText, marginLeft: 10 }}>SMS sent vs leads submitted per day</span>
              </div>
              <div style={{ display: 'flex', gap: 20 }}>
                {[
                  { color: C.yellow, label: 'SMS Sent',       axis: '← left axis',  total: trendData.reduce((s, d) => s + d.sent,  0) },
                  { color: C.green,  label: 'Leads Submitted', axis: 'right axis →', total: trendData.reduce((s, d) => s + d.leads, 0) },
                ].map(l => (
                  <div key={l.label} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div style={{ width: 28, height: 3, background: l.color, borderRadius: 2 }} />
                    <div>
                      <div style={{ fontSize: 11, color: C.mutedText, lineHeight: 1 }}>{l.label} <span style={{ fontSize: 10, color: l.color, opacity: 0.6 }}>{l.axis}</span></div>
                      <div style={{ fontSize: 14, fontWeight: 700, color: l.color, lineHeight: 1.4 }}>{l.total.toLocaleString()}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', display: 'block' }}>
              <defs>
                <linearGradient id="sentGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%"   stopColor={C.yellow} stopOpacity="0.25" />
                  <stop offset="100%" stopColor={C.yellow} stopOpacity="0.02" />
                </linearGradient>
                <linearGradient id="smsLeadsGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%"   stopColor={C.green} stopOpacity="0.20" />
                  <stop offset="100%" stopColor={C.green} stopOpacity="0.02" />
                </linearGradient>
              </defs>
              {yLeft.map(t => (
                <g key={`l${t.val}`}>
                  <line x1={PAD.left} y1={t.y} x2={PAD.left + innerW} y2={t.y} stroke="rgba(255,255,255,0.06)" strokeWidth={1} strokeDasharray={t.val === 0 ? undefined : '4 3'} />
                  <text x={PAD.left - 8} y={t.y + 4} textAnchor="end" fontSize={10} fill={C.yellow}>{t.val}</text>
                </g>
              ))}
              {yRight.map(t => (
                <text key={`r${t.val}`} x={PAD.left + innerW + 8} y={t.y + 4} textAnchor="start" fontSize={10} fill={C.green}>{t.val}</text>
              ))}
              <line x1={PAD.left + innerW} y1={PAD.top} x2={PAD.left + innerW} y2={base} stroke="rgba(255,255,255,0.06)" strokeWidth={1} />
              {trendData.map((d, i) => i % labelEvery === 0 && (
                <text key={d.date} x={PAD.left + i * xStep} y={H - 6} textAnchor="middle" fontSize={10} fill={C.dimText}>{d.date.slice(5)}</text>
              ))}
              <polygon points={areaPts('sent')}  fill="url(#sentGrad)" />
              <polygon points={areaPts('leads')} fill="url(#smsLeadsGrad)" />
              <polyline points={linePts('sent')}  fill="none" stroke={C.yellow} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
              <polyline points={linePts('leads')} fill="none" stroke={C.green}  strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
              {coords('sent').map((p, i)  => trendData[i].sent  > 0 && <circle key={`s${i}`} cx={p.x} cy={p.y} r={3.5} fill={C.yellow} stroke={C.card} strokeWidth={1.5} />)}
              {coords('leads').map((p, i) => trendData[i].leads > 0 && <circle key={`l${i}`} cx={p.x} cy={p.y} r={3.5} fill={C.green}  stroke={C.card} strokeWidth={1.5} />)}
            </svg>
          </div>
        )
      })()}

      {/* ── Per-Rep SMS Activity ─────────────────────────────────── */}
      <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden', marginBottom: 24 }}>
        <div style={{ padding: '16px 24px', borderBottom: `1px solid ${bd}` }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: C.white }}>Rep SMS Activity</span>
          <span style={{ fontSize: 11, color: C.dimText, marginLeft: 10 }}>per-rep metrics · from GHL SMS logs</span>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${bd}` }}>
                {([
                  { key: 'rep_name',       label: 'Rep',                  align: 'left'  },
                  { key: 'sent',           label: 'Sent',                 align: 'right' },
                  { key: 'received',       label: 'Received',             align: 'right' },
                  { key: 'response_rate',  label: 'Response Rate',        align: 'right' },
                  { key: 'leads_submitted',label: 'Leads Submitted',      align: 'right' },
                  { key: 'avg_speed_min',  label: 'Avg Speed to First SMS', align: 'right' },
                ] as { key: RepSortKey; label: string; align: 'left' | 'right' }[]).map(col => {
                  const active = repSort === col.key
                  return (
                    <th key={col.key} onClick={() => handleRepSort(col.key)} style={{
                      padding: '10px 20px', textAlign: col.align,
                      fontSize: 11, fontWeight: 700, color: active ? C.white : C.dimText,
                      textTransform: 'uppercase', letterSpacing: '0.07em',
                      whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none',
                    }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, justifyContent: col.align === 'right' ? 'flex-end' : 'flex-start' }}>
                        {col.label}
                        {active
                          ? repDir === 'desc' ? <ChevronDown size={12} /> : <ChevronUp size={12} />
                          : <ChevronDown size={12} style={{ opacity: 0.2 }} />}
                      </span>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {sortedRepRows.length === 0 && (
                <tr><td colSpan={6} style={{ padding: 32, textAlign: 'center', fontSize: 13, color: C.dimText }}>No SMS data for this period</td></tr>
              )}
              {sortedRepRows.map((r, i) => (
                <tr key={r.rep_name}
                  style={{ borderBottom: i < sortedRepRows.length - 1 ? `1px solid ${bd}` : undefined }}
                  onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.025)')}
                  onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                >
                  <td style={{ padding: '11px 20px', fontSize: 14, color: C.text, fontWeight: 600, whiteSpace: 'nowrap' }}>{r.rep_name}</td>
                  <td style={{ padding: '11px 20px', textAlign: 'right', fontSize: 14, color: C.text }}>{r.sent.toLocaleString()}</td>
                  <td style={{ padding: '11px 20px', textAlign: 'right', fontSize: 14, color: C.bodyText }}>{r.received.toLocaleString()}</td>
                  <td style={{ padding: '11px 20px', textAlign: 'right', fontSize: 14, color: r.response_rate > 0 ? C.green : C.mutedText }}>
                    {r.sent > 0 ? `${r.response_rate}%` : '—'}
                  </td>
                  <td style={{ padding: '11px 20px', textAlign: 'right', fontSize: 14, color: r.leads_submitted > 0 ? C.green : C.mutedText, fontWeight: 700 }}>{r.leads_submitted}</td>
                  <td style={{ padding: '11px 20px', textAlign: 'right', fontSize: 13, color: r.avg_speed_min != null ? C.blue : C.mutedText }}>
                    {r.avg_speed_min != null ? fmtSpeed(r.avg_speed_min) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── SMS CRM KPIs ─────────────────────────────────────────── */}
      <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden', marginBottom: 24 }}>
        <div style={{ padding: '14px 20px', borderBottom: `1px solid ${bd}` }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: C.white }}>SMS CRM KPIs</span>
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
            {kpiRows.map((row, i, arr) => (
              <tr key={row.key}
                style={{ borderBottom: i < arr.length - 1 ? `1px solid ${bd}` : undefined }}
                onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.025)')}
                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
              >
                <td style={{ padding: '10px 20px', fontSize: 13, color: row.key === 'Lead' ? C.blue : C.text, fontWeight: row.key === 'Lead' ? 700 : 400 }}>{row.key}</td>
                <td style={{ padding: '10px 20px', textAlign: 'right', fontSize: 13, fontWeight: 700, color: row.count > 0 ? C.blue : C.dimText }}>{row.count.toLocaleString()}</td>
                <td style={{ padding: '10px 20px', textAlign: 'right', fontSize: 13, color: row.ratio !== '—' ? C.green : C.dimText }}>{row.ratio}</td>
              </tr>
            ))}
            {kpiRows.length === 0 && (
              <tr><td colSpan={3} style={{ padding: 24, textAlign: 'center', fontSize: 13, color: C.dimText }}>No KPI events for this period</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* ── Agent/Type toggle ────────────────────────────────────── */}
      <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden', marginBottom: 24 }}>
        <div style={{ display: 'flex', borderBottom: `1px solid ${bd}` }}>
          {(['Agent', 'Type'] as const).map(tab => {
            const active = agentTypeTab === tab
            return (
              <button key={tab} onClick={() => setAgentTypeTab(tab)} style={{
                padding: '12px 24px', fontSize: 13, fontWeight: 700,
                border: 'none', cursor: 'pointer', transition: 'all 0.15s',
                background: active ? 'rgba(48,125,192,0.1)' : 'transparent',
                color:      active ? C.white : C.mutedText,
                borderBottom: active ? `2px solid ${C.blue}` : '2px solid transparent',
              }}>
                {tab}
              </button>
            )
          })}
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: `1px solid ${bd}` }}>
              <th style={{ padding: '10px 20px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em' }}>
                {agentTypeTab === 'Agent' ? 'Agent' : 'Lead Type'}
              </th>
              <th style={{ padding: '10px 20px', textAlign: 'right', fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em' }}>Leads Submitted</th>
            </tr>
          </thead>
          <tbody>
            {(agentTypeTab === 'Agent' ? agentRows : typeRows).map((row, i, arr) => (
              <tr key={row.name}
                style={{ borderBottom: i < arr.length - 1 ? `1px solid ${bd}` : undefined }}
                onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.025)')}
                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
              >
                <td style={{ padding: '11px 20px', fontSize: 14, color: C.text }}>{row.name}</td>
                <td style={{ padding: '11px 20px', textAlign: 'right', fontSize: 14, fontWeight: 700, color: C.blue }}>{row.count.toLocaleString()}</td>
              </tr>
            ))}
            {(agentTypeTab === 'Agent' ? agentRows : typeRows).length === 0 && (
              <tr><td colSpan={2} style={{ padding: 24, textAlign: 'center', fontSize: 13, color: C.dimText }}>No data</td></tr>
            )}
          </tbody>
        </table>
      </div>

    </div>
  )
}
