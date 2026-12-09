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

const PIPELINE_ROWS: { key: string; label: string; color: string }[] = [
  { key: 'lead',                      label: 'Lead',               color: C.blue  },
  { key: 'lead_assigned',             label: 'Lead Assigned',      color: C.blue  },
  { key: 'live_transfer_successful',  label: 'Live Transfer ✓',    color: C.green },
  { key: 'live_transfer_unsuccessful',label: 'Live Transfer ✗',    color: C.red   },
  { key: 'appointment_set',           label: 'Appointment Set',    color: C.blue  },
  { key: 'appointment_held',          label: 'Appointment Held',   color: C.blue  },
  { key: 'no_show',                   label: 'No Show',            color: C.red   },
  { key: 'appointment_cancelled',     label: 'Appt Cancelled',     color: '#64748b'},
  { key: 'offer_made',                label: 'Offer Made',         color: C.blue  },
  { key: 'rejected_offer',            label: 'Offer Rejected',     color: C.red   },
  { key: 'contract_sent',             label: 'Contract Sent',      color: C.blue  },
  { key: 'contract_rejected',         label: 'Contract Rejected',  color: C.red   },
  { key: 'contract_signed',           label: 'Contract Signed',    color: C.blue  },
  { key: 'closed_deal',               label: 'Closed Deal',        color: C.green },
  { key: 'cancelled_deal',            label: 'Cancelled Deal',     color: C.red   },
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

const FROM_COLORS = ['#7c3aed', C.blue, '#06b6d4', '#0891b2', C.yellow, '#f97316', '#10b981', C.green]

const DEFAULT_SPEED_KEYS = new Set([
  'lead→appointment_set',
  'lead→offer_made',
  'lead→contract_signed',
  'offer_made→contract_signed',
])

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
  const [showAllSpeed,  setShowAllSpeed]  = useState(false)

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
    return Object.fromEntries(PIPELINE_ROWS.map(r => [r.key, uniqueAt(filtered, r.key)]))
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

  // Only acq/fus reps are shown in the breakdown table
  const acqFusNames = useMemo(() =>
    new Set(reps.filter(r => r.agent_type === 'acq' || r.agent_type === 'fus').map(r => r.full_name))
  , [reps])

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
      if (!acqFusNames.has(name)) continue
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
    <div style={{ padding: '32px 36px', minHeight: '100vh', background: `radial-gradient(ellipse 80% 40% at 50% 0%, rgba(48,125,192,0.08) 0%, transparent 60%)` }}>

      {/* ── Header ──────────────────────────────────────────────── */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 24, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 style={{ fontSize: 26, fontWeight: 800, margin: 0, background: `linear-gradient(90deg, ${C.white} 0%, ${C.blue} 100%)`, WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', letterSpacing: '-0.02em' }}>ACQ Funnel</h1>
          <p style={{ fontSize: 13, color: C.mutedText, margin: '4px 0 0', letterSpacing: '0.01em' }}>Acquisition pipeline · contact-level conversion tracking</p>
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
                padding: '6px 16px', fontSize: 11, fontWeight: 700, borderRadius: 20,
                border: `1px solid ${active ? C.blue : 'rgba(255,255,255,0.08)'}`,
                background: active ? `linear-gradient(135deg, rgba(48,125,192,0.25), rgba(48,125,192,0.1))` : 'rgba(255,255,255,0.03)',
                color: active ? C.white : C.mutedText,
                cursor: 'pointer', transition: 'all 0.15s',
                boxShadow: active ? `0 0 12px rgba(48,125,192,0.4), inset 0 1px 0 rgba(255,255,255,0.1)` : 'none',
                letterSpacing: '0.03em', textTransform: 'uppercase' as const,
              }}
            >
              {rep ?? 'All Reps'}
            </button>
          )
        })}
      </div>

      {/* ── Summary stat cards ───────────────────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 16, marginBottom: 24 }}>
        {[
          { label: 'Total Leads',      value: counts['lead'] ?? 0,            sub: 'in period',                                                 accent: C.blue  },
          { label: 'Appts Set',        value: counts['appointment_set'] ?? 0, sub: pct(counts['appointment_set'] ?? 0, leadCount) + ' of leads', accent: C.blue  },
          { label: 'Contracts Signed', value: counts['contract_signed'] ?? 0, sub: pct(counts['contract_signed'] ?? 0, leadCount) + ' of leads', accent: C.green },
          { label: 'Closed Deals',     value: counts['closed_deal'] ?? 0,     sub: pct(counts['closed_deal'] ?? 0, leadCount) + ' of leads',     accent: C.green },
        ].map(card => (
          <div key={card.label} style={{
            background: `linear-gradient(160deg, ${card.accent}14 0%, ${C.card} 60%)`,
            border: `1px solid ${card.accent}30`,
            borderTop: `2px solid ${card.accent}`,
            borderRadius: 12,
            padding: '16px 20px',
            boxShadow: `0 0 20px ${card.accent}10, inset 0 1px 0 ${card.accent}20`,
          }}>
            <div style={{ fontSize: 10, color: card.accent, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 10, opacity: 0.85 }}>
              {card.label}
            </div>
            <div style={{ fontSize: 32, fontWeight: 800, color: C.white, lineHeight: 1, marginBottom: 5, letterSpacing: '-0.02em', textShadow: `0 0 20px ${card.accent}60` }}>{card.value}</div>
            <div style={{ fontSize: 11, color: C.mutedText }}>{card.sub}</div>
          </div>
        ))}
        {/* Contact Rate card */}
        {(() => {
          const goal = speedGoals['contact_rate']
          const metGoal = goal != null && contactRate.rate >= goal
          const missedGoal = goal != null && contactRate.rate < goal
          const valueColor = goal != null ? (metGoal ? C.green : C.red) : ratioColor(contactRate.rate)
          return (
            <div style={{ background: C.card, border: `1px solid ${missedGoal ? 'rgba(237,31,36,0.3)' : metGoal ? 'rgba(67,183,73,0.3)' : bd}`, borderRadius: 12, padding: '16px 20px' }}>
              <div style={{ fontSize: 11, color: C.mutedText, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8 }}>Contact Rate</div>
              <div style={{ fontSize: 30, fontWeight: 700, color: valueColor, lineHeight: 1, marginBottom: 4 }}>
                {contactRate.rate.toFixed(1)}%
              </div>
              <div style={{ fontSize: 12, color: C.bodyText }}>
                {contactRate.contacted}/{contactRate.total} leads contacted
              </div>
              {goal != null && (
                <div style={{ fontSize: 10, color: metGoal ? C.green : C.red, marginTop: 4, fontWeight: 600 }}>
                  {metGoal ? `✓ goal ${goal}%` : `✗ goal ${goal}%`}
                </div>
              )}
            </div>
          )
        })()}

        {/* Speed to First Contact card */}
        {(() => {
          const goal = speedGoals['speed_to_first_contact']
          const avg  = speedToFirstContact.avgHours
          const metGoal    = goal != null && avg != null && avg <= goal
          const missedGoal = goal != null && avg != null && avg > goal
          const valueColor = avg != null ? speedColor(avg, goal) : C.dimText
          return (
            <div style={{ background: C.card, border: `1px solid ${missedGoal ? 'rgba(237,31,36,0.3)' : metGoal ? 'rgba(67,183,73,0.3)' : bd}`, borderRadius: 12, padding: '16px 20px' }}>
              <div style={{ fontSize: 11, color: C.mutedText, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8 }}>Speed to Lead</div>
              {avg != null ? (
                <>
                  <div style={{ fontSize: 30, fontWeight: 700, color: valueColor, lineHeight: 1, marginBottom: 4 }}>
                    {fmtHours(avg)}
                  </div>
                  <div style={{ fontSize: 12, color: C.bodyText }}>
                    avg · med {fmtHours(speedToFirstContact.medHours!)} · {speedToFirstContact.count}/{speedToFirstContact.total} leads
                  </div>
                  {goal != null && (
                    <div style={{ fontSize: 10, color: metGoal ? C.green : C.red, marginTop: 4, fontWeight: 600 }}>
                      {metGoal ? `✓ goal ${fmtHours(goal)}` : `✗ goal ${fmtHours(goal)}`}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div style={{ fontSize: 30, fontWeight: 700, color: C.dimText, lineHeight: 1, marginBottom: 4 }}>—</div>
                  <div style={{ fontSize: 12, color: C.dimText }}>no outbound activity</div>
                </>
              )}
            </div>
          )
        })()}
      </div>

      {/* ── Speed to KPI ─────────────────────────────────────────── */}
      <div style={{ background: C.card, border: `1px solid ${bd}`, borderLeft: `3px solid ${C.blue}`, borderRadius: 14, overflow: 'hidden', marginBottom: 24, boxShadow: `0 0 40px rgba(48,125,192,0.05)` }}>
        {/* header */}
        <div style={{ padding: '18px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 800, color: C.white, textTransform: 'uppercase', letterSpacing: '0.08em', display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: C.blue, boxShadow: `0 0 8px ${C.blue}` }} />
              Speed to KPI
            </div>
            <div style={{ fontSize: 11, color: C.dimText, marginTop: 4 }}>Avg time between stage pairs — faster is better</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <div style={{ width: 6, height: 6, borderRadius: '50%', background: C.green, boxShadow: `0 0 6px ${C.green}` }} />
              <span style={{ fontSize: 10, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.05em' }}>On Track</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <div style={{ width: 6, height: 6, borderRadius: '50%', background: C.red, boxShadow: `0 0 6px ${C.red}` }} />
              <span style={{ fontSize: 10, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Behind</span>
            </div>
            <button
              onClick={() => setShowAllSpeed(v => !v)}
              style={{
                background: showAllSpeed ? `linear-gradient(135deg, rgba(48,125,192,0.3), rgba(48,125,192,0.1))` : 'rgba(255,255,255,0.04)',
                border: `1px solid ${showAllSpeed ? 'rgba(48,125,192,0.5)' : 'rgba(255,255,255,0.1)'}`,
                borderRadius: 20, color: showAllSpeed ? C.white : C.dimText,
                fontSize: 11, fontWeight: 700, padding: '6px 16px', cursor: 'pointer',
                transition: 'all 0.15s', letterSpacing: '0.05em', textTransform: 'uppercase' as const,
                boxShadow: showAllSpeed ? `0 0 14px rgba(48,125,192,0.4)` : 'none',
              }}
            >
              {showAllSpeed ? 'Show Less' : 'Show All'}
            </button>
          </div>
        </div>

        {/* default: single flat row of key paths */}
        {!showAllSpeed && (
          <div style={{ padding: '20px 24px', display: 'flex', gap: 12, overflowX: 'auto', paddingBottom: 26 }}>
            {speedData.filter(s => DEFAULT_SPEED_KEYS.has(s.key)).map(step => {
              const fromIdx  = FUNNEL_STAGES.findIndex(f => f.key === step.fromKey)
              const groupColor = FROM_COLORS[fromIdx] ?? C.blue
              const hasData  = step.avgHours != null && step.count > 0
              const goalH    = speedGoals[step.key]
              const avgColor = hasData ? speedColor(step.avgHours!, goalH) : C.dimText
              const medColor = hasData ? speedColor(step.medHours!, goalH) : C.dimText
              const onTrack  = hasData && goalH ? step.avgHours! <= goalH : null
              return (
                <div key={step.key} style={{
                  background: hasData ? `linear-gradient(160deg, ${groupColor}18 0%, ${C.card} 60%)` : 'rgba(255,255,255,0.02)',
                  border: `1px solid ${hasData ? `${groupColor}35` : 'rgba(255,255,255,0.05)'}`,
                  borderRadius: 14, padding: '16px 18px', minWidth: 200, flex: 1,
                  position: 'relative', overflow: 'hidden',
                  boxShadow: hasData ? `0 0 24px ${groupColor}12` : 'none',
                }}>
                  <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2, background: hasData ? `linear-gradient(90deg, ${groupColor}, ${groupColor}33)` : `rgba(255,255,255,0.05)` }} />
                  <div style={{ fontSize: 9, fontWeight: 700, color: hasData ? groupColor : C.dimText, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 10, marginTop: 2, opacity: 0.9 }}>{step.label}</div>
                  {hasData ? (
                    <>
                      <div style={{ marginBottom: 10 }}>
                        <div style={{ fontSize: 9, color: C.dimText, letterSpacing: '0.07em', marginBottom: 4, textTransform: 'uppercase' }}>Avg</div>
                        <div style={{ fontSize: 28, fontWeight: 800, color: avgColor, lineHeight: 1, letterSpacing: '-0.02em', textShadow: `0 0 20px ${avgColor}70` }}>{fmtHours(step.avgHours!)}</div>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12, padding: '6px 10px', background: 'rgba(255,255,255,0.04)', borderRadius: 8, border: '1px solid rgba(255,255,255,0.05)' }}>
                        <div>
                          <div style={{ fontSize: 9, color: C.dimText, marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Median</div>
                          <div style={{ fontSize: 13, fontWeight: 700, color: medColor, textShadow: `0 0 10px ${medColor}50` }}>{fmtHours(step.medHours!)}</div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: 9, color: C.dimText, marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Contacts</div>
                          <div style={{ fontSize: 13, fontWeight: 700, color: C.mutedText }}>{step.count}</div>
                        </div>
                      </div>
                      {goalH ? (() => {
                        const barColor = onTrack ? C.green : C.red
                        const fillPct  = Math.min((step.avgHours! / (goalH * 1.5)) * 100, 100)
                        const goalPct  = Math.min((goalH / (goalH * 1.5)) * 100, 100)
                        return (
                          <div>
                            <div style={{ height: 5, background: 'rgba(255,255,255,0.06)', borderRadius: 3, position: 'relative' }}>
                              <div style={{ width: `${fillPct}%`, height: '100%', background: `linear-gradient(90deg, ${barColor}, ${barColor}77)`, borderRadius: 3, boxShadow: `0 0 8px ${barColor}60` }} />
                              <div style={{ position: 'absolute', top: -3, left: `${goalPct}%`, width: 2, height: 11, background: 'rgba(255,255,255,0.6)', borderRadius: 1, transform: 'translateX(-50%)', boxShadow: '0 0 4px rgba(255,255,255,0.4)' }} />
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 5 }}>
                              <span style={{ fontSize: 9, fontWeight: 700, color: barColor, textShadow: `0 0 8px ${barColor}70` }}>{onTrack ? '✓ On Track' : '✗ Behind'}</span>
                              <span style={{ fontSize: 9, color: C.dimText }}>Goal {fmtHours(goalH)}</span>
                            </div>
                          </div>
                        )
                      })() : (
                        <div>
                          <div style={{ height: 5, background: 'rgba(255,255,255,0.05)', borderRadius: 3 }} />
                          <div style={{ marginTop: 4, fontSize: 9, color: 'rgba(255,255,255,0.18)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>No goal set</div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '20px 0', gap: 6 }}>
                      <div style={{ fontSize: 22, color: 'rgba(255,255,255,0.08)' }}>—</div>
                      <div style={{ fontSize: 10, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em' }}>No data</div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* show all: grouped by from-stage */}
        {showAllSpeed && (
        <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 0 }}>
          {FUNNEL_STAGES.slice(0, -1).map((fromStage, fromIdx) => {
            const groupSteps = speedData.filter(s => s.fromKey === fromStage.key)
            if (groupSteps.length === 0) return null
            const groupColor = FROM_COLORS[fromIdx] ?? C.blue
            const hasAnyData = groupSteps.some(s => s.avgHours != null && s.count > 0)
            return (
              <div key={fromStage.key} style={{ borderBottom: fromIdx < FUNNEL_STAGES.length - 2 ? `1px solid rgba(255,255,255,0.04)` : undefined, paddingBottom: 24, marginBottom: 24 }}>
                {/* group header */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
                  <div style={{ width: 32, height: 32, borderRadius: 10, background: `linear-gradient(135deg, ${groupColor}30, ${groupColor}10)`, border: `1px solid ${groupColor}50`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, boxShadow: `0 0 12px ${groupColor}25` }}>
                    <span style={{ fontSize: 12, fontWeight: 800, color: groupColor, textShadow: `0 0 8px ${groupColor}` }}>{fromIdx + 1}</span>
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ fontSize: 13, fontWeight: 800, color: C.white, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{fromStage.label}</span>
                      <span style={{ fontSize: 10, color: groupColor, background: `${groupColor}18`, border: `1px solid ${groupColor}30`, borderRadius: 10, padding: '2px 8px', fontWeight: 700 }}>{groupSteps.length} {groupSteps.length === 1 ? 'path' : 'paths'}</span>
                      {!hasAnyData && <span style={{ fontSize: 10, color: C.dimText, background: 'rgba(255,255,255,0.04)', borderRadius: 8, padding: '2px 8px' }}>No data yet</span>}
                    </div>
                    <div style={{ marginTop: 6, height: 1, background: `linear-gradient(90deg, ${groupColor}40, transparent)` }} />
                  </div>
                </div>

                {/* cards grid */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 12 }}>
                  {groupSteps.map(step => {
                    const hasData  = step.avgHours != null && step.count > 0
                    const goalH    = speedGoals[step.key]
                    const avgColor = hasData ? speedColor(step.avgHours!, goalH) : C.dimText
                    const medColor = hasData ? speedColor(step.medHours!, goalH) : C.dimText
                    const onTrack  = hasData && goalH ? step.avgHours! <= goalH : null
                    return (
                      <div key={step.key} style={{
                        background: hasData ? `linear-gradient(160deg, ${groupColor}18 0%, ${C.card} 65%)` : 'rgba(255,255,255,0.02)',
                        border: `1px solid ${hasData ? `${groupColor}35` : 'rgba(255,255,255,0.05)'}`,
                        borderRadius: 14,
                        padding: '16px 16px',
                        position: 'relative',
                        overflow: 'hidden',
                        boxShadow: hasData ? `0 0 20px ${groupColor}10` : 'none',
                        transition: 'box-shadow 0.2s',
                      }}>
                        {/* top accent */}
                        <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2, background: hasData ? `linear-gradient(90deg, ${groupColor}, ${groupColor}33)` : `rgba(255,255,255,0.04)` }} />

                        {/* to-label */}
                        <div style={{ fontSize: 9, fontWeight: 700, color: hasData ? groupColor : C.dimText, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 10, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', opacity: 0.9 }}>
                          → {step.toLabel}
                        </div>

                        {hasData ? (
                          <>
                            {/* avg big */}
                            <div style={{ marginBottom: 10 }}>
                              <div style={{ fontSize: 9, color: C.dimText, letterSpacing: '0.07em', marginBottom: 4, textTransform: 'uppercase' }}>Avg</div>
                              <div style={{ fontSize: 26, fontWeight: 800, color: avgColor, lineHeight: 1, letterSpacing: '-0.02em', textShadow: `0 0 20px ${avgColor}70` }}>{fmtHours(step.avgHours!)}</div>
                            </div>

                            {/* median + contacts row */}
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12, padding: '6px 10px', background: 'rgba(255,255,255,0.04)', borderRadius: 8, border: '1px solid rgba(255,255,255,0.05)' }}>
                              <div>
                                <div style={{ fontSize: 9, color: C.dimText, marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Median</div>
                                <div style={{ fontSize: 12, fontWeight: 700, color: medColor, textShadow: `0 0 8px ${medColor}50` }}>{fmtHours(step.medHours!)}</div>
                              </div>
                              <div style={{ textAlign: 'right' }}>
                                <div style={{ fontSize: 9, color: C.dimText, marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Contacts</div>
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
                                    <div style={{ width: `${fillPct}%`, height: '100%', background: `linear-gradient(90deg, ${barColor}, ${barColor}77)`, borderRadius: 3, boxShadow: `0 0 8px ${barColor}60`, transition: 'width 0.5s ease' }} />
                                    <div style={{ position: 'absolute', top: -3, left: `${goalPct}%`, width: 2, height: 11, background: 'rgba(255,255,255,0.6)', borderRadius: 1, transform: 'translateX(-50%)', boxShadow: '0 0 4px rgba(255,255,255,0.4)' }} />
                                  </div>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 5 }}>
                                    <span style={{ fontSize: 9, fontWeight: 700, color: barColor, textShadow: `0 0 8px ${barColor}70` }}>{onTrack ? '✓ On Track' : '✗ Behind'}</span>
                                    <span style={{ fontSize: 9, color: C.dimText }}>Goal {fmtHours(goalH)}</span>
                                  </div>
                                </div>
                              )
                            })() : (
                              <div>
                                <div style={{ height: 5, background: 'rgba(255,255,255,0.05)', borderRadius: 3 }} />
                                <div style={{ marginTop: 4, fontSize: 9, color: 'rgba(255,255,255,0.18)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>No goal set</div>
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
        )}
      </div>

      {/* ── Pipeline Funnel ──────────────────────────────────────── */}
      <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, padding: '24px 28px', marginBottom: 24, borderLeft: `3px solid ${C.blue}`, boxShadow: `0 0 40px rgba(48,125,192,0.05)` }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: C.white, marginBottom: 24, textTransform: 'uppercase', letterSpacing: '0.08em', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: C.blue, boxShadow: `0 0 8px ${C.blue}` }} />
          Pipeline Funnel
        </div>
        {PIPELINE_ROWS.map((row, i) => {
          const count = counts[row.key] ?? 0
          const barW  = (count / leadCount) * 100
          const isNeg = row.color === C.red || row.color === '#64748b'
          const barBg = isNeg
            ? `linear-gradient(90deg, ${row.color}60, ${row.color}30)`
            : `linear-gradient(90deg, ${row.color}, ${row.color}99)`
          return (
            <div key={row.key}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '9px 0' }}>
                <span style={{ width: 190, flexShrink: 0, fontSize: 11, fontWeight: 700, color: isNeg ? C.mutedText : C.text, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{row.label}</span>
                <div style={{ flex: 1, height: 8, background: 'rgba(255,255,255,0.04)', borderRadius: 4, overflow: 'hidden' }}>
                  <div style={{ width: `${barW}%`, height: '100%', background: barBg, borderRadius: 4, boxShadow: count > 0 && !isNeg ? `0 0 8px ${row.color}50` : 'none', transition: 'width 0.4s ease' }} />
                </div>
                <span style={{ width: 44, textAlign: 'right', fontSize: 15, fontWeight: 700, color: isNeg ? C.mutedText : C.white, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{count}</span>
                <span style={{ width: 60, textAlign: 'right', fontSize: 11, color: C.dimText, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{pct(count, leadCount)}</span>
              </div>
              {i < PIPELINE_ROWS.length - 1 && (
                <div style={{ height: 1, background: 'rgba(255,255,255,0.03)', margin: '0' }} />
              )}
            </div>
          )
        })}
      </div>

      {/* ── Key Conversion Ratios ────────────────────────────────── */}
      <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, padding: 24, marginBottom: 24, borderLeft: `3px solid ${C.green}`, boxShadow: `0 0 40px rgba(67,183,73,0.04)` }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: C.white, marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.08em', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: C.green, boxShadow: `0 0 8px ${C.green}` }} />
          Key Conversion Ratios
        </div>
        <div style={{ fontSize: 11, color: C.dimText, marginBottom: 20 }}>Sequential step-to-step rates</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 12 }}>
          {KEY_RATIOS.map(r => {
            const data  = allRatios[`${r.from}→${r.to}`]
            const color = ratioColor(data?.pct)
            return (
              <div key={r.label} style={{ background: `linear-gradient(160deg, ${color}10 0%, rgba(11,25,41,0.8) 100%)`, border: `1px solid ${color}25`, borderTop: `2px solid ${color}60`, borderRadius: 10, padding: '14px 16px', boxShadow: `0 0 16px ${color}08` }}>
                <div style={{ fontSize: 9, color: C.dimText, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 10 }}>{r.label}</div>
                <div style={{ fontSize: 26, fontWeight: 800, color, lineHeight: 1, letterSpacing: '-0.02em', textShadow: `0 0 16px ${color}60` }}>{data ? data.pct.toFixed(1) + '%' : '—'}</div>
                {data && <div style={{ fontSize: 10, color: C.dimText, marginTop: 5 }}>{data.to} of {data.from}</div>}
              </div>
            )
          })}
        </div>
      </div>

      {/* ── Stage Volume bar chart ───────────────────────────────── */}
      <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, padding: '24px 28px', marginBottom: 24, borderLeft: `3px solid ${C.yellow}` }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: C.white, marginBottom: 20, textTransform: 'uppercase', letterSpacing: '0.08em', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: C.yellow, boxShadow: `0 0 8px ${C.yellow}` }} />
          Stage Volume
        </div>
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
                    <div style={{ width: 44, height: barH, background: `linear-gradient(180deg, ${C.blue}, ${C.blue}60)`, borderRadius: '4px 4px 0 0', boxShadow: `0 0 10px ${C.blue}40` }} />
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
                  {['Agent', 'Talk Time', 'Total', 'Outbound', 'Inbound', 'Completed', 'Unique Contacts', 'Avg Duration'].map(h => (
                    <th key={h} style={{ padding: '10px 16px', textAlign: h === 'Agent' ? 'left' : 'right', fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.06em', whiteSpace: 'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const maxTotal= Math.max(...perfRows.map(r => r.total),             1)
                  const maxCont = Math.max(...perfRows.map(r => r.uniqueContacts),    1)
                  const cell = (val: number, color: string, _max: number) => (
                    <td style={{ padding: '11px 16px', textAlign: 'right' }}>
                      <span style={{ fontSize: 13, color, fontWeight: 600 }}>{val.toLocaleString()}</span>
                    </td>
                  )
                  return perfRows.map((row, i) => (
                    <tr key={row.agent} style={{ borderBottom: i < perfRows.length - 1 ? `1px solid ${bd}` : undefined }}
                      onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.025)')}
                      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                    >
                      <td style={{ padding: '11px 16px', fontSize: 13, fontWeight: 600, color: C.text, whiteSpace: 'nowrap' }}>{row.agent}</td>
                      <td style={{ padding: '11px 16px', textAlign: 'right' }}>
                        <span style={{ fontSize: 13, color: C.blue, fontWeight: 600 }}>{fmtTalkTime(row.talkSec)}</span>
                      </td>
                      {cell(row.total, C.text, maxTotal)}
                      {cell(row.outbound, C.blue, maxTotal)}
                      {cell(row.inbound, C.mutedText, maxTotal)}
                      {cell(row.completed, C.green, maxTotal)}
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

      {/* ── ACQ Positive KPI Matrix ───────────────────────────────── */}
      {matrixAgents.length > 0 && (
        <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden', marginBottom: 24 }}>
          <div style={{ padding: '16px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: C.white }}>ACQ Positive KPIs</span>
            <span style={{ fontSize: 11, color: C.dimText }}>count per agent per positive KPI stage</span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', minWidth: 720 }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${bd}` }}>
                  <th style={{ width: 180, padding: '10px 20px', textAlign: 'left', position: 'sticky', left: 0, background: C.card, zIndex: 2, fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.05em', borderRight: `1px solid ${bd}` }}>Agent</th>
                  {POSITIVE_KPIS.map(k => (
                    <th key={k.key} style={{ padding: '10px 8px', textAlign: 'center', fontSize: 10, fontWeight: 700, color: C.green, textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap', borderLeft: '1px solid rgba(255,255,255,0.04)' }}>{k.label}</th>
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
            <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', minWidth: 720 }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${bd}` }}>
                  <th style={{ width: 180, padding: '10px 20px', textAlign: 'left', position: 'sticky', left: 0, background: C.card, zIndex: 2, fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.05em', borderRight: `1px solid ${bd}` }}>Agent</th>
                  {NEGATIVE_KPIS.map(k => (
                    <th key={k.key} style={{ padding: '10px 8px', textAlign: 'center', fontSize: 10, fontWeight: 700, color: C.red, textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap', borderLeft: '1px solid rgba(255,255,255,0.04)' }}>{k.label}</th>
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
      <div style={{ marginTop: 32, background: C.card, border: `1px solid ${bd}`, borderRadius: 12, overflow: 'hidden' }}>
        <div style={{ padding: '16px 24px', borderBottom: `1px solid ${bd}` }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: C.white }}>Qualification Status per Lead Source</span>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
            <colgroup>
              <col style={{ width: 200 }} />
              <col style={{ width: 110 }} />
              <col style={{ width: 110 }} />
              <col style={{ width: 130 }} />
              <col style={{ width: 80 }} />
              <col />
            </colgroup>
            <thead>
              <tr style={{ borderBottom: `1px solid ${bd}` }}>
                <th style={{ padding: '10px 20px', textAlign: 'left',  fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Lead Source</th>
                {QUAL_COLS.map(q => (
                  <th key={q} style={{ padding: '10px 20px', textAlign: 'right', fontSize: 11, fontWeight: 700, color: QUAL_COLORS[q], textTransform: 'uppercase', letterSpacing: '0.06em' }}>{q}</th>
                ))}
                <th style={{ padding: '10px 20px', textAlign: 'right', fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Total</th>
                <th style={{ padding: '10px 20px', textAlign: 'left',  fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Breakdown</th>
              </tr>
            </thead>
            <tbody>
              {[...qualBySource.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([src, qmap], idx) => {
                const total = [...qmap.values()].reduce((s, v) => s + v, 0)
                return (
                  <tr key={src} style={{ borderTop: '1px solid rgba(255,255,255,0.04)', background: idx % 2 === 1 ? 'rgba(255,255,255,0.015)' : undefined }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.03)')}
                    onMouseLeave={e => (e.currentTarget.style.background = idx % 2 === 1 ? 'rgba(255,255,255,0.015)' : 'transparent')}
                  >
                    <td style={{ padding: '10px 20px', fontSize: 13, fontWeight: 600, color: C.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{src}</td>
                    {QUAL_COLS.map(q => {
                      const v = qmap.get(q) ?? 0
                      return <td key={q} style={{ padding: '10px 20px', textAlign: 'right', fontSize: 13, fontWeight: v > 0 ? 700 : 400, color: v > 0 ? QUAL_COLORS[q] : C.dimText, fontVariantNumeric: 'tabular-nums' }}>{v}</td>
                    })}
                    <td style={{ padding: '10px 20px', textAlign: 'right', fontSize: 13, fontWeight: 700, color: C.text, fontVariantNumeric: 'tabular-nums' }}>{total}</td>
                    <td style={{ padding: '10px 20px' }}>
                      {total > 0 && (
                        <div style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', minWidth: 100 }}>
                          {QUAL_COLS.map(qk => { const p = ((qmap.get(qk) ?? 0) / total) * 100; return p > 0 ? <div key={qk} style={{ width: `${p}%`, background: QUAL_COLORS[qk] }} /> : null })}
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
      <div style={{ marginTop: 24, background: C.card, border: `1px solid ${bd}`, borderRadius: 12, overflow: 'hidden' }}>
        <div style={{ padding: '16px 24px', borderBottom: `1px solid ${bd}` }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: C.white }}>Lead Source per Qualification per Agent</span>
        </div>
        {[...qualBySourceAgent.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([src, agentMap], srcIdx) => (
          <div key={src} style={{ borderTop: srcIdx > 0 ? `1px solid ${bd}` : undefined }}>
            <div style={{ padding: '10px 20px', background: 'rgba(48,125,192,0.06)', fontSize: 11, fontWeight: 700, color: C.blue, textTransform: 'uppercase', letterSpacing: '0.07em' }}>{src}</div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                <colgroup>
                  <col style={{ width: 200 }} />
                  <col style={{ width: 110 }} />
                  <col style={{ width: 110 }} />
                  <col style={{ width: 130 }} />
                  <col style={{ width: 80 }} />
                  <col />
                </colgroup>
                <thead>
                  <tr style={{ borderBottom: `1px solid rgba(255,255,255,0.06)` }}>
                    <th style={{ padding: '8px 20px', textAlign: 'left',  fontSize: 10, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Agent</th>
                    {QUAL_COLS.map(q => (
                      <th key={q} style={{ padding: '8px 20px', textAlign: 'right', fontSize: 10, fontWeight: 700, color: QUAL_COLORS[q], textTransform: 'uppercase', letterSpacing: '0.06em' }}>{q}</th>
                    ))}
                    <th style={{ padding: '8px 20px', textAlign: 'right', fontSize: 10, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Total</th>
                    <th style={{ padding: '8px 20px', textAlign: 'left',  fontSize: 10, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Breakdown</th>
                  </tr>
                </thead>
                <tbody>
                  {[...agentMap.entries()].sort((a, b) => {
                    const ta = [...a[1].values()].reduce((s,v)=>s+v,0)
                    const tb = [...b[1].values()].reduce((s,v)=>s+v,0)
                    return tb - ta
                  }).map(([agent, qmap], idx) => {
                    const total = [...qmap.values()].reduce((s, v) => s + v, 0)
                    return (
                      <tr key={agent} style={{ borderTop: '1px solid rgba(255,255,255,0.03)', background: idx % 2 === 1 ? 'rgba(255,255,255,0.01)' : undefined }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.03)')}
                        onMouseLeave={e => (e.currentTarget.style.background = idx % 2 === 1 ? 'rgba(255,255,255,0.01)' : 'transparent')}
                      >
                        <td style={{ padding: '9px 20px', fontSize: 12, fontWeight: 600, color: C.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{agent}</td>
                        {QUAL_COLS.map(q => {
                          const v = qmap.get(q) ?? 0
                          return <td key={q} style={{ padding: '9px 20px', textAlign: 'right', fontSize: 13, fontWeight: v > 0 ? 700 : 400, color: v > 0 ? QUAL_COLORS[q] : C.dimText, fontVariantNumeric: 'tabular-nums' }}>{v}</td>
                        })}
                        <td style={{ padding: '9px 20px', textAlign: 'right', fontSize: 13, fontWeight: 700, color: C.text, fontVariantNumeric: 'tabular-nums' }}>{total}</td>
                        <td style={{ padding: '9px 20px' }}>
                          {total > 0 && (
                            <div style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', minWidth: 100 }}>
                              {QUAL_COLS.map(qk => { const p = ((qmap.get(qk) ?? 0) / total) * 100; return p > 0 ? <div key={qk} style={{ width: `${p}%`, background: QUAL_COLORS[qk] }} /> : null })}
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
