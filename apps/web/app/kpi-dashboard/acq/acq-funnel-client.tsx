'use client'

import { useState, useMemo } from 'react'
import { C } from '@/components/platform/brand'
import DateRangePicker, { periodBounds, type DatePeriod } from '@/components/ui/date-range-picker'
import SourcePicker from '../source-picker'
import type { SpeedGoals } from '@/app/actions/kpi/speed-goals'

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

interface Props {
  kpiEvents:  KpiEvent[]
  callLogs:   CallLog[]
  smsLogs:    SmsLog[]
  reps:       Rep[]
  speedGoals: SpeedGoals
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

function ratioColor(val: number | null | undefined): string {
  if (val == null) return C.dimText
  if (val >= 80) return C.green
  if (val >= 60) return '#78c97e'
  if (val >= 40) return C.yellow
  if (val >= 20) return '#f59e0b'
  if (val >   0) return C.red
  return C.dimText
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

const MAIN_STAGES = [
  { key: 'lead',             label: 'Lead'             },
  { key: 'lead_assigned',    label: 'Lead Assigned'    },
  { key: 'appointment_set',  label: 'Appointment Set'  },
  { key: 'appointment_held', label: 'Appointment Held' },
  { key: 'offer_made',       label: 'Offer Made'       },
  { key: 'contract_sent',    label: 'Contract Sent'    },
  { key: 'contract_signed',  label: 'Contract Signed'  },
  { key: 'closed_deal',      label: 'Closed Deal'      },
]

const DROPOFFS: Record<string, { key: string; label: string; color: string }[]> = {
  appointment_set: [
    { key: 'live_transfer_successful',   label: 'Live Transfer ✓', color: C.green },
    { key: 'live_transfer_unsuccessful', label: 'Live Transfer ✗', color: C.red   },
  ],
  appointment_held: [
    { key: 'no_show',               label: 'No Show',        color: C.red     },
    { key: 'appointment_cancelled', label: 'Appt Cancelled', color: '#64748b' },
  ],
  offer_made: [
    { key: 'rejected_offer', label: 'Offer Rejected', color: C.red },
  ],
  contract_sent: [
    { key: 'contract_rejected', label: 'Contract Rejected', color: C.red },
  ],
  closed_deal: [
    { key: 'cancelled_deal', label: 'Cancelled Deal', color: C.red },
  ],
}

// ── Key ratios ────────────────────────────────────────────────────────────────

const KEY_RATIOS = [
  { from: 'lead',             to: 'appointment_set',  label: 'Lead to Appt Set'   },
  { from: 'appointment_set',  to: 'appointment_held', label: 'Appt Set to Held'   },
  { from: 'appointment_held', to: 'offer_made',       label: 'Held to Offer'      },
  { from: 'offer_made',       to: 'contract_sent',    label: 'Offer to Contract'  },
  { from: 'contract_sent',    to: 'contract_signed',  label: 'Sent to Signed'     },
  { from: 'contract_signed',  to: 'closed_deal',      label: 'Signed to Closed'   },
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
  { key: 'lead',             label: 'Lead'             },
  { key: 'lead_assigned',    label: 'Lead Assigned'    },
  { key: 'appointment_set',  label: 'Appt Set'         },
  { key: 'appointment_held', label: 'Appt Held'        },
  { key: 'offer_made',       label: 'Offer Made'       },
  { key: 'contract_sent',    label: 'Contract Sent'    },
  { key: 'contract_signed',  label: 'Contract Signed'  },
  { key: 'closed_deal',      label: 'Closed Deal'      },
]

const FROM_COLORS = ['#7c3aed', C.blue, '#0891b2', C.yellow, '#f97316', '#10b981', C.green]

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

// ── Main component ────────────────────────────────────────────────────────────

export default function AcqFunnelClient({ kpiEvents, callLogs, smsLogs, reps, speedGoals }: Props) {
  const [period,        setPeriod]        = useState<DatePeriod>('all')
  const [customFrom,    setCustomFrom]    = useState('')
  const [customTo,      setCustomTo]      = useState('')
  const [selectedRep,   setSelectedRep]   = useState<string | null>(null)
  const [leadSource,    setLeadSource]    = useState('')
  const [netKpi,        setNetKpi]        = useState(false)
  const [hoveredSmsDay, setHoveredSmsDay] = useState<string | null>(null)

  // User id → full name map (for call/sms log attribution)
  const userIdToName = useMemo(() =>
    new Map(reps.map(r => [r.id, r.full_name]))
  , [reps])

  // Distinct rep names from kpi_events (for filter pills)
  const acqReps = useMemo(() => {
    const names = new Set<string>()
    for (const e of kpiEvents) {
      const name = getRepName(e)
      if (name !== 'Unknown') names.add(name)
    }
    return [...names].sort()
  }, [kpiEvents])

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
    const allKeys = [
      ...MAIN_STAGES.map(s => s.key),
      ...Object.values(DROPOFFS).flat().map(d => d.key),
    ]
    return Object.fromEntries(allKeys.map(k => [k, uniqueAt(filtered, k)]))
  }, [filtered])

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

  // Rep breakdown
  const repRows = useMemo(() => {
    type R = { leads: Set<string>; apptSet: Set<string>; apptHeld: Set<string>; offers: Set<string>; signed: Set<string>; closed: Set<string> }
    const ensure = (map: Map<string, R>, name: string) => {
      if (!map.has(name)) map.set(name, { leads: new Set(), apptSet: new Set(), apptHeld: new Set(), offers: new Set(), signed: new Set(), closed: new Set() })
      return map.get(name)!
    }
    const map = new Map<string, R>()
    for (const e of filtered) {
      const name = getRepName(e)
      if (e.kpi_name === 'lead')             ensure(map, name).leads.add(e.contact_id)
      if (e.kpi_name === 'appointment_set') {
        const acqName = e.acq_manager ?? name
        ensure(map, acqName).apptSet.add(e.contact_id)
      }
      if (e.kpi_name === 'appointment_held') ensure(map, name).apptHeld.add(e.contact_id)
      if (e.kpi_name === 'offer_made')       ensure(map, name).offers.add(e.contact_id)
      if (e.kpi_name === 'contract_signed')  ensure(map, name).signed.add(e.contact_id)
      if (e.kpi_name === 'closed_deal')      ensure(map, name).closed.add(e.contact_id)
    }
    return Array.from(map.entries())
      .map(([name, d]) => ({
        name,
        leads: d.leads.size, apptSet: d.apptSet.size,
        apptHeld: d.apptHeld.size, offers: d.offers.size,
        signed: d.signed.size, closed: d.closed.size,
        conv: d.leads.size > 0 ? (d.closed.size / d.leads.size * 100).toFixed(1) + '%' : '0%',
      }))
      .sort((a, b) => b.closed - a.closed || b.leads - a.leads)
  }, [filtered])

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

    for (const c of callLogs) {
      const d = new Date(c.occurred_at)
      if (from && d < from) continue
      if (to   && d > to)   continue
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
  }, [callLogs, userIdToName, period, customFrom, customTo, selectedRep])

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
    [...new Set(filtered.map(e => getRepName(e)))].sort()
  , [filtered])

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
      const src = e.lead_source ?? 'Unknown'
      const agent = getRepName(e)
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
      if (!e.stage) continue
      if (!map.has(e.stage)) map.set(e.stage, new Set())
      map.get(e.stage)!.add(e.contact_id)
    }
    return [...map.entries()]
      .map(([stage, contacts]) => [stage, contacts.size] as [string, number])
      .sort((a, b) => b[1] - a[1])
  }, [filtered])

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
        if (fromT == null || toT == null || toT <= fromT) continue
        deltas.push((toT - fromT) / (1000 * 3600))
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

  const bd = C.border

  return (
    <div style={{ padding: '32px 36px', minHeight: '100vh' }}>

      {/* ── Header ──────────────────────────────────────────────── */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 24, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: C.white, margin: 0 }}>ACQ Funnel</h1>
          <p style={{ fontSize: 13, color: C.mutedText, margin: '4px 0 0' }}>Acquisition pipeline, contact-level conversion tracking</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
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
          <SourcePicker value={leadSource} options={allLeadSources} onChange={setLeadSource} accentColor={C.blue} />
          <DateRangePicker
            period={period} customFrom={customFrom} customTo={customTo}
            onPeriod={setPeriod} onCustomFrom={setCustomFrom} onCustomTo={setCustomTo}
          />
        </div>
      </div>

      {/* ── Rep filter pills ─────────────────────────────────────── */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 24, flexWrap: 'wrap' }}>
        {[null, ...acqReps].map(rep => {
          const active = selectedRep === rep
          return (
            <button
              key={rep ?? '__all'}
              onClick={() => setSelectedRep(rep)}
              style={{
                padding: '6px 14px', fontSize: 12, fontWeight: 600, borderRadius: 8,
                border: `1px solid ${active ? C.blue : 'rgba(255,255,255,0.1)'}`,
                background: active ? 'rgba(48,125,192,0.18)' : 'transparent',
                color: active ? C.blue : C.mutedText,
                cursor: 'pointer', transition: 'all 0.15s',
              }}
            >
              {rep ?? 'All Reps'}
            </button>
          )
        })}
      </div>

      {/* ── Summary stat cards ───────────────────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, marginBottom: 24 }}>
        {[
          { label: 'Total Leads',      value: counts['lead'] ?? 0,            sub: 'in period'                                               },
          { label: 'Appts Set',        value: counts['appointment_set'] ?? 0, sub: pct(counts['appointment_set'] ?? 0, leadCount) + ' of leads' },
          { label: 'Contracts Signed', value: counts['contract_signed'] ?? 0, sub: pct(counts['contract_signed'] ?? 0, leadCount) + ' of leads' },
          { label: 'Closed Deals',     value: counts['closed_deal'] ?? 0,     sub: pct(counts['closed_deal'] ?? 0, leadCount) + ' of leads'    },
        ].map(card => (
          <div key={card.label} style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 12, padding: '16px 20px' }}>
            <div style={{ fontSize: 11, color: C.mutedText, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8 }}>
              {card.label}
            </div>
            <div style={{ fontSize: 30, fontWeight: 700, color: C.white, lineHeight: 1, marginBottom: 4 }}>{card.value}</div>
            <div style={{ fontSize: 12, color: C.bodyText }}>{card.sub}</div>
          </div>
        ))}
      </div>

      {/* ── Speed to KPI ─────────────────────────────────────────── */}
      <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden', marginBottom: 24 }}>
        {/* header */}
        <div style={{ padding: '18px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, color: C.white }}>Speed to KPI</div>
            <div style={{ fontSize: 11, color: C.dimText, marginTop: 3 }}>Avg time between every forward stage pair — faster is better</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <div style={{ width: 7, height: 7, borderRadius: '50%', background: C.green }} />
              <span style={{ fontSize: 11, color: C.dimText }}>On Track</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <div style={{ width: 7, height: 7, borderRadius: '50%', background: C.red }} />
              <span style={{ fontSize: 11, color: C.dimText }}>Behind Goal</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <div style={{ width: 7, height: 7, borderRadius: '50%', background: 'rgba(255,255,255,0.2)' }} />
              <span style={{ fontSize: 11, color: C.dimText }}>No Goal</span>
            </div>
          </div>
        </div>

        {/* groups */}
        <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 0 }}>
          {FUNNEL_STAGES.slice(0, -1).map((fromStage, fromIdx) => {
            const groupSteps = speedData.filter(s => s.fromKey === fromStage.key)
            if (groupSteps.length === 0) return null
            const groupColor = FROM_COLORS[fromIdx] ?? C.blue
            const hasAnyData = groupSteps.some(s => s.avgHours != null && s.count > 0)
            return (
              <div key={fromStage.key} style={{ borderBottom: fromIdx < FUNNEL_STAGES.length - 2 ? `1px solid rgba(255,255,255,0.04)` : undefined, paddingBottom: 20, marginBottom: 20 }}>
                {/* group header */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                  <div style={{ width: 28, height: 28, borderRadius: 8, background: `${groupColor}18`, border: `1px solid ${groupColor}35`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: groupColor }}>{fromIdx + 1}</span>
                  </div>
                  <div>
                    <span style={{ fontSize: 13, fontWeight: 700, color: C.white }}>{fromStage.label}</span>
                    <span style={{ fontSize: 11, color: C.dimText, marginLeft: 8 }}>→ {groupSteps.length} forward {groupSteps.length === 1 ? 'path' : 'paths'}</span>
                  </div>
                  {!hasAnyData && (
                    <span style={{ marginLeft: 'auto', fontSize: 10, color: C.dimText, background: 'rgba(255,255,255,0.05)', borderRadius: 5, padding: '2px 8px' }}>No data yet</span>
                  )}
                </div>

                {/* cards row */}
                <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 6 }}>
                  {groupSteps.map(step => {
                    const hasData  = step.avgHours != null && step.count > 0
                    const goalH    = speedGoals[step.key]
                    const avgColor = hasData ? speedColor(step.avgHours!, goalH) : C.dimText
                    const medColor = hasData ? speedColor(step.medHours!, goalH) : C.dimText
                    const onTrack  = hasData && goalH ? step.avgHours! <= goalH : null
                    return (
                      <div key={step.key} style={{
                        background: hasData ? `${groupColor}08` : 'rgba(255,255,255,0.02)',
                        border: `1px solid ${hasData ? `${groupColor}22` : 'rgba(255,255,255,0.05)'}`,
                        borderRadius: 12,
                        padding: '14px 16px',
                        minWidth: 158,
                        flexShrink: 0,
                        position: 'relative',
                        overflow: 'hidden',
                        transition: 'border-color 0.15s',
                      }}>
                        {/* top accent */}
                        <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 3, background: hasData ? `linear-gradient(90deg, ${groupColor}, ${groupColor}44)` : `rgba(255,255,255,0.05)`, borderRadius: '12px 12px 0 0' }} />

                        {/* to-label */}
                        <div style={{ fontSize: 10, fontWeight: 700, color: hasData ? groupColor : C.dimText, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          → {step.toLabel}
                        </div>

                        {hasData ? (
                          <>
                            {/* avg big */}
                            <div style={{ marginBottom: 10 }}>
                              <div style={{ fontSize: 9, color: C.dimText, letterSpacing: '0.05em', marginBottom: 3 }}>AVG</div>
                              <div style={{ fontSize: 24, fontWeight: 800, color: avgColor, lineHeight: 1 }}>{fmtHours(step.avgHours!)}</div>
                            </div>

                            {/* median + contacts row */}
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10, padding: '6px 8px', background: 'rgba(255,255,255,0.03)', borderRadius: 7 }}>
                              <div>
                                <div style={{ fontSize: 9, color: C.dimText, marginBottom: 2 }}>Median</div>
                                <div style={{ fontSize: 12, fontWeight: 700, color: medColor }}>{fmtHours(step.medHours!)}</div>
                              </div>
                              <div style={{ textAlign: 'right' }}>
                                <div style={{ fontSize: 9, color: C.dimText, marginBottom: 2 }}>Contacts</div>
                                <div style={{ fontSize: 12, fontWeight: 700, color: C.mutedText }}>{step.count}</div>
                              </div>
                            </div>

                            {/* goal bar */}
                            {goalH ? (() => {
                              const barColor = onTrack ? C.green : C.red
                              const fillPct  = Math.min((step.avgHours! / (goalH * 1.5)) * 100, 100)
                              const goalPct  = Math.min((goalH / (goalH * 1.5)) * 100, 100)
                              return (
                                <div>
                                  <div style={{ height: 5, background: 'rgba(255,255,255,0.06)', borderRadius: 3, position: 'relative' }}>
                                    <div style={{ width: `${fillPct}%`, height: '100%', background: `linear-gradient(90deg, ${barColor}, ${barColor}77)`, borderRadius: 3, transition: 'width 0.5s ease' }} />
                                    <div style={{ position: 'absolute', top: -3, left: `${goalPct}%`, width: 2, height: 11, background: 'rgba(255,255,255,0.5)', borderRadius: 1, transform: 'translateX(-50%)' }} />
                                  </div>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
                                    <span style={{ fontSize: 9, fontWeight: 700, color: barColor }}>{onTrack ? '✓ On Track' : '✗ Behind'}</span>
                                    <span style={{ fontSize: 9, color: C.dimText }}>Goal {fmtHours(goalH)}</span>
                                  </div>
                                </div>
                              )
                            })() : (
                              <div>
                                <div style={{ height: 5, background: 'rgba(255,255,255,0.05)', borderRadius: 3 }} />
                                <div style={{ marginTop: 4, fontSize: 9, color: 'rgba(255,255,255,0.2)' }}>No goal set</div>
                              </div>
                            )}
                          </>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '16px 0', gap: 4 }}>
                            <div style={{ fontSize: 20, color: 'rgba(255,255,255,0.1)' }}>—</div>
                            <div style={{ fontSize: 10, color: C.dimText }}>No data</div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* ── Pipeline Funnel ──────────────────────────────────────── */}
      <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, padding: '24px 28px', marginBottom: 24 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: C.white, marginBottom: 24 }}>Pipeline Funnel</div>
        {MAIN_STAGES.map((stage, i) => {
          const count   = counts[stage.key] ?? 0
          const prev    = i > 0 ? (counts[MAIN_STAGES[i - 1].key] ?? 0) : count
          const barW    = (count / leadCount) * 100
          const convFromPrev = i > 0 ? pct(count, prev) : null
          const isClose = stage.key === 'closed_deal'
          const subItems = DROPOFFS[stage.key] ?? []
          return (
            <div key={stage.key}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '8px 0' }}>
                <span style={{ width: 190, flexShrink: 0, fontSize: 12, fontWeight: 700, color: C.text, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{stage.label}</span>
                <div style={{ flex: 1, height: 10, background: 'rgba(255,255,255,0.05)', borderRadius: 5, overflow: 'hidden' }}>
                  <div style={{ width: `${barW}%`, height: '100%', background: isClose ? C.green : C.blue, borderRadius: 5 }} />
                </div>
                <span style={{ width: 40, textAlign: 'right', fontSize: 16, fontWeight: 700, color: C.white, flexShrink: 0 }}>{count}</span>
                <span style={{ width: 75, textAlign: 'right', fontSize: 12, color: C.dimText, flexShrink: 0 }}>{pct(count, leadCount)}</span>
                <span style={{ width: 100, textAlign: 'right', fontSize: 12, flexShrink: 0, color: convFromPrev ? '#60a5fa' : 'transparent' }}>
                  {convFromPrev ? `${convFromPrev} of prev` : ''}
                </span>
              </div>
              {subItems.map(sub => {
                const sc  = counts[sub.key] ?? 0
                const subW = count > 0 ? (sc / count) * 100 : 0
                return (
                  <div key={sub.key} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '4px 0 4px 28px' }}>
                    <span style={{ width: 162, flexShrink: 0, fontSize: 11, color: C.dimText }}>{sub.label}</span>
                    <div style={{ flex: 1, height: 4, background: 'rgba(255,255,255,0.04)', borderRadius: 2, overflow: 'hidden' }}>
                      <div style={{ width: `${subW}%`, height: '100%', background: sub.color, opacity: 0.7, borderRadius: 2 }} />
                    </div>
                    <span style={{ width: 40, textAlign: 'right', fontSize: 12, color: C.bodyText, flexShrink: 0 }}>{sc}</span>
                    <span style={{ width: 75, textAlign: 'right', fontSize: 11, color: C.dimText, flexShrink: 0 }}>{pct(sc, count)} of stage</span>
                    <span style={{ width: 100, flexShrink: 0 }} />
                  </div>
                )
              })}
              {i < MAIN_STAGES.length - 1 && (
                <div style={{ height: 1, background: 'rgba(255,255,255,0.04)', margin: '4px 0' }} />
              )}
            </div>
          )
        })}
      </div>

      {/* ── Key Conversion Ratios ────────────────────────────────── */}
      <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, padding: 24, marginBottom: 24 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: C.white, marginBottom: 4 }}>Key Conversion Ratios</div>
        <div style={{ fontSize: 12, color: C.dimText, marginBottom: 20 }}>Sequential step-to-step rates</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 12 }}>
          {KEY_RATIOS.map(r => {
            const data  = allRatios[`${r.from}→${r.to}`]
            const color = ratioColor(data?.pct)
            return (
              <div key={r.label} style={{ background: '#0b1929', border: '1px solid rgba(48,125,192,0.1)', borderRadius: 10, padding: '14px 16px' }}>
                <div style={{ fontSize: 10, color: C.dimText, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>{r.label}</div>
                <div style={{ fontSize: 24, fontWeight: 700, color, lineHeight: 1 }}>{data ? data.pct.toFixed(1) + '%' : '0%'}</div>
                {data && <div style={{ fontSize: 10, color: C.dimText, marginTop: 4 }}>{data.to} of {data.from}</div>}
              </div>
            )
          })}
        </div>
      </div>

      {/* ── Stage Volume bar chart ───────────────────────────────── */}
      <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, padding: '24px 28px', marginBottom: 24 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: C.white, marginBottom: 20 }}>Stage Volume</div>
        {stageVolume.length === 0 ? (
          <div style={{ fontSize: 13, color: C.dimText }}>No stage data in period</div>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, overflowX: 'auto', paddingBottom: 4 }}>
              {stageVolume.map(([stage, count]) => {
                const maxCount = stageVolume[0]?.[1] ?? 1
                const barH = Math.max((count / maxCount) * 130, 3)
                return (
                  <div key={stage} style={{ flex: '0 0 auto', minWidth: 44, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: C.white, marginBottom: 4 }}>{count}</span>
                    <div style={{ width: 44, height: barH, background: C.blue, borderRadius: '4px 4px 0 0', opacity: 0.9 }} />
                  </div>
                )
              })}
            </div>
            <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', marginBottom: 8 }} />
            <div style={{ display: 'flex', gap: 6, overflowX: 'auto' }}>
              {stageVolume.map(([stage]) => (
                <div key={stage} style={{ flex: '0 0 auto', width: 44, textAlign: 'center', fontSize: 9, color: C.dimText, lineHeight: 1.3, wordBreak: 'break-word' }}>{stage}</div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* ── Full 56-Ratio Conversion Matrix ─────────────────────── */}
      <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, marginBottom: 24, overflow: 'hidden' }}>
        <div style={{ padding: '20px 24px', borderBottom: `1px solid ${bd}` }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: C.white }}>Full Conversion Matrix</div>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', tableLayout: 'fixed', minWidth: 980 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${bd}` }}>
                <th style={{ width: 148, padding: '10px 16px', textAlign: 'left', position: 'sticky', left: 0, background: C.card, zIndex: 2, fontSize: 10, color: C.dimText, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', borderRight: `1px solid ${bd}` }}>From / To</th>
                {MATRIX_COLS.map(col => (
                  <th key={col.key} style={{ width: 70, padding: '10px 4px', textAlign: 'center', fontSize: 10, color: C.dimText, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap', borderLeft: '1px solid rgba(255,255,255,0.04)' }}>{col.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {MATRIX_ROWS.map(row => (
                <tr key={row.key} style={{ borderTop: '1px solid rgba(255,255,255,0.04)' }}>
                  <td style={{ padding: '9px 16px', position: 'sticky', left: 0, background: C.card, zIndex: 1, fontSize: 12, fontWeight: 700, color: C.text, whiteSpace: 'nowrap', borderRight: `1px solid ${bd}` }}>{row.label}</td>
                  {MATRIX_COLS.map(col => {
                    const k          = `${row.key}→${col.key}`
                    const isOverall  = row.key === 'lead' && col.key === 'closed_deal'
                    if (!row.valid.has(col.key)) {
                      return <td key={col.key} style={{ width: 70, background: 'rgba(255,255,255,0.015)', borderLeft: '1px solid rgba(255,255,255,0.04)' }} />
                    }
                    const data  = allRatios[k]
                    const color = isOverall ? C.green : ratioColor(data?.pct)
                    return (
                      <td key={col.key} style={{ width: 70, padding: '8px 4px', textAlign: 'center', borderLeft: '1px solid rgba(255,255,255,0.04)', background: isOverall ? 'rgba(67,183,73,0.06)' : undefined, outline: isOverall ? '1px solid rgba(67,183,73,0.25)' : undefined }}>
                        {data ? (
                          <>
                            <div style={{ fontSize: 12, fontWeight: 700, color, lineHeight: 1 }}>{data.pct > 0 ? data.pct.toFixed(1) + '%' : '0%'}</div>
                            <div style={{ fontSize: 9, color: C.dimText, marginTop: 3, lineHeight: 1 }}>{data.to}/{data.from}</div>
                          </>
                        ) : (
                          <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.1)' }} />
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ padding: '12px 24px', borderTop: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 20 }}>
          <span style={{ fontSize: 11, color: C.dimText, fontWeight: 600 }}>Color scale:</span>
          {[
            { label: '≥80%', color: C.green },
            { label: '60–79%', color: '#78c97e' },
            { label: '40–59%', color: C.yellow },
            { label: '20–39%', color: '#f59e0b' },
            { label: '<20%',  color: C.red },
          ].map(s => (
            <div key={s.label} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <div style={{ width: 10, height: 10, borderRadius: 2, background: s.color }} />
              <span style={{ fontSize: 11, color: C.dimText }}>{s.label}</span>
            </div>
          ))}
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
                  {['Rep', 'Leads', 'Appts Set', 'Appts Held', 'Offers', 'Contracts', 'Closed', 'Lead to Close'].map(h => (
                    <th key={h} style={{ padding: '10px 20px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.06em', whiteSpace: 'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const maxLeads  = Math.max(...repRows.map(r => r.leads),  1)
                  const maxClosed = Math.max(...repRows.map(r => r.closed), 1)
                  const rankColors    = ['#FFD700', '#C0C0C0', '#CD7F32']
                  const avatarPalette = [C.blue, C.green, C.yellow, '#9b59b6', '#e67e22']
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
                              <div style={{ width: `${(rep.leads / maxLeads) * 100}%`, height: '100%', background: C.blue, borderRadius: 2 }} />
                            </div>
                          </div>
                        </td>
                        <td style={{ padding: '12px 20px', fontSize: 14, color: C.blue, fontWeight: 600 }}>{rep.apptSet}</td>
                        <td style={{ padding: '12px 20px', fontSize: 14, color: C.text }}>{rep.apptHeld}</td>
                        <td style={{ padding: '12px 20px', fontSize: 14, color: C.text }}>{rep.offers}</td>
                        <td style={{ padding: '12px 20px', fontSize: 14, color: C.text }}>{rep.signed}</td>
                        <td style={{ padding: '12px 20px' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <span style={{ fontSize: 14, fontWeight: rep.closed > 0 ? 700 : 400, color: rep.closed > 0 ? C.green : C.mutedText }}>{rep.closed}</span>
                            {rep.closed > 0 && (
                              <div style={{ height: 3, width: 64, background: 'rgba(255,255,255,0.07)', borderRadius: 2 }}>
                                <div style={{ width: `${(rep.closed / maxClosed) * 100}%`, height: '100%', background: C.green, borderRadius: 2 }} />
                              </div>
                            )}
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

      {/* ── Agent Performance Metrics ────────────────────────────── */}
      {perfRows.length > 0 && (
        <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden', marginTop: 24, marginBottom: 24 }}>
          <div style={{ padding: '16px 24px', borderBottom: `1px solid ${bd}` }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: C.white }}>Call Performance</span>
            <span style={{ fontSize: 11, color: C.dimText, marginLeft: 10 }}>Per Agent Call Activity In Selected Period</span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${bd}` }}>
                  {['Agent', 'Talk Time', 'Total', 'Outbound', 'Inbound', 'Completed', 'Voicemail', 'No Answer', 'Busy', 'Unique Contacts', 'Avg Duration'].map(h => (
                    <th key={h} style={{ padding: '10px 16px', textAlign: h === 'Agent' ? 'left' : 'right', fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.06em', whiteSpace: 'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const maxTalk = Math.max(...perfRows.map(r => r.talkSec),          1)
                  const maxTotal= Math.max(...perfRows.map(r => r.total),             1)
                  const maxCont = Math.max(...perfRows.map(r => r.uniqueContacts),    1)
                  const cell = (val: number, color: string, max: number) => (
                    <td style={{ padding: '11px 16px', textAlign: 'right' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 3 }}>
                        <span style={{ fontSize: 13, color, fontWeight: 600 }}>{val.toLocaleString()}</span>
                        <div style={{ height: 3, width: 48, background: 'rgba(255,255,255,0.07)', borderRadius: 2 }}>
                          <div style={{ width: `${(val / max) * 100}%`, height: '100%', background: color, borderRadius: 2 }} />
                        </div>
                      </div>
                    </td>
                  )
                  return perfRows.map((row, i) => (
                    <tr key={row.agent} style={{ borderBottom: i < perfRows.length - 1 ? `1px solid ${bd}` : undefined }}
                      onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.025)')}
                      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                    >
                      <td style={{ padding: '11px 16px', fontSize: 13, fontWeight: 600, color: C.text, whiteSpace: 'nowrap' }}>{row.agent}</td>
                      <td style={{ padding: '11px 16px', textAlign: 'right' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 3 }}>
                          <span style={{ fontSize: 13, color: C.blue, fontWeight: 600 }}>{fmtTalkTime(row.talkSec)}</span>
                          <div style={{ height: 3, width: 48, background: 'rgba(255,255,255,0.07)', borderRadius: 2 }}>
                            <div style={{ width: `${(row.talkSec / maxTalk) * 100}%`, height: '100%', background: C.blue, borderRadius: 2 }} />
                          </div>
                        </div>
                      </td>
                      {cell(row.total, C.text, maxTotal)}
                      {cell(row.outbound, C.blue, maxTotal)}
                      {cell(row.inbound, C.mutedText, maxTotal)}
                      {cell(row.completed, C.green, maxTotal)}
                      {cell(row.voicemail, C.yellow, maxTotal)}
                      {cell(row.noAnswer, C.red, maxTotal)}
                      {cell(row.busy, '#f97316', maxTotal)}
                      {cell(row.uniqueContacts, C.green, maxCont)}
                      <td style={{ padding: '11px 16px', textAlign: 'right', fontSize: 13, color: C.dimText }}>{fmtAvgDuration(row.avgDurSec)}</td>
                    </tr>
                  ))
                })()}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── SMS Activity ─────────────────────────────────────────── */}
      {smsStats.total > 0 && (
        <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden', marginBottom: 24 }}>
          <div style={{ padding: '16px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 30, height: 30, borderRadius: 8, background: 'rgba(252,175,23,0.1)', border: '1px solid rgba(252,175,23,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path d="M2 2h10a1 1 0 011 1v6a1 1 0 01-1 1H8l-3 2v-2H2a1 1 0 01-1-1V3a1 1 0 011-1z" stroke={C.yellow} strokeWidth="1.2" strokeLinejoin="round"/>
              </svg>
            </div>
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: C.white }}>SMS Activity</div>
              <div style={{ fontSize: 11, color: C.dimText, marginTop: 1 }}>Company-wide · rep attribution unavailable</div>
            </div>
          </div>

          <div style={{ padding: '20px 24px' }}>
            {/* stat cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14, marginBottom: 24 }}>
              {[
                { label: 'Total Messages', value: smsStats.total,          color: C.yellow,   icon: '💬' },
                { label: 'Outbound',       value: smsStats.outbound,       color: C.blue,     icon: '↗' },
                { label: 'Inbound',        value: smsStats.inbound,        color: C.mutedText,icon: '↙' },
                { label: 'Unique Contacts',value: smsStats.uniqueContacts, color: C.green,    icon: '👤' },
              ].map(card => (
                <div key={card.label} style={{ background: `${card.color}0d`, border: `1px solid ${card.color}25`, borderRadius: 12, padding: '16px 18px' }}>
                  <div style={{ fontSize: 10, fontWeight: 700, color: card.color, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8 }}>{card.label}</div>
                  <div style={{ fontSize: 28, fontWeight: 800, color: C.white, lineHeight: 1 }}>{card.value.toLocaleString()}</div>
                  {card.label !== 'Total Messages' && card.label !== 'Unique Contacts' && (
                    <div style={{ fontSize: 11, color: C.dimText, marginTop: 4 }}>
                      {smsStats.total > 0 ? `${Math.round((card.value / smsStats.total) * 100)}% of total` : '—'}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* outbound vs inbound ratio bar */}
            {smsStats.total > 0 && (
              <div style={{ marginBottom: 24 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: C.blue }}>Outbound {Math.round((smsStats.outbound / smsStats.total) * 100)}%</span>
                  <span style={{ fontSize: 11, fontWeight: 700, color: C.mutedText }}>Inbound {Math.round((smsStats.inbound / smsStats.total) * 100)}%</span>
                </div>
                <div style={{ height: 8, background: 'rgba(255,255,255,0.06)', borderRadius: 4, overflow: 'hidden', display: 'flex' }}>
                  <div style={{ width: `${(smsStats.outbound / smsStats.total) * 100}%`, background: `linear-gradient(90deg, ${C.blue}, ${C.blue}99)`, borderRadius: '4px 0 0 4px', transition: 'width 0.5s ease' }} />
                  <div style={{ flex: 1, background: 'rgba(255,255,255,0.12)', borderRadius: '0 4px 4px 0' }} />
                </div>
              </div>
            )}

            {/* daily activity chart */}
            {smsStats.days.length > 1 && (() => {
              const rawMax     = Math.max(...smsStats.days.map(d => d.out + d.inn), 1)
              const mag        = Math.pow(10, Math.floor(Math.log10(rawMax)))
              const niceMax    = Math.ceil(rawMax / mag) * mag
              const midTick    = Math.round(niceMax / 2)
              const showLabels = smsStats.days.length <= 14
              const CHART_H    = 160
              const Y_W        = 32

              return (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: C.white }}>Daily Volume</span>
                    <div style={{ display: 'flex', gap: 14 }}>
                      {[{ color: C.blue, label: 'Outbound' }, { color: 'rgba(255,255,255,0.2)', label: 'Inbound' }].map(l => (
                        <div key={l.label} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                          <div style={{ width: 8, height: 8, borderRadius: 2, background: l.color }} />
                          <span style={{ fontSize: 10, color: C.dimText }}>{l.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* y-axis + bars */}
                  <div style={{ display: 'flex', gap: 8 }}>
                    {/* y-axis */}
                    <div style={{ width: Y_W, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height: CHART_H, alignItems: 'flex-end', flexShrink: 0 }}>
                      {[niceMax, midTick, 0].map(v => (
                        <span key={v} style={{ fontSize: 9, color: C.dimText, lineHeight: 1 }}>{v.toLocaleString()}</span>
                      ))}
                    </div>

                    {/* chart area */}
                    <div style={{ flex: 1, position: 'relative' }}>
                      {/* grid lines */}
                      {[0, 0.5, 1].map(pct => (
                        <div key={pct} style={{ position: 'absolute', left: 0, right: 0, top: `${pct * 100}%`, height: 1, background: 'rgba(255,255,255,0.06)', pointerEvents: 'none', zIndex: 0 }} />
                      ))}

                      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: CHART_H, position: 'relative', zIndex: 1 }}>
                        {smsStats.days.map(day => {
                          const total    = day.out + day.inn
                          const barH     = Math.max((total / niceMax) * CHART_H, total > 0 ? 4 : 0)
                          const outH     = total > 0 ? Math.round((day.out / total) * barH) : 0
                          const innH     = barH - outH
                          const isHov    = hoveredSmsDay === day.date
                          const dateLabel= new Date(day.date + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                          return (
                            <div key={day.date}
                              onMouseEnter={() => setHoveredSmsDay(day.date)}
                              onMouseLeave={() => setHoveredSmsDay(null)}
                              style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', cursor: 'default', minWidth: 6, position: 'relative' }}>

                              {/* tooltip */}
                              {isHov && (
                                <div style={{ position: 'absolute', bottom: barH + 8, left: '50%', transform: 'translateX(-50%)', background: '#1a2f42', border: `1px solid rgba(48,125,192,0.4)`, borderRadius: 8, padding: '8px 12px', zIndex: 10, whiteSpace: 'nowrap', boxShadow: '0 4px 16px rgba(0,0,0,0.4)', pointerEvents: 'none' }}>
                                  <div style={{ fontSize: 10, fontWeight: 700, color: C.white, marginBottom: 5 }}>{dateLabel}</div>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                      <div style={{ width: 7, height: 7, borderRadius: 1, background: C.blue, flexShrink: 0 }} />
                                      <span style={{ fontSize: 11, color: C.dimText }}>Outbound</span>
                                      <span style={{ fontSize: 11, fontWeight: 700, color: C.white, marginLeft: 'auto', paddingLeft: 12 }}>{day.out}</span>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                      <div style={{ width: 7, height: 7, borderRadius: 1, background: 'rgba(255,255,255,0.2)', flexShrink: 0 }} />
                                      <span style={{ fontSize: 11, color: C.dimText }}>Inbound</span>
                                      <span style={{ fontSize: 11, fontWeight: 700, color: C.white, marginLeft: 'auto', paddingLeft: 12 }}>{day.inn}</span>
                                    </div>
                                    <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', marginTop: 2, paddingTop: 4, display: 'flex', justifyContent: 'space-between' }}>
                                      <span style={{ fontSize: 10, color: C.dimText }}>Total</span>
                                      <span style={{ fontSize: 11, fontWeight: 800, color: C.yellow }}>{total}</span>
                                    </div>
                                  </div>
                                </div>
                              )}

                              {outH > 0 && <div style={{ width: '100%', height: outH, background: isHov ? C.blue : `${C.blue}cc`, borderRadius: innH === 0 ? '3px 3px 0 0' : '0', transition: 'background 0.1s' }} />}
                              {innH > 0 && <div style={{ width: '100%', height: innH, background: isHov ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.14)', borderRadius: outH === 0 ? '3px 3px 0 0' : '0', transition: 'background 0.1s' }} />}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  </div>

                  {/* x-axis labels */}
                  <div style={{ display: 'flex', marginTop: 6, paddingLeft: Y_W + 8 }}>
                    {showLabels ? (
                      <div style={{ display: 'flex', gap: 3, flex: 1 }}>
                        {smsStats.days.map(day => (
                          <div key={day.date} style={{ flex: 1, textAlign: 'center', fontSize: 9, color: hoveredSmsDay === day.date ? C.white : C.dimText, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 6, transition: 'color 0.1s' }}>
                            {new Date(day.date + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div style={{ display: 'flex', justifyContent: 'space-between', flex: 1 }}>
                        {[smsStats.days[0], smsStats.days[Math.floor(smsStats.days.length / 2)], smsStats.days[smsStats.days.length - 1]].map(day => (
                          <span key={day.date} style={{ fontSize: 9, color: hoveredSmsDay === day.date ? C.white : C.dimText, transition: 'color 0.1s' }}>
                            {new Date(day.date + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )
            })()}

          </div>
        </div>
      )}

      {/* ── ACQ Positive KPI Matrix ───────────────────────────────── */}
      {matrixAgents.length > 0 && (
        <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden', marginBottom: 24 }}>
          <div style={{ padding: '16px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: C.white }}>ACQ Positive KPIs</span>
            <span style={{ fontSize: 11, color: C.dimText }}>count per agent per positive KPI stage</span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ borderCollapse: 'collapse', tableLayout: 'fixed', minWidth: 720 }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${bd}` }}>
                  <th style={{ width: 160, padding: '10px 20px', textAlign: 'left', position: 'sticky', left: 0, background: C.card, zIndex: 2, fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.05em', borderRight: `1px solid ${bd}` }}>Agent</th>
                  {POSITIVE_KPIS.map(k => (
                    <th key={k.key} style={{ width: 90, padding: '10px 6px', textAlign: 'center', fontSize: 10, fontWeight: 700, color: C.green, textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap', borderLeft: '1px solid rgba(255,255,255,0.04)' }}>{k.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrixAgents.map(agent => (
                  <tr key={agent} style={{ borderTop: '1px solid rgba(255,255,255,0.04)' }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.025)')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    <td style={{ padding: '9px 20px', position: 'sticky', left: 0, background: 'inherit', zIndex: 1, fontSize: 12, fontWeight: 700, color: C.text, whiteSpace: 'nowrap', borderRight: `1px solid ${bd}` }}>{agent}</td>
                    {POSITIVE_KPIS.map(k => {
                      const count     = agentKpiMatrix.get(agent)?.get(k.key) ?? 0
                      const max       = posKpiMaxes.get(k.key) ?? 1
                      const intensity = max > 0 ? count / max : 0
                      return (
                        <td key={k.key} style={{ width: 90, padding: '9px 6px', textAlign: 'center', borderLeft: '1px solid rgba(255,255,255,0.04)', background: count > 0 ? `rgba(67,183,73,${(intensity * 0.22).toFixed(2)})` : undefined, transition: 'background 0.2s' }}>
                          <span style={{ fontSize: 13, fontWeight: count > 0 ? 700 : 400, color: count > 0 ? C.green : C.dimText }}>{count > 0 ? count : '—'}</span>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── ACQ Negative KPI Matrix ───────────────────────────────── */}
      {matrixAgents.length > 0 && (
        <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden', marginBottom: 28 }}>
          <div style={{ padding: '16px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: C.white }}>ACQ Negative KPIs</span>
            <span style={{ fontSize: 11, color: C.dimText }}>count per agent per negative KPI stage</span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ borderCollapse: 'collapse', tableLayout: 'fixed', minWidth: 720 }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${bd}` }}>
                  <th style={{ width: 160, padding: '10px 20px', textAlign: 'left', position: 'sticky', left: 0, background: C.card, zIndex: 2, fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.05em', borderRight: `1px solid ${bd}` }}>Agent</th>
                  {NEGATIVE_KPIS.map(k => (
                    <th key={k.key} style={{ width: 90, padding: '10px 6px', textAlign: 'center', fontSize: 10, fontWeight: 700, color: C.red, textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap', borderLeft: '1px solid rgba(255,255,255,0.04)' }}>{k.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrixAgents.map(agent => (
                  <tr key={agent} style={{ borderTop: '1px solid rgba(255,255,255,0.04)' }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.025)')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    <td style={{ padding: '9px 20px', position: 'sticky', left: 0, background: 'inherit', zIndex: 1, fontSize: 12, fontWeight: 700, color: C.text, whiteSpace: 'nowrap', borderRight: `1px solid ${bd}` }}>{agent}</td>
                    {NEGATIVE_KPIS.map(k => {
                      const count     = agentKpiMatrix.get(agent)?.get(k.key) ?? 0
                      const max       = negKpiMaxes.get(k.key) ?? 1
                      const intensity = max > 0 ? count / max : 0
                      return (
                        <td key={k.key} style={{ width: 90, padding: '9px 6px', textAlign: 'center', borderLeft: '1px solid rgba(255,255,255,0.04)', background: count > 0 ? `rgba(237,31,36,${(intensity * 0.2).toFixed(2)})` : undefined, transition: 'background 0.2s' }}>
                          <span style={{ fontSize: 13, fontWeight: count > 0 ? 700 : 400, color: count > 0 ? C.red : C.dimText }}>{count > 0 ? count : '—'}</span>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Qualification Status per Lead Source ──────────────── */}
      <div style={{ marginTop: 32, background: C.card, border: `1px solid ${bd}`, borderRadius: 12, padding: '20px 24px' }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: C.white, marginBottom: 16 }}>Qualification Status per Lead Source</div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '8px 12px', color: C.mutedText, fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${bd}`, whiteSpace: 'nowrap' }}>Lead Source</th>
                {QUAL_COLS.map(q => (
                  <th key={q} style={{ textAlign: 'right', padding: '8px 12px', color: QUAL_COLORS[q], fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${bd}`, whiteSpace: 'nowrap' }}>{q}</th>
                ))}
                <th style={{ textAlign: 'right', padding: '8px 12px', color: C.mutedText, fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${bd}` }}>Total</th>
                <th style={{ textAlign: 'left', padding: '8px 12px', color: C.mutedText, fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${bd}`, minWidth: 100 }}>Breakdown</th>
              </tr>
            </thead>
            <tbody>
              {[...qualBySource.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([src, qmap], idx) => {
                const total = [...qmap.values()].reduce((s, v) => s + v, 0)
                return (
                  <tr key={src} style={{ background: idx % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.02)' }}>
                    <td style={{ padding: '8px 12px', color: C.white, whiteSpace: 'nowrap' }}>{src}</td>
                    {QUAL_COLS.map(q => (
                      <td key={q} style={{ padding: '8px 12px', textAlign: 'right', color: (qmap.get(q) ?? 0) > 0 ? QUAL_COLORS[q] : C.dimText, fontWeight: (qmap.get(q) ?? 0) > 0 ? 600 : 400 }}>{qmap.get(q) ?? 0}</td>
                    ))}
                    <td style={{ padding: '8px 12px', textAlign: 'right', color: C.mutedText, fontWeight: 600 }}>{total}</td>
                    <td style={{ padding: '8px 12px' }}>
                      {total > 0 && (
                        <div style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', minWidth: 90 }}>
                          {QUAL_COLS.map(qk => { const p = total > 0 ? ((qmap.get(qk) ?? 0) / total) * 100 : 0; return p > 0 ? <div key={qk} style={{ width: `${p}%`, background: QUAL_COLORS[qk] }} /> : null })}
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Qualification Status per Stage (Regular) ──────────── */}
      <div style={{ marginTop: 24, background: C.card, border: `1px solid ${bd}`, borderRadius: 12, padding: '20px 24px' }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: C.white, marginBottom: 16 }}>Qualification Status per Stage</div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '8px 12px', color: C.mutedText, fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${bd}`, whiteSpace: 'nowrap' }}>Stage</th>
                {QUAL_COLS.map(q => (
                  <th key={q} style={{ textAlign: 'right', padding: '8px 12px', color: QUAL_COLORS[q], fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${bd}`, whiteSpace: 'nowrap' }}>{q}</th>
                ))}
                <th style={{ textAlign: 'right', padding: '8px 12px', color: C.mutedText, fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${bd}` }}>Total</th>
                <th style={{ textAlign: 'left', padding: '8px 12px', color: C.mutedText, fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${bd}`, minWidth: 100 }}>Breakdown</th>
              </tr>
            </thead>
            <tbody>
              {REGULAR_STAGES.map((stage, idx) => {
                const qmap = qualByRegularStage.get(stage)
                if (!qmap) return null
                const total = [...qmap.values()].reduce((s, v) => s + v, 0)
                return (
                  <tr key={stage} style={{ background: idx % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.02)' }}>
                    <td style={{ padding: '8px 12px', color: C.white, whiteSpace: 'nowrap' }}>{stage}</td>
                    {QUAL_COLS.map(q => (
                      <td key={q} style={{ padding: '8px 12px', textAlign: 'right', color: (qmap.get(q) ?? 0) > 0 ? QUAL_COLORS[q] : C.dimText, fontWeight: (qmap.get(q) ?? 0) > 0 ? 600 : 400 }}>{qmap.get(q) ?? 0}</td>
                    ))}
                    <td style={{ padding: '8px 12px', textAlign: 'right', color: C.mutedText, fontWeight: 600 }}>{total}</td>
                    <td style={{ padding: '8px 12px' }}>
                      {total > 0 && (
                        <div style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', minWidth: 90 }}>
                          {QUAL_COLS.map(qk => { const p = total > 0 ? ((qmap.get(qk) ?? 0) / total) * 100 : 0; return p > 0 ? <div key={qk} style={{ width: `${p}%`, background: QUAL_COLORS[qk] }} /> : null })}
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Qualification Status per Stage (VIP) ─────────────── */}
      <div style={{ marginTop: 24, background: C.card, border: `1px solid ${bd}`, borderRadius: 12, padding: '20px 24px' }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: C.white, marginBottom: 16 }}>Qualification Status per Stage (VIP)</div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '8px 12px', color: C.mutedText, fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${bd}`, whiteSpace: 'nowrap' }}>Stage</th>
                {QUAL_COLS.map(q => (
                  <th key={q} style={{ textAlign: 'right', padding: '8px 12px', color: QUAL_COLORS[q], fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${bd}`, whiteSpace: 'nowrap' }}>{q}</th>
                ))}
                <th style={{ textAlign: 'right', padding: '8px 12px', color: C.mutedText, fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${bd}` }}>Total</th>
                <th style={{ textAlign: 'left', padding: '8px 12px', color: C.mutedText, fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${bd}`, minWidth: 100 }}>Breakdown</th>
              </tr>
            </thead>
            <tbody>
              {VIP_STAGES.map((stage, idx) => {
                const qmap = qualByVipStage.get(stage)
                if (!qmap) return null
                const total = [...qmap.values()].reduce((s, v) => s + v, 0)
                return (
                  <tr key={stage} style={{ background: idx % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.02)' }}>
                    <td style={{ padding: '8px 12px', color: C.white, whiteSpace: 'nowrap' }}>{stage}</td>
                    {QUAL_COLS.map(q => (
                      <td key={q} style={{ padding: '8px 12px', textAlign: 'right', color: (qmap.get(q) ?? 0) > 0 ? QUAL_COLORS[q] : C.dimText, fontWeight: (qmap.get(q) ?? 0) > 0 ? 600 : 400 }}>{qmap.get(q) ?? 0}</td>
                    ))}
                    <td style={{ padding: '8px 12px', textAlign: 'right', color: C.mutedText, fontWeight: 600 }}>{total}</td>
                    <td style={{ padding: '8px 12px' }}>
                      {total > 0 && (
                        <div style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', minWidth: 90 }}>
                          {QUAL_COLS.map(qk => { const p = total > 0 ? ((qmap.get(qk) ?? 0) / total) * 100 : 0; return p > 0 ? <div key={qk} style={{ width: `${p}%`, background: QUAL_COLORS[qk] }} /> : null })}
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Lead Source per Qualification per Agent ────────────── */}
      <div style={{ marginTop: 24, background: C.card, border: `1px solid ${bd}`, borderRadius: 12, padding: '20px 24px' }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: C.white, marginBottom: 16 }}>Lead Source per Qualification per Agent</div>
        {[...qualBySourceAgent.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([src, agentMap]) => (
          <div key={src} style={{ marginBottom: 20 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: C.blue, marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{src}</div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: '7px 12px', color: C.mutedText, fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${bd}`, whiteSpace: 'nowrap' }}>Agent</th>
                    {QUAL_COLS.map(q => (
                      <th key={q} style={{ textAlign: 'right', padding: '7px 12px', color: QUAL_COLORS[q], fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${bd}`, whiteSpace: 'nowrap' }}>{q}</th>
                    ))}
                    <th style={{ textAlign: 'right', padding: '7px 12px', color: C.mutedText, fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${bd}` }}>Total</th>
                    <th style={{ textAlign: 'left', padding: '7px 12px', color: C.mutedText, fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${bd}`, minWidth: 90 }}>Breakdown</th>
                  </tr>
                </thead>
                <tbody>
                  {[...agentMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([agent, qmap], idx) => {
                    const total = [...qmap.values()].reduce((s, v) => s + v, 0)
                    return (
                      <tr key={agent} style={{ background: idx % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.02)' }}>
                        <td style={{ padding: '7px 12px', color: C.white, whiteSpace: 'nowrap' }}>{agent}</td>
                        {QUAL_COLS.map(q => (
                          <td key={q} style={{ padding: '7px 12px', textAlign: 'right', color: (qmap.get(q) ?? 0) > 0 ? QUAL_COLORS[q] : C.dimText, fontWeight: (qmap.get(q) ?? 0) > 0 ? 600 : 400 }}>{qmap.get(q) ?? 0}</td>
                        ))}
                        <td style={{ padding: '7px 12px', textAlign: 'right', color: C.mutedText, fontWeight: 600 }}>{total}</td>
                        <td style={{ padding: '7px 12px' }}>
                          {total > 0 && (
                            <div style={{ display: 'flex', height: 7, borderRadius: 3, overflow: 'hidden', minWidth: 80 }}>
                              {QUAL_COLS.map(qk => { const p = total > 0 ? ((qmap.get(qk) ?? 0) / total) * 100 : 0; return p > 0 ? <div key={qk} style={{ width: `${p}%`, background: QUAL_COLORS[qk] }} /> : null })}
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>

    </div>
  )
}
