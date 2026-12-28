'use client'

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react'
import { motion } from 'framer-motion'
import { C } from '@/components/platform/brand'
import DateRangePicker, { periodBounds, type DatePeriod } from '@/components/ui/date-range-picker'
import SourcePicker from '../source-picker'
import type { SpeedGoals } from '@/app/actions/kpi/speed-goals'
import type { RepTargets } from '@/app/actions/kpi/rep-targets'

// ── Types ─────────────────────────────────────────────────────────────────────

type KpiEvent = {
  id: string
  contact_id: string
  kpi_name: string
  occurred_at: string
  lead_source: string | null
  quality: string | null
  stage: string | null
  acq_manager: string | null
  agent_name: string | null
  ghl_user_name: string | null
  user_id: string | null
  potential_profit: number | null
  appt_set_by: string | null
  appt_set_for: string | null
  acq_lead_manager: string | null
  fus: string | null
}

type CallLog = {
  id: string
  occurred_at: string
  direction: string
  status: string
  duration_sec: number
  user_id: string | null
  ghl_user_name: string | null
  contact_id: string | null
  from_number: string | null
  to_number: string | null
  message_type_string: string | null
  attachments: string | null
}

type SmsLog = {
  id: string
  occurred_at: string
  direction: string
  contact_id: string | null
  contact_name: string | null
  from_number: string | null
  to_number: string | null
  body: string | null
  status: string | null
}

type Rep = {
  id: string
  full_name: string
  agent_type: string | null
}

import { DEFAULT_SPEED_KEYS } from '@/lib/kpi/pinned-metrics-config'
import ThemeToggle from '@/components/ui/theme-toggle'

interface Props {
  kpiEvents:       KpiEvent[]
  callLogs:        CallLog[]
  smsLogs:         SmsLog[]
  reps:            Rep[]
  speedGoals:      SpeedGoals
  repTargets:      RepTargets
  pinnedSpeedKeys: string[]
}

// ── Stage constants ───────────────────────────────────────────────────────────

const REGULAR_STAGES = [
  'Contacted Follow Up', 'Perseverant', '30 Day Nurture', '3 Months Nurture',
  '6 Months Nurture', '12 Months Nurture', 'Attempted Contact', 'Dispute Lead',
  'Needs Skip Tracing', 'Skiptrace Completed', 'Dead', 'dnd', 'ghosted',
] as const

const VIP_STAGES = [
  'Responded', 'New Lead', 'Appointment Set', 'Offer Made', 'Offer Rejected',
  'Contract Sent', 'Contract Signed', 'Closed Deal', 'Negotiating', 'Cancelled Deal',
] as const

// ── Helpers ───────────────────────────────────────────────────────────────────

function getRepName(e: KpiEvent): string {
  return e.acq_manager ?? e.agent_name ?? e.ghl_user_name ?? 'Unknown'
}

function uniqueAt(events: KpiEvent[], ...kpiNames: string[]): number {
  const s = new Set<string>()
  for (const e of events) if (kpiNames.includes(e.kpi_name)) s.add(e.contact_id)
  return s.size
}

function pct(num: number, den: number): string {
  if (!den || !num) return '0%'
  return (num / den * 100).toFixed(1) + '%'
}

function fmtTalkTime(sec: number): string {
  if (!sec) return '0m'
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}

function fmtAvgDuration(sec: number): string {
  if (!sec) return '—'
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

// ── Squarified treemap layout ─────────────────────────────────────────────────
function squarifyLayout(
  items: [string, number][],
  x: number, y: number, w: number, h: number,
): { stage: string; count: number; x: number; y: number; w: number; h: number }[] {
  const result: { stage: string; count: number; x: number; y: number; w: number; h: number }[] = []
  if (items.length === 0) return result

  function worstAR(counts: number[], lineLen: number, bandLen: number, remTotal: number) {
    const rowSum = counts.reduce((a, b) => a + b, 0)
    const bw = remTotal > 0 ? (rowSum / remTotal) * bandLen : 0
    let ar = 0
    for (const c of counts) {
      const il = rowSum > 0 ? (c / rowSum) * lineLen : 0
      if (il > 0 && bw > 0) ar = Math.max(ar, Math.max(bw / il, il / bw))
    }
    return ar
  }

  function layout(rem: [string, number][], cx: number, cy: number, cw: number, ch: number) {
    if (rem.length === 0) return
    const remTotal = rem.reduce((s, [, c]) => s + c, 0)
    if (remTotal === 0) return
    const isWide  = cw >= ch
    const lineLen = isWide ? ch : cw
    const bandLen = isWide ? cw : ch
    let row: [string, number][] = []
    let i = 0
    for (; i < rem.length; i++) {
      const test = [...row, rem[i]]
      if (row.length === 0 ||
          worstAR(test.map(([,c])=>c), lineLen, bandLen, remTotal)
          <= worstAR(row.map(([,c])=>c), lineLen, bandLen, remTotal)) {
        row = test
      } else break
    }
    const rowSum = row.reduce((s, [, c]) => s + c, 0)
    const bw     = (rowSum / remTotal) * bandLen
    let off = isWide ? cy : cx
    for (const [stage, count] of row) {
      const il = (count / rowSum) * lineLen
      if (isWide) { result.push({ stage, count, x: cx,     y: off, w: bw, h: il }); off += il }
      else        { result.push({ stage, count, x: off, y: cy,     w: il, h: bw }); off += il }
    }
    if (isWide) layout(rem.slice(row.length), cx + bw, cy, cw - bw, ch)
    else        layout(rem.slice(row.length), cx, cy + bw, cw, ch - bw)
  }

  layout(items, x, y, w, h)
  return result
}

function ratioColor(val: number | null | undefined): string {
  if (val == null) return 'var(--th-text-dim)'
  if (val >= 80) return C.green
  if (val >= 60) return '#78c97e'
  if (val >= 40) return C.yellow
  if (val >= 20) return '#f59e0b'
  if (val >   0) return C.red
  return 'var(--th-text-dim)'
}

// Columns that represent bad outcomes (white→red scale)
const MATRIX_DROP_COLS = new Set(['no_show','appointment_cancelled','rejected_offer','contract_rejected','cancelled_deal'])

function matrixCellBg(colKey: string, pct: number | null | undefined): string {
  if (pct == null || pct <= 0) return 'transparent'
  const isDropOff = MATRIX_DROP_COLS.has(colKey)
  // 12% min tint (so tiny rates show as tiles) → 60% max (text stays readable)
  const intensity = 0.12 + Math.min(pct / 65, 1) * 0.48
  return isDropOff
    ? `rgba(237,31,36,${intensity.toFixed(3)})`
    : `rgba(67,183,73,${intensity.toFixed(3)})`
}


// Matrix tooltip natural-language maps
const MATRIX_FROM_NOUN: Record<string, string> = {
  lead:                     'leads',
  appointment_set:          'set appointments',
  appointment_held:         'held appointments',
  live_transfer_successful: 'live transfers',
  offer_made:               'offers',
  contract_sent:            'sent contracts',
  contract_signed:          'signed contracts',
}
const MATRIX_TO_VERB: Record<string, string> = {
  appointment_set:          'booked an appointment',
  appointment_held:         'held their appointment',
  no_show:                  'no-showed',
  appointment_cancelled:    'cancelled',
  live_transfer_successful: 'converted to a live transfer',
  offer_made:               'got an offer',
  rejected_offer:           'rejected the offer',
  contract_sent:            'got a contract sent',
  contract_rejected:        'rejected the contract',
  contract_signed:          'signed a contract',
  closed_deal:              'closed the deal',
  cancelled_deal:           'were cancelled',
}

// ── Positive / negative KPI sets ─────────────────────────────────────────────

const POSITIVE_KPIS = [
  { key: 'lead_assigned',            label: 'Lead Assigned'  },
  { key: 'live_transfer_successful', label: 'Live Trans. ✓'  },
  { key: 'appointment_set',          label: 'Appt Set'       },
  { key: 'appointment_held',         label: 'Appt Held'      },
  { key: 'offer_made',               label: 'Offer Made'     },
  { key: 'contract_sent',            label: 'Contract Sent'  },
  { key: 'contract_signed',          label: 'Signed'         },
  { key: 'closed_deal',              label: 'Closed'         },
]

const NEGATIVE_KPIS = [
  { key: 'live_transfer_unsuccessful', label: 'Live Trans. ✗'  },
  { key: 'no_show',                    label: 'No Show'        },
  { key: 'appointment_cancelled',      label: 'Appt Cancelled' },
  { key: 'rejected_offer',             label: 'Rej. Offer'     },
  { key: 'contract_rejected',          label: 'Contract Rej.'  },
  { key: 'cancelled_deal',             label: 'Cancelled'      },
]

// ── Funnel config ─────────────────────────────────────────────────────────────

const PIPELINE_ROWS: { key: string; label: string; color: string; denominator: string }[] = [
  { key: 'lead',                      label: 'Lead',               color: C.blue,   denominator: 'lead'             },
  { key: 'lead_assigned',             label: 'Lead Assigned',      color: C.blue,   denominator: 'lead'             },
  { key: 'live_transfer_successful',  label: 'Live Transfer ✓',    color: C.green,  denominator: 'lead'             },
  { key: 'live_transfer_unsuccessful',label: 'Live Transfer ✗',    color: C.red,    denominator: 'lead'             },
  { key: 'appointment_set',           label: 'Appointment Set',    color: C.blue,   denominator: 'lead'             },
  { key: 'appointment_held',          label: 'Appointment Held',   color: C.blue,   denominator: 'appointment_set'  },
  { key: 'no_show',                   label: 'No Show',            color: C.red,    denominator: 'appointment_set'  },
  { key: 'appointment_cancelled',     label: 'Appt Cancelled',     color: '#64748b',denominator: 'appointment_set'  },
  { key: 'offer_made',                label: 'Offer Made',         color: C.blue,   denominator: 'appointment_set'  },
  { key: 'rejected_offer',            label: 'Offer Rejected',     color: C.red,    denominator: 'offer_made'       },
  { key: 'contract_sent',             label: 'Contract Sent',      color: C.blue,   denominator: 'offer_made'       },
  { key: 'contract_rejected',         label: 'Contract Rejected',  color: C.red,    denominator: 'contract_sent'    },
  { key: 'contract_signed',           label: 'Contract Signed',    color: C.blue,   denominator: 'contract_sent'    },
  { key: 'cancelled_deal',            label: 'Cancelled Deal',     color: C.red,    denominator: 'contract_signed'  },
  { key: 'closed_deal',               label: 'Closed Deal',        color: C.green,  denominator: 'contract_signed'  },
]

// ── Key ratios ────────────────────────────────────────────────────────────────

const KEY_RATIOS = [
  { from: 'lead',             to: 'appointment_set',  label: 'Lead to Appt Set'  },
  { from: 'appointment_set',  to: 'appointment_held', label: 'Appt Set to Held'  },
  { from: 'appointment_held', to: 'offer_made',       label: 'Held to Offer'     },
  { from: 'offer_made',       to: 'contract_signed',  label: 'Offer to Signed'   },
  { from: 'contract_signed',  to: 'closed_deal',      label: 'Signed to Closed'  },
]

// ── Full conversion matrix ────────────────────────────────────────────────────

const MATRIX_COLS = [
  { key: 'appointment_set',          label: 'Appt Set'     },
  { key: 'appointment_held',         label: 'Appt Held'    },
  { key: 'no_show',                  label: 'No-Show'      },
  { key: 'appointment_cancelled',    label: 'Appt Cancel'  },
  { key: 'live_transfer_successful', label: 'Live Trans.'  },
  { key: 'offer_made',               label: 'Offer Made'   },
  { key: 'rejected_offer',           label: 'Rej. Offer'   },
  { key: 'contract_sent',            label: 'Cont. Sent'   },
  { key: 'contract_rejected',        label: 'Cont. Rej.'   },
  { key: 'contract_signed',          label: 'Signed'       },
  { key: 'closed_deal',              label: 'Closed'       },
  { key: 'cancelled_deal',           label: 'Cancelled'    },
]

const MATRIX_ROWS: { key: string; label: string; valid: Set<string> }[] = [
  { key: 'lead',                   label: 'Lead',           valid: new Set(['appointment_set','appointment_held','no_show','appointment_cancelled','live_transfer_successful','offer_made','rejected_offer','contract_sent','contract_rejected','contract_signed','closed_deal','cancelled_deal']) },
  { key: 'appointment_set',        label: 'Appt Set',       valid: new Set(['appointment_held','no_show','appointment_cancelled','offer_made','rejected_offer','contract_sent','contract_rejected','contract_signed','closed_deal','cancelled_deal']) },
  { key: 'appointment_held',       label: 'Appt Held',      valid: new Set(['offer_made','rejected_offer','contract_sent','contract_signed','contract_rejected','closed_deal','cancelled_deal']) },
  { key: 'live_transfer_successful', label: 'Live Transfer', valid: new Set(['offer_made','rejected_offer','contract_sent','contract_signed','contract_rejected','closed_deal','cancelled_deal']) },
  { key: 'offer_made',             label: 'Offer Made',     valid: new Set(['rejected_offer','contract_sent','contract_signed','contract_rejected','closed_deal','cancelled_deal']) },
  { key: 'rejected_offer',         label: 'Rej. Offer',     valid: new Set(['contract_sent','contract_signed','closed_deal','cancelled_deal']) },
  { key: 'contract_sent',          label: 'Cont. Sent',     valid: new Set(['contract_rejected','contract_signed','closed_deal','cancelled_deal']) },
  { key: 'contract_rejected',      label: 'Cont. Rejected', valid: new Set(['contract_signed','closed_deal','cancelled_deal']) },
  { key: 'contract_signed',        label: 'Cont. Signed',   valid: new Set(['closed_deal','cancelled_deal']) },
  { key: 'closed_deal',            label: 'Closed Deal',    valid: new Set(['cancelled_deal']) },
]

// ── Speed to KPI config — all forward pairs ───────────────────────────────────

const FUNNEL_STAGES = [
  { key: 'lead',                     label: 'Lead'             },
  { key: 'lead_assigned',            label: 'Lead Assigned'    },
  { key: 'live_transfer_successful', label: 'Live Transfer'    },
  { key: 'appointment_set',          label: 'Appt Set'         },
  { key: 'appointment_held',         label: 'Appt Held'        },
  { key: 'offer_made',               label: 'Offer Made'       },
  { key: 'contract_sent',            label: 'Contract Sent'    },
  { key: 'contract_signed',          label: 'Contract Signed'  },
  { key: 'closed_deal',              label: 'Closed Deal'      },
]

const FROM_COLORS = ['#7c3aed', C.blue, '#06b6d4', '#0891b2', C.yellow, '#f97316', '#10b981', C.green, '#226F26']


const SPEED_STEPS = FUNNEL_STAGES.flatMap((from, i) =>
  FUNNEL_STAGES.slice(i + 1).map(to => ({
    fromKey:   from.key,
    fromLabel: from.label,
    toKey:     to.key,
    toLabel:   to.label,
    key:       `${from.key}→${to.key}`,
    label:     `${from.label} → ${to.label}`,
    color:     FROM_COLORS[i] ?? C.blue,
  }))
)

type RatioData = { pct: number; from: number; to: number }

// ── Stage Volume: colour config ───────────────────────────────────────────────
const SV_GROUPS = [
  { id: 'blue',   color: '#1F65A8', label: 'Outreach',   test: (s: string) => /lead|responded|attempted|acq contacted|ai agent/i.test(s) },
  { id: 'purple', color: '#6B3FC4', label: 'Nurture',    test: (s: string) => /nurture|perseverant/i.test(s) },
  { id: 'amber',  color: '#FCAF17', label: 'Pipeline',   test: (s: string) => /appointment|negotiat|offer made|contract sent/i.test(s) },
  { id: 'green',  color: '#43B749', label: 'Signed',     test: (s: string) => /contract signed/i.test(s) },
  { id: 'red',    color: '#C4161A', label: 'No-Show',    test: (s: string) => /no.?show/i.test(s) },
  { id: 'grey',   color: '#8A96A6', label: 'Dead / DND', test: (s: string) => /\bdead\b|dnd/i.test(s) },
]
function svGroupId(stage: string): string { return SV_GROUPS.find(g => g.test(stage))?.id ?? 'other' }
function svColor(stage: string): string   { return SV_GROUPS.find(g => g.test(stage))?.color ?? '#6B7280' }
function shortenStage(s: string): string {
  return s
    .replace(/6\s*Month\s*Nurture/gi, '6M')
    .replace(/12\s*Month\s*Nurture/gi, '12M')
    .replace(/3\s*Month\s*Nurture/gi, '3M')
    .replace(/Perseverant/gi, 'Persev.')
    .replace(/\s*[-–]\s*/g, ' · ')
    .replace(/\bPrice\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

// ── CountUp component ─────────────────────────────────────────────────────────

function CountUp({ value, duration = 900, decimals = 0, suffix = '', delay = 0 }: { value: number; duration?: number; decimals?: number; suffix?: string; delay?: number }) {
  const [display, setDisplay] = useState(0)
  const prevRef = useRef(0)
  useEffect(() => {
    const factor = Math.pow(10, decimals)
    const start = prevRef.current
    const end = value
    prevRef.current = value
    if (start === end) return
    let startTime: number | null = null
    let raf: number
    function frame(ts: number) {
      if (!startTime) startTime = ts
      const p = Math.min((ts - startTime) / duration, 1)
      const eased = 1 - Math.pow(1 - p, 3)
      setDisplay(Math.round((start + (end - start) * eased) * factor))
      if (p < 1) raf = requestAnimationFrame(frame)
    }
    const timer = setTimeout(() => { raf = requestAnimationFrame(frame) }, delay)
    return () => { clearTimeout(timer); cancelAnimationFrame(raf) }
  }, [value, duration, decimals, delay])
  const factor = Math.pow(10, decimals)
  return <>{(display / factor).toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}{suffix}</>
}

// ── Odometer components ───────────────────────────────────────────────────────

function OdometerDigit({ target, delay }: { target: number; delay: number }) {
  const [pos, setPos] = useState(0)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setPos(target), delay)
    return () => { if (timerRef.current) clearTimeout(timerRef.current) }
  }, [target, delay])
  return (
    <span style={{ display: 'inline-block', overflow: 'hidden', height: '1em', lineHeight: '1em', verticalAlign: 'top', background: 'transparent' }}>
      <span style={{
        display: 'flex', flexDirection: 'column',
        transform: `translateY(-${pos * 10}%)`,
        transition: 'transform 1.6s cubic-bezier(0.34, 1.2, 0.64, 1)',
        willChange: 'transform',
        background: 'transparent',
      }}>
        {[0,1,2,3,4,5,6,7,8,9].map(d => (
          <span key={d} style={{ display: 'block', height: '1em', lineHeight: '1em', textAlign: 'center' }}>{d}</span>
        ))}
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
    <span style={{ display: 'inline-flex', alignItems: 'flex-start', fontSize, fontWeight: 800, color, lineHeight: 1, letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums', textShadow: glow ? `0 0 20px ${glow}60` : undefined }} className="kpi-odometer">
      {chars.map((ch, i) => {
        if (!/\d/.test(ch)) return <span key={i} style={{ display: 'inline-block', opacity: 0.5, alignSelf: 'center' }}>{ch}</span>
        const myIdx = digitIdx++
        // rightmost digit rolls first (smallest delay), leftmost last
        const delay = (totalDigits - 1 - myIdx) * 130 + 250
        return <OdometerDigit key={i} target={parseInt(ch)} delay={delay} />
      })}
    </span>
  )
}

// ── Sparkline component ───────────────────────────────────────────────────────

function Sparkline({ data, color, height = 32, width = 80, interactive = false, dates }: {
  data: number[]; color: string; height?: number; width?: number; interactive?: boolean; dates?: string[]
}) {
  const [crossIdx, setCrossIdx] = useState<number | null>(null)

  if (!data.length || data.every(v => v === 0)) return null
  const max = Math.max(...data, 1)
  const pts = data.map((v, i) => {
    const x = (i / Math.max(data.length - 1, 1)) * width
    const y = height - (v / max) * (height - 2) - 1
    return { x: parseFloat(x.toFixed(1)), y: parseFloat(y.toFixed(1)) }
  })
  const ptStr = pts.map(p => `${p.x},${p.y}`).join(' ')
  const area = `0,${height} ` + ptStr + ` ${width},${height}`
  const gradId = `sg${color.replace(/[^a-zA-Z0-9]/g, '')}`

  function handleMouseMove(e: React.MouseEvent<SVGSVGElement>) {
    if (!interactive) return
    const rect = e.currentTarget.getBoundingClientRect()
    const svgX = ((e.clientX - rect.left) / rect.width) * width
    const idx = Math.max(0, Math.min(data.length - 1, Math.round((svgX / width) * (data.length - 1))))
    setCrossIdx(idx)
  }

  const cp = crossIdx != null ? pts[crossIdx] : null
  const ttX = cp ? Math.min(Math.max(cp.x - 24, 0), width - 52) : 0
  const ttY = cp ? Math.max(cp.y - 22, 2) : 2

  return (
    <svg width={width} height={height} style={{ display: 'block', overflow: 'visible', cursor: interactive ? 'crosshair' : 'default' }}
      onMouseMove={handleMouseMove} onMouseLeave={() => setCrossIdx(null)}>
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
          <rect x={ttX} y={ttY} width={52} height={16} rx={3} fill="rgba(7,11,17,0.92)" stroke={`${color}40`} strokeWidth="0.5" />
          <text x={ttX + 4} y={ttY + 11} fontSize="8" fill={color} fontWeight="600">
            {dates?.[crossIdx!] ? dates[crossIdx!].slice(5) : `D${crossIdx!+1}`}: {data[crossIdx!]}
          </text>
        </>
      )}
    </svg>
  )
}

// ── BorderBeam component ──────────────────────────────────────────────────────

function BorderBeam({ accent, delay }: { accent: string; delay: number }) {
  return (
    <div className="border-beam" style={{
      position: 'absolute', width: '200%', height: '200%', top: '-50%', left: '-50%',
      background: `conic-gradient(from 0deg, transparent 0%, transparent 72%, ${accent}00 77%, ${accent}99 81%, #ffffff88 83%, ${accent}99 85%, ${accent}00 90%, transparent 100%)`,
      animation: `border-spin 9.6s ${delay}s linear infinite`,
      pointerEvents: 'none', zIndex: 0,
    }} />
  )
}


// ── Main component ────────────────────────────────────────────────────────────

export default function AcqFunnelClient({ kpiEvents, callLogs, smsLogs, reps, speedGoals, repTargets, pinnedSpeedKeys }: Props) {
  const pinnedSpeed = new Set(pinnedSpeedKeys.length > 0 ? pinnedSpeedKeys : DEFAULT_SPEED_KEYS)
  const [period,        setPeriod]        = useState<DatePeriod>('all')
  const [customFrom,    setCustomFrom]    = useState('')
  const [customTo,      setCustomTo]      = useState('')
  const [selectedRep,   setSelectedRep]   = useState<string | null>(null)
  const [leadSource,    setLeadSource]    = useState('')
  const [netKpi,        setNetKpi]        = useState(false)
  const [showAllSpeed,  setShowAllSpeed]  = useState(false)
  const [selectedStage, setSelectedStage] = useState<string>(FUNNEL_STAGES[0].key)
  const [stageAnimKey,  setStageAnimKey]  = useState(0)
  const [hoveredToKey,  setHoveredToKey]  = useState<string | null>(null)
  const [callRepType,   setCallRepType]   = useState<'all' | 'acq' | 'fus'>('all')
  const [callSource,    setCallSource]    = useState<'all' | 'project_blue'>('all')
  const [mounted,           setMounted]           = useState(false)
  const [isLight,           setIsLight]           = useState(false)
  const [hoveredStage,      setHoveredStage]      = useState<string | null>(null)
  const [ratioHoverStages,  setRatioHoverStages]  = useState<string[] | null>(null)
  const [focusedGroup,      setFocusedGroup]      = useState<string | null>(null)
  const [hoveredSvStage,    setHoveredSvStage]    = useState<string | null>(null)
  const svPrevCountsRef = useRef<Map<string, number>>(new Map())
  const [hoveredCard,       setHoveredCard]       = useState<number | null>(null)
  const [repDropOpen,       setRepDropOpen]       = useState(false)
  const [hoveredRepRow,     setHoveredRepRow]     = useState<string | null>(null)
  const [hoveredCallRow,    setHoveredCallRow]    = useState<string | null>(null)
  const repDropRef  = useRef<HTMLDivElement>(null)
  const funnelRef   = useRef<HTMLDivElement>(null)
  const [funnelVisible, setFunnelVisible] = useState(false)
  const svRef       = useRef<HTMLDivElement>(null)
  const [svVisible,     setSvVisible]     = useState(false)
  const ratiosRef   = useRef<HTMLDivElement>(null)
  const [ratiosVisible, setRatiosVisible] = useState(false)
  const matrixRef   = useRef<HTMLDivElement>(null)
  const [matrixVisible, setMatrixVisible] = useState(false)
  const [keyPathStep,   setKeyPathStep]   = useState(-1)
  const keyPathRunRef = useRef(false)
  const [hoveredCell,   setHoveredCell]   = useState<{ rowKey: string; colKey: string } | null>(null)
  const repRef      = useRef<HTMLDivElement>(null)
  const [repVisible,    setRepVisible]    = useState(false)
  const repLoadedRef  = useRef(false)
  const posKpiRef   = useRef<HTMLDivElement>(null)
  const [posKpiVisible, setPosKpiVisible] = useState(false)
  const negKpiRef   = useRef<HTMLDivElement>(null)
  const [negKpiVisible, setNegKpiVisible] = useState(false)
  const [hoveredPosAgent, setHoveredPosAgent] = useState<string | null>(null)
  const [hoveredNegAgent, setHoveredNegAgent] = useState<string | null>(null)
  const qualRef   = useRef<HTMLDivElement>(null)
  const [qualVisible,    setQualVisible]    = useState(false)
  const [hoveredQualRow, setHoveredQualRow] = useState<string | null>(null)
  const lsaRef    = useRef<HTMLDivElement>(null)
  const [lsaVisible,     setLsaVisible]     = useState(false)
  const [hoveredLsaRow,  setHoveredLsaRow]  = useState<string | null>(null)

  useEffect(() => {
    const root = document.documentElement
    const check = () => setIsLight(root.getAttribute('data-theme') === 'light')
    check()
    const obs = new MutationObserver(check)
    obs.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [])
  const ts = useCallback((shadow: string) => isLight ? 'none' : shadow, [isLight])
  const dc = useCallback((color: string): string => {
    if (!isLight) return color
    const map: Record<string, string> = {
      [C.blue]:   'var(--th-blue-text)',
      [C.green]:  'var(--th-green-text)',
      [C.yellow]: 'var(--th-yellow-text)',
      [C.red]:    'var(--th-red-text)',
    }
    return map[color] ?? color
  }, [isLight])

  useEffect(() => { const t = setTimeout(() => setMounted(true), 60); return () => clearTimeout(t) }, [])

  useEffect(() => {
    const el = funnelRef.current
    if (!el) return
    const obs = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) { setFunnelVisible(true); obs.disconnect() } },
      { threshold: 0.15 },
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  useEffect(() => {
    const el = svRef.current
    if (!el) return
    const obs = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) { setSvVisible(true); obs.disconnect() } },
      { threshold: 0.1 },
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  useEffect(() => {
    const el = ratiosRef.current
    if (!el) return
    const obs = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) { setRatiosVisible(true); obs.disconnect() } },
      { threshold: 0.15 },
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  useEffect(() => {
    const el = matrixRef.current
    if (!el) return
    const obs = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) { setMatrixVisible(true); obs.disconnect() } },
      { threshold: 0.1 },
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  const runKeyPath = useCallback(() => {
    if (keyPathRunRef.current) return
    keyPathRunRef.current = true
    const STEPS = 5
    for (let i = 0; i < STEPS; i++) {
      setTimeout(() => setKeyPathStep(i), i * 1400)
    }
    setTimeout(() => { setKeyPathStep(-1); keyPathRunRef.current = false }, STEPS * 1400 + 1400)
  }, [])

  useEffect(() => {
    if (!matrixVisible) return
    // max diagonal = (MATRIX_ROWS.length - 1) + (MATRIX_COLS.length - 1) = ~17 → ~680ms + 350ms tile = 1030ms; add buffer
    const t = setTimeout(() => runKeyPath(), 5200)
    return () => clearTimeout(t)
  }, [matrixVisible, runKeyPath])

  useEffect(() => {
    const el = repRef.current
    if (!el) return
    const obs = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) { setRepVisible(true); repLoadedRef.current = true; obs.disconnect() } },
      { threshold: 0.1 },
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  useEffect(() => {
    const el = posKpiRef.current; if (!el) return
    const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setPosKpiVisible(true); obs.disconnect() } }, { threshold: 0.1 })
    obs.observe(el); return () => obs.disconnect()
  }, [])

  useEffect(() => {
    const el = negKpiRef.current; if (!el) return
    const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNegKpiVisible(true); obs.disconnect() } }, { threshold: 0.1 })
    obs.observe(el); return () => obs.disconnect()
  }, [])

  useEffect(() => {
    const el = qualRef.current; if (!el) return
    const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setQualVisible(true); obs.disconnect() } }, { threshold: 0.1 })
    obs.observe(el); return () => obs.disconnect()
  }, [])

  useEffect(() => {
    const el = lsaRef.current; if (!el) return
    const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setLsaVisible(true); obs.disconnect() } }, { threshold: 0.1 })
    obs.observe(el); return () => obs.disconnect()
  }, [])

  useEffect(() => {
    function h(e: MouseEvent) { if (repDropRef.current && !repDropRef.current.contains(e.target as Node)) setRepDropOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  // User id → full name map (for call/sms log attribution)
  const userIdToName = useMemo(() =>
    new Map(reps.map(r => [r.id, r.full_name]))
  , [reps])

  // Distinct rep names from kpi_events (for filter pills)
  const acqReps = useMemo(() => {
    const acqFusNames = new Set(
      reps.filter(r => r.agent_type === 'acq' || r.agent_type === 'fus').map(r => r.full_name)
    )
    const names = new Set<string>()
    for (const e of kpiEvents) {
      const name = getRepName(e)
      if (name !== 'Unknown' && acqFusNames.has(name)) names.add(name)
    }
    return [...names].sort()
  }, [kpiEvents, reps])

  // Distinct lead sources from lead events
  const allLeadSources = useMemo(() =>
    [...new Set(kpiEvents.filter(e => e.kpi_name === 'lead' && e.lead_source).map(e => e.lead_source as string))].sort()
  , [kpiEvents])

  // Net KPI: collect contact_ids whose 'lead' event occurred_at is in period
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
      if (selectedRep && getRepName(e) !== selectedRep) return false
      if (leadSource  && e.lead_source !== leadSource)  return false
      const d = new Date(e.occurred_at)
      if (from && d < from) return false
      if (to   && d > to)   return false
      if (netKpiContactIds && !netKpiContactIds.has(e.contact_id)) return false
      return true
    })
  }, [kpiEvents, period, customFrom, customTo, selectedRep, leadSource, netKpiContactIds])

  // Stage counts (unique contacts per kpi_name)
  const counts = useMemo(() => {
    return Object.fromEntries(PIPELINE_ROWS.map(r => [r.key, uniqueAt(filtered, r.key)]))
  }, [filtered])

  // Daily sparkline data for stat cards
  const sparklines = useMemo(() => {
    const { from, to } = periodBounds(period, customFrom, customTo)
    const start = from ?? new Date(Date.now() - 29 * 86_400_000)
    const end   = to   ?? new Date()
    const dateKeys: string[] = []
    const cur = new Date(start); cur.setHours(0, 0, 0, 0)
    const endDay = new Date(end); endDay.setHours(23, 59, 59, 999)
    while (cur <= endDay) { dateKeys.push(cur.toISOString().slice(0, 10)); cur.setDate(cur.getDate() + 1) }
    const keys = ['lead', 'appointment_set', 'contract_signed', 'closed_deal'] as const
    const result = {} as Record<string, { values: number[]; dates: string[] }>
    for (const k of keys) {
      const map = new Map<string, number>()
      for (const e of filtered) {
        if (e.kpi_name !== k) continue
        const d = e.occurred_at.slice(0, 10)
        map.set(d, (map.get(d) ?? 0) + 1)
      }
      result[k] = { values: dateKeys.map(d => map.get(d) ?? 0), dates: dateKeys }
    }
    return result
  }, [filtered, period, customFrom, customTo])

  const leadCount   = Math.max(counts['lead'] ?? 0, 1)
  const totalProfit = filtered
    .filter(e => e.kpi_name === 'closed_deal' && e.potential_profit != null)
    .reduce((sum, e) => sum + (e.potential_profit ?? 0), 0)

  // All conversion ratios
  const allRatios = useMemo(() => {
    const result: Record<string, RatioData | null> = {}
    for (const row of MATRIX_ROWS) {
      const fromSet = new Set(filtered.filter(e => e.kpi_name === row.key).map(e => e.contact_id))
      for (const col of MATRIX_COLS) {
        const k = `${row.key}→${col.key}`
        if (!row.valid.has(col.key) || fromSet.size === 0) { result[k] = null; continue }
        const toSet = new Set(
          filtered.filter(e => e.kpi_name === col.key && fromSet.has(e.contact_id)).map(e => e.contact_id)
        )
        result[k] = { pct: (toSet.size / fromSet.size) * 100, from: fromSet.size, to: toSet.size }
      }
    }
    return result
  }, [filtered])

  // Only acq/fus reps are shown in the breakdown table
  const acqFusNames = useMemo(() =>
    new Set(reps.filter(r => r.agent_type === 'acq' || r.agent_type === 'fus').map(r => r.full_name))
  , [reps])

  const repNameToType = useMemo(() =>
    new Map(reps.map(r => [r.full_name, r.agent_type]))
  , [reps])

  // Rep breakdown
  const repRows = useMemo(() => {
    type R = { leads: Set<string>; apptSetTo: Set<string>; apptSetBy: Set<string>; apptHeld: Set<string>; offers: Set<string>; signed: Set<string>; closed: Set<string> }
    const ensure = (map: Map<string, R>, name: string) => {
      if (!map.has(name)) map.set(name, { leads: new Set(), apptSetTo: new Set(), apptSetBy: new Set(), apptHeld: new Set(), offers: new Set(), signed: new Set(), closed: new Set() })
      return map.get(name)!
    }
    const map = new Map<string, R>()
    for (const e of filtered) {
      const name = getRepName(e)
      if (e.kpi_name === 'lead') {
        if (acqFusNames.has(name)) ensure(map, name).leads.add(e.contact_id)
      }
      if (e.kpi_name === 'appointment_set') {
        // who the appt was set FOR (new column, fallback to acq_manager)
        const acqName = e.appt_set_for ?? e.acq_manager
        if (acqName && acqFusNames.has(acqName)) ensure(map, acqName).apptSetTo.add(e.contact_id)
        // who set the appt (new column, fallback to fus / acq_lead_manager)
        const fusName = e.appt_set_by ?? e.fus ?? e.acq_lead_manager
        if (fusName && acqFusNames.has(fusName)) ensure(map, fusName).apptSetBy.add(e.contact_id)
      }
      if (e.kpi_name === 'appointment_held') { if (acqFusNames.has(name)) ensure(map, name).apptHeld.add(e.contact_id) }
      if (e.kpi_name === 'offer_made')       { if (acqFusNames.has(name)) ensure(map, name).offers.add(e.contact_id) }
      if (e.kpi_name === 'contract_signed')  { if (acqFusNames.has(name)) ensure(map, name).signed.add(e.contact_id) }
      if (e.kpi_name === 'closed_deal')      { if (acqFusNames.has(name)) ensure(map, name).closed.add(e.contact_id) }
    }
    return Array.from(map.entries())
      .map(([name, d]) => ({
        name,
        agentType: repNameToType.get(name) ?? null,
        leads: d.leads.size, apptSetTo: d.apptSetTo.size, apptSetBy: d.apptSetBy.size,
        apptHeld: d.apptHeld.size, offers: d.offers.size,
        signed: d.signed.size, closed: d.closed.size,
        conv: d.leads.size > 0 ? (d.closed.size / d.leads.size * 100).toFixed(1) + '%' : '0%',
      }))
      .sort((a, b) => b.closed - a.closed || b.leads - a.leads)
  }, [filtered, acqFusNames])

  // Call performance metrics per rep
  const perfRows = useMemo(() => {
    const { from, to } = periodBounds(period, customFrom, customTo)

    const getLogRep = (log: { user_id: string | null; ghl_user_name: string | null }): string | null => {
      if (log.user_id) { const n = userIdToName.get(log.user_id); if (n) return n }
      return log.ghl_user_name ?? null
    }

    type RepStats = {
      talkSec: number; total: number; outbound: number; inbound: number
      completed: number; voicemail: number; noAnswer: number; busy: number
      contacts: Set<string>
    }
    const map = new Map<string, RepStats>()

    const isProjectBlue = (c: CallLog) =>
      c.message_type_string === 'TYPE_CUSTOM_CALL' && (c.attachments ?? '').includes('supabase')

    for (const c of callLogs) {
      const d = new Date(c.occurred_at)
      if (from && d < from) continue
      if (to   && d > to)   continue
      if (callSource === 'project_blue' && !isProjectBlue(c)) continue
      const repName = getLogRep(c)
      if (!repName) continue
      if (selectedRep && repName !== selectedRep) continue
      if (!map.has(repName)) map.set(repName, { talkSec: 0, total: 0, outbound: 0, inbound: 0, completed: 0, voicemail: 0, noAnswer: 0, busy: 0, contacts: new Set() })
      const r = map.get(repName)!
      r.total    += 1
      r.talkSec  += c.duration_sec ?? 0
      if (c.direction === 'outbound') r.outbound += 1
      if (c.direction === 'inbound')  r.inbound  += 1
      if (c.status === 'completed')   r.completed += 1
      if (c.status === 'voicemail')   r.voicemail += 1
      if (c.status === 'no_answer')   r.noAnswer  += 1
      if (c.status === 'busy')        r.busy      += 1
      if (c.contact_id) r.contacts.add(c.contact_id)
    }

    return [...map.entries()].map(([agent, r]) => ({
      agent,
      talkSec:        r.talkSec,
      total:          r.total,
      outbound:       r.outbound,
      inbound:        r.inbound,
      completed:      r.completed,
      voicemail:      r.voicemail,
      noAnswer:       r.noAnswer,
      busy:           r.busy,
      uniqueContacts: r.contacts.size,
      avgDurSec:      r.total > 0 ? Math.round(r.talkSec / r.total) : 0,
    })).sort((a, b) => b.total - a.total || b.uniqueContacts - a.uniqueContacts)
  }, [callLogs, userIdToName, period, customFrom, customTo, selectedRep, callSource])

  // SMS activity stats (no rep attribution — company-wide)
  const smsStats = useMemo(() => {
    const { from, to } = periodBounds(period, customFrom, customTo)
    let outbound = 0, inbound = 0
    const contacts = new Set<string>()
    const byDay = new Map<string, { out: number; inn: number }>()

    for (const s of smsLogs) {
      const d = new Date(s.occurred_at)
      if (from && d < from) continue
      if (to   && d > to)   continue
      if (s.direction === 'outbound') outbound++
      else                            inbound++
      if (s.contact_id) contacts.add(s.contact_id)
      const dayKey = d.toISOString().slice(0, 10)
      if (!byDay.has(dayKey)) byDay.set(dayKey, { out: 0, inn: 0 })
      const slot = byDay.get(dayKey)!
      if (s.direction === 'outbound') { slot.out++ } else { slot.inn++ }
    }

    const days = [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-30)
      .map(([date, v]) => ({ date, ...v }))

    return { outbound, inbound, total: outbound + inbound, uniqueContacts: contacts.size, days }
  }, [smsLogs, period, customFrom, customTo])

  // Contact rate — leads that have any call or SMS activity
  const contactRate = useMemo(() => {
    const { from, to } = periodBounds(period, customFrom, customTo)

    // All contact_ids with any call or SMS activity in the period
    const contacted = new Set<string>()
    for (const c of callLogs) {
      if (!c.contact_id) continue
      const d = new Date(c.occurred_at)
      if (from && d < from) continue
      if (to   && d > to)   continue
      contacted.add(c.contact_id)
    }
    for (const s of smsLogs) {
      if (!s.contact_id) continue
      const d = new Date(s.occurred_at)
      if (from && d < from) continue
      if (to   && d > to)   continue
      contacted.add(s.contact_id)
    }

    // Leads in the filtered set
    const leadContactIds = new Set(filtered.filter(e => e.kpi_name === 'lead').map(e => e.contact_id))
    const total = leadContactIds.size
    if (total === 0) return { rate: 0, contacted: 0, total: 0 }

    let contactedLeads = 0
    for (const id of leadContactIds) {
      if (contacted.has(id)) contactedLeads++
    }

    return { rate: (contactedLeads / total) * 100, contacted: contactedLeads, total }
  }, [filtered, callLogs, smsLogs, period, customFrom, customTo])

  // Speed to first contact — outbound only, time from lead arrival to first outbound touch
  const speedToFirstContact = useMemo(() => {
    // Build map: contact_id → earliest outbound occurred_at (ms)
    const firstOutbound = new Map<string, number>()
    for (const c of callLogs) {
      if (!c.contact_id || c.direction !== 'outbound') continue
      const t = new Date(c.occurred_at).getTime()
      const prev = firstOutbound.get(c.contact_id)
      if (prev === undefined || t < prev) firstOutbound.set(c.contact_id, t)
    }
    for (const s of smsLogs) {
      if (!s.contact_id || s.direction !== 'outbound') continue
      const t = new Date(s.occurred_at).getTime()
      const prev = firstOutbound.get(s.contact_id)
      if (prev === undefined || t < prev) firstOutbound.set(s.contact_id, t)
    }

    // For each lead in filtered, compute delta to first outbound after lead arrived
    const deltas: number[] = []
    for (const e of filtered) {
      if (e.kpi_name !== 'lead') continue
      const leadTime = new Date(e.occurred_at).getTime()
      const outboundTime = firstOutbound.get(e.contact_id)
      if (outboundTime === undefined || outboundTime < leadTime) continue
      deltas.push((outboundTime - leadTime) / 3600000) // ms → hours
    }

    if (deltas.length === 0) return { avgHours: null, medHours: null, count: 0, total: new Set(filtered.filter(e => e.kpi_name === 'lead').map(e => e.contact_id)).size }

    const avg = deltas.reduce((a, b) => a + b, 0) / deltas.length
    const sorted = [...deltas].sort((a, b) => a - b)
    const mid = Math.floor(sorted.length / 2)
    const med = sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2

    return { avgHours: avg, medHours: med, count: deltas.length, total: new Set(filtered.filter(e => e.kpi_name === 'lead').map(e => e.contact_id)).size }
  }, [filtered, callLogs, smsLogs])


  // Per-agent KPI matrix
  const agentKpiMatrix = useMemo(() => {
    const result = new Map<string, Map<string, number>>()
    for (const e of filtered) {
      const name = getRepName(e)
      if (!result.has(name)) result.set(name, new Map())
      const m = result.get(name)!
      m.set(e.kpi_name, (m.get(e.kpi_name) ?? 0) + 1)
    }
    return result
  }, [filtered])

  const matrixAgents = useMemo(() =>
    [...new Set(filtered.map(e => getRepName(e)))]
      .filter(name => { const t = repNameToType.get(name); return t === 'acq' || t === 'fus' })
      .sort()
  , [filtered, repNameToType])

  const posKpiMaxes = useMemo(() => {
    const m = new Map<string, number>()
    for (const k of POSITIVE_KPIS) {
      let max = 0
      for (const a of matrixAgents) { const v = agentKpiMatrix.get(a)?.get(k.key) ?? 0; if (v > max) max = v }
      m.set(k.key, max)
    }
    return m
  }, [agentKpiMatrix, matrixAgents])

  const negKpiMaxes = useMemo(() => {
    const m = new Map<string, number>()
    for (const k of NEGATIVE_KPIS) {
      let max = 0
      for (const a of matrixAgents) { const v = agentKpiMatrix.get(a)?.get(k.key) ?? 0; if (v > max) max = v }
      m.set(k.key, max)
    }
    return m
  }, [agentKpiMatrix, matrixAgents])

  // Qualification useMemos (lead events only)
  const leadEvents = useMemo(() =>
    filtered.filter(e => e.kpi_name === 'lead' && e.quality != null)
  , [filtered])

  const qualBySource = useMemo(() => {
    const map = new Map<string, Map<string, number>>()
    for (const e of leadEvents) {
      const src = e.lead_source ?? 'Unknown'
      const q   = e.quality!
      if (!map.has(src)) map.set(src, new Map())
      const inner = map.get(src)!
      inner.set(q, (inner.get(q) ?? 0) + 1)
    }
    return map
  }, [leadEvents])

  const qualByRegularStage = useMemo(() => {
    const map = new Map<string, Map<string, number>>()
    for (const e of leadEvents) {
      if (!e.stage || !(REGULAR_STAGES as readonly string[]).includes(e.stage)) continue
      const q = e.quality!
      if (!map.has(e.stage)) map.set(e.stage, new Map())
      map.get(e.stage)!.set(q, (map.get(e.stage)!.get(q) ?? 0) + 1)
    }
    return map
  }, [leadEvents])

  const qualByVipStage = useMemo(() => {
    const map = new Map<string, Map<string, number>>()
    for (const e of leadEvents) {
      if (!e.stage || !(VIP_STAGES as readonly string[]).includes(e.stage)) continue
      const q = e.quality!
      if (!map.has(e.stage)) map.set(e.stage, new Map())
      map.get(e.stage)!.set(q, (map.get(e.stage)!.get(q) ?? 0) + 1)
    }
    return map
  }, [leadEvents])

  const qualBySourceAgent = useMemo(() => {
    const map = new Map<string, Map<string, Map<string, number>>>()
    for (const e of leadEvents) {
      const agent = e.acq_manager ?? getRepName(e)
      const src = e.lead_source ?? 'Unknown'
      if (!map.has(src)) map.set(src, new Map())
      const agents = map.get(src)!
      if (!agents.has(agent)) agents.set(agent, new Map())
      const quals = agents.get(agent)!
      quals.set(e.quality!, (quals.get(e.quality!) ?? 0) + 1)
    }
    return map
  }, [leadEvents])

  const QUAL_COLS = ['Qualified', 'Pending', 'Disqualified'] as const
  const QUAL_COLORS: Record<string, string> = {
    Qualified: C.green, Pending: C.yellow, Disqualified: C.red,
  }

  // Stage volume — unique contacts per stage value
  const stageVolume = useMemo(() => {
    const map = new Map<string, Set<string>>()
    for (const e of filtered) {
      if (e.kpi_name !== 'lead') continue
      if (!e.stage) continue
      if (!map.has(e.stage)) map.set(e.stage, new Set())
      map.get(e.stage)!.add(e.contact_id)
    }
    return [...map.entries()]
      .map(([stage, contacts]) => [stage, contacts.size] as [string, number])
      .sort((a, b) => b[1] - a[1])
  }, [filtered])

  // Total unique leads (denominator for stage share %)
  const leadContacts = useMemo(() => {
    const s = new Set<string>()
    for (const e of filtered) { if (e.kpi_name === 'lead') s.add(e.contact_id) }
    return s.size
  }, [filtered])

  // Keep prev counts ref up to date after each render (read during render for animation direction)
  useEffect(() => {
    svPrevCountsRef.current = new Map(stageVolume.map(([s, c]) => [s, c]))
  }, [stageVolume])

  // Speed to KPI
  const speedData = useMemo(() => {
    const contactTimes = new Map<string, Map<string, number>>()
    for (const e of filtered) {
      if (!contactTimes.has(e.contact_id)) contactTimes.set(e.contact_id, new Map())
      const t        = new Date(e.occurred_at).getTime()
      const existing = contactTimes.get(e.contact_id)!.get(e.kpi_name)
      if (existing == null || t < existing) contactTimes.get(e.contact_id)!.set(e.kpi_name, t)
    }
    return SPEED_STEPS.map(step => {
      const deltas: number[] = []
      for (const [, times] of contactTimes) {
        const fromT = times.get(step.fromKey)
        const toT   = times.get(step.toKey)
        if (fromT == null || toT == null || fromT === toT) continue
        deltas.push(Math.abs(toT - fromT) / (1000 * 3600))
      }
      if (deltas.length === 0) return { ...step, avgHours: null, medHours: null, count: 0 }
      deltas.sort((a, b) => a - b)
      const avg = deltas.reduce((s, v) => s + v, 0) / deltas.length
      const med = deltas[Math.floor(deltas.length / 2)]
      return { ...step, avgHours: avg, medHours: med, count: deltas.length }
    })
  }, [filtered])

  function fmtHours(h: number): string {
    if (h < 1)  return `${Math.round(h * 60)}m`
    if (h < 24) return `${h.toFixed(1)}h`
    const days = h / 24
    return days < 7 ? `${days.toFixed(1)}d` : `${(days / 7).toFixed(1)}w`
  }

  function speedColor(h: number, goalH: number | undefined): string {
    if (!goalH) return C.blue
    return h <= goalH ? C.green : C.red
  }

  const bd = 'var(--th-border)'
  const selectedStageIdx = FUNNEL_STAGES.findIndex(s => s.key === selectedStage)
  const stageColor       = showAllSpeed ? (FROM_COLORS[selectedStageIdx] ?? C.blue) : C.blue

  return (
    <div className="kpi-page" style={{ minHeight: '100vh', overflowX: 'hidden', background: 'var(--th-gradient)' }}>
      <style>{`
        @keyframes shimmer {
          0%   { transform: translateX(-120%); }
          60%  { transform: translateX(220%); }
          100% { transform: translateX(220%); }
        }
        @keyframes glow-pulse {
          0%, 100% { box-shadow: 0 0 20px var(--accent-col, rgba(48,125,192,0.15)), inset 0 1px 0 rgba(48,125,192,0.2); }
          50%       { box-shadow: 0 0 40px var(--accent-col, rgba(48,125,192,0.35)), inset 0 1px 0 rgba(48,125,192,0.3); }
        }
        @keyframes flow-dot {
          0%   { transform: translateY(-2px) scale(0.6); opacity: 0; }
          15%  { opacity: 0.9; transform: translateY(0px) scale(1); }
          80%  { opacity: 0.7; }
          100% { transform: translateY(28px) scale(0.6); opacity: 0; }
        }
        @keyframes fade-in-up {
          from { opacity: 0; transform: translateY(18px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes count-ping {
          0%   { transform: scale(1); }
          50%  { transform: scale(1.06); }
          100% { transform: scale(1); }
        }
        @keyframes border-rotate {
          from { background-position: 0% 50%; }
          to   { background-position: 100% 50%; }
        }
        @keyframes border-spin {
          to { transform: rotate(360deg); }
        }
        @keyframes card-fly-in {
          from { opacity: 0; transform: translateY(16px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes beam-shine {
          from { transform: translateX(-100%); opacity: 0.7; }
          to   { transform: translateX(400%);  opacity: 0; }
        }
        @keyframes funnel-open {
          from { clip-path: inset(0 100% 0 0 round 7px); opacity: 0.6; }
          to   { clip-path: inset(0 0%   0 0 round 7px); opacity: 1;   }
        }
        @keyframes closed-deal-pulse {
          0%,100% { box-shadow: inset 0 1px 0 rgba(67,183,73,0.8), 0 0 32px rgba(67,183,73,0.6), 0 0 64px rgba(67,183,73,0.2); }
          50%     { box-shadow: inset 0 1px 0 rgba(67,183,73,0.9), 0 0 56px rgba(67,183,73,0.9), 0 0 100px rgba(67,183,73,0.4); }
        }
        @keyframes particle-fall {
          0%   { transform: translateY(-2px) scale(1); opacity: 0; }
          10%  { opacity: 0.9; }
          85%  { opacity: 0.5; }
          100% { transform: translateY(24px) scale(0.4); opacity: 0; }
        }
        @keyframes particle-drift {
          0%   { transform: translate(0px, -2px) scale(1); opacity: 0; }
          10%  { opacity: 0.8; }
          100% { transform: translate(var(--drift-x, 16px), 24px) scale(0.2); opacity: 0; }
        }
        @keyframes flow-dot-h {
          0%   { left: 0%;   opacity: 0; transform: scale(0.4); }
          10%  { left: 5%;   opacity: 1; transform: scale(1); }
          90%  { left: 95%;  opacity: 1; transform: scale(1); }
          100% { left: 100%; opacity: 0; transform: scale(0.4); }
        }
        @keyframes tick-spin {
          from { transform: rotate(0deg); }
          to   { transform: rotate(360deg); }
        }
        @keyframes ring-dot-appear {
          from { opacity: 0; transform: scale(0); }
          to   { opacity: 1; transform: scale(1); }
        }
        @keyframes matrix-tile-in {
          from { opacity: 0; transform: scale(0.92); }
          to   { opacity: 1; transform: scale(1); }
        }
        .funnel-bar-row:hover .funnel-bar-fill { filter: brightness(1.3) saturate(1.2); }
        .stat-card { animation: fade-in-up 0.5s ease both; }
        .stat-card:hover { transform: perspective(700px) translateY(-6px) rotateX(3deg) rotateY(-2deg) !important; box-shadow: 0 20px 50px rgba(0,0,0,0.5) !important; transition: all 0.3s cubic-bezier(0.2,0.7,0.2,1) !important; }
        html[data-theme="light"] .stat-card:hover { transform: translateY(-3px) !important; box-shadow: 0 6px 20px rgba(13,28,42,0.12) !important; }
      `}</style>

      {/* ── Sticky Header ───────────────────────────────────────── */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        flexWrap: 'wrap', gap: 16,
        position: 'sticky', top: 0, zIndex: 50,
        background: 'var(--th-header-bg)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
        borderBottom: '1px solid var(--th-border)',
        boxShadow: 'var(--th-header-shadow)',
        padding: '16px 36px',
      }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800, margin: 0, background: `linear-gradient(90deg, var(--th-label) 0%, ${C.blue} 100%)`, WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', letterSpacing: '-0.02em' }}>ACQ Funnel</h1>
          <p style={{ fontSize: 13, color: 'var(--th-text-muted)', margin: '4px 0 0', letterSpacing: '0.01em' }}>Acquisition pipeline · contact-level conversion tracking</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 3, background: 'var(--th-subtle)', borderRadius: 8, padding: 3 }}>
            {(['KPI', 'Net KPI'] as const).map(mode => {
              const active = (mode === 'Net KPI') === netKpi
              return (
                <button key={mode} onClick={() => setNetKpi(mode === 'Net KPI')} style={{
                  padding: '5px 12px', fontSize: 12, fontWeight: 700, borderRadius: 6,
                  border: 'none', cursor: 'pointer',
                  background: active ? C.blue : 'transparent',
                  color: active ? C.white : 'var(--th-text-dim)',
                  transition: 'all 0.15s',
                }}>{mode}</button>
              )
            })}
          </div>
          {/* Rep dropdown */}
          <div ref={repDropRef} style={{ position: 'relative' }}>
            <button
              onClick={() => setRepDropOpen(o => !o)}
              style={{
                display: 'flex', alignItems: 'center', gap: 7,
                padding: '6px 10px 6px 12px', borderRadius: 9,
                background: 'var(--th-input-bg)',
                border: `1px solid ${repDropOpen || selectedRep ? `${C.blue}80` : 'rgba(48,125,192,0.25)'}`,
                boxShadow: repDropOpen ? `0 0 0 1px ${C.blue}22` : 'none',
                cursor: 'pointer', whiteSpace: 'nowrap' as const, transition: 'all 0.15s',
              }}
            >
              <span style={{ fontSize: 9, fontWeight: 700, color: '#475569', textTransform: 'uppercase' as const, letterSpacing: '0.08em' }}>Rep</span>
              <span style={{ width: 1, height: 12, background: 'var(--th-border-2)', flexShrink: 0 }} />
              <span style={{ fontSize: 12, fontWeight: 500, color: selectedRep ? '#e2e8f0' : '#475569' }}>
                {selectedRep ?? 'All Reps'}
              </span>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth="2.5" style={{ flexShrink: 0, transform: repDropOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}>
                <path d="m6 9 6 6 6-6"/>
              </svg>
            </button>

            {repDropOpen && (
              <div style={{
                position: 'absolute', zIndex: 9999, top: 'calc(100% + 6px)', left: 0,
                background: 'var(--th-input-bg)', border: '1px solid rgba(48,125,192,0.25)',
                borderRadius: 10, padding: '6px 0',
                boxShadow: '0 20px 60px rgba(0,0,0,0.6), 0 4px 16px rgba(0,0,0,0.4)',
                minWidth: 180, maxHeight: 260, overflowY: 'auto' as const,
              }}>
                {[null, ...acqReps].map(rep => {
                  const isSelected = selectedRep === rep
                  return (
                    <button
                      key={rep ?? '__all'}
                      onClick={() => { setSelectedRep(rep); setRepDropOpen(false) }}
                      style={{
                        display: 'block', width: '100%', textAlign: 'left' as const,
                        padding: '7px 14px', fontSize: 12, fontWeight: isSelected ? 700 : 500,
                        background: isSelected ? `${C.blue}18` : 'transparent',
                        color: isSelected ? '#e2e8f0' : '#94a3b8',
                        border: 'none', cursor: 'pointer', transition: 'background 0.1s',
                      }}
                      onMouseEnter={e => { if (!isSelected) (e.currentTarget as HTMLButtonElement).style.background = 'var(--th-subtle)' }}
                      onMouseLeave={e => { if (!isSelected) (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}
                    >
                      {rep ?? 'All Reps'}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
          <SourcePicker value={leadSource} options={allLeadSources} onChange={setLeadSource} accentColor={C.blue} />
          <DateRangePicker
            period={period} customFrom={customFrom} customTo={customTo}
            onPeriod={setPeriod} onCustomFrom={setCustomFrom} onCustomTo={setCustomTo}
          />
          <ThemeToggle />
        </div>
      </div>

      {/* ── Scrollable content ──────────────────────────────────── */}
      <div style={{ padding: '28px 36px' }}>

      {/* ── Summary stat cards ───────────────────────────────────── */}
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 16,
        transition: 'all 0.8s cubic-bezier(0.4, 0, 0.2, 1)',
        ...(showAllSpeed
          ? { transform: 'scale(0.6) translateY(-48px)', opacity: 0, maxHeight: 0, overflow: 'hidden', marginBottom: 0, pointerEvents: 'none' as const }
          : { transform: 'none', opacity: 1, maxHeight: 400, overflow: 'visible', marginBottom: 24 }
        ),
      }}>
        {([
          { label: 'Total Leads',      kpiKey: 'lead',            value: counts['lead'] ?? 0,            sub: 'in period',                                                  accent: C.blue,  labelColor: 'var(--th-blue-text)'  },
          { label: 'Appts Set',        kpiKey: 'appointment_set', value: counts['appointment_set'] ?? 0, sub: pct(counts['appointment_set'] ?? 0, leadCount) + ' of leads',  accent: C.blue,  labelColor: 'var(--th-blue-text)'  },
          { label: 'Contracts Signed', kpiKey: 'contract_signed', value: counts['contract_signed'] ?? 0, sub: pct(counts['contract_signed'] ?? 0, leadCount) + ' of leads',  accent: C.green, labelColor: 'var(--th-green-text)' },
          { label: 'Closed Deals',     kpiKey: 'closed_deal',     value: counts['closed_deal'] ?? 0,     sub: pct(counts['closed_deal'] ?? 0, leadCount) + ' of leads',      accent: C.green, labelColor: 'var(--th-green-text)' },
        ] as const).map((card, ci) => {
          const isHovered  = hoveredCard === ci
          const cardBg     = `linear-gradient(160deg, ${card.accent}14 0%, ${'var(--th-card)'} 60%)`
          const sparkValues = sparklines[card.kpiKey]?.values ?? []
          const sparkDates  = sparklines[card.kpiKey]?.dates ?? []
          const sparkH     = isHovered ? 44 : 28
          const goalCount  = repTargets[`acq:${card.kpiKey}`] ?? null
          const goalFill   = goalCount ? Math.min((card.value / goalCount) * 100, 100) : 0
          const metGoal    = goalCount != null && card.value >= goalCount
          const missedGoal = goalCount != null && card.value < goalCount
          return (
            <div key={card.label} className="stat-card"
              onMouseEnter={() => setHoveredCard(ci)}
              onMouseLeave={() => setHoveredCard(null)}
              style={{
                background: 'transparent',
                border: `1px solid ${metGoal ? `${C.green}40` : missedGoal ? `${C.red}25` : `${card.accent}30`}`,
                borderTop: `2px solid ${metGoal ? C.green : missedGoal ? C.red : card.accent}`,
                borderRadius: 12, padding: '16px 20px',
                animation: `fade-in-up 0.5s ${ci * 80}ms ease both, glow-pulse 3s ${ci * 400}ms ease-in-out infinite`,
                display: 'flex', flexDirection: 'column', gap: 0,
                cursor: 'default', position: 'relative', overflow: 'hidden',
              }}>
              {/* Border beam — rotates every 9.6s, staggered by card index */}
              <BorderBeam accent={card.accent} delay={ci * 1.6} />
              {/* Inner fill — fully opaque so beam only shows at border edge */}
              <div style={{ position: 'absolute', inset: 1.5, borderRadius: 10, background: `${cardBg}, ${'var(--th-card)'}`, pointerEvents: 'none', zIndex: 1 }} />
              {/* Shimmer */}
              <div className="kpi-shimmer" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: `linear-gradient(105deg, transparent 40%, ${card.accent}18 50%, transparent 60%)`, animation: `shimmer 4s ${ci * 1200}ms ease-in-out infinite`, zIndex: 2 }} />
              {/* Content */}
              <div style={{ position: 'relative', zIndex: 3, display: 'flex', flexDirection: 'column', gap: 0 }}>
                <div style={{ fontSize: 10, color: (card as any).labelColor ?? card.accent, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 8, opacity: 0.85 }}>{card.label}</div>
                <div style={{ lineHeight: 1, marginBottom: 6 }}>
                  <Odometer value={card.value} fontSize={32} color={'var(--th-label)'} glow={isLight ? undefined : card.accent} />
                </div>
                <div style={{ marginBottom: 6, height: sparkH, transition: 'height 0.3s ease', overflow: 'hidden' }}>
                  <Sparkline data={sparkValues} dates={sparkDates} color={card.accent} width={90} height={sparkH} interactive={isHovered} />
                </div>
                <div style={{ fontSize: 11, color: 'var(--th-text-muted)', marginBottom: goalCount ? 10 : 0 }}>{card.sub}</div>
                {goalCount != null && (
                  <div>
                    {/* progress bar */}
                    <div style={{ height: 4, background: 'var(--th-border-2)', borderRadius: 2, position: 'relative', overflow: 'hidden', marginBottom: 5 }}>
                      <div style={{
                        width: `${goalFill}%`, height: '100%', borderRadius: 2,
                        background: metGoal
                          ? `linear-gradient(90deg, ${card.accent}, ${card.accent}cc)`
                          : `linear-gradient(90deg, ${card.accent}99, ${card.accent}66)`,
                        transition: 'width 0.8s cubic-bezier(0.4,0,0.2,1)',
                        boxShadow: metGoal && !isLight ? `0 0 6px ${card.accent}80` : 'none',
                      }} />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 9, fontWeight: 700, color: metGoal ? dc(card.accent) : 'var(--th-text-muted)', letterSpacing: '0.03em' }}>
                        {metGoal ? '✓ Goal hit' : `${card.value} / ${goalCount}`}
                      </span>
                      <span style={{ fontSize: 9, color: 'var(--th-text-muted)' }}>goal {goalCount}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )
        })}

        {/* ── Contact Rate card ─────────────────────────────────── */}
        {(() => {
          const goal = speedGoals['contact_rate']
          const metGoal    = goal != null && contactRate.rate >= goal
          const missedGoal = goal != null && contactRate.rate < goal
          const valueColor = goal != null ? (metGoal ? C.green : C.red) : ratioColor(contactRate.rate)
          const fillGoal   = goal ?? 80
          const borderCol  = missedGoal ? 'rgba(237,31,36,0.3)' : metGoal ? 'rgba(67,183,73,0.3)' : bd
          return (
            <div className="stat-card"
              onMouseEnter={() => setHoveredCard(4)}
              onMouseLeave={() => setHoveredCard(null)}
              style={{ background: 'transparent', border: `1px solid ${borderCol}`, borderRadius: 12, padding: '16px 20px', position: 'relative', overflow: 'hidden', cursor: 'default' }}>
              <BorderBeam accent={valueColor} delay={4 * 1.6} />
              <div style={{ position: 'absolute', inset: 1.5, borderRadius: 10, background: `linear-gradient(160deg, ${valueColor}0d 0%, transparent 60%), ${'var(--th-card)'}`, pointerEvents: 'none', zIndex: 1 }} />
              <div style={{ position: 'relative', zIndex: 3 }}>
                <div style={{ fontSize: 11, color: 'var(--th-text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8 }}>Contact Rate</div>
                <div style={{ fontSize: 30, fontWeight: 700, color: dc(valueColor), lineHeight: 1, marginBottom: 10 }}>{contactRate.rate.toFixed(1)}%</div>
                {/* Fill bar with goal marker */}
                <div style={{ marginBottom: 10, position: 'relative', paddingBottom: 16 }}>
                  <div style={{ height: 4, background: 'var(--th-border-2)', borderRadius: 2, position: 'relative', overflow: 'visible' }}>
                    <div style={{ height: '100%', width: `${Math.min(contactRate.rate, 100)}%`, background: `linear-gradient(90deg, ${valueColor}88, ${valueColor})`, borderRadius: 2, transition: 'width 1.4s cubic-bezier(0.34,1.4,0.64,1)', boxShadow: `0 0 8px ${valueColor}60` }} />
                    {/* Glow marker at goal% */}
                    <div style={{ position: 'absolute', left: `${fillGoal}%`, top: -4, width: 2, height: 12, background: C.green, boxShadow: `0 0 6px ${C.green}, 0 0 14px ${C.green}80`, borderRadius: 1, transform: 'translateX(-50%)' }} />
                  </div>
                  <div style={{ position: 'absolute', left: `${fillGoal}%`, top: 12, transform: 'translateX(-50%)', fontSize: 11, color: C.green, fontWeight: 700, letterSpacing: '0.05em', textShadow: ts(`0 0 6px ${C.green}80`), whiteSpace: 'nowrap' }}>{fillGoal}%</div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--th-text)' }}>{contactRate.contacted}/{contactRate.total} leads contacted</div>
                {goal != null && <div style={{ fontSize: 10, color: metGoal ? C.green : C.red, marginTop: 4, fontWeight: 600 }}>{metGoal ? `✓ goal ${goal}%` : `✗ goal ${goal}%`}</div>}
              </div>
            </div>
          )
        })()}

        {/* ── Speed to Lead card ────────────────────────────────── */}
        {(() => {
          const goal = speedGoals['speed_to_first_contact']
          const avg        = speedToFirstContact.avgHours
          const metGoal    = goal != null && avg != null && avg <= goal
          const missedGoal = goal != null && avg != null && avg > goal
          const valueColor = avg != null ? speedColor(avg, goal) : 'var(--th-text-dim)'
          const borderCol  = missedGoal ? 'rgba(237,31,36,0.3)' : metGoal ? 'rgba(67,183,73,0.3)' : bd
          return (
            <div className="stat-card"
              onMouseEnter={() => setHoveredCard(5)}
              onMouseLeave={() => setHoveredCard(null)}
              style={{ background: 'transparent', border: `1px solid ${borderCol}`, borderRadius: 12, padding: '16px 20px', position: 'relative', overflow: 'hidden', cursor: 'default' }}>
              <BorderBeam accent={valueColor} delay={5 * 1.6} />
              <div style={{ position: 'absolute', inset: 1.5, borderRadius: 10, background: `linear-gradient(160deg, ${valueColor}0d 0%, transparent 60%), ${'var(--th-card)'}`, pointerEvents: 'none', zIndex: 1 }} />
              <div style={{ position: 'relative', zIndex: 3 }}>
                <div style={{ fontSize: 11, color: 'var(--th-text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8 }}>Speed to Lead</div>
                {avg != null ? (
                  <>
                    <div style={{ fontSize: 30, fontWeight: 700, color: dc(valueColor), lineHeight: 1, marginBottom: 4 }}>{fmtHours(avg)}</div>
                    <div style={{ fontSize: 12, color: C.bodyText }}>avg · med {fmtHours(speedToFirstContact.medHours!)} · {speedToFirstContact.count}/{speedToFirstContact.total} leads</div>
                    {goal != null && <div style={{ fontSize: 10, color: metGoal ? C.green : C.red, marginTop: 4, fontWeight: 600 }}>{metGoal ? `✓ goal ${fmtHours(goal)}` : `✗ goal ${fmtHours(goal)}`}</div>}
                  </>
                ) : (
                  <>
                    <div style={{ fontSize: 30, fontWeight: 700, color: 'var(--th-text-dim)', lineHeight: 1, marginBottom: 4 }}>—</div>
                    <div style={{ fontSize: 12, color: 'var(--th-text-dim)' }}>no outbound activity</div>
                  </>
                )}
              </div>
            </div>
          )
        })()}
      </div>

      {/* ── Speed to KPI ─────────────────────────────────────────── */}
      <div style={{
        background: 'var(--th-card)',
        border: `1px solid ${showAllSpeed ? stageColor + '50' : bd}`,
        borderLeft: `3px solid ${stageColor}`,
        borderRadius: 14, overflow: 'hidden', marginBottom: 24,
        boxShadow: showAllSpeed ? `0 0 60px ${stageColor}15` : `0 0 40px rgba(48,125,192,0.05)`,
        transition: 'all 1.4s cubic-bezier(0.4, 0, 0.2, 1)',
      }}>
        {/* header */}
        <div style={{ padding: '18px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--th-label)', textTransform: 'uppercase', letterSpacing: '0.08em', display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: stageColor, boxShadow: `0 0 8px ${stageColor}`, transition: 'all 0.4s' }} />
              Speed to KPI
            </div>
            <div style={{ fontSize: 11, color: 'var(--th-text-dim)', marginTop: 4 }}>Avg time between stage pairs — faster is better</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <div style={{ width: 6, height: 6, borderRadius: '50%', background: C.green, boxShadow: `0 0 6px ${C.green}` }} />
              <span style={{ fontSize: 10, color: 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>On Track</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <div style={{ width: 6, height: 6, borderRadius: '50%', background: C.red, boxShadow: `0 0 6px ${C.red}` }} />
              <span style={{ fontSize: 10, color: 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Behind</span>
            </div>
            <button
              onClick={() => setShowAllSpeed(v => !v)}
              style={{
                background: showAllSpeed ? '#6B3FC4' : 'var(--th-subtle)',
                border: `1px solid ${showAllSpeed ? '#6B3FC4' : 'var(--th-border-2)'}`,
                borderRadius: 20, color: showAllSpeed ? '#ffffff' : 'var(--th-text-dim)',
                fontSize: 11, fontWeight: 700, padding: '6px 16px', cursor: 'pointer',
                transition: 'all 0.3s', letterSpacing: '0.05em', textTransform: 'uppercase' as const,
                boxShadow: showAllSpeed ? '0 0 14px #6B3FC440' : 'none',
              }}
            >
              {showAllSpeed ? 'Show Less' : 'Explore'}
            </button>
          </div>
        </div>

        {/* default: pinned cards row */}
        {!showAllSpeed && pinnedSpeed.size > 0 && (
          <div style={{ padding: '20px 24px', display: 'flex', flexWrap: 'wrap', gap: 12, paddingBottom: 26 }}>
            {speedData.filter(s => pinnedSpeed.has(s.key)).map(step => {
              const fromIdx    = FUNNEL_STAGES.findIndex(f => f.key === step.fromKey)
              const groupColor = FROM_COLORS[fromIdx] ?? C.blue
              const hasData    = step.avgHours != null && step.count > 0
              const goalH      = speedGoals[step.key]
              const avgColor   = hasData ? speedColor(step.avgHours!, goalH) : 'var(--th-text-dim)'
              const medColor   = hasData ? speedColor(step.medHours!, goalH) : 'var(--th-text-dim)'
              const onTrack    = hasData && goalH ? step.avgHours! <= goalH : null
              return (
                <div key={step.key} style={{
                  background: hasData ? `linear-gradient(160deg, ${groupColor}18 0%, ${'var(--th-card)'} 60%)` : 'var(--th-subtle)',
                  border: `1px solid ${hasData ? `${groupColor}35` : 'var(--th-subtle)'}`,
                  borderRadius: 14, padding: '16px 18px', minWidth: 200, flex: 1,
                  position: 'relative', overflow: 'hidden',
                  boxShadow: hasData ? `0 0 24px ${groupColor}12` : 'none',
                }}>
                  <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2, background: hasData ? `linear-gradient(90deg, ${groupColor}, ${groupColor}33)` : `var(--th-subtle)` }} />
                  <div style={{ fontSize: 10, fontWeight: 700, color: hasData ? groupColor : 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 10, marginTop: 2 }}>{step.label}</div>
                  {hasData ? (
                    <>
                      <div style={{ marginBottom: 10 }}>
                        <div style={{ fontSize: 9, color: 'var(--th-text-dim)', letterSpacing: '0.07em', marginBottom: 4, textTransform: 'uppercase' }}>Avg</div>
                        <div style={{ fontSize: 32, fontWeight: 800, color: dc(avgColor), lineHeight: 1, letterSpacing: '-0.02em', textShadow: ts(`0 0 20px ${avgColor}70`) }}>{fmtHours(step.avgHours!)}</div>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12, padding: '6px 10px', background: 'var(--th-subtle)', borderRadius: 8, border: '1px solid var(--th-subtle)' }}>
                        <div>
                          <div style={{ fontSize: 9, color: 'var(--th-text-dim)', marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Median</div>
                          <div style={{ fontSize: 15, fontWeight: 700, color: dc(medColor), textShadow: ts(`0 0 10px ${medColor}50`) }}>{fmtHours(step.medHours!)}</div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: 9, color: 'var(--th-text-dim)', marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Contacts</div>
                          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--th-text)' }}>{step.count}</div>
                        </div>
                      </div>
                      {goalH ? (() => {
                        const barColor = onTrack ? C.green : C.red
                        const fillPct  = Math.min((step.avgHours! / (goalH * 1.5)) * 100, 100)
                        const goalPct  = Math.min((goalH / (goalH * 1.5)) * 100, 100)
                        return (
                          <div>
                            <div style={{ height: 5, background: 'var(--th-border)', borderRadius: 3, position: 'relative' }}>
                              <div style={{ width: `${fillPct}%`, height: '100%', background: `linear-gradient(90deg, ${barColor}, ${barColor}77)`, borderRadius: 3, boxShadow: `0 0 8px ${barColor}60` }} />
                              <div style={{ position: 'absolute', top: -3, left: `${goalPct}%`, width: 2, height: 11, background: 'rgba(255,255,255,0.6)', borderRadius: 1, transform: 'translateX(-50%)', boxShadow: '0 0 4px rgba(255,255,255,0.4)' }} />
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 5 }}>
                              <span style={{ fontSize: 9, fontWeight: 700, color: dc(barColor), textShadow: ts(`0 0 8px ${barColor}70`) }}>{onTrack ? '✓ On Track' : '✗ Behind'}</span>
                              <span style={{ fontSize: 9, color: 'var(--th-text-dim)' }}>Goal {fmtHours(goalH)}</span>
                            </div>
                          </div>
                        )
                      })() : (
                        <div>
                          <div style={{ height: 5, background: 'var(--th-subtle)', borderRadius: 3 }} />
                          <div style={{ marginTop: 4, fontSize: 9, color: 'var(--th-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>No goal set</div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '20px 0', gap: 6 }}>
                      <div style={{ fontSize: 22, color: 'var(--th-text-muted)' }}>—</div>
                      <div style={{ fontSize: 10, color: 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.07em' }}>No data</div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* stage explorer */}
        {showAllSpeed && (
          <div style={{ padding: '24px 24px 28px' }}>

            {/* ── node pipeline line ── */}
            {(() => {
              const n = FUNNEL_STAGES.length
              const edgePct = 0.5 / n * 100         // center of first/last cell as % of container
              const hovToIdx = hoveredToKey ? FUNNEL_STAGES.findIndex(s => s.key === hoveredToKey) : -1
              const fillIdx  = hovToIdx >= 0 ? hovToIdx : selectedStageIdx
              const fillW    = fillIdx === 0 ? 0 : fillIdx / n * 100   // fill width %
              const slidePct = (selectedStageIdx + 0.5) / n * 100       // sliding dot position %
              return (
                <div style={{ marginBottom: 28, position: 'relative' }}>
                  {/* Background line */}
                  <div style={{
                    position: 'absolute', top: 10, zIndex: 0,
                    left: `${edgePct}%`, right: `${edgePct}%`,
                    height: 2, borderRadius: 1,
                    background: isLight ? '#D5DAE1' : 'rgba(255,255,255,0.1)',
                  }} />
                  {/* Fill line */}
                  <div style={{
                    position: 'absolute', top: 10, zIndex: 1,
                    left: `${edgePct}%`,
                    width: `${fillW}%`,
                    height: 2, borderRadius: 1,
                    background: '#6B3FC4',
                    transition: 'width 0.4s cubic-bezier(0.4,0,0.2,1)',
                  }} />
                  {/* Sliding indicator */}
                  <div style={{
                    position: 'absolute', top: 10, zIndex: 3,
                    left: `${slidePct}%`,
                    transform: 'translateX(-50%) translateY(-50%)',
                    width: 16, height: 16, borderRadius: '50%',
                    background: '#6B3FC4',
                    boxShadow: '0 0 0 4px #6B3FC425, 0 0 12px #6B3FC460',
                    pointerEvents: 'none',
                    transition: 'left 0.4s cubic-bezier(0.4,0,0.2,1)',
                  }} />
                  {/* Nodes grid */}
                  <div style={{ display: 'grid', gridTemplateColumns: `repeat(${n}, 1fr)`, position: 'relative', zIndex: 2 }}>
                    {FUNNEL_STAGES.map((stage, i) => {
                      const isSelected = i === selectedStageIdx
                      const isHovTo    = hovToIdx === i
                      const nodeColor  = FROM_COLORS[i] ?? C.blue
                      return (
                        <div key={stage.key}
                          onClick={() => { setSelectedStage(stage.key); setStageAnimKey(k => k + 1) }}
                          style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', cursor: 'pointer', gap: 6 }}
                        >
                          <div style={{ width: 20, height: 20, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            {!isSelected && (
                              <div style={{
                                width: isHovTo ? 13 : 10, height: isHovTo ? 13 : 10, borderRadius: '50%',
                                background: isLight ? 'white' : 'var(--th-card)',
                                border: `2px solid ${nodeColor}`,
                                boxShadow: isHovTo ? `0 0 0 3px ${nodeColor}25, 0 0 10px ${nodeColor}60` : 'none',
                                transition: 'all 0.3s cubic-bezier(0.4,0,0.2,1)',
                              }} />
                            )}
                          </div>
                          <span style={{
                            fontSize: 11, fontWeight: isSelected ? 700 : 500,
                            color: isSelected ? '#6B3FC4' : '#4B5B70',
                            textTransform: 'uppercase' as const, letterSpacing: '0.06em',
                            whiteSpace: 'nowrap' as const, textAlign: 'center' as const,
                            transition: 'color 0.3s',
                          }}>
                            {stage.label}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })()}

            {/* ── from-stage label ── */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 18 }}>
              <div style={{ width: 7, height: 7, borderRadius: '50%', background: stageColor, boxShadow: `0 0 10px ${stageColor}`, transition: 'all 0.3s' }} />
              <span style={{ fontSize: 11, fontWeight: 800, color: dc(stageColor), textTransform: 'uppercase', letterSpacing: '0.08em', textShadow: ts(`0 0 20px ${stageColor}60`), transition: 'all 0.3s' }}>
                From {FUNNEL_STAGES[selectedStageIdx]?.label}
              </span>
            </div>

            {/* ── cards grid ── */}
            {(() => {
              const stageSteps = speedData.filter(s => s.fromKey === selectedStage)
              if (stageSteps.length === 0) {
                return (
                  <div style={{ padding: '32px 0', textAlign: 'center' as const, color: 'var(--th-text-dim)', fontSize: 13 }}>
                    No speed data for this stage
                  </div>
                )
              }
              const cols = Math.min(4, stageSteps.length)
              return (
                <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 14 }}>
                  {stageSteps.map((step, i) => {
                    const hasData  = step.avgHours != null && step.count > 0
                    const goalH    = speedGoals[step.key]
                    const avgColor = hasData ? speedColor(step.avgHours!, goalH) : 'var(--th-text-dim)'
                    const medColor = hasData ? speedColor(step.medHours!, goalH) : 'var(--th-text-dim)'
                    const onTrack  = hasData && goalH ? step.avgHours! <= goalH : null
                    return (
                      <div key={`${stageAnimKey}-${step.key}`}
                        onMouseEnter={() => setHoveredToKey(step.toKey)}
                        onMouseLeave={() => setHoveredToKey(null)}
                        style={{
                          background: hasData ? `linear-gradient(160deg, ${stageColor}18 0%, ${'var(--th-card)'} 65%)` : 'var(--th-card)',
                          border: hasData ? `1px solid ${stageColor}35` : `2px dashed var(--th-border-2)`,
                          borderRadius: 14, padding: '16px 16px',
                          position: 'relative', overflow: 'hidden',
                          boxShadow: hasData ? `0 0 20px ${stageColor}10` : 'none',
                          animation: `card-fly-in 1.2s cubic-bezier(0.2,0.7,0.2,1) ${i * 160}ms both`,
                          cursor: 'default',
                        }}>
                        <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2, background: hasData ? `linear-gradient(90deg, ${stageColor}, ${stageColor}33)` : 'transparent' }} />
                        <div style={{ fontSize: 10, fontWeight: 700, color: hasData ? stageColor : 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 10, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          → {step.toLabel}
                        </div>
                        {hasData ? (
                          <>
                            <div style={{ marginBottom: 10 }}>
                              <div style={{ fontSize: 9, color: 'var(--th-text-dim)', letterSpacing: '0.07em', marginBottom: 4, textTransform: 'uppercase' }}>Avg</div>
                              <div style={{ fontSize: 30, fontWeight: 800, color: dc(avgColor), lineHeight: 1, letterSpacing: '-0.02em', textShadow: ts(`0 0 20px ${avgColor}70`) }}>{fmtHours(step.avgHours!)}</div>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12, padding: '6px 10px', background: 'var(--th-subtle)', borderRadius: 8, border: '1px solid var(--th-subtle)' }}>
                              <div>
                                <div style={{ fontSize: 9, color: 'var(--th-text-dim)', marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Median</div>
                                <div style={{ fontSize: 15, fontWeight: 700, color: dc(medColor), textShadow: ts(`0 0 8px ${medColor}50`) }}>{fmtHours(step.medHours!)}</div>
                              </div>
                              <div style={{ textAlign: 'right' }}>
                                <div style={{ fontSize: 9, color: 'var(--th-text-dim)', marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Contacts</div>
                                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--th-text)' }}>{step.count}</div>
                              </div>
                            </div>
                            {goalH ? (() => {
                              const barColor = onTrack ? C.green : C.red
                              const fillPct  = Math.min((step.avgHours! / (goalH * 1.5)) * 100, 100)
                              const goalPct  = Math.min((goalH / (goalH * 1.5)) * 100, 100)
                              return (
                                <div>
                                  <div style={{ height: 5, background: 'var(--th-border)', borderRadius: 3, position: 'relative' }}>
                                    <div style={{ width: `${fillPct}%`, height: '100%', background: `linear-gradient(90deg, ${barColor}, ${barColor}77)`, borderRadius: 3, boxShadow: `0 0 8px ${barColor}60` }} />
                                    <div style={{ position: 'absolute', top: -3, left: `${goalPct}%`, width: 2, height: 11, background: 'rgba(255,255,255,0.6)', borderRadius: 1, transform: 'translateX(-50%)', boxShadow: '0 0 4px rgba(255,255,255,0.4)' }} />
                                  </div>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 5 }}>
                                    <span style={{ fontSize: 9, fontWeight: 700, color: dc(barColor), textShadow: ts(`0 0 8px ${barColor}70`) }}>{onTrack ? '✓ On Track' : '✗ Behind'}</span>
                                    <span style={{ fontSize: 9, color: 'var(--th-text-dim)' }}>Goal {fmtHours(goalH)}</span>
                                  </div>
                                </div>
                              )
                            })() : (
                              <div>
                                <div style={{ height: 5, background: 'var(--th-subtle)', borderRadius: 3 }} />
                                <div style={{ marginTop: 4, fontSize: 9, color: 'var(--th-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>No goal set</div>
                              </div>
                            )}
                          </>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '20px 0', gap: 6 }}>
                            <div style={{ fontSize: 22, color: 'var(--th-border-2)' }}>—</div>
                            <div style={{ fontSize: 10, color: 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.07em' }}>No data</div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )
            })()}
          </div>
        )}
      </div>

      {/* ── Pipeline Funnel ──────────────────────────────────────── */}
      {(() => {
        const LIGHT_BAR: Record<string, { fill: string; text: string }> = {
          [C.blue]:   { fill: '#1F65A8', text: '#ffffff' },
          [C.green]:  { fill: '#226F26', text: '#ffffff' },
          [C.red]:    { fill: '#C4161A', text: '#ffffff' },
          [C.yellow]: { fill: '#FCAF17', text: '#0D1C2A' },
          '#64748b':  { fill: '#4B5B70', text: '#ffffff' },
        }
        const FUNNEL_STAGES_DISPLAY = [
          { key: 'lead',                       label: 'Lead',                color: C.blue,    denominator: null              },
          { key: 'lead_assigned',              label: 'Lead Assigned',       color: C.blue,    denominator: 'lead'            },
          { key: 'live_transfer_successful',   label: 'Live Transfer ✓',     color: C.green,   denominator: 'lead'            },
          { key: 'live_transfer_unsuccessful', label: 'Live Transfer ✗',     color: C.red,     denominator: 'lead'            },
          { key: 'appointment_set',            label: 'Appt Set',            color: C.blue,    denominator: 'lead'            },
          { key: 'appointment_held',           label: 'Appt Held',           color: C.blue,    denominator: 'appointment_set' },
          { key: 'no_show',                    label: 'No Show',             color: C.red,     denominator: 'appointment_set' },
          { key: 'appointment_cancelled',      label: 'Appt Cancelled',      color: '#64748b', denominator: 'appointment_set' },
          { key: 'offer_made',                 label: 'Offer Made',          color: C.yellow,  denominator: 'appointment_set' },
          { key: 'rejected_offer',             label: 'Offer Rejected',      color: C.red,     denominator: 'offer_made'      },
          { key: 'contract_sent',              label: 'Contract Sent',       color: C.yellow,  denominator: 'offer_made'      },
          { key: 'contract_rejected',          label: 'Contract Rejected',   color: C.red,     denominator: 'contract_sent'   },
          { key: 'contract_signed',            label: 'Contract Signed',     color: C.green,   denominator: 'contract_sent'   },
          { key: 'cancelled_deal',             label: 'Cancelled Deal',      color: C.red,     denominator: 'contract_signed' },
          { key: 'closed_deal',                label: 'Closed Deal',         color: C.green,   denominator: 'contract_signed' },
        ]
        const topCount = counts['lead'] ?? 0
        const maxCount = Math.max(topCount, 1)
        const getWidthPct = (key: string) => {
          const c = counts[key] ?? 0
          return maxCount > 0 ? Math.max((c / maxCount) * 100, c > 0 ? 2 : 0) : 0
        }
        return (
          <div ref={funnelRef} style={{ background: 'var(--th-card)', border: `1px solid ${bd}`, borderRadius: 14, padding: '24px 28px', marginBottom: 24, borderLeft: `3px solid ${C.blue}`, boxShadow: `0 0 40px rgba(48,125,192,0.05)` }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--th-label)', marginBottom: 28, textTransform: 'uppercase', letterSpacing: '0.08em', display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: C.blue, boxShadow: `0 0 8px ${C.blue}` }} />
              Pipeline Funnel
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 0, alignItems: 'stretch' }}>
              {FUNNEL_STAGES_DISPLAY.map((stage, i) => {
                const count      = counts[stage.key] ?? 0
                const widthPct   = getWidthPct(stage.key)
                const prevStage  = FUNNEL_STAGES_DISPLAY[i - 1]
                const prevWPct   = prevStage ? getWidthPct(prevStage.key) : widthPct
                const prevCount  = prevStage ? (counts[prevStage.key] ?? 0) : count
                const dropped    = i > 0 ? prevCount - count : 0
                const dropPct    = prevCount > 0 && dropped > 0 ? ((dropped / prevCount) * 100).toFixed(0) : null
                const denomCount = stage.denominator ? (counts[stage.denominator] ?? 0) : count
                const denomLabel = stage.denominator === 'lead' || !stage.denominator
                  ? 'leads'
                  : FUNNEL_STAGES_DISPLAY.find(s => s.key === stage.denominator)?.label ?? stage.denominator
                const isHovered  = hoveredStage === stage.key
                const isDimmed   = ratioHoverStages
                  ? !ratioHoverStages.includes(stage.key)
                  : !!(hoveredStage && !isHovered)
                const isClosed   = stage.key === 'closed_deal'

                const lbar     = LIGHT_BAR[stage.color] ?? { fill: stage.color, text: '#ffffff' }
                const fillColor = isLight ? lbar.fill : stage.color
                const numColor  = isLight ? lbar.text : C.white

                return (
                  <div key={stage.key} style={{ opacity: isDimmed ? 0.4 : 1, transition: 'opacity 0.2s' }}>

                    {/* ── trapezoid connector + particles ── */}
                    {i > 0 && <div style={{ height: 5 }} />}

                    {/* ── bar row ── */}
                    <div
                      className="funnel-bar-row"
                      onMouseEnter={() => setHoveredStage(stage.key)}
                      onMouseLeave={() => setHoveredStage(null)}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 0,
                        transform: isHovered ? 'translateY(-2px)' : 'none',
                        transition: 'transform 0.2s cubic-bezier(0.2,0.7,0.2,1)',
                        cursor: 'default',
                      }}
                    >
                      {/* left label */}
                      <div style={{ width: 140, flexShrink: 0, textAlign: 'right', paddingRight: 14 }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--th-text)', textTransform: 'uppercase', letterSpacing: '0.05em', transition: 'color 0.2s' }}>
                          {stage.label}
                        </span>
                      </div>

                      {/* bar container */}
                      <div style={{ flex: 1, position: 'relative', height: isHovered ? 44 : 36, transition: 'height 0.25s ease', display: 'flex', alignItems: 'center' }}>
                        {/* track */}
                        <div style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, background: isLight ? 'rgba(0,0,0,0.04)' : `rgba(255,255,255,${isHovered ? 0.04 : 0.02})`, borderRadius: 7, transition: 'background 0.2s' }} />

                        {/* bar */}
                        {count > 0 && (
                          <div style={{
                            marginLeft: 'auto', marginRight: 'auto',
                            width: `${widthPct}%`, height: '100%',
                            position: 'relative', zIndex: 1,
                            background: isLight
                              ? `linear-gradient(180deg, ${fillColor} 0%, ${fillColor}ee 100%)`
                              : `linear-gradient(180deg, ${stage.color}88 0%, ${stage.color}44 55%, ${stage.color}22 100%)`,
                            border: isLight ? `1px solid ${fillColor}` : `1px solid ${stage.color}60`,
                            boxShadow: isLight
                              ? (isHovered ? `0 2px 10px ${fillColor}60` : `0 1px 4px ${fillColor}40`)
                              : isClosed
                                ? undefined
                                : isHovered
                                  ? `inset 0 1px 0 ${stage.color}99, 0 0 28px ${stage.color}60, 0 0 56px ${stage.color}25`
                                  : `inset 0 1px 0 ${stage.color}80, 0 0 16px ${stage.color}35`,
                            borderRadius: 7, overflow: 'hidden',
                            animation: funnelVisible
                              ? isClosed
                                ? `funnel-open 1.8s cubic-bezier(0.25,0.46,0.45,0.94) ${i * 85}ms both, closed-deal-pulse 2.8s ${i * 85 + 2000}ms ease-in-out infinite`
                                : `funnel-open 1.8s cubic-bezier(0.25,0.46,0.45,0.94) ${i * 85}ms both`
                              : 'none',
                          }}>
                            {/* top bright edge — dark mode only */}
                            {!isLight && <div style={{ position: 'absolute', top: 0, left: '5%', right: '5%', height: 1, background: `linear-gradient(90deg, transparent, ${stage.color}90, transparent)` }} />}
                            {/* glass sheen — dark mode only */}
                            {!isLight && <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(180deg, var(--th-border-2) 0%, var(--th-subtle) 45%, transparent 100%)`, pointerEvents: 'none' }} />}
                            {/* shimmer — dark mode only */}
                            {!isLight && <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: `linear-gradient(105deg, transparent 35%, rgba(255,255,255,0.18) 50%, transparent 65%)`, animation: `shimmer 2.8s ${i * 190}ms ease-in-out infinite` }} />}
                            {/* count */}
                            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2 }}>
                              <span style={{ fontSize: 13, fontWeight: 800, color: numColor, letterSpacing: '-0.01em' }}>
                                <CountUp value={funnelVisible ? count : 0} duration={1800} delay={i * 85} />
                              </span>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* right: pct */}
                      <div style={{ width: 130, flexShrink: 0, paddingLeft: 14 }}>
                        <div style={{ fontSize: 11, fontWeight: 700, color: count > 0 ? dc(stage.color) : 'var(--th-text-dim)', fontVariantNumeric: 'tabular-nums' }}>
                          {pct(count, denomCount)} of {denomLabel}
                        </div>
                        {isHovered && stage.denominator && stage.denominator !== 'lead' && (
                          <div style={{ fontSize: 10, color: 'var(--th-text-dim)', marginTop: 2, animation: 'fade-in-up 0.15s ease' }}>
                            {pct(count, counts['lead'] ?? 0)} of leads
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )
      })()}

      {/* ── Key Conversion Ratios ────────────────────────────────── */}
      {(() => {
        const R = 50, CX = 70, CY = 70, SIZE = 140
        const CIRC = 2 * Math.PI * R
        const TICK_INNER = 59, TICK_OUTER = 67, TICKS = 36, STROKE = 9

        const gaugeColor = (p: number) =>
          p >= 60 ? '#43B749' : p >= 45 ? '#FCAF17' : p >= 25 ? '#EA8C1C' : '#ED2024'

        let accumulated = 1
        const ringDefsRaw = KEY_RATIOS.map((r, i) => {
          const data  = allRatios[`${r.from}→${r.to}`]
          const pct   = data?.pct ?? 0
          const color = pct > 0 ? gaugeColor(pct) : 'var(--th-border-2)'
          const dash  = CIRC * (pct / 100)
          const delay = i * 420
          accumulated *= (pct / 100)
          return { r, data, color, pct, dash, delay, dotCount: Math.max(1, Math.round(3 * accumulated)) }
        })
        const ringDefs = ringDefsRaw

        const renderRing = (
          label: string,
          color: string,
          pct: number,
          dash: number,
          delay: number,
          data: { pct: number; from: number; to: number } | null | undefined,
          _isOverall: boolean,
          onEnter: () => void,
          onLeave: () => void,
          isHov: boolean,
        ) => {
          const angleRad    = (-Math.PI / 2) + (pct / 100) * 2 * Math.PI
          const dotX        = CX + R * Math.cos(angleRad)
          const dotY        = CY + R * Math.sin(angleRad)
          const arcDash     = ratiosVisible ? dash : 0
          const pctText     = isLight ? '#0D1C2A' : 'var(--th-label)'
          const countTxt    = isLight ? '#4B5B70' : 'var(--th-text-dim)'
          const passedCount = (pct / 100) * TICKS
          const unpassedDim = isLight ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.3)'
          return (
            <div
              key={label}
              onMouseEnter={onEnter}
              onMouseLeave={onLeave}
              style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
                position: 'relative', zIndex: 1,
                transform: isHov ? 'scale(1.1)' : 'scale(1)',
                transition: 'transform 0.3s cubic-bezier(0.2,0.8,0.2,1)',
                cursor: 'default',
              }}
            >
              <div style={{ position: 'relative', width: SIZE, height: SIZE }}>
                <svg viewBox={`0 0 ${SIZE} ${SIZE}`} style={{ width: SIZE, height: SIZE, overflow: 'visible' }}>
                  {/* tick marks — passed ones colored, rest visible-but-dim */}
                  <g style={isHov ? { transformOrigin: `${CX}px ${CY}px`, animation: 'tick-spin 8s linear infinite' } : {}}>
                    {Array.from({ length: TICKS }, (_, ti) => {
                      const a       = (ti / TICKS) * Math.PI * 2 - Math.PI / 2
                      const x1      = CX + TICK_INNER * Math.cos(a)
                      const y1      = CY + TICK_INNER * Math.sin(a)
                      const x2      = CX + TICK_OUTER * Math.cos(a)
                      const y2      = CY + TICK_OUTER * Math.sin(a)
                      const isMajor = ti % 9 === 0
                      const isPassed = pct > 0 && ti <= passedCount
                      return (
                        <line key={ti} x1={x1} y1={y1} x2={x2} y2={y2}
                          stroke={isPassed ? color : (isMajor ? unpassedDim : unpassedDim)}
                          strokeWidth={isPassed ? (isMajor ? 2 : 1.3) : (isMajor ? 1.5 : 0.9)}
                          opacity={isPassed ? 1 : (isMajor ? 0.8 : 0.55)}
                        />
                      )
                    })}
                  </g>
                  {/* track */}
                  <circle cx={CX} cy={CY} r={R} fill="none" stroke="var(--th-border)" strokeWidth={STROKE} />
                  {/* fill arc — sweep with subtle bounce */}
                  <circle cx={CX} cy={CY} r={R} fill="none"
                    stroke={color} strokeWidth={STROKE}
                    strokeDasharray={`${arcDash} ${CIRC}`} strokeLinecap="round"
                    transform={`rotate(-90 ${CX} ${CY})`}
                    style={{ transition: `stroke-dasharray 1.2s ${delay}ms cubic-bezier(0.34,1.25,0.64,1)` }}
                  />
                  {/* tip dot — white fill + colored border (clean, no glow smudge) */}
                  {ratiosVisible && pct > 0 && (
                    <circle cx={dotX} cy={dotY} r="5.5"
                      fill="white" stroke={color} strokeWidth="2.5"
                      style={{ animation: `ring-dot-appear 0.3s ${delay + 1000}ms both` }}
                    />
                  )}
                </svg>
                {/* center % */}
                <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                  <span style={{ fontSize: 28, fontWeight: 800, color: pct > 0 ? pctText : 'var(--th-text-dim)', letterSpacing: '-0.03em', lineHeight: 1 }}>
                    {pct > 0 ? <CountUp value={Math.round(pct * 10) / 10} decimals={1} suffix="%" delay={delay} /> : '—'}
                  </span>
                </div>
              </div>
              <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--th-text)', textTransform: 'uppercase', letterSpacing: '0.06em', textAlign: 'center', lineHeight: 1.3, maxWidth: SIZE }}>{label}</div>
              <div style={{ fontSize: 11, fontWeight: 600, color: countTxt, fontVariantNumeric: 'tabular-nums' }}>
                {data ? `${data.to} of ${data.from}` : 'no data'}
              </div>
            </div>
          )
        }

        const renderConnector = (fromColor: string, connDelay: number) => (
          <div style={{ flex: 1, display: 'flex', alignItems: 'flex-start', minWidth: 16 }}>
            <div style={{ flex: 1, height: 2, marginTop: 69, position: 'relative', borderRadius: 1, background: isLight ? '#D5DAE1' : 'rgba(255,255,255,0.12)', overflow: 'visible' }}>
              <div style={{
                position: 'absolute', top: -4, width: 8, height: 8, borderRadius: '50%',
                background: fromColor,
                animationName: 'flow-dot-h',
                animationDuration: '1800ms',
                animationDelay: `${connDelay}ms`,
                animationIterationCount: 'infinite',
                animationTimingFunction: 'linear',
                opacity: mounted ? 1 : 0,
              }} />
            </div>
          </div>
        )

        return (
          <div ref={ratiosRef} style={{ background: 'var(--th-card)', border: `1px solid ${bd}`, borderRadius: 14, padding: '24px 28px', marginBottom: 24, borderLeft: `3px solid ${C.green}`, boxShadow: `0 0 40px rgba(67,183,73,0.04)` }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--th-label)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.08em', display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: C.green, boxShadow: `0 0 8px ${C.green}` }} />
              Key Conversion Ratios
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 28 }}>
              <div style={{ fontSize: 11, color: 'var(--th-text-dim)' }}>Step-to-step rates · hover any ring to highlight its funnel bars</div>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexShrink: 0 }}>
                {([['< 25%', '#ED2024'], ['25–45%', '#EA8C1C'], ['45–60%', '#FCAF17'], ['60%+', '#43B749']] as [string, string][]).map(([lbl, col]) => (
                  <div key={lbl} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <div style={{ width: 7, height: 7, borderRadius: '50%', background: col, flexShrink: 0 }} />
                    <span style={{ fontSize: 10, color: 'var(--th-text-dim)', fontWeight: 600 }}>{lbl}</span>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start' }}>
              {ringDefs.map((def, i) => {
                const isHov     = ratioHoverStages !== null && ratioHoverStages.includes(def.r.from)
                const prevColor = i > 0 ? ringDefs[i - 1].color : def.color
                return (
                  <React.Fragment key={def.r.label}>
                    {i > 0 && renderConnector(prevColor, def.delay - 200)}
                    {renderRing(
                      def.r.label, def.color, def.pct, def.dash, def.delay, def.data,
                      false,
                      () => setRatioHoverStages([def.r.from, def.r.to]),
                      () => setRatioHoverStages(null),
                      isHov,
                    )}
                  </React.Fragment>
                )
              })}
            </div>
          </div>
        )
      })()}

      {/* ── Stage Volume bar chart ───────────────────────────────── */}
      {(() => {
        const maxCount = stageVolume[0]?.[1] ?? 1
        const SCALE_STEPS = [10,20,25,50,100,150,200,250,500,750,1000,2000,5000]
        const scaleMax = SCALE_STEPS.find(s => s >= maxCount) ?? Math.ceil(maxCount / 1000) * 1000
        const SEGS     = 10
        const segVal   = scaleMax / SEGS
        const ticks    = Array.from({ length: SEGS + 1 }, (_, i) => i * segVal)
        const LBL_W    = 170
        const CNT_W    = 76
        const GAP      = 8
        const lineColor  = isLight ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.05)'
        const labelColor = isLight ? '#0D1C2A' : 'var(--th-text)'

        // Compute animation direction at render time using prev counts (updated after each render)
        const svDirs = new Map<string, 'ltr' | 'rtl'>()
        for (const [stage, count] of stageVolume) {
          const p = svPrevCountsRef.current.get(stage) ?? -1
          svDirs.set(stage, p >= 0 && count < p ? 'rtl' : 'ltr')
        }

        const ScaleRow = () => (
          <div style={{ display: 'flex', alignItems: 'center', gap: GAP, marginBottom: 2 }}>
            <div style={{ width: LBL_W, flexShrink: 0 }} />
            <div style={{ flex: 1, display: 'flex', justifyContent: 'space-between' }}>
              {ticks.map(t => (
                <span key={t} style={{ fontSize: 9, fontWeight: 600, color: 'var(--th-text-dim)', opacity: 0.55 }}>{t}</span>
              ))}
            </div>
            <div style={{ width: CNT_W, flexShrink: 0 }} />
          </div>
        )

        return (
          <div ref={svRef} style={{ background: 'var(--th-card)', border: `1px solid ${bd}`, borderRadius: 14, padding: '24px 28px', marginBottom: 24, borderLeft: `3px solid ${C.yellow}` }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--th-label)', textTransform: 'uppercase', letterSpacing: '0.08em', display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: C.yellow, boxShadow: `0 0 8px ${C.yellow}` }} />
                Stage Volume
              </div>
              <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                {SV_GROUPS.map(({ id, color, label }) => {
                  const active = !focusedGroup || focusedGroup === id
                  return (
                    <button key={id} onClick={() => setFocusedGroup(f => f === id ? null : id)}
                      style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'none', border: `1px solid ${active ? color + '60' : 'var(--th-border)'}`, cursor: 'pointer', padding: '2px 7px', borderRadius: 20, opacity: active ? 1 : 0.35, transition: 'all 0.2s' }}>
                      <div style={{ width: 7, height: 7, borderRadius: '50%', background: color, flexShrink: 0 }} />
                      <span style={{ fontSize: 10, color: 'var(--th-text-dim)', fontWeight: 600, whiteSpace: 'nowrap' }}>{label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {stageVolume.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--th-text-dim)' }}>No stage data in period</div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 32px' }}>
                <ScaleRow /><ScaleRow />

                {stageVolume.map(([stage, count], ri) => {
                  const barColor  = svColor(stage)
                  const gid       = svGroupId(stage)
                  const dimmed    = focusedGroup !== null && focusedGroup !== gid
                  const shortName = shortenStage(stage)
                  const share     = leadContacts > 0 ? (count / leadContacts * 100).toFixed(1) + '%' : '—'
                  const dir       = svDirs.get(stage) ?? 'ltr'
                  const isHov     = hoveredSvStage === stage
                  const anyHov    = hoveredSvStage !== null

                  return (
                    <motion.div
                      key={stage}
                      layout
                      transition={{ layout: { duration: 0.8, ease: [0.4, 0, 0.2, 1] } }}
                      style={{
                        display: 'flex', alignItems: 'center', gap: GAP,
                        paddingBottom: 5, paddingTop: 2, paddingLeft: 4, paddingRight: 4,
                        position: 'relative',
                        background: isHov ? (isLight ? '#F2F2F2' : 'rgba(255,255,255,0.045)') : 'transparent',
                        borderRadius: 5,
                        opacity: !svVisible ? 0
                               : dimmed ? 0.12
                               : anyHov && !isHov ? 0.4
                               : 1,
                        transition: `opacity 0.22s ${svVisible ? '0ms' : ri * 80 + 'ms'}, background 0.18s`,
                      }}
                      onMouseEnter={() => setHoveredSvStage(stage)}
                      onMouseLeave={() => setHoveredSvStage(null)}
                    >
                      {/* label */}
                      <div title={stage} style={{ width: LBL_W, flexShrink: 0, fontSize: 10, fontWeight: 600,
                        color: labelColor, textAlign: 'right',
                        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {shortName}
                      </div>

                      {/* bar */}
                      <div style={{ flex: 1, position: 'relative' }}>
                        {[1,2,3,4,5,6,7,8,9].map(i => (
                          <div key={i} style={{
                            position: 'absolute', top: 0, bottom: 0, left: `${i * 10}%`,
                            width: 1, background: lineColor, pointerEvents: 'none',
                          }} />
                        ))}
                        <div style={{ display: 'flex', gap: 2, position: 'relative', zIndex: 1 }}>
                          {Array.from({ length: SEGS }, (_, si) => {
                            const segStart = si * segVal
                            const segEnd   = (si + 1) * segVal
                            const fillFrac = count >= segEnd ? 1
                                           : count <= segStart ? 0
                                           : (count - segStart) / segVal
                            // tip-first when count decreased, start-first on load / increase
                            const segDelay = dir === 'rtl'
                              ? (SEGS - 1 - si) * 50 + ri * 80
                              : si * 50 + ri * 80
                            return (
                              <div key={si} style={{
                                flex: 1, height: 9, borderRadius: 2,
                                background: 'var(--th-subtle)',
                                position: 'relative', overflow: 'hidden',
                              }}>
                                <div style={{
                                  position: 'absolute', left: 0, top: 0, bottom: 0,
                                  width: svVisible ? `${fillFrac * 100}%` : '0%',
                                  background: barColor, borderRadius: 2,
                                  transitionProperty: 'width',
                                  transitionDuration: '0.8s',
                                  transitionTimingFunction: 'ease-out',
                                  transitionDelay: `${segDelay}ms`,
                                }} />
                              </div>
                            )
                          })}
                        </div>
                      </div>

                      {/* count · share */}
                      <div style={{ width: CNT_W, flexShrink: 0, display: 'flex', justifyContent: 'flex-end', alignItems: 'baseline', gap: 4, fontVariantNumeric: 'tabular-nums' }}>
                        <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--th-label)' }}>
                          <CountUp value={svVisible ? count : 0} duration={1200} delay={ri * 80} />
                        </span>
                        <span style={{ fontSize: 10, fontWeight: 500, color: 'var(--th-text-dim)' }}>· {share}</span>
                      </div>

                      {/* hover tooltip */}
                      {isHov && (
                        <div style={{
                          position: 'absolute', bottom: '100%', left: LBL_W + GAP + 4, zIndex: 100,
                          marginBottom: 6,
                          background: '#1A2535', color: '#fff',
                          borderRadius: 8, padding: '7px 12px',
                          fontSize: 11, fontWeight: 600,
                          boxShadow: '0 4px 20px rgba(0,0,0,0.35)',
                          pointerEvents: 'none', whiteSpace: 'nowrap',
                        }}>
                          <div style={{ marginBottom: 3 }}>{stage}</div>
                          <div style={{ color: 'rgba(255,255,255,0.65)', fontWeight: 500 }}>
                            {count} leads · {leadContacts > 0 ? (count / leadContacts * 100).toFixed(1) : 0}% of all leads
                          </div>
                          <div style={{
                            position: 'absolute', bottom: -4, left: 16,
                            width: 8, height: 8, background: '#1A2535',
                            transform: 'rotate(45deg)',
                          }} />
                        </div>
                      )}
                    </motion.div>
                  )
                })}
              </div>
            )}
          </div>
        )
      })()}

      {/* ── Full 56-Ratio Conversion Matrix ─────────────────────── */}
      <div ref={matrixRef} style={{ background: 'var(--th-card)', border: `1px solid ${bd}`, borderRadius: 14, marginBottom: 24, overflow: 'hidden', borderLeft: `3px solid ${C.blue}` }}>
        <div style={{ padding: '20px 24px', borderBottom: `1px solid ${bd}` }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--th-label)', textTransform: 'uppercase', letterSpacing: '0.08em', display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: C.blue, boxShadow: `0 0 8px ${C.blue}`, flexShrink: 0 }} />
            Full Conversion Matrix
          </div>
        </div>
        <div style={{ overflowX: 'auto', padding: '0 8px 8px' }}>
          <table style={{ borderCollapse: 'separate', borderSpacing: 3, tableLayout: 'fixed', width: '100%', minWidth: 860 }}>
            <thead>
              <tr>
                <th style={{ width: 130, padding: '10px 12px', textAlign: 'left', position: 'sticky', left: 0, background: 'var(--th-card)', zIndex: 2, fontSize: 10, color: 'var(--th-text-dim)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>From / To</th>
                {MATRIX_COLS.map(col => {
                  const isDrop  = MATRIX_DROP_COLS.has(col.key)
                  const isHovCol = hoveredCell?.colKey === col.key
                  const baseCol  = isDrop ? (isLight ? '#C4161A' : '#FF6B6E') : 'var(--th-text-dim)'
                  const litCol   = isDrop ? (isLight ? '#C4161A' : '#FF6B6E') : (isLight ? '#0D1C2A' : '#E9EEF5')
                  return (
                    <th key={col.key} style={{
                      padding: '10px 4px', textAlign: 'center', fontSize: 10, fontWeight: isHovCol ? 800 : 700,
                      textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap',
                      color: isHovCol ? litCol : baseCol,
                      transition: 'color 0.15s ease',
                    }}>{col.label}</th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {MATRIX_ROWS.map((row, ri) => (
                <tr key={row.key}>
                  <td style={{
                    padding: '9px 12px', position: 'sticky', left: 0, background: 'var(--th-card)', zIndex: 1,
                    fontSize: 12, fontWeight: hoveredCell?.rowKey === row.key ? 800 : 700,
                    color: hoveredCell?.rowKey === row.key ? (isLight ? '#0D1C2A' : '#E9EEF5') : 'var(--th-text)',
                    whiteSpace: 'nowrap', transition: 'color 0.15s ease, font-weight 0.15s ease',
                  }}>{row.label}</td>
                  {MATRIX_COLS.map((col, ci) => {
                    const k           = `${row.key}→${col.key}`
                    const diagDelay   = (ri + ci) * 160
                    const KEY_PATH_IDX = [
                      ['lead','appointment_set'],
                      ['appointment_set','appointment_held'],
                      ['appointment_held','offer_made'],
                      ['offer_made','contract_signed'],
                      ['contract_signed','closed_deal'],
                    ].findIndex(([r,c]) => r === row.key && c === col.key)
                    const isMainPath  = KEY_PATH_IDX !== -1
                    const isKeyLit    = isMainPath && keyPathStep === KEY_PATH_IDX

                    const pathBorder = isMainPath
                      ? isKeyLit
                        ? `2px solid ${isLight ? '#43B749' : '#6FE875'}`
                        : `2px solid ${isLight ? '#226F26' : '#43B749'}`
                      : undefined
                    const pathGlow = isMainPath
                      ? isKeyLit
                        ? '0 0 14px rgba(67,183,73,0.75), inset 0 0 8px rgba(67,183,73,0.18)'
                        : (isLight ? undefined : '0 0 7px rgba(67,183,73,0.45)')
                      : undefined

                    const isHovered  = hoveredCell?.rowKey === row.key && hoveredCell?.colKey === col.key
                    const isInRow    = !isHovered && hoveredCell?.rowKey === row.key
                    const isInCol    = !isHovered && hoveredCell?.colKey === col.key
                    const isFaded    = hoveredCell !== null && !isHovered && !isInRow && !isInCol
                    const isDrop     = MATRIX_DROP_COLS.has(col.key)
                    const hovGlow    = isDrop ? 'rgba(237,31,36,0.6)' : 'rgba(67,183,73,0.6)'

                    if (!row.valid.has(col.key)) {
                      return <td key={col.key} style={{ background: 'transparent', borderRadius: 6 }} />
                    }

                    // shared tile animation style
                    const tileAnim: React.CSSProperties = matrixVisible
                      ? { animation: `matrix-tile-in 0.35s ease ${diagDelay}ms both` }
                      : { opacity: 0 }

                    const data    = allRatios[k]
                    const bgColor = data ? matrixCellBg(col.key, data.pct) : 'transparent'

                    // compute hover-aware box-shadow
                    const hoverShadow = isHovered
                      ? (isLight ? '0 4px 14px rgba(0,0,0,0.22)' : `0 4px 14px ${hovGlow}`)
                      : pathGlow

                    if (!data) {
                      return (
                        <td key={col.key}
                          onMouseEnter={() => setHoveredCell({ rowKey: row.key, colKey: col.key })}
                          onMouseLeave={() => setHoveredCell(null)}
                          style={{
                            padding: '8px 4px', textAlign: 'center', borderRadius: 6,
                            border: pathBorder, boxShadow: hoverShadow,
                            opacity: isFaded ? 0.4 : 1,
                            transform: isHovered ? 'translateY(-2px)' : 'none',
                            transition: 'box-shadow 0.2s ease, border-color 0.2s ease, opacity 0.2s ease, transform 0.2s ease',
                            ...tileAnim,
                          }}>
                          <span style={{ fontSize: 11, color: isLight ? '#9AA5B4' : '#5F6F84' }}>–</span>
                        </td>
                      )
                    }

                    const pct      = data.pct
                    const isZero   = pct === 0
                    const isTinted = bgColor !== 'transparent'
                    const zeroCol  = isLight ? '#9AA5B4' : '#5F6F84'
                    const pctCol   = isZero ? zeroCol : (isTinted ? (isLight ? '#0D1C2A' : '#E9EEF5') : 'var(--th-text)')
                    const cntCol   = isZero ? zeroCol : (isTinted ? (isLight ? '#4B5B70' : 'rgba(233,238,245,0.75)') : 'var(--th-text-dim)')
                    const bandBg   = (isInRow || isInCol) ? (isLight ? 'rgba(74,155,230,0.07)' : 'rgba(74,155,230,0.09)') : undefined

                    return (
                      <td key={col.key}
                        onMouseEnter={() => setHoveredCell({ rowKey: row.key, colKey: col.key })}
                        onMouseLeave={() => setHoveredCell(null)}
                        style={{
                          padding: '0', textAlign: 'center', borderRadius: 6,
                          border: pathBorder, boxShadow: hoverShadow,
                          position: 'relative',
                          opacity: isFaded ? 0.4 : 1,
                          transform: isHovered ? 'translateY(-2px)' : 'none',
                          filter: isHovered ? 'brightness(1.18)' : 'none',
                          transition: 'box-shadow 0.2s ease, border-color 0.2s ease, opacity 0.2s ease, transform 0.2s ease, filter 0.2s ease',
                          ...tileAnim,
                        }}>
                        {/* color fill overlay — delayed so tile appears first, then heats up */}
                        <div style={{
                          position: 'absolute', inset: 0, borderRadius: 6,
                          background: bgColor,
                          opacity: matrixVisible && !isZero && isTinted ? 1 : 0,
                          transition: `opacity 0.4s ease ${diagDelay + 180}ms`,
                          pointerEvents: 'none',
                        }} />
                        {/* row/col band highlight */}
                        {bandBg && (
                          <div style={{ position: 'absolute', inset: 0, borderRadius: 6, background: bandBg, pointerEvents: 'none' }} />
                        )}
                        {/* content */}
                        <div style={{ position: 'relative', zIndex: 1, padding: '8px 4px' }}>
                          <div style={{ fontSize: 12, fontWeight: 700, lineHeight: 1, color: pctCol }}>
                            {isZero ? '0%' : <CountUp value={matrixVisible ? pct : 0} decimals={1} suffix="%" duration={500} delay={diagDelay + 60} />}
                          </div>
                          <div style={{ fontSize: 10, fontWeight: 700, marginTop: 3, lineHeight: 1, color: cntCol }}>
                            {data.to}/{data.from}
                          </div>
                        </div>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {/* Legend: two gradient bars with real numbers */}
        <div style={{ padding: '12px 24px', borderTop: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 11, color: 'var(--th-text-dim)', fontWeight: 600 }}>Progress</span>
            <span style={{ fontSize: 10, color: 'var(--th-text-dim)' }}>0%</span>
            <div style={{ width: 72, height: 10, borderRadius: 3, background: 'linear-gradient(to right, rgba(67,183,73,0.12), rgba(67,183,73,0.60))' }} />
            <span style={{ fontSize: 10, color: 'var(--th-text-dim)' }}>80%+</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 11, color: 'var(--th-text-dim)', fontWeight: 600 }}>Drop-off</span>
            <span style={{ fontSize: 10, color: 'var(--th-text-dim)' }}>0%</span>
            <div style={{ width: 72, height: 10, borderRadius: 3, background: 'linear-gradient(to right, rgba(237,31,36,0.12), rgba(237,31,36,0.60))' }} />
            <span style={{ fontSize: 10, color: 'var(--th-text-dim)' }}>80%+</span>
          </div>
          <div
            onMouseEnter={runKeyPath}
            style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 8, cursor: 'pointer' }}
          >
            <div style={{ width: 10, height: 10, border: `2px solid ${isLight ? '#226F26' : '#43B749'}`, borderRadius: 2, boxShadow: isLight ? undefined : '0 0 5px rgba(67,183,73,0.5)' }} />
            <span style={{ fontSize: 10, color: 'var(--th-text-dim)' }}>Key conversion path</span>
          </div>
        </div>
      </div>

      {/* ── Rep breakdown table ──────────────────────────────────── */}
      {repRows.length > 0 && (() => {
        // ── data ──────────────────────────────────────────────────
        const totals = {
          leads:    repRows.reduce((s, r) => s + r.leads, 0),
          apptSetTo: repRows.reduce((s, r) => s + r.apptSetTo, 0),
          apptSetBy: repRows.reduce((s, r) => s + r.apptSetBy, 0),
          apptHeld: repRows.reduce((s, r) => s + r.apptHeld, 0),
          offers:   repRows.reduce((s, r) => s + r.offers, 0),
          signed:   repRows.reduce((s, r) => s + r.signed, 0),
          closed:   repRows.reduce((s, r) => s + r.closed, 0),
        }

        const REP_BAR_COLS = ['apptHeld','offers','signed','closed'] as const
        type BarKey = typeof REP_BAR_COLS[number]

        // map bar key → repTargets stage key
        const BAR_STAGE_KEY: Record<BarKey, string> = {
          apptHeld: 'appointment_held',
          offers:   'offer_made',
          signed:   'contract_signed',
          closed:   'closed_deal',
        }

        const BAR_W   = 110  // px cap on each bar
        const BAR_GAP = 32   // right gap so bars don't touch
        const W = { rep: 180, plain: 68, bar: BAR_W + BAR_GAP }

        const BAR_COLS: Record<BarKey, string> = {
          apptHeld: 'var(--th-bar-blue)',
          offers:   'var(--th-bar-yellow)',
          signed:   'var(--th-bar-green)',
          closed:   'var(--th-bar-green)',
        }

        const avColors = [C.blue, '#4aa8e0', C.yellow, C.green, '#9b59b6', '#e67e22', '#1abc9c']

        // same cut-offs as Key Conversion Ratios
        const dotColor = (pct: number, fewLeads: boolean) =>
          fewLeads ? 'var(--th-text-muted)'
            : pct >= 60 ? '#43B749' : pct >= 45 ? '#FCAF17' : pct >= 25 ? '#EA8C1C' : '#ED2024'

        type RepLike = { name: string; agentType?: string | null; leads: number; apptHeld: number; apptSetTo: number; apptSetBy: number; offers: number; signed: number; closed: number; conv: string }

        // col max for relative fill when no goal set
        const colMax: Record<BarKey, number> = {
          apptHeld: Math.max(...repRows.map(r => r.apptHeld), 1),
          offers:   Math.max(...repRows.map(r => r.offers),   1),
          signed:   Math.max(...repRows.map(r => r.signed),   1),
          closed:   Math.max(...repRows.map(r => r.closed),   1),
        }

        // Goal progress bar — fills to val/goal (green when met); falls back to relative fill when no goal
        const GoalBar = ({ val, goal, colKey, colorVar, rowDelay, isLoading }: { val: number; goal: number | null; colKey: BarKey; colorVar: string; rowDelay: number; isLoading: boolean }) => {
          const denom = goal ?? colMax[colKey]
          const pct   = Math.min(val / denom, 1) * 100
          const met   = goal !== null && val >= goal
          return (
            <div style={{ marginTop: 4, height: 5, width: BAR_W, borderRadius: 3, background: 'var(--th-bar-track)', position: 'relative', overflow: 'hidden' }}>
              <div style={{
                position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 3,
                background: met ? 'var(--th-bar-green)' : colorVar,
                width: isLoading ? `${pct}%` : '0%',
                transition: `width 0.5s cubic-bezier(0.2,0.7,0.2,1) ${rowDelay}ms`,
              }} />
            </div>
          )
        }

        const renderRow = (rep: RepLike, i: number, isTotal: boolean) => {
          const isHov  = hoveredRepRow === rep.name
          const isDim  = hoveredRepRow !== null && !isHov && !isTotal
          const avCol  = avColors[i % avColors.length]
          const initials = rep.name.split(' ').map((n: string) => n[0] ?? '').join('').slice(0, 2).toUpperCase()
          const convNum   = parseFloat(rep.conv)
          const convPct   = isNaN(convNum) ? 0 : convNum
          const fewLeads  = rep.leads > 0 && rep.leads < 5
          const repType   = rep.agentType === 'fus' ? 'fus' : rep.agentType === 'acq' ? 'acq' : null
          // "0%" not "0.0%" when there are leads but zero conv
          const convLabel = rep.leads === 0 ? '–' : convPct === 0 ? '0%' : rep.conv

          const rowDelay    = repVisible ? i * 40 : 999999
          const barsLoading = repVisible && repLoadedRef.current
          const rowAnim: React.CSSProperties = repVisible
            ? { animation: `fade-in-up 0.4s cubic-bezier(0.2,0.7,0.2,1) ${rowDelay}ms both` }
            : { opacity: 0 }

          const numStyle: React.CSSProperties = { fontSize: 13, fontWeight: 700, lineHeight: 1, color: isTotal ? 'var(--th-label)' : 'var(--th-text)' }
          const dimStyle: React.CSSProperties = { fontSize: 13, fontWeight: 400, lineHeight: 1, color: 'var(--th-text-dim)' }

          return (
            <div key={rep.name}
              onMouseEnter={() => { if (!isTotal) setHoveredRepRow(rep.name) }}
              onMouseLeave={() => setHoveredRepRow(null)}
              style={{
                display: 'flex', alignItems: 'center', padding: '0 24px 0 24px',
                height: 48, minWidth: 860,
                background: isTotal ? 'var(--th-subtle)' : isHov ? 'var(--th-hover)' : 'transparent',
                borderTop: `1px solid var(--th-border)`,
                opacity: isDim ? 0.5 : 1,
                transition: 'opacity 0.2s ease, background 0.2s ease',
                ...rowAnim,
              }}>

              {/* Rep */}
              <div style={{ width: W.rep, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 10 }}>
                {isTotal ? (
                  <div style={{ width: 28, flexShrink: 0 }} />
                ) : (
                  <div style={{
                    width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
                    background: isLight ? `${avCol}22` : 'rgba(13,28,42,0.9)',
                    border: `1.5px solid ${avCol}60`,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 12, fontWeight: 700, color: avCol,
                  }}>{initials}</div>
                )}
                <span style={{ fontSize: isTotal ? 10 : 13, fontWeight: isTotal ? 800 : 600, color: isTotal ? 'var(--th-text-dim)' : 'var(--th-text)', textTransform: isTotal ? 'uppercase' : 'none', letterSpacing: isTotal ? '0.07em' : 'normal', whiteSpace: 'nowrap' }}>
                  {rep.name}
                </span>
              </div>

              {/* Leads */}
              <div style={{ width: W.plain, flexShrink: 0, display: 'flex', alignItems: 'center' }}>
                {rep.leads > 0 ? <span style={numStyle}>{rep.leads}</span> : <span style={dimStyle}>&ndash;</span>}
              </div>

              {/* Set To */}
              <div style={{ width: W.plain, flexShrink: 0, display: 'flex', alignItems: 'center' }}>
                {rep.apptSetTo > 0 ? <span style={numStyle}>{rep.apptSetTo}</span> : <span style={dimStyle}>&ndash;</span>}
              </div>

              {/* Set By */}
              <div style={{ width: W.plain, flexShrink: 0, display: 'flex', alignItems: 'center' }}>
                {rep.apptSetBy > 0 ? <span style={numStyle}>{rep.apptSetBy}</span> : <span style={dimStyle}>&ndash;</span>}
              </div>

              {/* Held / Offers / Contracts / Closed — number + goal bar */}
              {(['apptHeld','offers','signed','closed'] as BarKey[]).map(k => {
                const val  = rep[k as keyof RepLike] as number
                const goal = isTotal ? null : (repType ? (repTargets[`${repType}:${BAR_STAGE_KEY[k]}`] ?? null) : null)
                return (
                  <div key={k} style={{ width: W.bar, flexShrink: 0, display: 'flex', alignItems: 'center' }}>
                    <div>
                      <span style={numStyle}>{val > 0 ? val : <span style={dimStyle}>&ndash;</span>}</span>
                      {!isTotal && <GoalBar val={val} goal={goal} colKey={k} colorVar={BAR_COLS[k]} rowDelay={rowDelay + 200} isLoading={barsLoading} />}
                    </div>
                  </div>
                )
              })}

              {/* Lead to Close — flex:1 absorbs remaining space, 32px right edge */}
              <div style={{ flex: 1, minWidth: 96, paddingRight: 32, display: 'flex', alignItems: 'center' }}>
                {rep.leads === 0 ? (
                  <span style={dimStyle}>&ndash;</span>
                ) : (
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <div style={{ width: 8, height: 8, borderRadius: '50%', background: dotColor(convPct, fewLeads), flexShrink: 0 }} />
                      <span style={{ fontSize: 13, fontWeight: 700, lineHeight: 1, color: 'var(--th-text)' }}>{convLabel}</span>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--th-text-dim)', marginTop: 2 }}>{rep.closed} of {rep.leads}</div>
                  </div>
                )}
              </div>
            </div>
          )
        }

        const teamConv = totals.leads > 0 ? (totals.closed / totals.leads * 100).toFixed(1) + '%' : '0%'

        const HDR: React.CSSProperties = { fontSize: 10, fontWeight: 700, color: 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.08em', whiteSpace: 'nowrap' }

        return (
          <div ref={repRef} style={{ background: 'var(--th-card)', border: `1px solid ${bd}`, borderLeft: `3px solid ${C.blue}`, borderRadius: 14, overflow: 'hidden' }}>

            {/* title bar */}
            <div style={{ padding: '14px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ width: 7, height: 7, borderRadius: '50%', background: C.blue, boxShadow: `0 0 10px ${C.blue}`, display: 'inline-block' }} />
                <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--th-label)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Rep Breakdown</span>
              </div>
              {totalProfit > 0 && (
                <span style={{ fontSize: 12, color: C.green, fontWeight: 600 }}>${(totalProfit / 1000).toFixed(0)}K total potential profit</span>
              )}
            </div>

            {/* scrollable body */}
            <div style={{ overflowX: 'auto' }}>
              {/* column headers — static, sits directly under title divider (issue 1) */}
              <div style={{ display: 'flex', alignItems: 'center', padding: '0 24px', height: 36, borderBottom: `1px solid var(--th-border)`, minWidth: 860, background: 'var(--th-card)' }}>
                <div style={{ width: W.rep,   flexShrink: 0, ...HDR }}>Rep</div>
                <div style={{ width: W.plain, flexShrink: 0, ...HDR }}>Leads</div>
                <div style={{ width: W.plain, flexShrink: 0, ...HDR }}>Set To</div>
                <div style={{ width: W.plain, flexShrink: 0, ...HDR }}>Set By</div>
                {(['apptHeld','offers','signed','closed'] as BarKey[]).map(k => (
                  <div key={k} style={{ width: W.bar, flexShrink: 0, ...HDR }}>
                    {{ apptHeld: 'Held', offers: 'Offers', signed: 'Contracts', closed: 'Closed' }[k]}
                  </div>
                ))}
                <div style={{ flex: 1, minWidth: 96, paddingRight: 32, ...HDR }}>Lead to Close</div>
              </div>

              {/* rows */}
              {repRows.map((rep, i) => renderRow(rep, i, false))}
              {repRows.length > 1 && renderRow({ name: 'Team Total', ...totals, conv: teamConv }, repRows.length, true)}
            </div>
          </div>
        )
      })()}

      {/* ── Agent Performance Metrics ────────────────────────────── */}
      {callLogs.length > 0 && (() => {
        const acqFusPerf = perfRows.filter(r => { const t = repNameToType.get(r.agent); return t === 'acq' || t === 'fus' })
        const visiblePerf = callRepType === 'all' ? acqFusPerf : acqFusPerf.filter(r => repNameToType.get(r.agent) === callRepType)
        const avColors = [C.blue, '#4aa8e0', C.yellow, C.green, '#9b59b6', '#e67e22', '#1abc9c']
        const CP_HDR: React.CSSProperties = { fontSize: 10, fontWeight: 700, color: 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.08em', whiteSpace: 'nowrap' }
        // numeric cols fixed; Agent uses flex:1 to absorb remaining card width
        const CW = { talkTime: 100, total: 72, outbound: 80, inbound: 72, completed: 80, avgDur: 90 }
        const minW = 760

        return (
          <div style={{ background: 'var(--th-card)', border: `1px solid ${bd}`, borderLeft: `3px solid ${C.blue}`, borderRadius: 14, overflow: 'hidden', marginTop: 24, marginBottom: 24 }}>
            {/* title bar */}
            <div style={{ padding: '14px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ width: 7, height: 7, borderRadius: '50%', background: C.blue, boxShadow: `0 0 10px ${C.blue}`, display: 'inline-block' }} />
                <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--th-label)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Call Performance</span>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: 4 }}>
                  {(['all', 'acq', 'fus'] as const).map(t => {
                    const sel = callRepType === t
                    return (
                      <button key={t} onClick={() => setCallRepType(t)} style={{
                        padding: '3px 10px', borderRadius: 20, fontSize: 10, fontWeight: 700, cursor: 'pointer',
                        border: `1px solid ${sel ? 'transparent' : (isLight ? 'rgba(13,28,42,0.12)' : 'rgba(255,255,255,0.10)')}`,
                        background: sel ? (isLight ? '#1F65A8' : '#4A9BE6') : (isLight ? '#FFFFFF' : '#131C28'),
                        color: sel ? (isLight ? '#FFFFFF' : '#070B11') : (isLight ? '#4B5B70' : '#9BA9BB'),
                        transition: 'all 0.15s',
                      }}>{t.toUpperCase()}</button>
                    )
                  })}
                </div>
                <div style={{ width: 1, height: 14, background: 'var(--th-border)' }} />
                <div style={{ display: 'flex', gap: 4 }}>
                  {([['all', 'All'], ['project_blue', 'Project Blue']] as const).map(([val, label]) => {
                    const sel = callSource === val
                    return (
                      <button key={val} onClick={() => setCallSource(val)} style={{
                        padding: '3px 10px', borderRadius: 20, fontSize: 10, fontWeight: 700, cursor: 'pointer',
                        border: `1px solid ${sel ? 'transparent' : (isLight ? 'rgba(13,28,42,0.12)' : 'rgba(255,255,255,0.10)')}`,
                        background: sel ? '#FCAF17' : (isLight ? '#FFFFFF' : '#131C28'),
                        color: sel ? '#0D1C2A' : (isLight ? '#4B5B70' : '#9BA9BB'),
                        transition: 'all 0.15s',
                      }}>{label}</button>
                    )
                  })}
                </div>
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              {/* column headers */}
              <div style={{ display: 'flex', alignItems: 'center', padding: '0 24px', height: 36, borderBottom: `1px solid var(--th-border)`, minWidth: minW, background: 'var(--th-card)' }}>
                <div style={{ flex: 1, minWidth: 160, ...CP_HDR }}>Agent</div>
                <div style={{ width: CW.talkTime, flexShrink: 0, ...CP_HDR }}>Talk Time</div>
                <div style={{ width: CW.total,    flexShrink: 0, ...CP_HDR }}>Total</div>
                <div style={{ width: CW.outbound, flexShrink: 0, ...CP_HDR }}>Outbound</div>
                <div style={{ width: CW.inbound,  flexShrink: 0, ...CP_HDR }}>Inbound</div>
                <div style={{ width: CW.completed,flexShrink: 0, ...CP_HDR }}>Completed</div>
                <div style={{ width: CW.avgDur,   flexShrink: 0, paddingRight: 32, ...CP_HDR }}>Avg Duration</div>
              </div>

              {visiblePerf.length === 0 ? (
                <div style={{ padding: '24px', textAlign: 'center', fontSize: 12, color: 'var(--th-text-dim)' }}>No calls match the selected filters</div>
              ) : visiblePerf.map((row, i) => {
                const isHov = hoveredCallRow === row.agent
                const isDim = hoveredCallRow !== null && !isHov
                const avCol = avColors[i % avColors.length]
                const initials = row.agent.split(' ').map((n: string) => n[0] ?? '').join('').slice(0, 2).toUpperCase()
                const numStyle: React.CSSProperties = { fontSize: 13, fontWeight: 700, lineHeight: 1, color: 'var(--th-text)' }
                const dimStyle: React.CSSProperties = { fontSize: 13, fontWeight: 400, lineHeight: 1, color: 'var(--th-text-dim)' }

                return (
                  <div key={row.agent}
                    onMouseEnter={() => setHoveredCallRow(row.agent)}
                    onMouseLeave={() => setHoveredCallRow(null)}
                    style={{
                      display: 'flex', alignItems: 'center', padding: '0 24px',
                      height: 48, minWidth: minW,
                      background: isHov ? 'var(--th-hover)' : 'transparent',
                      borderTop: `1px solid var(--th-border)`,
                      opacity: isDim ? 0.5 : 1,
                      transition: 'opacity 0.2s ease, background 0.2s ease',
                    }}>

                    {/* Agent */}
                    <div style={{ flex: 1, minWidth: 160, display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{
                        width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
                        background: isLight ? `${avCol}22` : 'rgba(13,28,42,0.9)',
                        border: `1.5px solid ${avCol}60`,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 11, fontWeight: 700, color: avCol,
                      }}>{initials}</div>
                      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--th-text)', whiteSpace: 'nowrap' }}>{row.agent}</span>
                    </div>

                    {/* Talk Time */}
                    <div style={{ width: CW.talkTime, flexShrink: 0, display: 'flex', alignItems: 'center' }}>
                      <span style={{ fontSize: 13, fontWeight: 700, lineHeight: 1, color: C.blue }}>{fmtTalkTime(row.talkSec)}</span>
                    </div>

                    {/* Total */}
                    <div style={{ width: CW.total, flexShrink: 0, display: 'flex', alignItems: 'center' }}>
                      {row.total > 0 ? <span style={numStyle}>{row.total}</span> : <span style={dimStyle}>&ndash;</span>}
                    </div>

                    {/* Outbound */}
                    <div style={{ width: CW.outbound, flexShrink: 0, display: 'flex', alignItems: 'center' }}>
                      {row.outbound > 0 ? <span style={{ ...numStyle, color: C.blue }}>{row.outbound}</span> : <span style={dimStyle}>&ndash;</span>}
                    </div>

                    {/* Inbound */}
                    <div style={{ width: CW.inbound, flexShrink: 0, display: 'flex', alignItems: 'center' }}>
                      {row.inbound > 0 ? <span style={numStyle}>{row.inbound}</span> : <span style={dimStyle}>&ndash;</span>}
                    </div>

                    {/* Completed */}
                    <div style={{ width: CW.completed, flexShrink: 0, display: 'flex', alignItems: 'center' }}>
                      {row.completed > 0 ? <span style={{ ...numStyle, color: C.green }}>{row.completed}</span> : <span style={dimStyle}>&ndash;</span>}
                    </div>

                    {/* Avg Duration */}
                    <div style={{ width: CW.avgDur, flexShrink: 0, paddingRight: 32, display: 'flex', alignItems: 'center' }}>
                      <span style={dimStyle}>{fmtAvgDuration(row.avgDurSec)}</span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )
      })()}

      {/* ── ACQ Positive KPI Matrix ───────────────────────────────── */}
      {matrixAgents.length > 0 && (() => {
        const TILE_W = 72; const TILE_H = 44; const GAP = 4
        const AGENT_W = 180
        const avColors = [C.blue, '#4aa8e0', C.yellow, C.green, '#9b59b6', '#e67e22', '#1abc9c']
        const numCol = isLight ? '#0D1C2A' : '#E9EEF5'
        const zeroCol = 'var(--th-text-dim)'
        const tileBg = (count: number, max: number, rgba: string) => {
          if (count === 0 || max === 0) return isLight ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.04)'
          const intensity = 0.12 + Math.min(count / max, 1) * 0.48
          return `rgba(${rgba},${intensity.toFixed(3)})`
        }
        return (
          <div ref={posKpiRef} style={{ background: 'var(--th-card)', border: `1px solid ${bd}`, borderLeft: `3px solid ${C.green}`, borderRadius: 14, overflow: 'hidden', marginBottom: 24 }}>
            <div style={{ padding: '14px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: C.green, boxShadow: `0 0 10px ${C.green}`, display: 'inline-block' }} />
              <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--th-label)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>ACQ Positive KPIs</span>
            </div>
            <div style={{ padding: '12px 24px 16px' }}>
              {/* column headers */}
              <div style={{ display: 'flex', alignItems: 'flex-end', marginBottom: GAP }}>
                <div style={{ width: AGENT_W, flexShrink: 0, marginRight: GAP }} />
                {POSITIVE_KPIS.map(k => (
                  <div key={k.key} style={{ flex: 1, minWidth: TILE_W, marginRight: GAP, fontSize: 9, fontWeight: 700, color: 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.07em', textAlign: 'center', lineHeight: 1.3 }}>{k.label}</div>
                ))}
              </div>
              {/* agent rows */}
              {matrixAgents.map((agent, ai) => {
                const isHov = hoveredPosAgent === agent
                const isDim = hoveredPosAgent !== null && !isHov
                const avCol = avColors[ai % avColors.length]
                const initials = agent.split(' ').map((n: string) => n[0] ?? '').join('').slice(0, 2).toUpperCase()
                const rowAnim: React.CSSProperties = posKpiVisible
                  ? { animation: `fade-in-up 0.4s cubic-bezier(0.2,0.7,0.2,1) ${ai * 50}ms both` }
                  : { opacity: 0 }
                return (
                  <div key={agent}
                    onMouseEnter={() => setHoveredPosAgent(agent)}
                    onMouseLeave={() => setHoveredPosAgent(null)}
                    style={{ display: 'flex', alignItems: 'center', marginBottom: GAP, opacity: isDim ? 0.35 : 1, transition: 'opacity 0.2s', ...rowAnim }}>
                    {/* agent cell */}
                    <div style={{ width: AGENT_W, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8, marginRight: GAP }}>
                      <div style={{ width: 28, height: 28, borderRadius: '50%', flexShrink: 0, background: isLight ? `${avCol}22` : 'rgba(13,28,42,0.9)', border: `1.5px solid ${avCol}60`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, color: avCol }}>{initials}</div>
                      <span style={{ fontSize: 13, fontWeight: isHov ? 700 : 500, color: 'var(--th-text)', whiteSpace: 'nowrap', transition: 'font-weight 0.15s' }}>{agent}</span>
                    </div>
                    {/* tiles */}
                    {POSITIVE_KPIS.map(k => {
                      const count = agentKpiMatrix.get(agent)?.get(k.key) ?? 0
                      const max   = posKpiMaxes.get(k.key) ?? 1
                      const bg    = tileBg(count, max, '67,183,73')
                      return (
                        <div key={k.key} style={{
                          flex: 1, minWidth: TILE_W, height: TILE_H, marginRight: GAP, borderRadius: 6,
                          background: bg, transition: 'background 0.3s, transform 0.15s, box-shadow 0.15s',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          transform: isHov ? 'translateY(-2px)' : 'none',
                          boxShadow: isHov && count > 0 ? '0 4px 12px rgba(67,183,73,0.25)' : 'none',
                          cursor: 'default',
                        }}>
                          <span style={{ fontSize: 13, fontWeight: 700, color: count > 0 ? numCol : zeroCol, lineHeight: 1 }}>
                            {count > 0 ? <CountUp value={posKpiVisible ? count : 0} duration={800} delay={ai * 50 + 200} /> : '–'}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          </div>
        )
      })()}

      {/* ── ACQ Negative KPI Matrix ───────────────────────────────── */}
      {matrixAgents.length > 0 && (() => {
        const TILE_W = 72; const TILE_H = 44; const GAP = 4
        const AGENT_W = 180
        const avColors = [C.blue, '#4aa8e0', C.yellow, C.green, '#9b59b6', '#e67e22', '#1abc9c']
        const numCol = isLight ? '#0D1C2A' : '#E9EEF5'
        const zeroCol = 'var(--th-text-dim)'
        const tileBg = (count: number, max: number, rgba: string) => {
          if (count === 0 || max === 0) return isLight ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.04)'
          const intensity = 0.12 + Math.min(count / max, 1) * 0.48
          return `rgba(${rgba},${intensity.toFixed(3)})`
        }
        return (
          <div ref={negKpiRef} style={{ background: 'var(--th-card)', border: `1px solid ${bd}`, borderLeft: `3px solid ${C.red}`, borderRadius: 14, overflow: 'hidden', marginBottom: 28 }}>
            <div style={{ padding: '14px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: C.red, boxShadow: `0 0 10px ${C.red}`, display: 'inline-block' }} />
              <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--th-label)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>ACQ Negative KPIs</span>
            </div>
            <div style={{ padding: '12px 24px 16px' }}>
              {/* column headers */}
              <div style={{ display: 'flex', alignItems: 'flex-end', marginBottom: GAP }}>
                <div style={{ width: AGENT_W, flexShrink: 0, marginRight: GAP }} />
                {NEGATIVE_KPIS.map(k => (
                  <div key={k.key} style={{ flex: 1, minWidth: TILE_W, marginRight: GAP, fontSize: 9, fontWeight: 700, color: 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.07em', textAlign: 'center', lineHeight: 1.3 }}>{k.label}</div>
                ))}
              </div>
              {/* agent rows */}
              {matrixAgents.map((agent, ai) => {
                const isHov = hoveredNegAgent === agent
                const isDim = hoveredNegAgent !== null && !isHov
                const avCol = avColors[ai % avColors.length]
                const initials = agent.split(' ').map((n: string) => n[0] ?? '').join('').slice(0, 2).toUpperCase()
                const rowAnim: React.CSSProperties = negKpiVisible
                  ? { animation: `fade-in-up 0.4s cubic-bezier(0.2,0.7,0.2,1) ${ai * 50}ms both` }
                  : { opacity: 0 }
                return (
                  <div key={agent}
                    onMouseEnter={() => setHoveredNegAgent(agent)}
                    onMouseLeave={() => setHoveredNegAgent(null)}
                    style={{ display: 'flex', alignItems: 'center', marginBottom: GAP, opacity: isDim ? 0.35 : 1, transition: 'opacity 0.2s', ...rowAnim }}>
                    <div style={{ width: AGENT_W, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8, marginRight: GAP }}>
                      <div style={{ width: 28, height: 28, borderRadius: '50%', flexShrink: 0, background: isLight ? `${avCol}22` : 'rgba(13,28,42,0.9)', border: `1.5px solid ${avCol}60`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, color: avCol }}>{initials}</div>
                      <span style={{ fontSize: 13, fontWeight: isHov ? 700 : 500, color: 'var(--th-text)', whiteSpace: 'nowrap', transition: 'font-weight 0.15s' }}>{agent}</span>
                    </div>
                    {NEGATIVE_KPIS.map(k => {
                      const count = agentKpiMatrix.get(agent)?.get(k.key) ?? 0
                      const max   = negKpiMaxes.get(k.key) ?? 1
                      const bg    = tileBg(count, max, '237,31,36')
                      return (
                        <div key={k.key} style={{
                          flex: 1, minWidth: TILE_W, height: TILE_H, marginRight: GAP, borderRadius: 6,
                          background: bg, transition: 'background 0.3s, transform 0.15s, box-shadow 0.15s',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          transform: isHov ? 'translateY(-2px)' : 'none',
                          boxShadow: isHov && count > 0 ? '0 4px 12px rgba(237,31,36,0.22)' : 'none',
                          cursor: 'default',
                        }}>
                          <span style={{ fontSize: 13, fontWeight: 700, color: count > 0 ? numCol : zeroCol, lineHeight: 1 }}>
                            {count > 0 ? <CountUp value={negKpiVisible ? count : 0} duration={800} delay={ai * 50 + 200} /> : '–'}
                          </span>
                        </div>
                      )
                    })}
                    <div style={{ flex: 1 }} />
                  </div>
                )
              })}
            </div>
          </div>
        )
      })()}

      {/* ── Qualification Status per Lead Source ──────────────── */}
      {(() => {
        const QL_HDR: React.CSSProperties = { fontSize: 10, fontWeight: 700, color: 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.08em', whiteSpace: 'nowrap' }
        const QUAL_BAR: Record<string, string> = { Qualified: C.green, Pending: '#E8B84B', Disqualified: C.red }
        const SEG_DELAY: Record<string, number> = { Qualified: 0, Pending: 380, Disqualified: 760 }
        const rows = [...qualBySource.entries()]
          .map(([src, qmap]) => {
            const total = [...qmap.values()].reduce((s, v) => s + v, 0)
            const qual  = qmap.get('Qualified') ?? 0
            return { src, qmap, total, qual }
          })
          .sort((a, b) => b.total - a.total)
        const maxTotal = Math.max(...rows.map(r => r.total), 1)
        return (
          <div ref={qualRef} style={{ marginTop: 32, background: 'var(--th-card)', border: `1px solid ${bd}`, borderLeft: `3px solid ${C.blue}`, borderRadius: 14, overflow: 'hidden' }}>
            <div style={{ padding: '14px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: C.blue, boxShadow: `0 0 10px ${C.blue}`, display: 'inline-block', flexShrink: 0 }} />
              <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--th-label)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Qualification Status per Lead Source</span>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                <colgroup>
                  <col style={{ width: 260 }} />
                  <col style={{ width: 90 }} />
                  <col style={{ width: 90 }} />
                  <col style={{ width: 110 }} />
                  <col style={{ width: 80 }} />
                  <col style={{ width: 120 }} />
                  <col />
                </colgroup>
                <thead>
                  <tr style={{ borderBottom: `1px solid ${bd}` }}>
                    <th style={{ padding: '10px 20px', textAlign: 'left', ...QL_HDR }}>Lead Source</th>
                    {QUAL_COLS.map(q => (
                      <th key={q} style={{ padding: '10px 12px', textAlign: 'right', ...QL_HDR }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, justifyContent: 'flex-end' }}>
                          <span style={{ width: 6, height: 6, borderRadius: '50%', background: QUAL_COLORS[q], display: 'inline-block', flexShrink: 0 }} />
                          {q}
                        </span>
                      </th>
                    ))}
                    <th style={{ padding: '10px 12px', textAlign: 'right', ...QL_HDR }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, justifyContent: 'flex-end' }}>
                        <span style={{ width: 6, height: 6, borderRadius: '50%', background: C.green, display: 'inline-block', flexShrink: 0 }} />
                        Qual %
                      </span>
                    </th>
                    <th style={{ padding: '10px 12px', textAlign: 'right', ...QL_HDR }}>Total</th>
                    <th style={{ padding: '10px 20px', textAlign: 'left', ...QL_HDR }}>Breakdown</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ src, qmap, total, qual }, rowIdx) => {
                    const isHov     = hoveredQualRow === src
                    const isDim     = hoveredQualRow !== null && !isHov
                    const qualPct   = total > 0 ? Math.round(qual / total * 100) : 0
                    const volumePct = (total / maxTotal) * 100
                    const visSegs   = QUAL_COLS.filter(qk => (qmap.get(qk) ?? 0) > 0)
                    const rowDelay  = rowIdx * 40
                    return (
                      <tr key={src}
                        onMouseEnter={() => setHoveredQualRow(src)}
                        onMouseLeave={() => setHoveredQualRow(null)}
                        style={{ borderTop: `1px solid var(--th-border)`, opacity: isDim ? 0.35 : 1, transition: 'opacity 0.15s, background 0.12s', background: isHov ? 'var(--th-subtle)' : 'transparent' }}
                      >
                        <td title={src} style={{ padding: '10px 20px', fontSize: 13, fontWeight: isHov ? 700 : 600, color: 'var(--th-text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 260, transition: 'font-weight 0.1s' }}>{src}</td>
                        {QUAL_COLS.map(q => {
                          const v = qmap.get(q) ?? 0
                          return <td key={q} style={{ padding: '10px 12px', textAlign: 'right', fontSize: 13, fontWeight: v > 0 ? 700 : 400, color: v > 0 ? 'var(--th-text)' : 'var(--th-text-dim)', fontVariantNumeric: 'tabular-nums' }}>{v > 0 ? v : '–'}</td>
                        })}
                        <td style={{ padding: '10px 12px', textAlign: 'right', fontSize: 13, fontWeight: total > 0 ? 700 : 400, color: total > 0 ? 'var(--th-text)' : 'var(--th-text-dim)', fontVariantNumeric: 'tabular-nums' }}>
                          {total > 0 ? `${qualPct}%` : '–'}
                        </td>
                        <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: 3 }}>
                            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--th-text)', fontVariantNumeric: 'tabular-nums' }}>{total}</span>
                            <div style={{ width: 48, height: 3, borderRadius: 2, background: 'var(--th-border)' }}>
                              <div style={{ height: '100%', width: `${volumePct}%`, background: C.blue, borderRadius: 2 }} />
                            </div>
                          </div>
                        </td>
                        <td style={{ padding: '10px 20px' }}>
                          {total > 0 && (
                            <>
                              <div style={{ display: 'flex', gap: 2, height: 12, alignItems: 'center', minWidth: 100 }}>
                                {QUAL_COLS.map(qk => {
                                  const p = ((qmap.get(qk) ?? 0) / total) * 100
                                  if (p === 0) return null
                                  const isFirst = qk === visSegs[0]
                                  const isLast  = qk === visSegs[visSegs.length - 1]
                                  const br = isFirst && isLast ? 6 : isFirst ? '6px 3px 3px 6px' : isLast ? '3px 6px 6px 3px' : 3
                                  const delay = rowDelay + SEG_DELAY[qk]
                                  return (
                                    <div key={qk} style={{
                                      width: qualVisible ? `${p}%` : '0%',
                                      height: 12, background: QUAL_BAR[qk], borderRadius: br,
                                      transition: `width 0.4s cubic-bezier(0.2,0.7,0.2,1) ${delay}ms`,
                                    }} />
                                  )
                                })}
                              </div>
                              {isHov && (
                                <div style={{ display: 'flex', gap: 10, marginTop: 5 }}>
                                  {QUAL_COLS.map(qk => {
                                    const count = qmap.get(qk) ?? 0
                                    if (count === 0) return null
                                    const p = Math.round((count / total) * 100)
                                    return (
                                      <span key={qk} style={{ fontSize: 10, fontWeight: 700, color: QUAL_BAR[qk], whiteSpace: 'nowrap' }}>
                                        {count} · {p}%
                                      </span>
                                    )
                                  })}
                                </div>
                              )}
                            </>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      })()}

      {/* ── Lead Source per Qualification per Agent ────────────── */}
      {(() => {
        const QL_HDR: React.CSSProperties = { fontSize: 10, fontWeight: 700, color: 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.08em', whiteSpace: 'nowrap' }
        const QUAL_BAR: Record<string, string> = { Qualified: C.green, Pending: '#E8B84B', Disqualified: C.red }
        const SEG_DELAY: Record<string, number> = { Qualified: 0, Pending: 380, Disqualified: 760 }
        const sortedSources = [...qualBySourceAgent.entries()].sort((a, b) => a[0].localeCompare(b[0]))
        let globalRowIdx = 0
        return (
          <div ref={lsaRef} style={{ marginTop: 24, background: 'var(--th-card)', border: `1px solid ${bd}`, borderLeft: `3px solid ${C.blue}`, borderRadius: 14, overflow: 'hidden' }}>
            <div style={{ padding: '14px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: C.blue, boxShadow: `0 0 10px ${C.blue}`, display: 'inline-block', flexShrink: 0 }} />
              <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--th-label)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Lead Source per Qualification per Agent</span>
            </div>
            {sortedSources.map(([src, agentMap], srcIdx) => {
              const agentRows = [...agentMap.entries()]
                .filter(([agent]) => { const t = repNameToType.get(agent); return t === 'acq' || t === 'fus' })
                .map(([agent, qmap]) => {
                  const total = [...qmap.values()].reduce((s, v) => s + v, 0)
                  const qual  = qmap.get('Qualified') ?? 0
                  return { agent, qmap, total, qual }
                })
                .sort((a, b) => b.total - a.total)
              if (agentRows.length === 0) return null
              const srcMaxTotal = Math.max(...agentRows.map(r => r.total), 1)
              return (
                <div key={src} style={{ borderTop: `1px solid ${bd}` }}>
                  <div style={{ padding: '9px 20px', background: isLight ? 'rgba(48,125,192,0.06)' : 'rgba(48,125,192,0.1)', fontSize: 11, fontWeight: 700, color: C.blue, textTransform: 'uppercase', letterSpacing: '0.07em' }}>{src}</div>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                      <colgroup>
                        <col style={{ width: 220 }} />
                        <col style={{ width: 90 }} />
                        <col style={{ width: 90 }} />
                        <col style={{ width: 110 }} />
                        <col style={{ width: 80 }} />
                        <col style={{ width: 120 }} />
                        <col />
                      </colgroup>
                      {srcIdx === 0 && (
                        <thead>
                          <tr style={{ borderBottom: `1px solid ${bd}` }}>
                            <th style={{ padding: '8px 20px', textAlign: 'left', ...QL_HDR }}>Agent</th>
                            {QUAL_COLS.map(q => (
                              <th key={q} style={{ padding: '8px 12px', textAlign: 'right', ...QL_HDR }}>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, justifyContent: 'flex-end' }}>
                                  <span style={{ width: 6, height: 6, borderRadius: '50%', background: QUAL_COLORS[q], display: 'inline-block', flexShrink: 0 }} />
                                  {q}
                                </span>
                              </th>
                            ))}
                            <th style={{ padding: '8px 12px', textAlign: 'right', ...QL_HDR }}>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, justifyContent: 'flex-end' }}>
                                <span style={{ width: 6, height: 6, borderRadius: '50%', background: C.green, display: 'inline-block', flexShrink: 0 }} />
                                Qual %
                              </span>
                            </th>
                            <th style={{ padding: '8px 12px', textAlign: 'right', ...QL_HDR }}>Total</th>
                            <th style={{ padding: '8px 20px', textAlign: 'left', ...QL_HDR }}>Breakdown</th>
                          </tr>
                        </thead>
                      )}
                      <tbody>
                        {agentRows.map(({ agent, qmap, total, qual }) => {
                          const rowIdx    = globalRowIdx++
                          const rowKey    = `${src}:${agent}`
                          const isHov     = hoveredLsaRow === rowKey
                          const srcHov    = hoveredLsaRow?.startsWith(`${src}:`) ?? false
                          const isDim     = srcHov && !isHov
                          const qualPct   = total > 0 ? Math.round(qual / total * 100) : 0
                          const volumePct = (total / srcMaxTotal) * 100
                          const visSegs   = QUAL_COLS.filter(qk => (qmap.get(qk) ?? 0) > 0)
                          const rowDelay  = rowIdx * 40
                          return (
                            <tr key={agent}
                              onMouseEnter={() => setHoveredLsaRow(rowKey)}
                              onMouseLeave={() => setHoveredLsaRow(null)}
                              style={{ borderTop: `1px solid var(--th-border)`, opacity: isDim ? 0.35 : 1, transition: 'opacity 0.15s, background 0.12s', background: isHov ? 'var(--th-subtle)' : 'transparent' }}
                            >
                              <td title={agent} style={{ padding: '9px 20px', fontSize: 13, fontWeight: isHov ? 700 : 600, color: 'var(--th-text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 220, transition: 'font-weight 0.1s' }}>{agent}</td>
                              {QUAL_COLS.map(q => {
                                const v = qmap.get(q) ?? 0
                                return <td key={q} style={{ padding: '9px 12px', textAlign: 'right', fontSize: 13, fontWeight: v > 0 ? 700 : 400, color: v > 0 ? 'var(--th-text)' : 'var(--th-text-dim)', fontVariantNumeric: 'tabular-nums' }}>{v > 0 ? v : '–'}</td>
                              })}
                              <td style={{ padding: '9px 12px', textAlign: 'right', fontSize: 13, fontWeight: total > 0 ? 700 : 400, color: total > 0 ? 'var(--th-text)' : 'var(--th-text-dim)', fontVariantNumeric: 'tabular-nums' }}>
                                {total > 0 ? `${qualPct}%` : '–'}
                              </td>
                              <td style={{ padding: '9px 12px', textAlign: 'right' }}>
                                <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: 3 }}>
                                  <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--th-text)', fontVariantNumeric: 'tabular-nums' }}>{total}</span>
                                  <div style={{ width: 48, height: 3, borderRadius: 2, background: 'var(--th-border)' }}>
                                    <div style={{ height: '100%', width: `${volumePct}%`, background: C.blue, borderRadius: 2 }} />
                                  </div>
                                </div>
                              </td>
                              <td style={{ padding: '9px 20px' }}>
                                {total > 0 && (
                                  <>
                                    <div style={{ display: 'flex', gap: 2, height: 12, alignItems: 'center', minWidth: 100 }}>
                                      {QUAL_COLS.map(qk => {
                                        const p = ((qmap.get(qk) ?? 0) / total) * 100
                                        if (p === 0) return null
                                        const isFirst = qk === visSegs[0]
                                        const isLast  = qk === visSegs[visSegs.length - 1]
                                        const br = isFirst && isLast ? 6 : isFirst ? '6px 3px 3px 6px' : isLast ? '3px 6px 6px 3px' : 3
                                        const delay = rowDelay + SEG_DELAY[qk]
                                        return (
                                          <div key={qk} style={{
                                            width: lsaVisible ? `${p}%` : '0%',
                                            height: 12, background: QUAL_BAR[qk], borderRadius: br,
                                            transition: `width 0.4s cubic-bezier(0.2,0.7,0.2,1) ${delay}ms`,
                                          }} />
                                        )
                                      })}
                                    </div>
                                    {isHov && (
                                      <div style={{ display: 'flex', gap: 10, marginTop: 5 }}>
                                        {QUAL_COLS.map(qk => {
                                          const count = qmap.get(qk) ?? 0
                                          if (count === 0) return null
                                          const p = Math.round((count / total) * 100)
                                          return <span key={qk} style={{ fontSize: 10, fontWeight: 700, color: QUAL_BAR[qk], whiteSpace: 'nowrap' }}>{count} · {p}%</span>
                                        })}
                                      </div>
                                    )}
                                  </>
                                )}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )
            })}
          </div>
        )
      })()}

      </div>{/* end scrollable content */}
    </div>
  )
}
