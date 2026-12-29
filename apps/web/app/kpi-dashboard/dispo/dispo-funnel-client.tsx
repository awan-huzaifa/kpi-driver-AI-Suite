'use client'

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react'
import { motion } from 'framer-motion'
import { C } from '@/components/platform/brand'
import DateRangePicker, { periodBounds, type DatePeriod } from '@/components/ui/date-range-picker'
import SourcePicker from '../source-picker'
import type { RepTargets } from '@/app/actions/kpi/rep-targets'

type KpiEvent = {
  id: string
  contact_id: string
  contact_name: string | null
  kpi_name: string
  occurred_at: string
  lead_source: string | null
  quality: string | null
  stage: string | null
  dispo_manager: string | null
  dispo_lead_manager: string | null
  ghl_user_name: string | null
  user_id: string | null
  potential_profit: number | null
}

type Rep = { id: string; full_name: string; agent_type: string | null }

interface Props {
  kpiEvents:  KpiEvent[]
  reps:       Rep[]
  repTargets: RepTargets
}

function getRepName(e: KpiEvent): string {
  return e.dispo_manager ?? e.ghl_user_name ?? 'Unknown'
}

const DISPO_STAGES = [
  'New Potential Buyer', 'Showing Requested', 'Offer Received', 'Interested',
  'Contract Signed', 'Qualified', 'Responded', 'Dead', 'DND',
] as const
import ThemeToggle from '@/components/ui/theme-toggle'

// ── helpers ───────────────────────────────────────────────────────────────────

function uniqueAt(events: KpiEvent[], ...kpiNames: string[]): number {
  const s = new Set<string>()
  for (const e of events) if (kpiNames.includes(e.kpi_name)) s.add(e.contact_id)
  return s.size
}

function pct(num: number, den: number): string {
  if (!den || !num) return '0%'
  return (num / den * 100).toFixed(1) + '%'
}

function ratioColor(val: number | null | undefined): string {
  if (val == null) return C.dimText
  if (val >= 80) return C.green
  if (val >= 60) return '#78c97e'
  if (val >= 40) return C.yellow
  if (val >= 20) return '#f59e0b'
  if (val >   0) return C.red
  return C.dimText
}

// ── Stage Volume helpers ──────────────────────────────────────────────────────

const DISPO_SV_GROUPS = [
  { id: 'blue',  color: '#307DC0', label: 'Lead Flow', test: (k: string) => /^(lead|lead_assigned|interested|showing_requested|showing_set|showing_held)$/.test(k) },
  { id: 'amber', color: '#FCAF17', label: 'Pipeline',  test: (k: string) => /^(offer_received|contract_sent_received)$/.test(k) },
  { id: 'green', color: '#43B749', label: 'Closed',    test: (k: string) => /^(contract_signed|closed_deal|contract_signed_owned_rentals|closed_deal_owned_rentals)$/.test(k) },
  { id: 'red',   color: '#C4161A', label: 'Dropped',   test: (k: string) => /^(no_show|showing_cancelled|offer_rejected|contract_rejected|cancelled_deal)$/.test(k) },
]
function svDispoGroupId(key: string) { return DISPO_SV_GROUPS.find(g => g.test(key))?.id ?? 'other' }
function svDispoColor(key: string)   { return DISPO_SV_GROUPS.find(g => g.test(key))?.color ?? '#6B7280' }

const DISPO_ALL_STAGE_LABELS: Record<string, string> = {
  lead: 'Lead', lead_assigned: 'Lead Assigned', interested: 'Interested',
  showing_requested: 'Showing Requested', showing_set: 'Showing Set', showing_held: 'Showing Held',
  no_show: 'No Show', showing_cancelled: 'Show. Cancelled', offer_received: 'Offer Received',
  offer_rejected: 'Offer Rejected', contract_sent_received: 'Cont. Sent/Recv.',
  contract_rejected: 'Cont. Rejected', contract_signed: 'Contract Signed',
  contract_signed_owned_rentals: 'Signed (O&R)', cancelled_deal: 'Cancelled Deal',
  closed_deal: 'Closed Deal', closed_deal_owned_rentals: 'Closed (O&R)',
}

const DISPO_MATRIX_DROP_COLS = new Set(['no_show','showing_cancelled','offer_rejected','contract_rejected','cancelled_deal'])

function dispoMatrixCellBg(colKey: string, pct: number | null | undefined): string {
  if (pct == null || pct <= 0) return 'transparent'
  const isDropOff = DISPO_MATRIX_DROP_COLS.has(colKey)
  const intensity = 0.12 + Math.min(pct / 65, 1) * 0.48
  return isDropOff
    ? `rgba(237,31,36,${intensity.toFixed(3)})`
    : `rgba(67,183,73,${intensity.toFixed(3)})`
}

// ── CountUp ───────────────────────────────────────────────────────────────────

function CountUp({ value, duration = 900, decimals = 0, suffix = '', delay = 0 }: { value: number; duration?: number; decimals?: number; suffix?: string; delay?: number }) {
  const [display, setDisplay] = useState(0)
  const prevRef = useRef(0)
  useEffect(() => {
    const factor = Math.pow(10, decimals)
    const start = prevRef.current; const end = value; prevRef.current = value
    if (start === end) return
    let startTime: number | null = null; let raf: number
    function frame(ts: number) {
      if (!startTime) startTime = ts
      const p = Math.min((ts - startTime) / duration, 1)
      setDisplay(Math.round((start + (end - start) * (1 - Math.pow(1 - p, 3))) * factor))
      if (p < 1) raf = requestAnimationFrame(frame)
    }
    const timer = setTimeout(() => { raf = requestAnimationFrame(frame) }, delay)
    return () => { clearTimeout(timer); cancelAnimationFrame(raf) }
  }, [value, duration, decimals, delay])
  const factor = Math.pow(10, decimals)
  return <>{(display / factor).toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}{suffix}</>
}

// ── Odometer ──────────────────────────────────────────────────────────────────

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
  const str = Math.floor(Math.max(value, 0)).toLocaleString(); const chars = str.split('')
  let digitIdx = 0; const totalDigits = chars.filter(c => /\d/.test(c)).length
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
  const gradId = `dsg${color.replace(/[^a-zA-Z0-9]/g, '')}`
  const cp = crossIdx != null ? pts[crossIdx] : null
  return (
    <svg width={width} height={height} style={{ display: 'block', overflow: 'visible', cursor: interactive ? 'crosshair' : 'default' }}
      onMouseMove={e => { if (!interactive) return; const r = e.currentTarget.getBoundingClientRect(); setCrossIdx(Math.max(0, Math.min(data.length - 1, Math.round(((e.clientX - r.left) / r.width) * (data.length - 1))))) }}
      onMouseLeave={() => setCrossIdx(null)}>
      <defs><linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity="0.35"/><stop offset="100%" stopColor={color} stopOpacity="0.02"/></linearGradient></defs>
      <polygon points={`0,${height} ${ptStr} ${width},${height}`} fill={`url(#${gradId})`} />
      <polyline points={ptStr} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      {cp && interactive && (
        <>
          <line x1={cp.x} y1={0} x2={cp.x} y2={height} stroke={color} strokeWidth="1" strokeDasharray="2,2" opacity="0.5"/>
          <circle cx={cp.x} cy={cp.y} r={2.5} fill={color}/>
          <rect x={Math.min(Math.max(cp.x - 24, 0), width - 52)} y={Math.max(cp.y - 22, 2)} width={52} height={16} rx={3} fill="rgba(7,11,17,0.92)" stroke={`${color}40`} strokeWidth="0.5"/>
          <text x={Math.min(Math.max(cp.x - 24, 0), width - 52) + 4} y={Math.max(cp.y - 22, 2) + 11} fontSize="8" fill={color} fontWeight="600">{dates?.[crossIdx!] ? dates[crossIdx!].slice(5) : `D${crossIdx!+1}`}: {data[crossIdx!]}</text>
        </>
      )}
    </svg>
  )
}

// ── BorderBeam ────────────────────────────────────────────────────────────────

function BorderBeam({ accent, delay }: { accent: string; delay: number }) {
  return (
    <div style={{ position: 'absolute', width: '200%', height: '200%', top: '-50%', left: '-50%', background: `conic-gradient(from 0deg, transparent 0%, transparent 72%, ${accent}00 77%, ${accent}99 81%, #ffffff88 83%, ${accent}99 85%, ${accent}00 90%, transparent 100%)`, animation: `border-spin 9.6s ${delay}s linear infinite`, pointerEvents: 'none', zIndex: 0 }} />
  )
}

// ── funnel config ─────────────────────────────────────────────────────────────

const DISPO_REPS = ['Lisa Park', 'Tom Wilson', 'Kevin Nguyen', 'Rachel Foster', 'Marcus Bell', 'Diana Ortiz', 'Jason Tran']

const MAIN_STAGES = [
  { key: 'lead',                  label: 'Lead'                   },
  { key: 'lead_assigned',         label: 'Lead Assigned'          },
  { key: 'interested',            label: 'Interested'             },
  { key: 'showing_requested',     label: 'Showing Requested'      },
  { key: 'showing_set',           label: 'Showing Set'            },
  { key: 'showing_held',          label: 'Showing Held'           },
  { key: 'offer_received',        label: 'Offer Received'         },
  { key: 'contract_sent_received',label: 'Contract Sent/Received' },
  { key: 'contract_signed',       label: 'Contract Signed'        },
  { key: 'closed_deal',           label: 'Closed Deal'            },
]

const DROPOFFS: Record<string, { key: string; label: string; color: string }[]> = {
  showing_set: [
    { key: 'no_show',          label: 'No Show',          color: C.red     },
    { key: 'showing_cancelled',label: 'Showing Cancelled',color: '#64748b' },
  ],
  offer_received: [
    { key: 'offer_rejected', label: 'Offer Rejected', color: C.red },
  ],
  contract_sent_received: [
    { key: 'contract_rejected', label: 'Contract Rejected', color: C.red },
  ],
  contract_signed: [
    { key: 'contract_signed_owned_rentals', label: 'Owned & Rentals', color: C.blue },
  ],
  closed_deal: [
    { key: 'cancelled_deal',           label: 'Cancelled Deal',          color: C.red  },
    { key: 'closed_deal_owned_rentals',label: 'Closed (Owned & Rentals)',color: C.blue },
  ],
}

// ── key ratios (6 sequential) ─────────────────────────────────────────────────

const KEY_RATIOS = [
  { from: 'lead',             to: 'showing_set',      label: 'Lead to Showing Set'      },
  { from: 'showing_set',      to: 'showing_held',     label: 'Showing Set to Held'      },
  { from: 'showing_held',     to: 'offer_received',   label: 'Held to Offer'            },
  { from: 'offer_received',   to: 'contract_signed',  label: 'Offer to Contract Signed' },
  { from: 'contract_signed',  to: 'closed_deal',      label: 'Signed to Closed'         },
  { from: 'lead',             to: 'closed_deal',      label: 'Lead to Closed'           },
]

// ── full 77-ratio matrix (CSV-exact) ─────────────────────────────────────────

const MATRIX_COLS = [
  { key: 'interested',             label: 'Interested'      },
  { key: 'showing_requested',      label: 'Show. Req.'      },
  { key: 'showing_set',            label: 'Show. Set'       },
  { key: 'showing_held',           label: 'Show. Held'      },
  { key: 'showing_cancelled',      label: 'Show. Cancel'    },
  { key: 'offer_received',         label: 'Offer Recv.'     },
  { key: 'offer_rejected',         label: 'Offer Rej.'      },
  { key: 'contract_sent_received', label: 'Cont. Sent'      },
  { key: 'contract_signed',        label: 'Signed'          },
  { key: 'contract_rejected',      label: 'Cont. Rej.'      },
  { key: 'closed_deal',            label: 'Closed'          },
  { key: 'cancelled_deal',         label: 'Cancelled'       },
]

const MATRIX_ROWS: { key: string; label: string; valid: Set<string> }[] = [
  { key: 'lead',                  label: 'Lead',            valid: new Set(['interested','showing_requested','showing_set','showing_held','showing_cancelled','offer_received','offer_rejected','contract_sent_received','contract_signed','contract_rejected','closed_deal','cancelled_deal']) },
  { key: 'interested',            label: 'Interested',      valid: new Set(['showing_requested','showing_set','showing_held','showing_cancelled','offer_received','offer_rejected','contract_sent_received','contract_signed','contract_rejected','closed_deal','cancelled_deal']) },
  { key: 'showing_requested',     label: 'Show. Requested', valid: new Set(['showing_set','showing_held','showing_cancelled','offer_received','offer_rejected','contract_sent_received','contract_signed','contract_rejected','closed_deal','cancelled_deal']) },
  { key: 'showing_set',           label: 'Show. Set',       valid: new Set(['showing_held','showing_cancelled','offer_received','offer_rejected','contract_sent_received','contract_signed','contract_rejected','closed_deal','cancelled_deal']) },
  { key: 'showing_held',          label: 'Show. Held',      valid: new Set(['offer_received','offer_rejected','contract_sent_received','contract_signed','contract_rejected','closed_deal','cancelled_deal']) },
  { key: 'showing_cancelled',     label: 'Show. Cancelled', valid: new Set(['offer_received','offer_rejected','contract_sent_received','contract_signed','contract_rejected','closed_deal','cancelled_deal']) },
  { key: 'offer_received',        label: 'Offer Received',  valid: new Set(['offer_rejected','contract_sent_received','contract_signed','contract_rejected','closed_deal','cancelled_deal']) },
  { key: 'offer_rejected',        label: 'Offer Rejected',  valid: new Set(['contract_sent_received','contract_signed','contract_rejected','closed_deal','cancelled_deal']) },
  { key: 'contract_sent_received',label: 'Cont. Sent/Recv.',valid: new Set(['contract_signed','contract_rejected','closed_deal','cancelled_deal']) },
  { key: 'contract_rejected',     label: 'Cont. Rejected',  valid: new Set(['contract_signed','closed_deal','cancelled_deal']) },
  { key: 'contract_signed',       label: 'Cont. Signed',    valid: new Set(['closed_deal','cancelled_deal']) },
  { key: 'closed_deal',           label: 'Closed Deal',     valid: new Set(['cancelled_deal']) },
]

// ── DISPO positive / negative KPI sets ───────────────────────────────────────

const DISPO_POSITIVE_KPIS = [
  { key: 'lead_assigned',          label: 'Lead Assigned'   },
  { key: 'interested',             label: 'Interested'      },
  { key: 'showing_set',            label: 'Showing Set'     },
  { key: 'showing_held',           label: 'Showing Held'    },
  { key: 'offer_received',         label: 'Offer Received'  },
  { key: 'contract_sent_received', label: 'Contract Sent'   },
  { key: 'contract_signed',        label: 'Signed'          },
  { key: 'closed_deal',            label: 'Closed'          },
]

const DISPO_NEGATIVE_KPIS = [
  { key: 'no_show',            label: 'No Show'          },
  { key: 'showing_cancelled',  label: 'Show. Cancelled'  },
  { key: 'offer_rejected',     label: 'Offer Rejected'   },
  { key: 'contract_rejected',  label: 'Contract Rej.'    },
  { key: 'cancelled_deal',     label: 'Cancelled Deal'   },
]

// DISPO sources that are "potential buyer" sources
const BUYER_SOURCES = new Set(['SEO', 'Inbound Buyer', 'PPL', 'DM', 'Listed'])

// ── main ──────────────────────────────────────────────────────────────────────

type RatioData = { pct: number; from: number; to: number }

export default function DispoFunnelClient({ kpiEvents, reps, repTargets }: Props) {
  const [period,      setPeriod]      = useState<DatePeriod>('30d')
  const [customFrom,  setCustomFrom]  = useState('')
  const [customTo,    setCustomTo]    = useState('')
  const [selectedRep, setSelectedRep] = useState<string | null>(null)
  const [leadSource,  setLeadSource]  = useState('')
  const [netKpi,      setNetKpi]      = useState(false)
  const [isLight,     setIsLight]     = useState(false)
  const [mounted,     setMounted]     = useState(false)
  const [repDropOpen, setRepDropOpen] = useState(false)
  const [hoveredCard,      setHoveredCard]      = useState<number | null>(null)
  const [hoveredStage,     setHoveredStage]     = useState<string | null>(null)
  const [funnelVisible,    setFunnelVisible]    = useState(false)
  const [ratiosVisible,    setRatiosVisible]    = useState(false)
  const [ratioHoverStages, setRatioHoverStages] = useState<string[] | null>(null)
  const [svVisible,        setSvVisible]        = useState(false)
  const [focusedGroup,     setFocusedGroup]     = useState<string | null>(null)
  const [hoveredSvStage,   setHoveredSvStage]   = useState<string | null>(null)
  const funnelRef       = useRef<HTMLDivElement>(null)
  const ratiosRef       = useRef<HTMLDivElement>(null)
  const svRef           = useRef<HTMLDivElement>(null)
  const svPrevCountsRef = useRef<Map<string, number>>(new Map())
  const matrixRef       = useRef<HTMLDivElement>(null)
  const [matrixVisible, setMatrixVisible] = useState(false)
  const [keyPathStep,   setKeyPathStep]   = useState(-1)
  const keyPathRunRef   = useRef(false)
  const [hoveredCell,   setHoveredCell]   = useState<{ rowKey: string; colKey: string } | null>(null)
  const qualRef              = useRef<HTMLDivElement>(null)
  const [qualVisible,        setQualVisible]        = useState(false)
  const [hoveredQualRow,     setHoveredQualRow]     = useState<string | null>(null)
  const qualStageRef         = useRef<HTMLDivElement>(null)
  const [qualStageVisible,   setQualStageVisible]   = useState(false)
  const [hoveredQualStageRow,setHoveredQualStageRow]= useState<string | null>(null)
  const lsaRef               = useRef<HTMLDivElement>(null)
  const [lsaVisible,         setLsaVisible]         = useState(false)
  const [hoveredLsaRow,      setHoveredLsaRow]      = useState<string | null>(null)
  const repDropRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = document.documentElement
    const check = () => setIsLight(root.getAttribute('data-theme') === 'light')
    check()
    const obs = new MutationObserver(check)
    obs.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [])

  useEffect(() => { const t = setTimeout(() => setMounted(true), 60); return () => clearTimeout(t) }, [])

  useEffect(() => {
    const el = funnelRef.current; if (!el) return
    const obs = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setFunnelVisible(true); obs.disconnect() } }, { threshold: 0.1 })
    obs.observe(el); return () => obs.disconnect()
  }, [])

  useEffect(() => {
    const el = ratiosRef.current; if (!el) return
    const obs = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setRatiosVisible(true); obs.disconnect() } }, { threshold: 0.1 })
    obs.observe(el); return () => obs.disconnect()
  }, [])

  useEffect(() => {
    const el = svRef.current; if (!el) return
    const obs = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setSvVisible(true); obs.disconnect() } }, { threshold: 0.1 })
    obs.observe(el); return () => obs.disconnect()
  }, [])

  useEffect(() => {
    const el = matrixRef.current; if (!el) return
    const obs = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setMatrixVisible(true); obs.disconnect() } }, { threshold: 0.1 })
    obs.observe(el); return () => obs.disconnect()
  }, [])

  const runKeyPath = useCallback(() => {
    if (keyPathRunRef.current) return
    keyPathRunRef.current = true
    const STEPS = 5
    for (let i = 0; i < STEPS; i++) setTimeout(() => setKeyPathStep(i), i * 1400)
    setTimeout(() => { setKeyPathStep(-1); keyPathRunRef.current = false }, STEPS * 1400 + 1400)
  }, [])

  useEffect(() => {
    if (!matrixVisible) return
    const t = setTimeout(() => runKeyPath(), 5200)
    return () => clearTimeout(t)
  }, [matrixVisible, runKeyPath])

  useEffect(() => {
    const el = qualRef.current; if (!el) return
    const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setQualVisible(true); obs.disconnect() } }, { threshold: 0.1 })
    obs.observe(el); return () => obs.disconnect()
  }, [])

  useEffect(() => {
    const el = qualStageRef.current; if (!el) return
    const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setQualStageVisible(true); obs.disconnect() } }, { threshold: 0.1 })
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

  const allLeadSources = useMemo(() =>
    [...new Set(kpiEvents.filter(e => e.kpi_name === 'lead').map(e => e.lead_source).filter(Boolean))].sort() as string[]
  , [kpiEvents])

  const dispoReps = useMemo(() =>
    reps.map(r => r.full_name).sort()
  , [reps])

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
      if (leadSource  && e.lead_source !== leadSource) return false
      const d = new Date(e.occurred_at)
      if (from && d < from) return false
      if (to   && d > to)   return false
      if (netKpiContactIds && !netKpiContactIds.has(e.contact_id)) return false
      return true
    })
  }, [kpiEvents, period, customFrom, customTo, selectedRep, leadSource, netKpiContactIds])

  const counts = useMemo(() => {
    const allKeys = [
      ...MAIN_STAGES.map(s => s.key),
      ...Object.values(DROPOFFS).flat().map(d => d.key),
    ]
    return Object.fromEntries(allKeys.map(k => [k, uniqueAt(filtered, k)]))
  }, [filtered])

  const stageVolume = useMemo(() =>
    Object.keys(DISPO_ALL_STAGE_LABELS)
      .map(k => [k, counts[k] ?? 0] as [string, number])
      .filter(([, c]) => c > 0)
      .sort((a, b) => b[1] - a[1])
  , [counts])

  const leadContacts = counts['lead'] ?? 0

  useEffect(() => {
    svPrevCountsRef.current = new Map(stageVolume.map(([s, c]) => [s, c]))
  }, [stageVolume])

  const ts = useCallback((shadow: string) => isLight ? 'none' : shadow, [isLight])
  const dc = useCallback((color: string): string => {
    if (!isLight) return color
    const map: Record<string, string> = { [C.blue]: 'var(--th-blue-text)', [C.green]: 'var(--th-green-text)', [C.yellow]: 'var(--th-yellow-text)', [C.red]: 'var(--th-red-text)' }
    return map[color] ?? color
  }, [isLight])

  const sparklines = useMemo(() => {
    const { from, to } = periodBounds(period, customFrom, customTo)
    const start = from ?? new Date(Date.now() - 29 * 86_400_000)
    const end   = to   ?? new Date()
    const dateKeys: string[] = []
    const cur = new Date(start); cur.setHours(0, 0, 0, 0)
    const endDay = new Date(end); endDay.setHours(23, 59, 59, 999)
    while (cur <= endDay) { dateKeys.push(cur.toISOString().slice(0, 10)); cur.setDate(cur.getDate() + 1) }
    const keys = ['lead', 'showing_set', 'contract_signed', 'closed_deal'] as const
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

  // All 77 conversion ratios — contact-intersection computation
  const allRatios = useMemo(() => {
    const result: Record<string, RatioData | null> = {}
    for (const row of MATRIX_ROWS) {
      const fromSet = new Set(filtered.filter(e => e.kpi_name === row.key).map(e => e.contact_id))
      for (const col of MATRIX_COLS) {
        const k = `${row.key}|${col.key}`
        if (!row.valid.has(col.key) || fromSet.size === 0) { result[k] = null; continue }
        const toSet = new Set(
          filtered.filter(e => e.kpi_name === col.key && fromSet.has(e.contact_id)).map(e => e.contact_id)
        )
        result[k] = { pct: (toSet.size / fromSet.size) * 100, from: fromSet.size, to: toSet.size }
      }
    }
    return result
  }, [filtered])

  const repRows = useMemo(() => {
    type R = { leads: Set<string>; interested: Set<string>; showingSet: Set<string>; showingHeld: Set<string>; offers: Set<string>; closed: Set<string> }
    const map = new Map<string, R>()
    for (const e of filtered) {
      const rn = getRepName(e)
      if (!map.has(rn)) map.set(rn, { leads: new Set(), interested: new Set(), showingSet: new Set(), showingHeld: new Set(), offers: new Set(), closed: new Set() })
      const r = map.get(rn)!
      if (e.kpi_name === 'lead')           r.leads.add(e.contact_id)
      if (e.kpi_name === 'interested')     r.interested.add(e.contact_id)
      if (e.kpi_name === 'showing_set')    r.showingSet.add(e.contact_id)
      if (e.kpi_name === 'showing_held')   r.showingHeld.add(e.contact_id)
      if (e.kpi_name === 'offer_received') r.offers.add(e.contact_id)
      if (e.kpi_name === 'closed_deal')    r.closed.add(e.contact_id)
    }
    return Array.from(map.entries())
      .map(([name, d]) => ({
        name,
        leads:       d.leads.size,
        interested:  d.interested.size,
        showingSet:  d.showingSet.size,
        showingHeld: d.showingHeld.size,
        offers:      d.offers.size,
        closed:      d.closed.size,
        conv:        d.leads.size > 0 ? (d.closed.size / d.leads.size * 100).toFixed(1) + '%' : '0%',
      }))
      .sort((a, b) => b.closed - a.closed || b.leads - a.leads)
  }, [filtered])

  // ── per-agent KPI matrix ─────────────────────────────────────────────────────

  const agentKpiMatrix = useMemo(() => {
    const result = new Map<string, Map<string, number>>()
    for (const e of filtered) {
      const rn2 = getRepName(e)
      if (!result.has(rn2)) result.set(rn2, new Map())
      const m = result.get(rn2)!
      m.set(e.kpi_name, (m.get(e.kpi_name) ?? 0) + 1)
    }
    return result
  }, [filtered])

  const matrixAgents = useMemo(() =>
    [...new Set(filtered.map(e => getRepName(e)))].sort()
  , [filtered])

  const posKpiMaxes = useMemo(() => {
    const m = new Map<string, number>()
    for (const k of DISPO_POSITIVE_KPIS) {
      let max = 0
      for (const a of matrixAgents) { const v = agentKpiMatrix.get(a)?.get(k.key) ?? 0; if (v > max) max = v }
      m.set(k.key, max)
    }
    return m
  }, [agentKpiMatrix, matrixAgents])

  const negKpiMaxes = useMemo(() => {
    const m = new Map<string, number>()
    for (const k of DISPO_NEGATIVE_KPIS) {
      let max = 0
      for (const a of matrixAgents) { const v = agentKpiMatrix.get(a)?.get(k.key) ?? 0; if (v > max) max = v }
      m.set(k.key, max)
    }
    return m
  }, [agentKpiMatrix, matrixAgents])

  // ── qualification useMemos (lead events only) ─────────────────────────────

  const leadEvents = useMemo(() =>
    filtered.filter(e => e.kpi_name === 'lead' && e.quality != null && e.lead_source != null) as (KpiEvent & { quality: string; lead_source: string })[]
  , [filtered])

  const qualBySource = useMemo(() => {
    const map = new Map<string, Map<string, number>>()
    for (const e of leadEvents) {
      const q = e.quality!
      if (!map.has(e.lead_source)) map.set(e.lead_source, new Map())
      map.get(e.lead_source)!.set(q, (map.get(e.lead_source)!.get(q) ?? 0) + 1)
    }
    return map
  }, [leadEvents])

  const qualByDispoStage = useMemo(() => {
    const map = new Map<string, Map<string, number>>()
    for (const e of leadEvents) {
      if (!e.stage || !(DISPO_STAGES as readonly string[]).includes(e.stage)) continue
      const q = e.quality!
      if (!map.has(e.stage)) map.set(e.stage, new Map())
      map.get(e.stage)!.set(q, (map.get(e.stage)!.get(q) ?? 0) + 1)
    }
    return map
  }, [leadEvents])

  const qualByBuyerSourceAgent = useMemo(() => {
    const map = new Map<string, Map<string, Map<string, number>>>()
    for (const e of leadEvents) {
      if (!e.lead_source || !BUYER_SOURCES.has(e.lead_source)) continue
      if (!map.has(e.lead_source)) map.set(e.lead_source, new Map())
      const agents = map.get(e.lead_source)!
      const rn3 = getRepName(e)
      if (!agents.has(rn3)) agents.set(rn3, new Map())
      const quals = agents.get(rn3)!
      quals.set(e.quality!, (quals.get(e.quality!) ?? 0) + 1)
    }
    return map
  }, [leadEvents])

  const QUAL_COLS = ['Qualified', 'Pending', 'Disqualified'] as const
  const QUAL_COLORS: Record<string, string> = {
    Qualified: C.green, Pending: C.yellow, Disqualified: C.red,
  }

  const bd = 'var(--th-border)'

  return (
    <div className="kpi-page" style={{ minHeight: '100vh', overflowX: 'hidden', background: 'var(--th-gradient)' }}>
      <style>{`
        @keyframes fade-in-up {
          from { opacity: 0; transform: translateY(18px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes shimmer {
          0%   { transform: translateX(-120%); }
          60%  { transform: translateX(220%); }
          100% { transform: translateX(220%); }
        }
        @keyframes glow-pulse {
          0%, 100% { box-shadow: 0 0 20px var(--accent-col, rgba(48,125,192,0.15)), inset 0 1px 0 rgba(48,125,192,0.2); }
          50%       { box-shadow: 0 0 40px var(--accent-col, rgba(48,125,192,0.35)), inset 0 1px 0 rgba(48,125,192,0.3); }
        }
        @keyframes border-spin {
          to { transform: rotate(360deg); }
        }
        @keyframes funnel-open {
          from { clip-path: inset(0 100% 0 0 round 7px); opacity: 0.6; }
          to   { clip-path: inset(0 0%   0 0 round 7px); opacity: 1;   }
        }
        @keyframes closed-deal-pulse {
          0%,100% { box-shadow: inset 0 1px 0 rgba(67,183,73,0.8), 0 0 32px rgba(67,183,73,0.6), 0 0 64px rgba(67,183,73,0.2); }
          50%     { box-shadow: inset 0 1px 0 rgba(67,183,73,0.9), 0 0 56px rgba(67,183,73,0.9), 0 0 100px rgba(67,183,73,0.4); }
        }
        @keyframes ring-dot-appear {
          from { opacity: 0; transform: scale(0); }
          to   { opacity: 1; transform: scale(1); }
        }
        @keyframes tick-spin {
          from { transform: rotate(0deg); }
          to   { transform: rotate(360deg); }
        }
        @keyframes flow-dot-h {
          0%   { left: 0%;   opacity: 0; transform: scale(0.4); }
          10%  { left: 5%;   opacity: 1; transform: scale(1); }
          90%  { left: 95%;  opacity: 1; transform: scale(1); }
          100% { left: 100%; opacity: 0; transform: scale(0.4); }
        }
        @keyframes matrix-tile-in {
          from { opacity: 0; transform: scale(0.7); }
          to   { opacity: 1; transform: scale(1);   }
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
        borderBottom: `1px solid ${bd}`,
        boxShadow: 'var(--th-header-shadow)',
        padding: '16px 36px',
      }}>
        <div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {/* KPI / Net KPI toggle */}
          <div style={{ display: 'flex', gap: 3, background: 'var(--th-subtle)', borderRadius: 8, padding: 3 }}>
            {(['KPI', 'Net KPI'] as const).map(mode => {
              const active = (mode === 'Net KPI') === netKpi
              return (
                <button key={mode} onClick={() => setNetKpi(mode === 'Net KPI')} style={{
                  padding: '5px 12px', fontSize: 12, fontWeight: 700, borderRadius: 6,
                  border: 'none', cursor: 'pointer',
                  background: active ? C.blue : 'transparent',
                  color: active ? '#ffffff' : 'var(--th-text-dim)',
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
              <span style={{ fontSize: 9, fontWeight: 700, color: 'var(--th-text-dim)', textTransform: 'uppercase' as const, letterSpacing: '0.08em' }}>Rep</span>
              <span style={{ width: 1, height: 12, background: bd, flexShrink: 0 }} />
              <span style={{ fontSize: 12, fontWeight: 500, color: selectedRep ? 'var(--th-text)' : 'var(--th-text-dim)' }}>
                {selectedRep ?? 'All Reps'}
              </span>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ flexShrink: 0, color: 'var(--th-text-dim)', transform: repDropOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}>
                <path d="m6 9 6 6 6-6"/>
              </svg>
            </button>
            {repDropOpen && (
              <div style={{
                position: 'absolute', zIndex: 9999, top: 'calc(100% + 6px)', left: 0,
                background: 'var(--th-input-bg)', border: `1px solid rgba(252,175,23,0.25)`,
                borderRadius: 10, padding: '6px 0',
                boxShadow: isLight ? '0 8px 32px rgba(13,28,42,0.15)' : '0 20px 60px rgba(0,0,0,0.6)',
                minWidth: 180, maxHeight: 260, overflowY: 'auto' as const,
              }}>
                {[null, ...dispoReps].map(rep => {
                  const isSel = selectedRep === rep
                  return (
                    <button key={rep ?? '__all'}
                      onClick={() => { setSelectedRep(rep); setRepDropOpen(false) }}
                      style={{
                        display: 'block', width: '100%', textAlign: 'left' as const,
                        padding: '7px 14px', fontSize: 12, fontWeight: isSel ? 700 : 500,
                        background: isSel ? `${C.blue}18` : 'transparent',
                        color: isSel ? 'var(--th-text)' : 'var(--th-text-dim)',
                        border: 'none', cursor: 'pointer', transition: 'background 0.1s',
                      }}
                      onMouseEnter={e => { if (!isSel) (e.currentTarget as HTMLButtonElement).style.background = 'var(--th-subtle)' }}
                      onMouseLeave={e => { if (!isSel) (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}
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
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, marginBottom: 24 }}>
        {([
          { label: 'Total Leads',      kpiKey: 'lead',            value: counts['lead'] ?? 0,            sub: 'in period',                                                       accent: C.blue,  labelColor: 'var(--th-blue-text)'  },
          { label: 'Showings Set',     kpiKey: 'showing_set',     value: counts['showing_set'] ?? 0,     sub: pct(counts['showing_set'] ?? 0, leadCount) + ' of leads',           accent: C.blue,  labelColor: 'var(--th-blue-text)'  },
          { label: 'Contracts Signed', kpiKey: 'contract_signed', value: counts['contract_signed'] ?? 0, sub: pct(counts['contract_signed'] ?? 0, leadCount) + ' of leads',       accent: C.green, labelColor: 'var(--th-green-text)' },
          { label: 'Closed Deals',     kpiKey: 'closed_deal',     value: counts['closed_deal'] ?? 0,     sub: pct(counts['closed_deal'] ?? 0, leadCount) + ' of leads',           accent: C.green, labelColor: 'var(--th-green-text)' },
        ] as const).map((card, ci) => {
          const isHovered   = hoveredCard === ci
          const cardBg      = `linear-gradient(160deg, ${card.accent}14 0%, ${'var(--th-card)'} 60%)`
          const sparkValues = sparklines[card.kpiKey]?.values ?? []
          const sparkDates  = sparklines[card.kpiKey]?.dates  ?? []
          const sparkH      = isHovered ? 44 : 28
          return (
            <div key={card.label} className="stat-card"
              onMouseEnter={() => setHoveredCard(ci)}
              onMouseLeave={() => setHoveredCard(null)}
              style={{
                background: 'transparent',
                border: `1px solid ${card.accent}30`,
                borderTop: `2px solid ${card.accent}`,
                borderRadius: 12, padding: '16px 20px',
                animation: `fade-in-up 0.5s ${ci * 80}ms ease both, glow-pulse 3s ${ci * 400}ms ease-in-out infinite`,
                display: 'flex', flexDirection: 'column', gap: 0,
                cursor: 'default', position: 'relative', overflow: 'hidden',
              }}>
              <BorderBeam accent={card.accent} delay={ci * 1.6} />
              <div style={{ position: 'absolute', inset: 1.5, borderRadius: 10, background: `${cardBg}, ${'var(--th-card)'}`, pointerEvents: 'none', zIndex: 1 }} />
              <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: `linear-gradient(105deg, transparent 40%, ${card.accent}18 50%, transparent 60%)`, animation: `shimmer 4s ${ci * 1200}ms ease-in-out infinite`, zIndex: 2 }} />
              <div style={{ position: 'relative', zIndex: 3, display: 'flex', flexDirection: 'column', gap: 0 }}>
                <div style={{ fontSize: 10, color: card.labelColor, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 8, opacity: 0.85 }}>{card.label}</div>
                <div style={{ lineHeight: 1, marginBottom: 6 }}>
                  <Odometer value={card.value} fontSize={32} color={'var(--th-label)'} glow={isLight ? undefined : card.accent} />
                </div>
                <div style={{ marginBottom: 6, height: sparkH, transition: 'height 0.3s ease', overflow: 'hidden' }}>
                  <Sparkline data={sparkValues} dates={sparkDates} color={card.accent} width={90} height={sparkH} interactive={isHovered} />
                </div>
                <div style={{ fontSize: 11, color: 'var(--th-text-muted)' }}>{card.sub}</div>
              </div>
            </div>
          )
        })}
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
          { key: 'lead',                       label: 'Lead',                       color: C.blue,    denominator: null                   },
          { key: 'lead_assigned',              label: 'Lead Assigned',              color: C.blue,    denominator: 'lead'                 },
          { key: 'interested',                 label: 'Interested',                 color: C.blue,    denominator: 'lead'                 },
          { key: 'showing_requested',          label: 'Showing Requested',          color: C.blue,    denominator: 'lead'                 },
          { key: 'showing_set',                label: 'Showing Set',                color: C.blue,    denominator: 'lead'                 },
          { key: 'showing_held',               label: 'Showing Held',               color: C.blue,    denominator: 'showing_set'          },
          { key: 'no_show',                    label: 'No Show',                    color: C.red,     denominator: 'showing_set'          },
          { key: 'showing_cancelled',          label: 'Showing Cancelled',          color: '#64748b', denominator: 'showing_set'          },
          { key: 'offer_received',             label: 'Offer Received',             color: C.yellow,  denominator: 'showing_held'         },
          { key: 'offer_rejected',             label: 'Offer Rejected',             color: C.red,     denominator: 'offer_received'       },
          { key: 'contract_sent_received',     label: 'Contract Sent/Received',     color: C.yellow,  denominator: 'offer_received'       },
          { key: 'contract_rejected',          label: 'Contract Rejected',          color: C.red,     denominator: 'contract_sent_received'},
          { key: 'contract_signed',            label: 'Contract Signed',            color: C.green,   denominator: 'contract_sent_received'},
          { key: 'cancelled_deal',             label: 'Cancelled Deal',             color: C.red,     denominator: 'contract_signed'      },
          { key: 'closed_deal',                label: 'Closed Deal',                color: C.green,   denominator: 'contract_signed'      },
        ]
        const topCount = counts['lead'] ?? 0
        const maxCount = Math.max(topCount, 1)
        const getWidthPct = (key: string) => {
          const c = counts[key] ?? 0
          return maxCount > 0 ? Math.max((c / maxCount) * 100, c > 0 ? 2 : 0) : 0
        }
        return (
          <div ref={funnelRef} style={{ background: 'var(--th-card)', border: `1px solid ${bd}`, borderRadius: 14, padding: '24px 28px', marginBottom: 24, borderLeft: `3px solid ${C.yellow}`, boxShadow: `0 0 40px rgba(252,175,23,0.05)` }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--th-label)', marginBottom: 28, textTransform: 'uppercase', letterSpacing: '0.08em', display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: C.yellow, boxShadow: `0 0 8px ${C.yellow}` }} />
              Pipeline Funnel
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 0, alignItems: 'stretch' }}>
              {FUNNEL_STAGES_DISPLAY.map((stage, i) => {
                const count     = counts[stage.key] ?? 0
                const widthPct  = getWidthPct(stage.key)
                const isClosed  = stage.key === 'closed_deal'
                const isHovered = hoveredStage === stage.key
                const isDimmed  = !!(hoveredStage && !isHovered)
                const denomCount = stage.denominator ? (counts[stage.denominator] ?? 0) : count
                const denomLabel = stage.denominator === 'lead' || !stage.denominator
                  ? 'leads'
                  : FUNNEL_STAGES_DISPLAY.find(s => s.key === stage.denominator)?.label ?? stage.denominator
                const lbar      = LIGHT_BAR[stage.color] ?? { fill: stage.color, text: '#ffffff' }
                const fillColor = isLight ? lbar.fill : stage.color
                const numColor  = isLight ? lbar.text : C.white

                return (
                  <div key={stage.key} style={{ opacity: isDimmed ? 0.4 : 1, transition: 'opacity 0.2s' }}>
                    {i > 0 && <div style={{ height: 5 }} />}
                    <div
                      className="funnel-bar-row"
                      onMouseEnter={() => setHoveredStage(stage.key)}
                      onMouseLeave={() => setHoveredStage(null)}
                      style={{ display: 'flex', alignItems: 'center', gap: 0, transform: isHovered ? 'translateY(-2px)' : 'none', transition: 'transform 0.2s cubic-bezier(0.2,0.7,0.2,1)', cursor: 'default' }}
                    >
                      {/* label */}
                      <div style={{ width: 160, flexShrink: 0, textAlign: 'right', paddingRight: 14 }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--th-text)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{stage.label}</span>
                      </div>

                      {/* bar container */}
                      <div style={{ flex: 1, position: 'relative', height: isHovered ? 44 : 36, transition: 'height 0.25s ease', display: 'flex', alignItems: 'center' }}>
                        <div style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, background: isLight ? 'rgba(0,0,0,0.04)' : `rgba(255,255,255,${isHovered ? 0.04 : 0.02})`, borderRadius: 7, transition: 'background 0.2s' }} />
                        {count > 0 && (
                          <div className="funnel-bar-fill" style={{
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
                            {!isLight && <div style={{ position: 'absolute', top: 0, left: '5%', right: '5%', height: 1, background: `linear-gradient(90deg, transparent, ${stage.color}90, transparent)` }} />}
                            {!isLight && <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(180deg, var(--th-border-2) 0%, var(--th-subtle) 45%, transparent 100%)`, pointerEvents: 'none' }} />}
                            {!isLight && <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: `linear-gradient(105deg, transparent 35%, rgba(255,255,255,0.18) 50%, transparent 65%)`, animation: `shimmer 2.8s ${i * 190}ms ease-in-out infinite` }} />}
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

      {/* ── Key Conversion Ratios ───────────────────────────────── */}
      {(() => {
        const R = 50, CX = 70, CY = 70, SIZE = 140
        const CIRC = 2 * Math.PI * R
        const TICK_INNER = 59, TICK_OUTER = 67, TICKS = 36, STROKE = 9

        const gaugeColor = (p: number) =>
          p >= 60 ? '#43B749' : p >= 45 ? '#FCAF17' : p >= 25 ? '#EA8C1C' : '#ED2024'

        let accumulated = 1
        const ringDefs = KEY_RATIOS.map((r, i) => {
          const data  = allRatios[`${r.from}|${r.to}`]
          const p     = data?.pct ?? 0
          const color = p > 0 ? gaugeColor(p) : 'var(--th-border-2)'
          const dash  = CIRC * (p / 100)
          const delay = i * 420
          accumulated *= (p / 100)
          return { r, data, color, pct: p, dash, delay }
        })

        const renderRing = (
          label: string, color: string, p: number, dash: number, delay: number,
          data: { pct: number; from: number; to: number } | null | undefined,
          onEnter: () => void, onLeave: () => void, isHov: boolean,
        ) => {
          const angleRad   = (-Math.PI / 2) + (p / 100) * 2 * Math.PI
          const dotX       = CX + R * Math.cos(angleRad)
          const dotY       = CY + R * Math.sin(angleRad)
          const arcDash    = ratiosVisible ? dash : 0
          const pctText    = isLight ? '#0D1C2A' : 'var(--th-label)'
          const countTxt   = isLight ? '#4B5B70' : 'var(--th-text-dim)'
          const passedCount = (p / 100) * TICKS
          const unpassedDim = isLight ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.3)'
          return (
            <div key={label} onMouseEnter={onEnter} onMouseLeave={onLeave}
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, position: 'relative', zIndex: 1, transform: isHov ? 'scale(1.1)' : 'scale(1)', transition: 'transform 0.3s cubic-bezier(0.2,0.8,0.2,1)', cursor: 'default' }}
            >
              <div style={{ position: 'relative', width: SIZE, height: SIZE }}>
                <svg viewBox={`0 0 ${SIZE} ${SIZE}`} style={{ width: SIZE, height: SIZE, overflow: 'visible' }}>
                  <g style={isHov ? { transformOrigin: `${CX}px ${CY}px`, animation: 'tick-spin 8s linear infinite' } : {}}>
                    {Array.from({ length: TICKS }, (_, ti) => {
                      const a = (ti / TICKS) * Math.PI * 2 - Math.PI / 2
                      const isPassed = p > 0 && ti <= passedCount
                      const isMajor = ti % 9 === 0
                      return (
                        <line key={ti}
                          x1={CX + TICK_INNER * Math.cos(a)} y1={CY + TICK_INNER * Math.sin(a)}
                          x2={CX + TICK_OUTER * Math.cos(a)} y2={CY + TICK_OUTER * Math.sin(a)}
                          stroke={isPassed ? color : unpassedDim}
                          strokeWidth={isPassed ? (isMajor ? 2 : 1.3) : (isMajor ? 1.5 : 0.9)}
                          opacity={isPassed ? 1 : (isMajor ? 0.8 : 0.55)}
                        />
                      )
                    })}
                  </g>
                  <circle cx={CX} cy={CY} r={R} fill="none" stroke="var(--th-border)" strokeWidth={STROKE} />
                  <circle cx={CX} cy={CY} r={R} fill="none"
                    stroke={color} strokeWidth={STROKE}
                    strokeDasharray={`${arcDash} ${CIRC}`} strokeLinecap="round"
                    transform={`rotate(-90 ${CX} ${CY})`}
                    style={{ transition: `stroke-dasharray 1.2s ${delay}ms cubic-bezier(0.34,1.25,0.64,1)` }}
                  />
                  {ratiosVisible && p > 0 && (
                    <circle cx={dotX} cy={dotY} r="5.5"
                      fill="white" stroke={color} strokeWidth="2.5"
                      style={{ animation: `ring-dot-appear 0.3s ${delay + 1000}ms both` }}
                    />
                  )}
                </svg>
                <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                  <span style={{ fontSize: 28, fontWeight: 800, color: p > 0 ? pctText : 'var(--th-text-dim)', letterSpacing: '-0.03em', lineHeight: 1 }}>
                    {p > 0 ? <CountUp value={Math.round(p * 10) / 10} decimals={1} suffix="%" delay={delay} /> : '—'}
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
              <div style={{ position: 'absolute', top: -4, width: 8, height: 8, borderRadius: '50%', background: fromColor, animationName: 'flow-dot-h', animationDuration: '1800ms', animationDelay: `${connDelay}ms`, animationIterationCount: 'infinite', animationTimingFunction: 'linear', opacity: mounted ? 1 : 0 }} />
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

      {/* ── Stage Volume ─────────────────────────────────────────── */}
      {(() => {
        const maxCount  = stageVolume[0]?.[1] ?? 1
        const SCALE_STEPS = [10,20,25,50,100,150,200,250,500,750,1000,2000,5000]
        const scaleMax  = SCALE_STEPS.find(s => s >= maxCount) ?? Math.ceil(maxCount / 1000) * 1000
        const SEGS      = 10
        const segVal    = scaleMax / SEGS
        const ticks     = Array.from({ length: SEGS + 1 }, (_, i) => i * segVal)
        const LBL_W     = 180
        const CNT_W     = 76
        const GAP       = 8
        const lineColor  = isLight ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.05)'
        const labelColor = isLight ? '#0D1C2A' : 'var(--th-text)'

        const svDirs = new Map<string, 'ltr' | 'rtl'>()
        for (const [stage, count] of stageVolume) {
          const p = svPrevCountsRef.current.get(stage) ?? -1
          svDirs.set(stage, p >= 0 && count < p ? 'rtl' : 'ltr')
        }

        const ScaleRow = () => (
          <div style={{ display: 'flex', alignItems: 'center', gap: GAP, marginBottom: 2 }}>
            <div style={{ width: LBL_W, flexShrink: 0 }} />
            <div style={{ flex: 1, display: 'flex', justifyContent: 'space-between' }}>
              {ticks.map(t => <span key={t} style={{ fontSize: 9, fontWeight: 600, color: 'var(--th-text-dim)', opacity: 0.55 }}>{t}</span>)}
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
                {DISPO_SV_GROUPS.map(({ id, color, label }) => {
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
                {stageVolume.map(([stageKey, count], ri) => {
                  const barColor = svDispoColor(stageKey)
                  const gid      = svDispoGroupId(stageKey)
                  const dimmed   = focusedGroup !== null && focusedGroup !== gid
                  const label    = DISPO_ALL_STAGE_LABELS[stageKey] ?? stageKey
                  const share    = leadContacts > 0 ? (count / leadContacts * 100).toFixed(1) + '%' : '—'
                  const dir      = svDirs.get(stageKey) ?? 'ltr'
                  const isHov    = hoveredSvStage === stageKey
                  const anyHov   = hoveredSvStage !== null

                  return (
                    <motion.div key={stageKey} layout transition={{ layout: { duration: 0.8, ease: [0.4, 0, 0.2, 1] } }}
                      style={{
                        display: 'flex', alignItems: 'center', gap: GAP,
                        paddingBottom: 5, paddingTop: 2, paddingLeft: 4, paddingRight: 4,
                        position: 'relative',
                        background: isHov ? (isLight ? '#F2F2F2' : 'rgba(255,255,255,0.045)') : 'transparent',
                        borderRadius: 5,
                        opacity: !svVisible ? 0 : dimmed ? 0.12 : anyHov && !isHov ? 0.4 : 1,
                        transition: `opacity 0.22s ${svVisible ? '0ms' : ri * 80 + 'ms'}, background 0.18s`,
                      }}
                      onMouseEnter={() => setHoveredSvStage(stageKey)}
                      onMouseLeave={() => setHoveredSvStage(null)}
                    >
                      <div title={DISPO_ALL_STAGE_LABELS[stageKey] ?? stageKey} style={{ width: LBL_W, flexShrink: 0, fontSize: 10, fontWeight: 600, color: labelColor, textAlign: 'right', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {label}
                      </div>
                      <div style={{ flex: 1, position: 'relative' }}>
                        {[1,2,3,4,5,6,7,8,9].map(i => (
                          <div key={i} style={{ position: 'absolute', top: 0, bottom: 0, left: `${i * 10}%`, width: 1, background: lineColor, pointerEvents: 'none' }} />
                        ))}
                        <div style={{ display: 'flex', gap: 2, position: 'relative', zIndex: 1 }}>
                          {Array.from({ length: SEGS }, (_, si) => {
                            const segStart = si * segVal
                            const fillFrac = count >= (si + 1) * segVal ? 1 : count <= segStart ? 0 : (count - segStart) / segVal
                            const segDelay = dir === 'rtl' ? (SEGS - 1 - si) * 50 + ri * 80 : si * 50 + ri * 80
                            return (
                              <div key={si} style={{ flex: 1, height: 9, borderRadius: 2, background: 'var(--th-subtle)', position: 'relative', overflow: 'hidden' }}>
                                <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: svVisible ? `${fillFrac * 100}%` : '0%', background: barColor, borderRadius: 2, transitionProperty: 'width', transitionDuration: '0.8s', transitionTimingFunction: 'ease-out', transitionDelay: `${segDelay}ms` }} />
                              </div>
                            )
                          })}
                        </div>
                      </div>
                      <div style={{ width: CNT_W, flexShrink: 0, display: 'flex', justifyContent: 'flex-end', alignItems: 'baseline', gap: 4, fontVariantNumeric: 'tabular-nums' }}>
                        <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--th-label)' }}>
                          <CountUp value={svVisible ? count : 0} duration={1200} delay={ri * 80} />
                        </span>
                        <span style={{ fontSize: 10, fontWeight: 500, color: 'var(--th-text-dim)' }}>· {share}</span>
                      </div>
                      {isHov && (
                        <div style={{ position: 'absolute', bottom: '100%', left: LBL_W + GAP + 4, zIndex: 100, marginBottom: 6, background: '#1A2535', color: '#fff', borderRadius: 8, padding: '7px 12px', fontSize: 11, fontWeight: 600, boxShadow: '0 4px 20px rgba(0,0,0,0.35)', pointerEvents: 'none', whiteSpace: 'nowrap' }}>
                          <div style={{ marginBottom: 3 }}>{DISPO_ALL_STAGE_LABELS[stageKey] ?? stageKey}</div>
                          <div style={{ color: 'rgba(255,255,255,0.65)', fontWeight: 500 }}>{count} contacts · {share} of leads</div>
                          <div style={{ position: 'absolute', bottom: -4, left: 16, width: 8, height: 8, background: '#1A2535', transform: 'rotate(45deg)' }} />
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

      {/* ── Full Conversion Matrix ───────────────────────────────── */}
      <div ref={matrixRef} style={{ background: 'var(--th-card)', border: `1px solid ${bd}`, borderRadius: 14, marginBottom: 24, overflow: 'hidden', borderLeft: `3px solid ${C.yellow}` }}>
        <div style={{ padding: '20px 24px', borderBottom: `1px solid ${bd}` }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--th-label)', textTransform: 'uppercase', letterSpacing: '0.08em', display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: C.yellow, boxShadow: `0 0 8px ${C.yellow}`, flexShrink: 0 }} />
            Full Conversion Matrix
          </div>
        </div>

        <div style={{ overflowX: 'auto', padding: '0 8px 8px' }}>
          <table style={{ borderCollapse: 'separate', borderSpacing: 3, tableLayout: 'fixed', width: '100%', minWidth: 1020 }}>
            <thead>
              <tr>
                <th style={{ width: 148, padding: '10px 12px', textAlign: 'left', position: 'sticky', left: 0, background: 'var(--th-card)', zIndex: 2, fontSize: 10, color: 'var(--th-text-dim)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  From / To
                </th>
                {MATRIX_COLS.map(col => {
                  const isDrop    = DISPO_MATRIX_DROP_COLS.has(col.key)
                  const isHovCol  = hoveredCell?.colKey === col.key
                  const baseCol   = isDrop ? (isLight ? '#C4161A' : '#FF6B6E') : 'var(--th-text-dim)'
                  const litCol    = isDrop ? (isLight ? '#C4161A' : '#FF6B6E') : (isLight ? '#0D1C2A' : '#E9EEF5')
                  return (
                    <th key={col.key} style={{ padding: '10px 4px', textAlign: 'center', fontSize: 10, fontWeight: isHovCol ? 800 : 700, textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap', color: isHovCol ? litCol : baseCol, transition: 'color 0.15s ease' }}>
                      {col.label}
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {MATRIX_ROWS.map((row, ri) => (
                <tr key={row.key}>
                  <td style={{ padding: '9px 12px', position: 'sticky', left: 0, background: 'var(--th-card)', zIndex: 1, fontSize: 12, fontWeight: hoveredCell?.rowKey === row.key ? 800 : 700, color: hoveredCell?.rowKey === row.key ? (isLight ? '#0D1C2A' : '#E9EEF5') : 'var(--th-text)', whiteSpace: 'nowrap', transition: 'color 0.15s ease, font-weight 0.15s ease' }}>
                    {row.label}
                  </td>
                  {MATRIX_COLS.map((col, ci) => {
                    const k          = `${row.key}|${col.key}`
                    const diagDelay  = (ri + ci) * 160
                    const KEY_PATH   = [
                      ['lead', 'showing_set'],
                      ['showing_set', 'showing_held'],
                      ['showing_held', 'offer_received'],
                      ['offer_received', 'contract_signed'],
                      ['contract_signed', 'closed_deal'],
                    ]
                    const KEY_PATH_IDX = KEY_PATH.findIndex(([r, c]) => r === row.key && c === col.key)
                    const isMainPath   = KEY_PATH_IDX !== -1
                    const isKeyLit     = isMainPath && keyPathStep === KEY_PATH_IDX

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

                    const isHovered = hoveredCell?.rowKey === row.key && hoveredCell?.colKey === col.key
                    const isInRow   = !isHovered && hoveredCell?.rowKey === row.key
                    const isInCol   = !isHovered && hoveredCell?.colKey === col.key
                    const isFaded   = hoveredCell !== null && !isHovered && !isInRow && !isInCol
                    const isDrop    = DISPO_MATRIX_DROP_COLS.has(col.key)
                    const hovGlow   = isDrop ? 'rgba(237,31,36,0.6)' : 'rgba(67,183,73,0.6)'

                    if (!row.valid.has(col.key)) {
                      return <td key={col.key} style={{ background: 'transparent', borderRadius: 6 }} />
                    }

                    const tileAnim: React.CSSProperties = matrixVisible
                      ? { animation: `matrix-tile-in 0.35s ease ${diagDelay}ms both` }
                      : { opacity: 0 }

                    const data    = allRatios[k]
                    const bgColor = data ? dispoMatrixCellBg(col.key, data.pct) : 'transparent'
                    const hoverShadow = isHovered
                      ? (isLight ? '0 4px 14px rgba(0,0,0,0.22)' : `0 4px 14px ${hovGlow}`)
                      : pathGlow

                    if (!data) {
                      return (
                        <td key={col.key}
                          onMouseEnter={() => setHoveredCell({ rowKey: row.key, colKey: col.key })}
                          onMouseLeave={() => setHoveredCell(null)}
                          style={{ padding: '8px 4px', textAlign: 'center', borderRadius: 6, border: pathBorder, boxShadow: hoverShadow, opacity: isFaded ? 0.4 : 1, transform: isHovered ? 'translateY(-2px)' : 'none', transition: 'box-shadow 0.2s ease, border-color 0.2s ease, opacity 0.2s ease, transform 0.2s ease', ...tileAnim }}>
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
                    const bandBg   = (isInRow || isInCol) ? (isLight ? 'rgba(252,175,23,0.07)' : 'rgba(252,175,23,0.09)') : undefined

                    return (
                      <td key={col.key}
                        onMouseEnter={() => setHoveredCell({ rowKey: row.key, colKey: col.key })}
                        onMouseLeave={() => setHoveredCell(null)}
                        style={{ padding: '0', textAlign: 'center', borderRadius: 6, border: pathBorder, boxShadow: hoverShadow, position: 'relative', opacity: isFaded ? 0.4 : 1, transform: isHovered ? 'translateY(-2px)' : 'none', filter: isHovered ? 'brightness(1.18)' : 'none', transition: 'box-shadow 0.2s ease, border-color 0.2s ease, opacity 0.2s ease, transform 0.2s ease, filter 0.2s ease', ...tileAnim }}>
                        <div style={{ position: 'absolute', inset: 0, borderRadius: 6, background: bgColor, opacity: matrixVisible && !isZero && isTinted ? 1 : 0, transition: `opacity 0.4s ease ${diagDelay + 180}ms`, pointerEvents: 'none' }} />
                        {bandBg && <div style={{ position: 'absolute', inset: 0, borderRadius: 6, background: bandBg, pointerEvents: 'none' }} />}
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

        {/* Legend */}
        <div style={{ padding: '12px 24px', borderTop: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 24, flexWrap: 'wrap' }}>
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
          <div onMouseEnter={runKeyPath} style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 8, cursor: 'pointer' }}>
            <div style={{ width: 10, height: 10, border: `2px solid ${isLight ? '#226F26' : '#43B749'}`, borderRadius: 2, boxShadow: isLight ? undefined : '0 0 5px rgba(67,183,73,0.5)' }} />
            <span style={{ fontSize: 10, color: 'var(--th-text-dim)' }}>Key conversion path</span>
          </div>
        </div>
      </div>

      {/* ── Rep breakdown table ──────────────────────────────────── */}
      {repRows.length > 0 && (
        <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden' }}>
          <div style={{ padding: '16px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: C.white }}>Rep Breakdown</span>
            {totalProfit > 0 && (
              <span style={{ fontSize: 12, color: C.green, fontWeight: 600 }}>
                ${(totalProfit / 1000).toFixed(0)}K total potential profit
              </span>
            )}
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${bd}` }}>
                  {['Rep', 'Leads', 'Interested', 'Showings Set', 'Showings Held', 'Offers', 'Closed', 'Lead to Close'].map(h => (
                    <th key={h} style={{
                      padding: '10px 20px', textAlign: 'left',
                      fontSize: 11, fontWeight: 700, color: C.dimText,
                      textTransform: 'uppercase', letterSpacing: '0.06em', whiteSpace: 'nowrap',
                    }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const goalLeads  = repTargets['dispo:lead']        ?? null
                  const goalClosed = repTargets['dispo:closed_deal'] ?? null
                  const maxLeads   = goalLeads  ?? Math.max(...repRows.map(r => r.leads),  1)
                  const maxClosed  = goalClosed ?? Math.max(...repRows.map(r => r.closed), 1)
                  const rankColors = ['#FFD700', '#C0C0C0', '#CD7F32']
                  const avatarPalette = [C.blue, C.green, C.yellow, '#9b59b6', '#e67e22', '#1abc9c', '#e74c3c']
                  return repRows.map((rep, i) => {
                    const convNum   = parseFloat(rep.conv)
                    const convColor = convNum >= 10 ? C.green : convNum >= 5 ? C.yellow : C.red
                    const rankColor = rankColors[i] ?? C.dimText
                    const rankBg    = i < 3 ? `rgba(${i===0?'255,215,0':i===1?'192,192,192':'205,127,50'},0.12)` : 'rgba(255,255,255,0.04)'
                    const initials  = rep.name.split(' ').map((n: string) => n[0] ?? '').join('').slice(0, 2).toUpperCase()
                    const avBg      = avatarPalette[i % avatarPalette.length]
                    return (
                      <tr key={rep.name} style={{ borderBottom: i < repRows.length - 1 ? `1px solid ${bd}` : undefined }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.025)')}
                        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                      >
                        <td style={{ padding: '12px 20px', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <div style={{ width: 24, height: 24, borderRadius: '50%', background: rankBg, border: `1.5px solid ${rankColor}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, color: rankColor, flexShrink: 0 }}>{i + 1}</div>
                            <div style={{ width: 30, height: 30, borderRadius: '50%', background: `linear-gradient(135deg, ${avBg}, ${avBg}99)`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, color: C.white, flexShrink: 0 }}>{initials}</div>
                            <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{rep.name}</span>
                          </div>
                        </td>
                        <td style={{ padding: '12px 20px' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <span style={{ fontSize: 14, fontWeight: 700, color: C.white }}>{rep.leads}</span>
                            <div style={{ height: 3, width: 64, background: 'rgba(255,255,255,0.07)', borderRadius: 2 }}>
                              <div style={{ width: `${Math.min((rep.leads / maxLeads) * 100, 100)}%`, height: '100%', background: goalLeads && rep.leads >= goalLeads ? C.green : C.blue, borderRadius: 2 }} />
                            </div>
                            {goalLeads && <span style={{ fontSize: 9, fontWeight: 700, color: goalLeads && rep.leads >= goalLeads ? C.green : C.dimText }}>{rep.leads} / {goalLeads}</span>}
                          </div>
                        </td>
                        <td style={{ padding: '12px 20px', fontSize: 14, color: C.text }}>{rep.interested}</td>
                        <td style={{ padding: '12px 20px', fontSize: 14, color: C.text }}>{rep.showingSet}</td>
                        <td style={{ padding: '12px 20px', fontSize: 14, color: C.text }}>{rep.showingHeld}</td>
                        <td style={{ padding: '12px 20px', fontSize: 14, color: C.text }}>{rep.offers}</td>
                        <td style={{ padding: '12px 20px' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <span style={{ fontSize: 14, fontWeight: rep.closed > 0 ? 700 : 400, color: rep.closed > 0 ? C.green : C.mutedText }}>{rep.closed}</span>
                            {rep.closed > 0 && (
                              <div style={{ height: 3, width: 64, background: 'rgba(255,255,255,0.07)', borderRadius: 2 }}>
                                <div style={{ width: `${Math.min((rep.closed / maxClosed) * 100, 100)}%`, height: '100%', background: C.green, borderRadius: 2 }} />
                              </div>
                            )}
                            {goalClosed && <span style={{ fontSize: 9, fontWeight: 700, color: rep.closed >= goalClosed ? C.green : C.dimText }}>{rep.closed} / {goalClosed}</span>}
                          </div>
                        </td>
                        <td style={{ padding: '12px 20px' }}>
                          <span style={{ display: 'inline-block', padding: '3px 8px', borderRadius: 6, fontSize: 12, fontWeight: 700, background: `${convColor}18`, color: convColor, border: `1px solid ${convColor}40` }}>{rep.conv}</span>
                        </td>
                      </tr>
                    )
                  })
                })()}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── DISPO Positive KPI Matrix ────────────────────────────── */}
      {matrixAgents.length > 0 && (
        <div style={{ marginTop: 32, background: C.card, border: `1px solid ${bd}`, borderRadius: 12, overflow: 'hidden' }}>
          <div style={{ padding: '16px 24px', borderBottom: `1px solid ${bd}` }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: C.white }}>DISPO Positive KPIs</span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ borderCollapse: 'collapse', tableLayout: 'fixed', minWidth: 700 }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${bd}` }}>
                  <th style={{ width: 160, padding: '10px 16px', textAlign: 'left', position: 'sticky', left: 0, background: C.card, zIndex: 2, fontSize: 10, color: C.dimText, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', borderRight: `1px solid ${bd}` }}>
                    Agent
                  </th>
                  {DISPO_POSITIVE_KPIS.map(k => (
                    <th key={k.key} style={{ width: 90, padding: '10px 8px', textAlign: 'center', fontSize: 10, color: C.green, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap', borderLeft: `1px solid rgba(255,255,255,0.04)` }}>
                      {k.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrixAgents.map(agent => {
                  const kmap = agentKpiMatrix.get(agent)
                  return (
                    <tr key={agent} style={{ borderTop: `1px solid rgba(255,255,255,0.04)` }}>
                      <td style={{ padding: '9px 16px', position: 'sticky', left: 0, background: C.card, zIndex: 1, fontSize: 12, fontWeight: 700, color: C.text, whiteSpace: 'nowrap', borderRight: `1px solid ${bd}` }}>
                        {agent}
                      </td>
                      {DISPO_POSITIVE_KPIS.map(k => {
                        const count = kmap?.get(k.key) ?? 0
                        const max   = posKpiMaxes.get(k.key) ?? 1
                        const intensity = max > 0 ? count / max : 0
                        return (
                          <td key={k.key} style={{ padding: '9px 8px', textAlign: 'center', fontSize: 13, fontWeight: count > 0 ? 700 : 400, color: count > 0 ? C.green : C.dimText, borderLeft: `1px solid rgba(255,255,255,0.04)`, background: count > 0 ? `rgba(67,183,73,${(intensity * 0.22).toFixed(2)})` : undefined, transition: 'background 0.2s' }}>
                            {count > 0 ? count : '—'}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── DISPO Negative KPI Matrix ────────────────────────────── */}
      {matrixAgents.length > 0 && (
        <div style={{ marginTop: 24, background: C.card, border: `1px solid ${bd}`, borderRadius: 12, overflow: 'hidden' }}>
          <div style={{ padding: '16px 24px', borderBottom: `1px solid ${bd}` }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: C.white }}>DISPO Negative KPIs</span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ borderCollapse: 'collapse', tableLayout: 'fixed', minWidth: 500 }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${bd}` }}>
                  <th style={{ width: 160, padding: '10px 16px', textAlign: 'left', position: 'sticky', left: 0, background: C.card, zIndex: 2, fontSize: 10, color: C.dimText, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', borderRight: `1px solid ${bd}` }}>
                    Agent
                  </th>
                  {DISPO_NEGATIVE_KPIS.map(k => (
                    <th key={k.key} style={{ width: 110, padding: '10px 8px', textAlign: 'center', fontSize: 10, color: C.red, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap', borderLeft: `1px solid rgba(255,255,255,0.04)` }}>
                      {k.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrixAgents.map(agent => {
                  const kmap = agentKpiMatrix.get(agent)
                  return (
                    <tr key={agent} style={{ borderTop: `1px solid rgba(255,255,255,0.04)` }}>
                      <td style={{ padding: '9px 16px', position: 'sticky', left: 0, background: C.card, zIndex: 1, fontSize: 12, fontWeight: 700, color: C.text, whiteSpace: 'nowrap', borderRight: `1px solid ${bd}` }}>
                        {agent}
                      </td>
                      {DISPO_NEGATIVE_KPIS.map(k => {
                        const count = kmap?.get(k.key) ?? 0
                        const max   = negKpiMaxes.get(k.key) ?? 1
                        const intensity = max > 0 ? count / max : 0
                        return (
                          <td key={k.key} style={{ padding: '9px 8px', textAlign: 'center', fontSize: 13, fontWeight: count > 0 ? 700 : 400, color: count > 0 ? C.red : C.dimText, borderLeft: `1px solid rgba(255,255,255,0.04)`, background: count > 0 ? `rgba(237,31,36,${(intensity * 0.2).toFixed(2)})` : undefined, transition: 'background 0.2s' }}>
                            {count > 0 ? count : '—'}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Qualification Status per Potential Buyer Source ──────── */}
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
          <div ref={qualRef} style={{ marginTop: 24, background: 'var(--th-card)', border: `1px solid ${bd}`, borderLeft: `3px solid ${C.yellow}`, borderRadius: 14, overflow: 'hidden' }}>
            <div style={{ padding: '14px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: C.yellow, boxShadow: `0 0 10px ${C.yellow}`, display: 'inline-block', flexShrink: 0 }} />
              <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--th-label)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Status per Potential Buyer Source</span>
            </div>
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
                <thead>
                  <tr style={{ borderBottom: `1px solid ${bd}` }}>
                    <th style={{ padding: '10px 20px', textAlign: 'left', ...QL_HDR }}>Source</th>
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
                        <td title={src} style={{ padding: '10px 20px', fontSize: 13, fontWeight: isHov ? 700 : 600, color: 'var(--th-text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 220, transition: 'font-weight 0.1s' }}>{src}</td>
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
                              <div style={{ height: '100%', width: `${volumePct}%`, background: C.yellow, borderRadius: 2 }} />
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
                                    <div key={qk} style={{ width: qualVisible ? `${p}%` : '0%', height: 12, background: QUAL_BAR[qk], borderRadius: br, transition: `width 0.4s cubic-bezier(0.2,0.7,0.2,1) ${delay}ms` }} />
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
      })()}

      {/* ── Qualification Status per Stage (DISPO) ───────────────── */}
      {(() => {
        const QL_HDR: React.CSSProperties = { fontSize: 10, fontWeight: 700, color: 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.08em', whiteSpace: 'nowrap' }
        const QUAL_BAR: Record<string, string> = { Qualified: C.green, Pending: '#E8B84B', Disqualified: C.red }
        const SEG_DELAY: Record<string, number> = { Qualified: 0, Pending: 380, Disqualified: 760 }
        const rows = DISPO_STAGES
          .map(stage => {
            const qmap  = qualByDispoStage.get(stage)
            const total = qmap ? [...qmap.values()].reduce((s, v) => s + v, 0) : 0
            const qual  = qmap?.get('Qualified') ?? 0
            return { stage, qmap, total, qual }
          })
          .filter(r => r.total > 0)
        const maxTotal = Math.max(...rows.map(r => r.total), 1)
        return (
          <div ref={qualStageRef} style={{ marginTop: 24, background: 'var(--th-card)', border: `1px solid ${bd}`, borderLeft: `3px solid ${C.yellow}`, borderRadius: 14, overflow: 'hidden' }}>
            <div style={{ padding: '14px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: C.yellow, boxShadow: `0 0 10px ${C.yellow}`, display: 'inline-block', flexShrink: 0 }} />
              <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--th-label)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Qualification Status per Stage</span>
            </div>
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
                <thead>
                  <tr style={{ borderBottom: `1px solid ${bd}` }}>
                    <th style={{ padding: '10px 20px', textAlign: 'left', ...QL_HDR }}>Stage</th>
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
                  {rows.map(({ stage, qmap, total, qual }, rowIdx) => {
                    const isHov     = hoveredQualStageRow === stage
                    const isDim     = hoveredQualStageRow !== null && !isHov
                    const qualPct   = total > 0 ? Math.round(qual / total * 100) : 0
                    const volumePct = (total / maxTotal) * 100
                    const visSegs   = QUAL_COLS.filter(qk => (qmap?.get(qk) ?? 0) > 0)
                    const rowDelay  = rowIdx * 40
                    return (
                      <tr key={stage}
                        onMouseEnter={() => setHoveredQualStageRow(stage)}
                        onMouseLeave={() => setHoveredQualStageRow(null)}
                        style={{ borderTop: `1px solid var(--th-border)`, opacity: isDim ? 0.35 : 1, transition: 'opacity 0.15s, background 0.12s', background: isHov ? 'var(--th-subtle)' : 'transparent' }}
                      >
                        <td style={{ padding: '10px 20px', fontSize: 13, fontWeight: isHov ? 700 : 600, color: 'var(--th-text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 220, transition: 'font-weight 0.1s' }}>{stage}</td>
                        {QUAL_COLS.map(q => {
                          const v = qmap?.get(q) ?? 0
                          return <td key={q} style={{ padding: '10px 12px', textAlign: 'right', fontSize: 13, fontWeight: v > 0 ? 700 : 400, color: v > 0 ? 'var(--th-text)' : 'var(--th-text-dim)', fontVariantNumeric: 'tabular-nums' }}>{v > 0 ? v : '–'}</td>
                        })}
                        <td style={{ padding: '10px 12px', textAlign: 'right', fontSize: 13, fontWeight: total > 0 ? 700 : 400, color: total > 0 ? 'var(--th-text)' : 'var(--th-text-dim)', fontVariantNumeric: 'tabular-nums' }}>
                          {total > 0 ? `${qualPct}%` : '–'}
                        </td>
                        <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: 3 }}>
                            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--th-text)', fontVariantNumeric: 'tabular-nums' }}>{total}</span>
                            <div style={{ width: 48, height: 3, borderRadius: 2, background: 'var(--th-border)' }}>
                              <div style={{ height: '100%', width: `${volumePct}%`, background: C.yellow, borderRadius: 2 }} />
                            </div>
                          </div>
                        </td>
                        <td style={{ padding: '10px 20px' }}>
                          {total > 0 && (
                            <>
                              <div style={{ display: 'flex', gap: 2, height: 12, alignItems: 'center', minWidth: 100 }}>
                                {QUAL_COLS.map(qk => {
                                  const p = ((qmap?.get(qk) ?? 0) / total) * 100
                                  if (p === 0) return null
                                  const isFirst = qk === visSegs[0]
                                  const isLast  = qk === visSegs[visSegs.length - 1]
                                  const br = isFirst && isLast ? 6 : isFirst ? '6px 3px 3px 6px' : isLast ? '3px 6px 6px 3px' : 3
                                  const delay = rowDelay + SEG_DELAY[qk]
                                  return (
                                    <div key={qk} style={{ width: qualStageVisible ? `${p}%` : '0%', height: 12, background: QUAL_BAR[qk], borderRadius: br, transition: `width 0.4s cubic-bezier(0.2,0.7,0.2,1) ${delay}ms` }} />
                                  )
                                })}
                              </div>
                              {isHov && (
                                <div style={{ display: 'flex', gap: 10, marginTop: 5 }}>
                                  {QUAL_COLS.map(qk => {
                                    const count = qmap?.get(qk) ?? 0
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
      })()}

      {/* ── Potential Buyer Source per Qualification per Agent ──────── */}
      {(() => {
        const QL_HDR: React.CSSProperties = { fontSize: 10, fontWeight: 700, color: 'var(--th-text-dim)', textTransform: 'uppercase', letterSpacing: '0.08em', whiteSpace: 'nowrap' }
        const QUAL_BAR: Record<string, string> = { Qualified: C.green, Pending: '#E8B84B', Disqualified: C.red }
        const SEG_DELAY: Record<string, number> = { Qualified: 0, Pending: 380, Disqualified: 760 }
        const sortedSources = [...qualByBuyerSourceAgent.entries()].sort((a, b) => a[0].localeCompare(b[0]))
        let globalRowIdx = 0
        return (
          <div ref={lsaRef} style={{ marginTop: 24, background: 'var(--th-card)', border: `1px solid ${bd}`, borderLeft: `3px solid ${C.yellow}`, borderRadius: 14, overflow: 'hidden' }}>
            <div style={{ padding: '14px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: C.yellow, boxShadow: `0 0 10px ${C.yellow}`, display: 'inline-block', flexShrink: 0 }} />
              <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--th-label)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Potential Buyer Source per Qualification per Agent</span>
            </div>
            {sortedSources.map(([src, agentMap], srcIdx) => {
              const agentRows = [...agentMap.entries()]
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
                  <div style={{ padding: '9px 20px', background: isLight ? 'rgba(252,175,23,0.06)' : 'rgba(252,175,23,0.1)', fontSize: 11, fontWeight: 700, color: C.yellow, textTransform: 'uppercase', letterSpacing: '0.07em' }}>{src}</div>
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
                                    <div style={{ height: '100%', width: `${volumePct}%`, background: C.yellow, borderRadius: 2 }} />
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
                                          <div key={qk} style={{ width: lsaVisible ? `${p}%` : '0%', height: 12, background: QUAL_BAR[qk], borderRadius: br, transition: `width 0.4s cubic-bezier(0.2,0.7,0.2,1) ${delay}ms` }} />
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
