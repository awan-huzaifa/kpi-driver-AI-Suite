'use client'

import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react'
import { motion } from 'framer-motion'
import { C } from '@/components/platform/brand'
import DateRangePicker, { periodBounds, type DatePeriod } from '@/components/ui/date-range-picker'
import ThemeToggle from '@/components/ui/theme-toggle'

// ── CountUp ───────────────────────────────────────────────────────────────────
function CountUp({ value, duration = 900, decimals = 0, suffix = '', delay = 0 }: { value: number; duration?: number; decimals?: number; suffix?: string; delay?: number }) {
  const [display, setDisplay] = useState(0)
  const prevRef = useRef(0)
  useEffect(() => {
    const factor = Math.pow(10, decimals)
    const start = prevRef.current
    let raf: number
    let startTime: number | null = null
    const timer = setTimeout(() => {
      function step(ts: number) {
        if (!startTime) startTime = ts
        const p = Math.min((ts - startTime) / duration, 1)
        const ease = 1 - Math.pow(1 - p, 3)
        setDisplay(Math.round((start + (value - start) * ease) * factor) / factor)
        if (p < 1) raf = requestAnimationFrame(step)
        else prevRef.current = value
      }
      raf = requestAnimationFrame(step)
    }, delay)
    return () => { clearTimeout(timer); cancelAnimationFrame(raf) }
  }, [value, duration, decimals, delay])
  return <>{display.toFixed(decimals)}{suffix}</>
}

// ── OdometerDigit + Odometer ──────────────────────────────────────────────────
function OdometerDigit({ target, delay }: { target: number; delay: number }) {
  const [pos, setPos] = useState(0)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setPos(target), delay)
    return () => { if (timerRef.current) clearTimeout(timerRef.current) }
  }, [target, delay])
  return (
    <span style={{ display: 'inline-block', overflow: 'hidden', height: '1em', lineHeight: '1em', verticalAlign: 'top' }}>
      <span style={{ display: 'flex', flexDirection: 'column', transform: `translateY(-${pos * 10}%)`, transition: 'transform 1.6s cubic-bezier(0.34,1.2,0.64,1)', willChange: 'transform' }}>
        {[0,1,2,3,4,5,6,7,8,9].map(d => <span key={d} style={{ display: 'block', height: '1em', lineHeight: '1em', textAlign: 'center' }}>{d}</span>)}
      </span>
    </span>
  )
}
function Odometer({ value, fontSize = 32, color = '#fff', glow }: { value: number; fontSize?: number; color?: string; glow?: string }) {
  const str = Math.floor(Math.max(value, 0)).toLocaleString()
  const chars = str.split('')
  let digitIdx = 0
  const totalDigits = chars.filter(c => /\d/.test(c)).length
  return (
    <span style={{ display: 'inline-flex', alignItems: 'flex-start', fontSize, fontWeight: 800, color, lineHeight: 1, letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums', textShadow: glow ? `0 0 20px ${glow}60` : undefined }}>
      {chars.map((ch, i) => {
        if (!/\d/.test(ch)) return <span key={i} style={{ display: 'inline-block', opacity: 0.5, alignSelf: 'center' }}>{ch}</span>
        const myIdx = digitIdx++
        return <OdometerDigit key={i} target={parseInt(ch)} delay={(totalDigits - 1 - myIdx) * 130 + 250} />
      })}
    </span>
  )
}

// ── Sparkline ─────────────────────────────────────────────────────────────────
function Sparkline({ data, color, height = 32, width = 80, interactive = false, dates }: { data: number[]; color: string; height?: number; width?: number; interactive?: boolean; dates?: string[] }) {
  const [crossIdx, setCrossIdx] = useState<number | null>(null)
  if (!data.length || data.every(v => v === 0)) return null
  const max = Math.max(...data, 1)
  const pts = data.map((v, i) => ({ x: parseFloat(((i / Math.max(data.length - 1, 1)) * width).toFixed(1)), y: parseFloat((height - (v / max) * (height - 2) - 1).toFixed(1)) }))
  const ptStr = pts.map(p => `${p.x},${p.y}`).join(' ')
  const area = `0,${height} ` + ptStr + ` ${width},${height}`
  const gradId = `sg${color.replace(/[^a-zA-Z0-9]/g, '')}`
  function handleMouseMove(e: React.MouseEvent<SVGSVGElement>) {
    if (!interactive) return
    const rect = e.currentTarget.getBoundingClientRect()
    setCrossIdx(Math.max(0, Math.min(data.length - 1, Math.round(((e.clientX - rect.left) / rect.width) * (data.length - 1)))))
  }
  const cp = crossIdx != null ? pts[crossIdx] : null
  return (
    <svg width={width} height={height} style={{ display: 'block', overflow: 'visible', cursor: interactive ? 'crosshair' : 'default' }} onMouseMove={handleMouseMove} onMouseLeave={() => setCrossIdx(null)}>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%"   stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <polygon points={area} fill={`url(#${gradId})`} />
      <polyline points={ptStr} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      {cp && interactive && (
        <>
          <line x1={cp.x} y1={0} x2={cp.x} y2={height} stroke={color} strokeWidth="1" strokeDasharray="2,2" opacity="0.5" />
          <circle cx={cp.x} cy={cp.y} r={2.5} fill={color} />
          <rect x={Math.min(Math.max(cp.x - 24, 0), width - 52)} y={Math.max(cp.y - 22, 2)} width={52} height={16} rx={3} fill="rgba(7,11,17,0.92)" stroke={`${color}40`} strokeWidth="0.5" />
          <text x={Math.min(Math.max(cp.x - 24, 0), width - 52) + 4} y={Math.max(cp.y - 22, 2) + 11} fontSize="8" fill={color} fontWeight="600">{dates?.[crossIdx!] ? dates[crossIdx!].slice(5) : `D${crossIdx!+1}`}: {data[crossIdx!]}</text>
        </>
      )}
    </svg>
  )
}

// ── BorderBeam ────────────────────────────────────────────────────────────────
function BorderBeam({ accent, delay }: { accent: string; delay: number }) {
  return (
    <div className="border-beam" style={{ position: 'absolute', width: '200%', height: '200%', top: '-50%', left: '-50%', background: `conic-gradient(from 0deg, transparent 0%, transparent 72%, ${accent}00 77%, ${accent}99 81%, #ffffff88 83%, ${accent}99 85%, ${accent}00 90%, transparent 100%)`, animation: `border-spin 9.6s ${delay}s linear infinite`, pointerEvents: 'none', zIndex: 0 }} />
  )
}

interface KpiEventRow {
  id:            string
  contact_id:    string
  kpi_name:      string
  kpi_type:      string
  occurred_at:   string
  contact_name:  string | null
  user_id:       string | null
  contact_type:  string | null
  lead_source:   string | null
  quality:       string | null
  acq_manager:   string | null
  agent_name:    string | null
  ghl_user_name: string | null
  rep_name:      string | null
}

interface Props {
  categoryName:  string
  kpiEvents:     KpiEventRow[]
  leadSources:   string[]
  salesRepNames: string[]
}


function getRepName(e: KpiEventRow): string {
  return e.acq_manager ?? e.rep_name ?? e.agent_name ?? e.ghl_user_name ?? 'Unassigned'
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// ── QualTable helpers ─────────────────────────────────────────────────────────
const SOFT_AMBER = '#D4921A'
const Q_SEG: Record<string, string> = { Qualified: C.green, Pending: SOFT_AMBER, Disqualified: C.red }

function qAvatarBg(name: string): string {
  const palette = ['#307DC0','#2E86C1','#43B749','#1ABC9C','#8E44AD','#E67E22','#C0392B','#16A085','#2980B9','#D35400']
  let h = 5381
  for (const ch of name) h = (h * 33 ^ ch.charCodeAt(0)) >>> 0
  return palette[h % palette.length]
}
function qInitials(name: string): string {
  const p = name.trim().split(/\s+/)
  return p.length >= 2 ? (p[0][0] + p[p.length - 1][0]).toUpperCase() : (p[0]?.[0] ?? '?').toUpperCase()
}

function QualTable({ rows, nameKey, accentColor, isLight, bd }: {
  rows: { name: string; qmap: Map<string, number>; total: number; isUnassigned?: boolean }[]
  nameKey: string; accentColor: string; isLight: boolean; bd: string
}) {
  const tableRef = useRef<HTMLDivElement>(null)
  const [visible,  setVisible]  = useState(false)
  const [hovRow,   setHovRow]   = useState<string | null>(null)

  useEffect(() => {
    const el = tableRef.current; if (!el) return
    const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) setVisible(true) }, { threshold: 0.1 })
    obs.observe(el); return () => obs.disconnect()
  }, [])

  const maxTotal = Math.max(...rows.map(r => r.total), 1)
  const SEGS = ['Qualified', 'Pending', 'Disqualified'] as const

  return (
    <div ref={tableRef}>
      {/* Column headers */}
      <div style={{ display: 'flex', alignItems: 'center', padding: '8px 20px', borderBottom: `1px solid ${bd}` }}>
        <div style={{ width: 170, flexShrink: 0, fontSize: 9, fontWeight: 700, color: 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.07em' }}>{nameKey}</div>
        <div style={{ flex: 1, minWidth: 80, fontSize: 9, fontWeight: 700, color: 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.07em', paddingRight: 12 }}>Breakdown</div>
        <div style={{ width: 54, textAlign: 'right', fontSize: 9, fontWeight: 700, color: C.green, textTransform: 'uppercase', letterSpacing: '0.06em', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 3 }}>
          <span style={{ width: 5, height: 5, borderRadius: '50%', background: C.green, display: 'inline-block' }} />
          Qual %
        </div>
        {SEGS.map(q => (
          <div key={q} style={{ width: 52, textAlign: 'right', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 3 }}>
            <span style={{ width: 5, height: 5, borderRadius: '50%', background: Q_SEG[q], display: 'inline-block', flexShrink: 0 }} />
            <span style={{ fontSize: 9, fontWeight: 700, color: Q_SEG[q], textTransform: 'uppercase', letterSpacing: '0.06em' }}>{q.slice(0, 4)}</span>
          </div>
        ))}
        <div style={{ width: 68, textAlign: 'right', fontSize: 9, fontWeight: 700, color: 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.07em' }}>Total</div>
      </div>

      {/* Rows */}
      {rows.map((row, ri) => {
        const isHov = hovRow === row.name
        const isDim = hovRow !== null && !isHov
        const qualCount = row.qmap.get('Qualified') ?? 0
        const qualPct   = row.total > 0 ? (qualCount / row.total * 100) : 0
        return (
          <div key={row.name}
            style={{ display: 'flex', alignItems: 'center', padding: '9px 20px', borderTop: `1px solid ${bd}`, opacity: isDim ? 0.35 : 1, background: isHov ? (isLight ? 'rgba(0,0,0,0.025)' : 'rgba(255,255,255,0.025)') : 'transparent', transition: 'opacity 0.18s, background 0.18s', cursor: 'default' }}
            onMouseEnter={() => setHovRow(row.name)}
            onMouseLeave={() => setHovRow(null)}
          >
            {/* Avatar + name */}
            <div style={{ width: 170, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 9, overflow: 'hidden' }}>
              {row.isUnassigned
                ? <div style={{ width: 26, height: 26, borderRadius: '50%', background: isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, color: 'var(--th-text-dim)', flexShrink: 0 }}>?</div>
                : <div style={{ width: 26, height: 26, borderRadius: '50%', background: qAvatarBg(row.name), display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 800, color: '#fff', flexShrink: 0 }}>{qInitials(row.name)}</div>
              }
              <span style={{ fontSize: 12, fontWeight: row.isUnassigned ? 400 : 600, color: row.isUnassigned ? 'var(--th-text-dim)' : 'var(--th-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.name}</span>
            </div>

            {/* Breakdown bar */}
            <div style={{ flex: 1, minWidth: 80, paddingRight: 12 }}>
              <div style={{ display: 'flex', height: 14, borderRadius: 7, overflow: 'hidden', background: isLight ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.05)' }}>
                {SEGS.map((q, qi) => {
                  const v = row.qmap.get(q) ?? 0; if (v === 0) return null
                  const pct = (v / row.total) * 100
                  return (
                    <div key={q} style={{ width: visible ? `${pct}%` : '0%', background: Q_SEG[q], display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0, transition: `width 0.55s ${ri * 40 + qi * 50}ms cubic-bezier(0.4,0,0.2,1)` }}>
                      {isHov && pct > 10 && <span style={{ fontSize: 8, fontWeight: 800, color: 'rgba(255,255,255,0.9)', whiteSpace: 'nowrap', padding: '0 3px' }}>{v} · {pct.toFixed(0)}%</span>}
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Qual % */}
            <div style={{ width: 54, textAlign: 'right', fontSize: 12, fontWeight: 700, color: 'var(--th-label)', fontVariantNumeric: 'tabular-nums' }}>{qualPct.toFixed(0)}%</div>

            {/* Q / P / D counts */}
            {SEGS.map(q => {
              const v = row.qmap.get(q) ?? 0
              return <div key={q} style={{ width: 52, textAlign: 'right', fontSize: 12, fontWeight: v > 0 ? 700 : 400, color: v > 0 ? 'var(--th-label)' : '#9AA5B4', fontVariantNumeric: 'tabular-nums' }}>{v > 0 ? v : '—'}</div>
            })}

            {/* Total */}
            <div style={{ width: 68, textAlign: 'right', fontSize: 12, fontWeight: 700, color: 'var(--th-label)', fontVariantNumeric: 'tabular-nums' }}>{row.total}</div>
          </div>
        )
      })}
    </div>
  )
}

// ── DailyLeadsChart ───────────────────────────────────────────────────────────
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
function fmtMonthDay(dateStr: string) {
  const d = new Date(dateStr + 'T12:00:00')
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`
}
function dateIsWeekend(dateStr: string) {
  const dow = new Date(dateStr + 'T12:00:00').getDay()
  return dow === 0 || dow === 6
}

function DailyLeadsChart({ trendData, isLight }: { trendData: { date: string; leads: number; day: string }[]; isLight: boolean }) {
  const lineRef  = useRef<SVGPathElement>(null)
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  const [drawDone, setDrawDone] = useState(false)
  const [chartKey, setChartKey] = useState(0)

  useEffect(() => {
    setDrawDone(false)
    setChartKey(k => k + 1)
  }, [trendData])

  useEffect(() => {
    const el = lineRef.current
    if (!el) return
    const len = el.getTotalLength()
    el.style.strokeDasharray = `${len}`
    el.style.strokeDashoffset = `${len}`
    el.style.transition = 'none'
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        el.style.transition = 'stroke-dashoffset 1s cubic-bezier(0.4,0,0.2,1)'
        el.style.strokeDashoffset = '0'
        setTimeout(() => setDrawDone(true), 1050)
      })
    })
  }, [chartKey])

  if (trendData.length < 2) return null

  const W = 1000, H = 200
  const PAD = { top: 20, right: 90, bottom: 52, left: 48 }
  const IW = W - PAD.left - PAD.right
  const IH = H - PAD.top - PAD.bottom

  const base = PAD.top + IH
  const maxL = Math.max(...trendData.map(d => d.leads), 1)

  function niceStep(mx: number) {
    if (mx <= 5)  return 1
    if (mx <= 10) return 2
    if (mx <= 20) return 5
    if (mx <= 50) return 10
    if (mx <= 100) return 20
    return 25
  }
  const step = niceStep(maxL)
  const yMax = Math.ceil((maxL + step) / step) * step
  const yTicks: number[] = []
  for (let v = 0; v <= yMax; v += step) yTicks.push(v)

  const xStep = IW / Math.max(trendData.length - 1, 1)
  const pts = trendData.map((d, i) => ({ x: PAD.left + i * xStep, y: base - (d.leads / yMax) * IH }))

  const linePath = 'M ' + pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L ')
  const areaPath = `M ${pts[0].x.toFixed(1)},${base} ` + pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L ') + ` L ${pts[pts.length-1].x.toFixed(1)},${base} Z`

  const labelEvery = trendData.length <= 7 ? 1 : trendData.length <= 14 ? 2 : trendData.length <= 21 ? 3 : 7

  const totalLeads   = trendData.reduce((s, d) => s + d.leads, 0)
  const daysWithLeads = trendData.filter(d => d.leads > 0)
  const avgLeads     = daysWithLeads.length > 0 ? totalLeads / daysWithLeads.length : 0
  const avgY         = base - (avgLeads / yMax) * IH

  const bestDay = trendData.reduce((b, d) => d.leads > b.leads ? d : b, trendData[0])
  const lastPt  = pts[pts.length - 1]
  const hovPt   = hoverIdx != null ? pts[hoverIdx] : null
  const hovData = hoverIdx != null ? trendData[hoverIdx] : null

  const lineColor  = '#1F65A8'
  const dimText    = isLight ? '#64748B' : '#64748B'
  const gridLine   = isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)'
  const weekendBg  = isLight ? 'rgba(0,0,0,0.025)' : 'rgba(255,255,255,0.025)'
  const bd2        = isLight ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.08)'
  const labelCol   = isLight ? '#374151' : '#94a3b8'

  function handleMouseMove(e: React.MouseEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    const svgX = ((e.clientX - rect.left) / rect.width) * W
    const idx = Math.max(0, Math.min(trendData.length - 1, Math.round((svgX - PAD.left) / xStep)))
    setHoverIdx(idx)
  }

  return (
    <div style={{ background: 'var(--th-card)', border: `1px solid ${bd2}`, borderLeft: `3px solid ${lineColor}`, borderRadius: 14, overflow: 'hidden', boxShadow: isLight ? 'none' : 'inset 0 1px 0 rgba(255,255,255,0.06)' }}>
      {/* Header */}
      <div style={{ padding: '14px 20px', borderBottom: `1px solid ${bd2}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: lineColor, boxShadow: `0 0 8px ${lineColor}`, display: 'inline-block', flexShrink: 0 }} />
          <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--th-label)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Daily Leads</span>
          <span style={{ fontSize: 20, fontWeight: 800, color: 'var(--th-label)', lineHeight: 1 }}>{totalLeads.toLocaleString()}</span>
          <span style={{ fontSize: 11, color: dimText }}>leads · {fmtMonthDay(trendData[0].date)} to {fmtMonthDay(trendData[trendData.length-1].date)}</span>
        </div>
        {bestDay.leads > 0 && (
          <div style={{ background: `${lineColor}18`, border: `1px solid ${lineColor}40`, borderRadius: 6, padding: '3px 10px', fontSize: 11, fontWeight: 700, color: isLight ? '#1a5f9a' : '#5ba3e0' }}>
            Best: {bestDay.leads} on {fmtMonthDay(bestDay.date)}
          </div>
        )}
      </div>

      {/* Chart */}
      <div style={{ padding: '12px 20px 20px', position: 'relative' }}>
        {/* Dark-mode glass shine overlay */}
        {!isLight && (
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 48, background: 'linear-gradient(180deg, rgba(255,255,255,0.028) 0%, transparent 100%)', pointerEvents: 'none', borderRadius: '0 0 2px 2px', zIndex: 1 }} />
        )}
        <svg key={chartKey} viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', display: 'block', cursor: 'crosshair', overflow: 'visible', position: 'relative', zIndex: 2 }}
          onMouseMove={handleMouseMove} onMouseLeave={() => setHoverIdx(null)}>
          <defs>
            <linearGradient id="dlAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%"   stopColor={lineColor} stopOpacity={isLight ? '0.15' : '0.25'} />
              <stop offset="100%" stopColor={lineColor} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Weekend bands */}
          {trendData.map((d, i) => {
            if (!dateIsWeekend(d.date)) return null
            const cx = pts[i].x
            const bx = Math.max(PAD.left, cx - xStep * 0.5)
            const bw = Math.min(PAD.left + IW, cx + xStep * 0.5) - bx
            return <rect key={d.date} x={bx} y={PAD.top} width={bw} height={IH} fill={weekendBg} />
          })}

          {/* Y grid lines + labels */}
          {yTicks.map(v => {
            const y = base - (v / yMax) * IH
            if (y < PAD.top - 1) return null
            return (
              <g key={v}>
                <line x1={PAD.left} y1={y} x2={PAD.left + IW} y2={y} stroke={gridLine} strokeWidth={1} />
                <text x={PAD.left - 8} y={y + 4} textAnchor="end" fontSize={10} fill={dimText} fontFamily="system-ui,sans-serif">{v}</text>
              </g>
            )
          })}

          {/* Average dashed line + label */}
          {avgLeads > 0 && (
            <>
              <line x1={PAD.left} y1={avgY} x2={PAD.left + IW} y2={avgY} stroke={isLight ? '#94a3b8' : '#475569'} strokeWidth={1} strokeDasharray="4 3" />
              <text x={PAD.left + IW + 6} y={avgY + 4} fontSize={9} fill={isLight ? '#94a3b8' : '#64748b'} fontWeight={600} fontFamily="system-ui,sans-serif">Avg {avgLeads.toFixed(0)}/day</text>
            </>
          )}

          {/* Area fill (fades in after line draws) */}
          <path d={areaPath} fill="url(#dlAreaGrad)" style={{ opacity: drawDone ? 1 : 0, transition: 'opacity 0.5s ease 0.5s' }} />

          {/* Line (animated draw) */}
          {!isLight && <path d={linePath} fill="none" stroke={lineColor} strokeWidth={6} strokeLinejoin="round" strokeLinecap="round" opacity={0.18} />}
          <path ref={lineRef} d={linePath} fill="none" stroke={lineColor} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />

          {/* Pulsing dot on latest point */}
          {drawDone && hoverIdx !== trendData.length - 1 && (
            <circle cx={lastPt.x} cy={lastPt.y} r={4} fill={lineColor} style={{ animation: 'dot-pulse 2.4s ease-in-out infinite' }} />
          )}

          {/* Hover dot */}
          {hovPt && (
            <>
              <line x1={hovPt.x} y1={PAD.top} x2={hovPt.x} y2={base} stroke={lineColor} strokeWidth={1} strokeDasharray="3 2" opacity={0.4} />
              <circle cx={hovPt.x} cy={hovPt.y} r={5} fill={lineColor} stroke={isLight ? '#fff' : '#0D1C2A'} strokeWidth={2} />
            </>
          )}

          {/* X axis date labels */}
          {trendData.map((d, i) => {
            if (i % labelEvery !== 0) return null
            const x = pts[i].x
            return (
              <g key={d.date}>
                <text x={x} y={base + 16} textAnchor="middle" fontSize={10} fill={labelCol} fontFamily="system-ui,sans-serif">{fmtMonthDay(d.date)}</text>
                <text x={x} y={base + 28} textAnchor="middle" fontSize={9} fill={dimText} fontFamily="system-ui,sans-serif">{d.day}</text>
              </g>
            )
          })}

          {/* Hover tooltip */}
          {hovPt && hovData && (() => {
            const tipW = 148, tipH = 24, tipR = 5
            const tipX = Math.max(PAD.left, Math.min(hovPt.x - tipW / 2, PAD.left + IW - tipW))
            const tipY = Math.max(PAD.top + 2, hovPt.y - tipH - 10)
            return (
              <g>
                <rect x={tipX} y={tipY} width={tipW} height={tipH} rx={tipR}
                  fill={isLight ? 'rgba(255,255,255,0.97)' : 'rgba(13,28,42,0.95)'}
                  stroke={`${lineColor}50`} strokeWidth={0.5}
                  style={{ filter: 'drop-shadow(0 2px 8px rgba(0,0,0,0.25))' }} />
                <text x={tipX + 10} y={tipY + 15} fontSize={10} fill={isLight ? '#1e293b' : '#e2e8f0'} fontWeight={600} fontFamily="system-ui,sans-serif">
                  {hovData.day}, {fmtMonthDay(hovData.date)} · {hovData.leads} lead{hovData.leads !== 1 ? 's' : ''}
                </text>
              </g>
            )
          })()}
        </svg>
      </div>
    </div>
  )
}

export default function SourceClient({ categoryName, kpiEvents, leadSources, salesRepNames }: Props) {
  const [period,       setPeriod]       = useState<DatePeriod>('30d')
  const [customFrom,   setCustomFrom]   = useState('')
  const [customTo,     setCustomTo]     = useState('')
  const [netKpi,       setNetKpi]       = useState(false)
  const [selectedSrc,  setSelectedSrc]  = useState<string | null>(null)
  const [srcDropOpen,  setSrcDropOpen]  = useState(false)
  const [isLight,      setIsLight]      = useState(false)
  const [mounted,      setMounted]      = useState(false)
  const [hoveredCard,  setHoveredCard]  = useState<number | null>(null)
  const [hovKpiRow,    setHovKpiRow]    = useState<string | null>(null)
  const [kpiVisible,   setKpiVisible]   = useState(false)
  const srcDropRef    = useRef<HTMLDivElement>(null)
  const kpiFunnelRef  = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function h(e: MouseEvent) { if (srcDropRef.current && !srcDropRef.current.contains(e.target as Node)) setSrcDropOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  useEffect(() => {
    const update = () => setIsLight(document.documentElement.getAttribute('data-theme') === 'light')
    update()
    const obs = new MutationObserver(update)
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [])

  useEffect(() => { const t = setTimeout(() => setMounted(true), 60); return () => clearTimeout(t) }, [])

  useEffect(() => {
    const el = kpiFunnelRef.current
    if (!el) return
    const obs = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setKpiVisible(true) }, { threshold: 0.1 })
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  const bd = isLight ? 'rgba(0,0,0,0.1)' : C.border
  const ts = useCallback((shadow: string) => isLight ? 'none' : shadow, [isLight])

  // ── Active source filter ──────────────────────────────────────────────────
  const activeSources = useMemo(
    () => selectedSrc ? [selectedSrc] : leadSources,
    [selectedSrc, leadSources],
  )

  // ── Net KPI contact set ───────────────────────────────────────────────────
  const netKpiContactIds = useMemo(() => {
    if (!netKpi) return null
    const { from, to } = periodBounds(period, customFrom, customTo)
    const s = new Set<string>()
    for (const e of kpiEvents) {
      if (e.kpi_name !== 'lead') continue
      if (e.lead_source && !activeSources.includes(e.lead_source)) continue
      const d = new Date(e.occurred_at)
      if (from && d < from) continue
      if (to   && d > to)   continue
      s.add(e.contact_id)
    }
    return s
  }, [netKpi, period, customFrom, customTo, kpiEvents, activeSources])

  // ── Filtered events ───────────────────────────────────────────────────────
  const filtered = useMemo(() => {
    const { from, to } = periodBounds(period, customFrom, customTo)
    return kpiEvents.filter(e => {
      if (e.lead_source && !activeSources.includes(e.lead_source)) return false
      const d = new Date(e.occurred_at)
      if (from && d < from) return false
      if (to   && d > to)   return false
      if (netKpiContactIds && !netKpiContactIds.has(e.contact_id)) return false
      return true
    })
  }, [period, customFrom, customTo, netKpiContactIds, kpiEvents, activeSources])

  // ── Six stat cards ────────────────────────────────────────────────────────
  const stats = useMemo(() => {
    const leads    = new Set(filtered.filter(e => e.kpi_name === 'lead').map(e => e.contact_id))
    const assigned = new Set(
      filtered
        .filter(e => e.kpi_name === 'lead' && getRepName(e) !== 'Unassigned')
        .map(e => e.contact_id)
    )
    const apptSet  = new Set(filtered.filter(e => e.kpi_name === 'appointment_set').map(e => e.contact_id))
    const offers   = new Set(filtered.filter(e => e.kpi_name === 'offer_made').map(e => e.contact_id))
    const signed   = new Set(filtered.filter(e => e.kpi_name === 'contract_signed').map(e => e.contact_id))
    const closed   = new Set(filtered.filter(e => e.kpi_name === 'closed_deal').map(e => e.contact_id))
    return { leads: leads.size, assigned: assigned.size, apptSet: apptSet.size, offers: offers.size, signed: signed.size, closed: closed.size }
  }, [filtered])

  // ── Daily leads ───────────────────────────────────────────────────────────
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
      if (e.kpi_name !== 'lead') continue
      const d = e.occurred_at.slice(0, 10)
      leadsMap.set(d, (leadsMap.get(d) ?? 0) + 1)
    }
    return dates.map(date => {
      const dayIdx = new Date(date + 'T12:00:00').getDay()
      return { date, leads: leadsMap.get(date) ?? 0, day: DAY_NAMES[dayIdx] }
    })
  }, [period, customFrom, customTo, filtered])

  // ── Sparkline daily buckets ───────────────────────────────────────────────
  const sparklines = useMemo(() => {
    const { from, to } = periodBounds(period, customFrom, customTo)
    const start = from ?? new Date(Date.now() - 29 * 86_400_000)
    const end   = to   ?? new Date()
    const dates: string[] = []
    const cur = new Date(start); cur.setHours(0, 0, 0, 0)
    const endDay = new Date(end); endDay.setHours(23, 59, 59, 999)
    while (cur <= endDay) { dates.push(cur.toISOString().slice(0, 10)); cur.setDate(cur.getDate() + 1) }
    const keys = ['lead','lead_assigned','appointment_set','offer_made','contract_signed','closed_deal']
    const maps = Object.fromEntries(keys.map(k => [k, new Map<string, Set<string>>()]))
    for (const e of filtered) {
      if (!keys.includes(e.kpi_name)) continue
      const d = e.occurred_at.slice(0, 10)
      if (!maps[e.kpi_name].has(d)) maps[e.kpi_name].set(d, new Set())
      maps[e.kpi_name].get(d)!.add(e.contact_id)
    }
    return Object.fromEntries(keys.map(k => [k, dates.map(d => maps[k].get(d)?.size ?? 0)]))
  }, [period, customFrom, customTo, filtered])

  // ── CRM KPI funnel ────────────────────────────────────────────────────────
  const KPI_ORDER = [
    'lead', 'lead_assigned',
    'appointment_set', 'appointment_held', 'appointment_cancelled', 'no_show',
    'live_transfer_successful', 'live_transfer_unsuccessful',
    'offer_made', 'rejected_offer', 'contract_sent', 'contract_signed',
    'closed_deal', 'cancelled_deal',
  ]
  const KPI_BAD = new Set(['appointment_cancelled','no_show','live_transfer_unsuccessful','rejected_offer','cancelled_deal'])
  const KPI_LABELS: Record<string, string> = {
    lead:                        'Lead',
    lead_assigned:               'Lead Assigned',
    appointment_set:             'Appointment Set',
    appointment_held:            'Appointment Held',
    appointment_cancelled:       'Appointment Cancelled',
    no_show:                     'No Show',
    live_transfer_successful:    'Live Transfer Successful',
    live_transfer_unsuccessful:  'Live Transfer Unsuccessful',
    offer_made:                  'Offer Made',
    rejected_offer:              'Rejected Offer',
    contract_sent:               'Contract Sent',
    contract_signed:             'Contract Signed',
    closed_deal:                 'Closed Deal',
    cancelled_deal:              'Cancelled Deal',
  }
  const KPI_SHORT: Record<string, string> = {
    lead:'leads', lead_assigned:'assigned', appointment_set:'set', appointment_held:'held',
    appointment_cancelled:'cancelled', no_show:'no-show', live_transfer_successful:'transferred',
    live_transfer_unsuccessful:'failed', offer_made:'offers', rejected_offer:'rejected',
    contract_sent:'sent', contract_signed:'signed', closed_deal:'closed', cancelled_deal:'cancelled',
  }
  const toLabel = (key: string) =>
    KPI_LABELS[key] ?? key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())

  const KPI_COLORS: Record<string, string> = {
    lead:                        C.blue,
    lead_assigned:               C.blue,
    appointment_set:             C.blue,
    appointment_held:            '#4aa8e0',
    appointment_cancelled:       C.red,
    no_show:                     C.red,
    live_transfer_successful:    C.green,
    live_transfer_unsuccessful:  C.red,
    offer_made:                  C.yellow,
    rejected_offer:              C.red,
    contract_sent:               C.yellow,
    contract_signed:             C.green,
    closed_deal:                 C.green,
    cancelled_deal:              C.red,
  }

  const kpiCounts = useMemo(() => {
    const counts = new Map<string, Set<string>>()
    for (const e of filtered) {
      if (!counts.has(e.kpi_name)) counts.set(e.kpi_name, new Set())
      counts.get(e.kpi_name)!.add(e.contact_id)
    }
    return counts
  }, [filtered])

  const kpiRows = useMemo(() => {
    const leadCount = kpiCounts.get('lead')?.size ?? 0
    const ordered = KPI_ORDER.filter(k => kpiCounts.has(k))
    // also include any kpi_names not in KPI_ORDER
    const extra = [...kpiCounts.keys()].filter(k => !KPI_ORDER.includes(k))
    return [...ordered, ...extra].map(key => {
      const count = kpiCounts.get(key)?.size ?? 0
      const pct   = leadCount > 0 ? (count / leadCount * 100) : 0
      return { key, count, pct, label: toLabel(key) }
    })
  }, [kpiCounts])

  // ── Agent quality table ───────────────────────────────────────────────────
  // Per contact: resolve rep + latest quality from lead events
  const agentQualRows = useMemo(() => {
    // For each contact, pick their lead event's rep and quality
    const contactMap = new Map<string, { rep: string; quality: string }>()
    const leadEvts = filtered.filter(e => e.kpi_name === 'lead')
    for (const e of leadEvts) {
      const rep = getRepName(e)
      const q   = e.quality ? (e.quality.charAt(0).toUpperCase() + e.quality.slice(1).toLowerCase()) : 'Pending'
      // most recent wins (events are ordered desc)
      if (!contactMap.has(e.contact_id)) contactMap.set(e.contact_id, { rep, quality: q })
    }
    // aggregate per rep
    const repMap = new Map<string, Map<string, number>>()
    for (const { rep, quality } of contactMap.values()) {
      if (!repMap.has(rep)) repMap.set(rep, new Map())
      repMap.get(rep)!.set(quality, (repMap.get(rep)!.get(quality) ?? 0) + 1)
    }
    const salesRepSet = new Set(salesRepNames)
    return [...repMap.entries()]
      .filter(([rep]) => rep === 'Unassigned' || salesRepSet.has(rep))
      .map(([rep, qmap]) => ({
        rep,
        isUnassigned: rep === 'Unassigned',
        qmap,
        total: [...qmap.values()].reduce((s, v) => s + v, 0),
      }))
      .sort((a, b) => {
        if (a.isUnassigned) return 1
        if (b.isUnassigned) return -1
        return b.total - a.total
      })
  }, [filtered, salesRepNames])

  // ── Campaign quality table ────────────────────────────────────────────────
  const campaignQualRows = useMemo(() => {
    const srcMap = new Map<string, Map<string, number>>()
    const leadEvts = filtered.filter(e => e.kpi_name === 'lead')
    // per contact, pick latest lead event's source + quality
    const seen = new Set<string>()
    for (const e of leadEvts) {
      if (seen.has(e.contact_id)) continue
      seen.add(e.contact_id)
      const src = e.lead_source ?? 'Unknown'
      const q   = e.quality ? (e.quality.charAt(0).toUpperCase() + e.quality.slice(1).toLowerCase()) : 'Pending'
      if (!srcMap.has(src)) srcMap.set(src, new Map())
      srcMap.get(src)!.set(q, (srcMap.get(src)!.get(q) ?? 0) + 1)
    }
    return [...srcMap.entries()]
      .map(([src, qmap]) => ({ src, qmap, total: [...qmap.values()].reduce((s, v) => s + v, 0) }))
      .sort((a, b) => b.total - a.total)
  }, [filtered])


  return (
    <div className="kpi-page" style={{ minHeight: '100vh', overflowX: 'hidden', background: 'var(--th-gradient)' }}>

      {/* ── Keyframes ────────────────────────────────────────────── */}
      <style>{`
        @keyframes fade-in-up {
          from { opacity: 0; transform: translateY(16px); }
          to   { opacity: 1; transform: translateY(0);    }
        }
        @keyframes shimmer {
          0%   { transform: translateX(-100%); }
          100% { transform: translateX(200%);  }
        }
        @keyframes glow-pulse {
          0%, 100% { box-shadow: 0 0 0 0 transparent; }
          50%       { box-shadow: 0 0 24px 2px var(--glow-color, rgba(48,125,192,0.25)); }
        }
        @keyframes border-spin {
          from { transform: rotate(0deg); }
          to   { transform: rotate(360deg); }
        }
        @keyframes dot-pulse {
          0%, 100% { r: 4; opacity: 1; }
          50%       { r: 6; opacity: 0.5; }
        }
        .src-stat-card { animation: fade-in-up 0.5s ease both; }
      `}</style>

      {/* ── Sticky header ───────────────────────────────────────── */}
      <div style={{
        position: 'sticky', top: 0, zIndex: 50,
        background: 'var(--th-header-bg)',
        backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)',
        borderBottom: `1px solid ${bd}`,
        boxShadow: 'var(--th-header-shadow)',
        padding: '16px 36px',
        display: 'flex', flexDirection: 'column', gap: 12,
      }}>
        {/* Row 1: title */}
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800, margin: 0, background: `linear-gradient(90deg, var(--th-label) 0%, ${C.blue} 100%)`, WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', letterSpacing: '-0.02em' }}>
            {categoryName}
          </h1>
          <p style={{ fontSize: 13, color: 'var(--th-text-muted)', margin: '4px 0 0', letterSpacing: '0.01em' }}>Lead source KPI tracker</p>
        </div>

        {/* Row 2: filter controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {/* Lead source dropdown */}
          {leadSources.length > 1 && (
            <div ref={srcDropRef} style={{ position: 'relative' }}>
              <button
                onClick={() => setSrcDropOpen(o => !o)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 7,
                  padding: '6px 10px 6px 12px', borderRadius: 9,
                  background: 'var(--th-input-bg)',
                  border: `1px solid ${srcDropOpen || selectedSrc ? `${C.blue}80` : 'rgba(48,125,192,0.25)'}`,
                  boxShadow: srcDropOpen ? ts(`0 0 0 1px ${C.blue}22`) : 'none',
                  cursor: 'pointer', whiteSpace: 'nowrap', transition: 'all 0.15s',
                }}
              >
                <span style={{ fontSize: 9, fontWeight: 700, color: 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Source</span>
                <span style={{ width: 1, height: 12, background: 'var(--th-border)', flexShrink: 0 }} />
                <span style={{ fontSize: 12, fontWeight: 500, color: selectedSrc ? 'var(--th-text)' : 'var(--th-text-dim)', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {selectedSrc ?? `All (${leadSources.length})`}
                </span>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ flexShrink: 0, color: 'var(--th-text-dim)', transform: srcDropOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}>
                  <path d="m6 9 6 6 6-6"/>
                </svg>
              </button>
              {srcDropOpen && (
                <div style={{ position: 'absolute', zIndex: 9999, top: 'calc(100% + 6px)', left: 0, background: 'var(--th-input-bg)', border: `1px solid rgba(48,125,192,0.25)`, borderRadius: 10, padding: '6px 0', boxShadow: ts('0 20px 60px rgba(0,0,0,0.6), 0 4px 16px rgba(0,0,0,0.4)'), minWidth: 200, maxHeight: 260, overflowY: 'auto' }}>
                  {[null, ...leadSources].map(src => {
                    const isSel = selectedSrc === src
                    return (
                      <button key={src ?? '__all'} onClick={() => { setSelectedSrc(src); setSrcDropOpen(false) }}
                        style={{ display: 'block', width: '100%', textAlign: 'left', padding: '7px 14px', fontSize: 12, fontWeight: isSel ? 700 : 500, background: isSel ? `${C.blue}18` : 'transparent', color: isSel ? 'var(--th-text)' : 'var(--th-text-dim)', border: 'none', cursor: 'pointer', transition: 'background 0.1s' }}
                        onMouseEnter={e => { if (!isSel) (e.currentTarget as HTMLButtonElement).style.background = 'var(--th-subtle)' }}
                        onMouseLeave={e => { if (!isSel) (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}
                      >
                        {src ?? `All Sources (${leadSources.length})`}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* KPI / Net KPI toggle */}
          <div style={{ display: 'flex', gap: 3, background: 'var(--th-subtle)', borderRadius: 8, padding: 3 }}>
            {(['KPI', 'Net KPI'] as const).map(mode => {
              const active = (mode === 'Net KPI') === netKpi
              return (
                <button key={mode} onClick={() => setNetKpi(mode === 'Net KPI')} style={{ padding: '5px 12px', fontSize: 12, fontWeight: 700, borderRadius: 6, border: 'none', cursor: 'pointer', background: active ? C.blue : 'transparent', color: active ? C.white : 'var(--th-text-dim)', transition: 'all 0.15s' }}>
                  {mode}
                </button>
              )
            })}
          </div>

          <DateRangePicker period={period} customFrom={customFrom} customTo={customTo} onPeriod={setPeriod} onCustomFrom={setCustomFrom} onCustomTo={setCustomTo} />
          <ThemeToggle />
        </div>
      </div>

      {/* ── Page content ─────────────────────────────────────────── */}
      <div style={{ padding: '28px 36px', display: 'flex', flexDirection: 'column', gap: 24, maxWidth: 1600 }}>

        {/* ── Six stat cards ─────────────────────────────────────── */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 14 }}>
          {([
            { label: 'Total Leads',    value: stats.leads,    accent: C.blue,   kpiKey: 'lead',             labelColor: 'var(--th-blue-text)'  },
            { label: 'Leads Assigned', value: stats.assigned, accent: C.blue,   kpiKey: 'lead_assigned',    labelColor: 'var(--th-blue-text)'  },
            { label: 'Appts Set',      value: stats.apptSet,  accent: '#4aa8e0',kpiKey: 'appointment_set',  labelColor: '#4aa8e0'               },
            { label: 'Offers',         value: stats.offers,   accent: C.yellow, kpiKey: 'offer_made',       labelColor: 'var(--th-text-dim)'   },
            { label: 'Contracts',      value: stats.signed,   accent: C.green,  kpiKey: 'contract_signed',  labelColor: 'var(--th-green-text)' },
            { label: 'Closed Deals',   value: stats.closed,   accent: C.green,  kpiKey: 'closed_deal',      labelColor: 'var(--th-green-text)' },
          ] as const).map((card, ci) => {
            const isHov = hoveredCard === ci
            const spk   = sparklines[card.kpiKey] ?? []
            const sub   = ci === 1 && stats.leads > 0 ? `${(stats.assigned / stats.leads * 100).toFixed(0)}% of leads`
                        : ci === 5 && stats.leads > 0 ? `${(stats.closed  / stats.leads * 100).toFixed(1)}% close rate`
                        : null
            return (
              <motion.div key={card.label}
                className="src-stat-card"
                style={{
                  position: 'relative', overflow: 'hidden',
                  background: 'var(--th-card)',
                  border: `1px solid ${isHov ? card.accent + '55' : bd}`,
                  borderRadius: 14,
                  padding: '16px 16px 12px',
                  cursor: 'default',
                  animationDelay: `${ci * 60}ms`,
                  ['--glow-color' as string]: card.accent + '33',
                  animation: mounted ? `fade-in-up 0.5s ease ${ci * 60}ms both, glow-pulse 3.5s ${ci * 0.4}s ease-in-out infinite` : 'none',
                  transition: 'border-color 0.25s, transform 0.2s',
                }}
                whileHover={{ rotateX: 3, rotateY: -4, scale: 1.03 }}
                onHoverStart={() => setHoveredCard(ci)}
                onHoverEnd={() => setHoveredCard(null)}
              >
                {/* shimmer sweep */}
                <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', borderRadius: 14, pointerEvents: 'none', zIndex: 1 }}>
                  <div style={{ position: 'absolute', top: 0, left: 0, width: '45%', height: '100%', background: `linear-gradient(105deg, transparent 20%, ${card.accent}12 50%, transparent 80%)`, animation: `shimmer 3.4s ${ci * 0.55}s ease-in-out infinite` }} />
                </div>

                {/* content */}
                <div style={{ position: 'relative', zIndex: 2 }}>
                  <div style={{ fontSize: 9, fontWeight: 800, color: card.labelColor, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 10 }}>{card.label}</div>
                  <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 }}>
                    <Odometer value={mounted ? card.value : 0} fontSize={28} color={'var(--th-label)'} glow={isLight ? undefined : card.accent} />
                    {spk.length > 0 && <Sparkline data={spk} color={card.accent} height={28} width={60} interactive />}
                  </div>
                  {sub && <div style={{ fontSize: 10, color: 'var(--th-text-dim)', marginTop: 6, fontWeight: 500 }}>{sub}</div>}
                </div>
              </motion.div>
            )
          })}
        </div>

        {/* ── Daily leads chart ──────────────────────────────────── */}
        {trendData.length > 1 && <DailyLeadsChart trendData={trendData} isLight={isLight} />}

        {/* ── CRM KPI section ────────────────────────────────────── */}
        <div ref={kpiFunnelRef} style={{ background: 'var(--th-card)', borderTop: `1px solid ${bd}`, borderRight: `1px solid ${bd}`, borderBottom: `1px solid ${bd}`, borderLeft: `3px solid ${C.blue}`, borderRadius: 14 }}>
          {/* Header */}
          <div style={{ padding: '14px 20px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: C.blue, boxShadow: `0 0 8px ${C.blue}`, display: 'inline-block', flexShrink: 0 }} />
              <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--th-label)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>CRM KPI Funnel</span>
            </div>
            <div style={{ display: 'flex', gap: 0 }}>
              <div style={{ width: 48, textAlign: 'right', fontSize: 9, fontWeight: 700, color: 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.07em' }}>Count</div>
              <div style={{ width: 68, textAlign: 'right', fontSize: 9, fontWeight: 700, color: 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.07em' }}>% of Leads</div>
            </div>
          </div>
          {/* Rows */}
          <div style={{ padding: '12px 20px', display: 'flex', flexDirection: 'column', gap: 7 }}>
            {kpiRows.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--th-text-dim)', textAlign: 'center', padding: '12px 0' }}>No KPI events for this period</div>
            ) : kpiRows.map((row, ri) => {
              const color   = KPI_COLORS[row.key] ?? C.blue
              const isBad   = KPI_BAD.has(row.key)
              const barH    = isBad ? 10 : 16
              const maxCnt  = kpiRows[0]?.count ?? 1
              const barW    = row.count / maxCnt * 100
              const isHov   = hovKpiRow === row.key
              const isDim   = hovKpiRow !== null && !isHov
              const prevGood = kpiRows.slice(0, ri).reverse().find(r => !KPI_BAD.has(r.key))
              const pctFromPrev = prevGood && prevGood.count > 0 ? (row.count / prevGood.count * 100) : null
              return (
                <div key={row.key}
                  style={{ display: 'flex', alignItems: 'center', gap: 12, opacity: isDim ? 0.35 : 1, transition: 'opacity 0.18s', cursor: 'default', position: 'relative' }}
                  onMouseEnter={() => setHovKpiRow(row.key)}
                  onMouseLeave={() => setHovKpiRow(null)}
                >
                  <div style={{ width: 148, flexShrink: 0, fontSize: 11, fontWeight: isBad ? 500 : 600, color: isBad ? 'var(--th-text-dim)' : (row.key === 'lead' ? 'var(--th-label)' : 'var(--th-text)'), textAlign: 'right' }}>
                    {row.label}
                  </div>
                  <div style={{ flex: 1, height: barH, background: isLight ? 'rgba(0,0,0,0.045)' : 'rgba(255,255,255,0.045)', borderRadius: 6, overflow: 'hidden' }}>
                    <div style={{
                      height: '100%', borderRadius: 6,
                      width: kpiVisible ? `${barW}%` : '0%',
                      background: color,
                      filter: isHov ? 'brightness(1.25)' : 'brightness(1)',
                      boxShadow: isHov && !isLight ? `0 0 10px ${color}50` : 'none',
                      transition: `width 0.55s ${ri * 40}ms cubic-bezier(0.4,0,0.2,1), filter 0.18s, box-shadow 0.18s`,
                    }} />
                  </div>
                  <div style={{ width: 48, flexShrink: 0, textAlign: 'right', fontSize: 13, fontWeight: 700, color: 'var(--th-label)', fontVariantNumeric: 'tabular-nums' }}>
                    <CountUp value={kpiVisible ? row.count : 0} delay={ri * 40} duration={700} />
                  </div>
                  <div style={{ width: 68, flexShrink: 0, textAlign: 'right', fontSize: 11, color: '#4B5B70', fontVariantNumeric: 'tabular-nums' }}>
                    {row.key === 'lead' ? '100%' : `${row.pct.toFixed(1)}%`}
                  </div>
                  {/* Drop chip on hover */}
                  {isHov && prevGood && pctFromPrev !== null && (
                    <div style={{
                      position: 'absolute', right: -4, transform: 'translateX(100%)',
                      background: isLight ? 'rgba(255,255,255,0.97)' : 'rgba(13,28,42,0.95)',
                      border: `1px solid ${color}40`, borderRadius: 6, padding: '3px 10px',
                      fontSize: 10, fontWeight: 600, color: isLight ? '#374151' : '#94a3b8',
                      whiteSpace: 'nowrap', boxShadow: '0 4px 16px rgba(0,0,0,0.25)', zIndex: 20,
                    }}>
                      {prevGood.count.toLocaleString()} {KPI_SHORT[prevGood.key] ?? prevGood.key} → {row.count.toLocaleString()} {KPI_SHORT[row.key] ?? row.key}, {pctFromPrev.toFixed(0)}%
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* ── Agent quality table ─────────────────────────────────── */}
        <div style={{ background: 'var(--th-card)', borderTop: `1px solid ${bd}`, borderRight: `1px solid ${bd}`, borderBottom: `1px solid ${bd}`, borderLeft: `3px solid ${C.blue}`, borderRadius: 14, overflow: 'hidden' }}>
          <div style={{ padding: '14px 20px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: C.blue, boxShadow: `0 0 8px ${C.blue}`, display: 'inline-block', flexShrink: 0 }} />
            <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--th-label)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Agent Quality Breakdown</span>
            <span style={{ fontSize: 11, color: 'var(--th-text-dim)', marginLeft: 4 }}>per ACQ rep · lead quality</span>
          </div>
          {agentQualRows.length === 0
            ? <div style={{ padding: 24, textAlign: 'center', fontSize: 13, color: 'var(--th-text-dim)' }}>No data for this period</div>
            : <QualTable
                rows={agentQualRows.map(r => ({ name: r.rep, qmap: r.qmap, total: r.total, isUnassigned: r.isUnassigned }))}
                nameKey="Rep"
                accentColor={C.blue}
                isLight={isLight}
                bd={bd}
              />
          }
        </div>

        {/* ── Campaign quality table ──────────────────────────────── */}
        {campaignQualRows.length > 0 && (
          <div style={{ background: 'var(--th-card)', borderTop: `1px solid ${bd}`, borderRight: `1px solid ${bd}`, borderBottom: `1px solid ${bd}`, borderLeft: `3px solid ${C.yellow}`, borderRadius: 14, overflow: 'hidden' }}>
            <div style={{ padding: '14px 20px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: C.yellow, boxShadow: `0 0 8px ${C.yellow}`, display: 'inline-block', flexShrink: 0 }} />
              <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--th-label)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Campaign Quality</span>
              <span style={{ fontSize: 11, color: 'var(--th-text-dim)', marginLeft: 4 }}>per source · no agent names</span>
            </div>
            <QualTable
              rows={campaignQualRows.map(r => ({ name: r.src, qmap: r.qmap, total: r.total }))}
              nameKey="Campaign / Source"
              accentColor={C.yellow}
              isLight={isLight}
              bd={bd}
            />
          </div>
        )}

      </div>
    </div>
  )
}
