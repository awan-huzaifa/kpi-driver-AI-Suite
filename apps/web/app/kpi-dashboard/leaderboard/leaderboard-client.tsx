'use client'

import { useState, useMemo, useRef, useEffect } from 'react'
import { ChevronUp, ChevronDown } from 'lucide-react'
import { C } from '@/components/platform/brand'
import DateRangePicker, { periodBounds, type DatePeriod } from '@/components/ui/date-range-picker'

// ── Types ─────────────────────────────────────────────────────────────────────

interface KpiEvent {
  id:               string
  contact_id:       string
  kpi_name:         string
  kpi_type:         string
  occurred_at:      string
  lead_source:      string | null
  user_id:          string | null
  agent_name:       string | null
  ghl_user_name:    string | null
  acq_manager:      string | null
  potential_profit: number | null
}

interface Rep {
  id:         string
  full_name:  string | null
  agent_type: string | null
}

interface Props {
  kpiEvents: KpiEvent[]
  reps:      Rep[]
}

type SortKey = 'name' | 'leads' | 'appts' | 'offers' | 'contracts' | 'closed' | 'conv' | 'profit'
type SortDir = 'asc' | 'desc'

// ── Helpers ───────────────────────────────────────────────────────────────────

const AGENT_TYPE_LABEL: Record<string, string> = {
  acq: 'ACQ', fus: 'FUS', tc: 'TC', cc: 'CC',
}

const AVATAR_COLORS = [C.blue, '#4aa8e0', C.green, C.yellow, '#9b59b6', '#e67e22', '#1abc9c', '#e84393']

const RANK_META = [
  { color: '#FFD700', dimColor: 'rgba(255,215,0,0.15)',  border: 'rgba(255,215,0,0.4)',  trophy: '🥇', label: '1st' },
  { color: '#C0C0C0', dimColor: 'rgba(192,192,192,0.12)', border: 'rgba(192,192,192,0.3)', trophy: '🥈', label: '2nd' },
  { color: '#CD7F32', dimColor: 'rgba(205,127,50,0.12)', border: 'rgba(205,127,50,0.3)', trophy: '🥉', label: '3rd' },
]

const COLS: { key: SortKey; label: string; color: string }[] = [
  { key: 'leads',     label: 'Leads',      color: C.blue    },
  { key: 'appts',     label: 'Appts',      color: '#4aa8e0' },
  { key: 'offers',    label: 'Offers',     color: C.yellow  },
  { key: 'contracts', label: 'Contracts',  color: C.green   },
  { key: 'closed',    label: 'Closed',     color: C.green   },
  { key: 'conv',      label: 'Conv%',      color: C.green   },
]

function fmtK(n: number) { return n === 0 ? '$0' : `$${(n / 1000).toFixed(0)}K` }

// LED segment bar — N small segments, litCount lit, last one glows
function LedBar({ value, max, color, segs = 8 }: { value: number; max: number; color: string; segs?: number }) {
  const lit = Math.max(value > 0 ? 1 : 0, Math.round((value / Math.max(max, 1)) * segs))
  return (
    <div style={{ display: 'flex', gap: 2, marginTop: 4 }}>
      {Array.from({ length: segs }, (_, si) => {
        const isLit  = si < lit
        const isLast = si === lit - 1 && value > 0
        return (
          <div key={si} style={{
            flex: 1, height: 3, borderRadius: 1,
            background: isLit ? (isLast ? color : `${color}99`) : 'rgba(255,255,255,0.07)',
            boxShadow: isLast ? `0 0 4px ${color}` : 'none',
          }} />
        )
      })}
    </div>
  )
}

// ── Podium ────────────────────────────────────────────────────────────────────

function Podium({ top3 }: { top3: { name: string; agentType: string; closed: number; conv: number; profit: number; leads: number }[] }) {
  if (top3.length === 0) return null
  const order   = ([1, 0, 2] as const).filter(i => top3[i] != null)
  const heights = [120, 160, 90]

  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: '24px 24px 0', position: 'relative', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', top: '20%', left: '50%', transform: 'translateX(-50%)', width: 320, height: 220, borderRadius: '50%', background: 'radial-gradient(circle, rgba(255,215,0,0.05) 0%, transparent 70%)', pointerEvents: 'none' }} />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
        <span style={{ fontSize: 12, fontWeight: 800, color: C.white, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Top Performers</span>
      </div>

      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 8 }}>
        {order.map((repIdx, displayPos) => {
          const rep  = top3[repIdx]
          if (!rep) return null
          const rm   = RANK_META[repIdx]
          const h    = heights[displayPos]
          const avCol = AVATAR_COLORS[repIdx]
          const initials = rep.name.split(' ').map((n: string) => n[0] ?? '').join('').slice(0, 2).toUpperCase()
          const convColor = rep.conv >= 10 ? C.green : rep.conv >= 5 ? C.yellow : C.red
          const typeLabel = AGENT_TYPE_LABEL[rep.agentType] ?? rep.agentType.toUpperCase()

          return (
            <div key={rep.name} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1, maxWidth: 220 }}>
              {/* above-block info */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, marginBottom: 10 }}>
                <span style={{ fontSize: 20 }}>{rm.trophy}</span>
                <div style={{ width: 48, height: 48, borderRadius: 12, background: `rgba(13,28,42,0.9)`, border: `2px solid ${avCol}60`, boxShadow: `inset 0 1px 0 ${avCol}20`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, fontWeight: 800, color: avCol }}>
                  {initials}
                </div>
                <div style={{ fontSize: 13, fontWeight: 700, color: C.white, textAlign: 'center', lineHeight: 1.2 }}>{rep.name}</div>
                {rep.agentType && rep.agentType !== 'none' && (
                  <span style={{ fontSize: 9, fontWeight: 800, padding: '2px 7px', borderRadius: 4, background: `${avCol}18`, color: avCol, letterSpacing: '0.06em' }}>{typeLabel}</span>
                )}
              </div>

              {/* podium block */}
              <div style={{ width: '100%', height: h, background: rm.dimColor, border: `1px solid ${rm.border}`, borderRadius: '10px 10px 0 0', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', padding: '14px 12px', gap: 7 }}>
                <div style={{ fontSize: 20, fontWeight: 900, color: rm.color, lineHeight: 1 }}>{rm.label}</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, width: '100%' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 10, color: C.dimText }}>Closed</span>
                    <span style={{ fontSize: 13, fontWeight: 800, color: rm.color }}>{rep.closed}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 10, color: C.dimText }}>Conv</span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: convColor }}>{rep.conv.toFixed(1)}%</span>
                  </div>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Main ──────────────────────────────────────────────────────────────────────

export default function LeaderboardClient({ kpiEvents, reps }: Props) {
  const [period,     setPeriod]     = useState<DatePeriod>('30d')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo,   setCustomTo]   = useState('')
  const [typeFilter, setTypeFilter] = useState<string>('All')
  const [srcDropOpen, setSrcDropOpen] = useState(false)
  const [selectedSrc, setSelectedSrc] = useState<string | null>(null)
  const [sortBy,     setSortBy]     = useState<SortKey>('closed')
  const [sortDir,    setSortDir]    = useState<SortDir>('desc')
  const srcDropRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function h(e: MouseEvent) { if (srcDropRef.current && !srcDropRef.current.contains(e.target as Node)) setSrcDropOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  const userIdToName = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of reps) if (r.full_name) m.set(r.id, r.full_name)
    return m
  }, [reps])

  const userIdToType = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of reps) if (r.agent_type) m.set(r.id, r.agent_type)
    return m
  }, [reps])

  function getRepName(e: KpiEvent): string {
    if (e.user_id) { const n = userIdToName.get(e.user_id); if (n) return n }
    return e.acq_manager ?? e.agent_name ?? e.ghl_user_name ?? 'Unknown'
  }

  function getRepType(e: KpiEvent): string {
    if (e.user_id) { const t = userIdToType.get(e.user_id); if (t) return t }
    return 'none'
  }

  const allLeadSources = useMemo(() =>
    [...new Set(kpiEvents.filter(e => e.kpi_name === 'lead' && e.lead_source).map(e => e.lead_source as string))].sort()
  , [kpiEvents])

  const agentTypes = useMemo(() => {
    const types = new Set<string>()
    for (const r of reps) if (r.agent_type && r.agent_type !== 'none') types.add(r.agent_type)
    return ['All', ...['acq', 'fus', 'tc', 'cc'].filter(t => types.has(t))]
  }, [reps])

  const filtered = useMemo(() => {
    const { from, to } = periodBounds(period, customFrom, customTo)
    return kpiEvents.filter(e => {
      if (selectedSrc && e.lead_source !== selectedSrc) return false
      const d = new Date(e.occurred_at)
      if (from && d < from) return false
      if (to   && d > to)   return false
      return true
    })
  }, [period, customFrom, customTo, kpiEvents, selectedSrc])

  const rows = useMemo(() => {
    type R = { agentType: string; leads: Set<string>; appts: Set<string>; offers: Set<string>; contracts: Set<string>; closed: Set<string>; profit: number }
    const map = new Map<string, R>()
    for (const e of filtered) {
      const name = getRepName(e)
      if (name === 'Unknown') continue
      if (!map.has(name)) map.set(name, { agentType: getRepType(e), leads: new Set(), appts: new Set(), offers: new Set(), contracts: new Set(), closed: new Set(), profit: 0 })
      const r = map.get(name)!
      if (e.kpi_name === 'lead')             r.leads.add(e.contact_id)
      if (e.kpi_name === 'appointment_set' || e.kpi_name === 'appointment_held') r.appts.add(e.contact_id)
      if (e.kpi_name === 'offer_made')       r.offers.add(e.contact_id)
      if (e.kpi_name === 'contract_signed')  r.contracts.add(e.contact_id)
      if (e.kpi_name === 'closed_deal') {
        r.closed.add(e.contact_id)
        if (e.potential_profit) r.profit += e.potential_profit
      }
    }
    return Array.from(map.entries())
      .map(([name, d]) => ({
        name, agentType: d.agentType,
        leads:     d.leads.size,
        appts:     d.appts.size,
        offers:    d.offers.size,
        contracts: d.contracts.size,
        closed:    d.closed.size,
        conv:      d.leads.size > 0 ? (d.closed.size / d.leads.size) * 100 : 0,
        profit:    d.profit,
      }))
      .filter(r => typeFilter === 'All' || r.agentType === typeFilter)
  }, [filtered, typeFilter, userIdToName, userIdToType])

  const sorted = useMemo(() => {
    return [...rows].sort((a, b) => {
      const diff = sortBy === 'name' ? a.name.localeCompare(b.name)
        : sortBy === 'conv'          ? a.conv - b.conv
        : (a[sortBy] as number) - (b[sortBy] as number)
      return sortDir === 'asc' ? diff : -diff
    })
  }, [rows, sortBy, sortDir])

  const totals = useMemo(() => ({
    leads:     rows.reduce((s, r) => s + r.leads, 0),
    appts:     rows.reduce((s, r) => s + r.appts, 0),
    offers:    rows.reduce((s, r) => s + r.offers, 0),
    contracts: rows.reduce((s, r) => s + r.contracts, 0),
    closed:    rows.reduce((s, r) => s + r.closed, 0),
    profit:    rows.reduce((s, r) => s + r.profit, 0),
  }), [rows])

  const maxes = useMemo(() => ({
    leads:     Math.max(...rows.map(r => r.leads),     1),
    appts:     Math.max(...rows.map(r => r.appts),     1),
    offers:    Math.max(...rows.map(r => r.offers),    1),
    contracts: Math.max(...rows.map(r => r.contracts), 1),
    closed:    Math.max(...rows.map(r => r.closed),    1),
    profit:    Math.max(...rows.map(r => r.profit),    1),
  }), [rows])

  const top3 = useMemo(() =>
    [...rows].sort((a, b) => b.closed - a.closed || b.leads - a.leads).slice(0, 3)
  , [rows])

  function handleSort(key: SortKey) {
    if (sortBy === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortBy(key); setSortDir('desc') }
  }

  const bd = C.border

  return (
    <div style={{ minHeight: '100vh', overflowX: 'hidden' }}>

      {/* ── Sticky header ───────────────────────────────────────── */}
      <div style={{
        position: 'sticky', top: 0, zIndex: 50,
        background: 'rgba(7,11,17,0.95)',
        backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)',
        borderBottom: '1px solid rgba(255,255,255,0.07)',
        boxShadow: '0 4px 24px rgba(0,0,0,0.5)',
        padding: '14px 36px',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        flexWrap: 'wrap', gap: 12,
      }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0, background: `linear-gradient(90deg, ${C.white} 0%, ${C.blue} 100%)`, WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', letterSpacing: '-0.02em' }}>
            Leaderboard
          </h1>
          <p style={{ fontSize: 11, color: C.mutedText, margin: '2px 0 0' }}>Rep performance · all KPI types</p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {/* Agent type filter */}
          <div style={{ display: 'flex', gap: 3, background: 'rgba(255,255,255,0.05)', borderRadius: 8, padding: 3 }}>
            {agentTypes.map(t => {
              const active = typeFilter === t
              const label = t === 'All' ? 'All' : (AGENT_TYPE_LABEL[t] ?? t.toUpperCase())
              return (
                <button key={t} onClick={() => setTypeFilter(t)} style={{
                  padding: '5px 11px', fontSize: 11, fontWeight: 700, borderRadius: 6,
                  border: 'none', cursor: 'pointer', transition: 'all 0.15s',
                  background: active ? C.blue : 'transparent',
                  color: active ? C.white : C.dimText,
                }}>{label}</button>
              )
            })}
          </div>

          {/* Source dropdown */}
          {allLeadSources.length > 0 && (
            <div ref={srcDropRef} style={{ position: 'relative' }}>
              <button
                onClick={() => setSrcDropOpen(o => !o)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 7,
                  padding: '6px 10px 6px 12px', borderRadius: 9,
                  background: '#0b1929',
                  border: `1px solid ${srcDropOpen || selectedSrc ? `${C.blue}80` : 'rgba(48,125,192,0.25)'}`,
                  boxShadow: srcDropOpen ? `0 0 0 1px ${C.blue}22` : 'none',
                  cursor: 'pointer', whiteSpace: 'nowrap', transition: 'all 0.15s',
                }}
              >
                <span style={{ fontSize: 9, fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Source</span>
                <span style={{ width: 1, height: 12, background: 'rgba(255,255,255,0.1)', flexShrink: 0 }} />
                <span style={{ fontSize: 12, fontWeight: 500, color: selectedSrc ? '#e2e8f0' : '#475569', maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {selectedSrc ?? 'All Sources'}
                </span>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth="2.5" style={{ flexShrink: 0, transform: srcDropOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}>
                  <path d="m6 9 6 6 6-6"/>
                </svg>
              </button>
              {srcDropOpen && (
                <div style={{ position: 'absolute', zIndex: 9999, top: 'calc(100% + 6px)', left: 0, background: '#0b1929', border: '1px solid rgba(48,125,192,0.25)', borderRadius: 10, padding: '6px 0', boxShadow: '0 20px 60px rgba(0,0,0,0.6)', minWidth: 200, maxHeight: 240, overflowY: 'auto' }}>
                  {[null, ...allLeadSources].map(src => {
                    const isSel = selectedSrc === src
                    return (
                      <button key={src ?? '__all'} onClick={() => { setSelectedSrc(src); setSrcDropOpen(false) }}
                        style={{ display: 'block', width: '100%', textAlign: 'left', padding: '7px 14px', fontSize: 12, fontWeight: isSel ? 700 : 500, background: isSel ? `${C.blue}18` : 'transparent', color: isSel ? '#e2e8f0' : '#94a3b8', border: 'none', cursor: 'pointer', transition: 'background 0.1s' }}
                        onMouseEnter={e => { if (!isSel) (e.currentTarget as HTMLButtonElement).style.background = 'rgba(255,255,255,0.04)' }}
                        onMouseLeave={e => { if (!isSel) (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}
                      >
                        {src ?? `All Sources (${allLeadSources.length})`}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          <DateRangePicker period={period} customFrom={customFrom} customTo={customTo} onPeriod={setPeriod} onCustomFrom={setCustomFrom} onCustomTo={setCustomTo} />
        </div>
      </div>

      {/* ── Page content ─────────────────────────────────────────── */}
      <div style={{ padding: '28px 36px', display: 'flex', flexDirection: 'column', gap: 20 }}>

        {/* ── Stat cards ─────────────────────────────────────────── */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 14 }}>
          {[
            { label: 'Leads',     value: totals.leads.toLocaleString(),     color: C.blue    },
            { label: 'Appts',     value: totals.appts.toLocaleString(),     color: '#4aa8e0' },
            { label: 'Offers',    value: totals.offers.toLocaleString(),    color: C.yellow  },
            { label: 'Contracts', value: totals.contracts.toLocaleString(), color: C.green   },
            { label: 'Closed',    value: totals.closed.toLocaleString(),    color: C.green   },
          ].map(card => (
            <div key={card.label} style={{ background: C.card, border: `1px solid ${bd}`, borderTop: `2px solid ${card.color}`, borderRadius: 12, padding: '14px 16px' }}>
              <div style={{ fontSize: 9, color: C.mutedText, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>{card.label}</div>
              <div style={{ fontSize: 28, fontWeight: 800, color: card.color, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{card.value}</div>
            </div>
          ))}
        </div>

        {/* ── Podium ─────────────────────────────────────────────── */}
        <Podium top3={top3} />

        {/* ── Table ──────────────────────────────────────────────── */}
        <div style={{ background: C.card, border: `1px solid ${bd}`, borderLeft: `3px solid ${C.blue}`, borderRadius: 14, overflow: 'hidden' }}>
          {/* sticky column header */}
          <div style={{ display: 'flex', alignItems: 'center', padding: '10px 20px', borderBottom: `1px solid ${bd}`, position: 'sticky', top: 69, zIndex: 9, background: C.card }}>
            <div style={{ width: 36, flexShrink: 0 }} />
            <div style={{ width: 220, flexShrink: 0, fontSize: 10, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em', paddingLeft: 8 }}>Rep</div>
            {COLS.map(col => {
              const active = sortBy === col.key
              return (
                <div key={col.key} onClick={() => handleSort(col.key)} style={{ flex: 1, textAlign: 'right', fontSize: 10, fontWeight: 700, color: active ? col.color : C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em', cursor: 'pointer', userSelect: 'none', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 3, transition: 'color 0.15s' }}>
                  {col.label}
                  {active ? sortDir === 'desc' ? <ChevronDown size={10} /> : <ChevronUp size={10} /> : <ChevronDown size={10} style={{ opacity: 0.2 }} />}
                </div>
              )
            })}
          </div>

          {/* rows */}
          {sorted.length === 0 ? (
            <div style={{ padding: '32px', textAlign: 'center', fontSize: 13, color: C.dimText }}>No data for this period</div>
          ) : sorted.map((rep, i) => {
            const isTop3   = i < 3
            const rm       = RANK_META[i]
            const avCol    = AVATAR_COLORS[i % AVATAR_COLORS.length]
            const initials = rep.name.split(' ').map((n: string) => n[0] ?? '').join('').slice(0, 2).toUpperCase()
            const convColor = rep.conv >= 10 ? C.green : rep.conv >= 5 ? C.yellow : C.dimText
            const typeLabel = AGENT_TYPE_LABEL[rep.agentType] ?? (rep.agentType !== 'none' ? rep.agentType.toUpperCase() : null)

            return (
              <div key={rep.name}
                style={{ display: 'flex', alignItems: 'center', padding: '11px 20px', borderBottom: i < sorted.length - 1 ? `1px solid rgba(255,255,255,0.04)` : undefined, background: isTop3 ? 'rgba(255,255,255,0.01)' : undefined, transition: 'background 0.15s' }}
                onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.028)')}
                onMouseLeave={e => (e.currentTarget.style.background = isTop3 ? 'rgba(255,255,255,0.01)' : 'transparent')}
              >
                {/* rank */}
                <div style={{ width: 36, flexShrink: 0, textAlign: 'center' }}>
                  {isTop3 ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 24, height: 24, borderRadius: '50%', fontSize: 11, fontWeight: 800, background: rm.dimColor, color: rm.color, border: `1px solid ${rm.border}` }}>{i + 1}</span>
                  ) : (
                    <span style={{ fontSize: 11, color: C.dimText, fontWeight: 600 }}>{i + 1}</span>
                  )}
                </div>

                {/* avatar + name */}
                <div style={{ width: 220, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ width: 36, height: 36, borderRadius: '50%', flexShrink: 0, background: 'rgba(13,28,42,0.9)', border: `1.5px solid ${avCol}60`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, color: avCol }}>
                    {initials}
                  </div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{rep.name}</div>
                    {typeLabel && (
                      <span style={{ fontSize: 9, fontWeight: 800, padding: '1px 6px', borderRadius: 3, background: `${avCol}15`, color: avCol, letterSpacing: '0.06em' }}>{typeLabel}</span>
                    )}
                  </div>
                </div>

                {/* metric columns */}
                {COLS.map(col => {
                  if (col.key === 'conv') {
                    return (
                      <div key={col.key} style={{ flex: 1, textAlign: 'right', fontSize: 13, fontWeight: 700, color: convColor }}>
                        {rep.conv > 0 ? rep.conv.toFixed(1) + '%' : '—'}
                      </div>
                    )
                  }
                  if (col.key === 'profit') {
                    return (
                      <div key={col.key} style={{ flex: 1, textAlign: 'right', fontSize: 13, fontWeight: 600, color: rep.profit > 0 ? col.color : C.dimText }}>
                        {rep.profit > 0 ? fmtK(rep.profit) : '—'}
                      </div>
                    )
                  }
                  const val = rep[col.key as keyof typeof rep] as number
                  return (
                    <div key={col.key} style={{ flex: 1, textAlign: 'right', fontSize: 13, fontWeight: 700, color: val > 0 ? col.color : 'rgba(255,255,255,0.18)' }}>
                      {val > 0 ? val : '—'}
                    </div>
                  )
                })}
              </div>
            )
          })}

          {/* team totals row */}
          {sorted.length > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', padding: '11px 20px', borderTop: `1px solid rgba(255,255,255,0.08)`, background: 'rgba(255,255,255,0.025)' }}>
              <div style={{ width: 36, flexShrink: 0 }} />
              <div style={{ width: 220, flexShrink: 0, fontSize: 10, fontWeight: 800, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em', paddingLeft: 8 }}>Team Total</div>
              {COLS.map(col => {
                if (col.key === 'conv') {
                  const cv = totals.leads > 0 ? (totals.closed / totals.leads * 100).toFixed(1) + '%' : '—'
                  return <div key={col.key} style={{ flex: 1, textAlign: 'right', fontSize: 11, fontWeight: 700, color: C.dimText }}>{cv}</div>
                }
                if (col.key === 'profit') {
                  return <div key={col.key} style={{ flex: 1, textAlign: 'right', fontSize: 12, fontWeight: 700, color: '#9b59b6' }}>{totals.profit > 0 ? fmtK(totals.profit) : '—'}</div>
                }
                const val = totals[col.key as keyof typeof totals] as number
                return <div key={col.key} style={{ flex: 1, textAlign: 'right', fontSize: 13, fontWeight: 700, color: col.color }}>{val > 0 ? val : '—'}</div>
              })}
            </div>
          )}
        </div>

      </div>
    </div>
  )
}
