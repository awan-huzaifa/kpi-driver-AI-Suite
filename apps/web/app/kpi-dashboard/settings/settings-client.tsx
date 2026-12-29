'use client'

import { useState, useTransition, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { Trash2, Plus, SlidersHorizontal, Tag, AlertCircle, Clock, ChevronDown } from 'lucide-react'
import { C } from '@/components/platform/brand'
import { saveMapping, deleteMapping } from '@/app/actions/kpi/lead-source-categories'
import { saveSpeedGoals, type SpeedGoals } from '@/app/actions/kpi/speed-goals'
import { saveRepTarget, type RepTargets } from '@/app/actions/kpi/rep-targets'
import { savePinnedMetrics } from '@/app/actions/kpi/pinned-metrics'
import { DEFAULT_SPEED_KEYS } from '@/lib/kpi/pinned-metrics-config'

const LEAD_SOURCE_CATEGORIES = ['PPC', 'SEO', 'PPL', 'CC', 'SMS', 'DM', 'FB', 'IG', 'CE'] as const

interface Mapping { id: string; category_name: string; lead_source: string }
interface Company  { id: string; name: string }

interface Props {
  companyId:    string | null
  isSuperAdmin: boolean
  companies:    Company[]
  mappings:     Mapping[]
  unmapped:     string[]
  speedGoals:   SpeedGoals
  repTargets:    RepTargets
  pinnedMetrics: string[]
}

const MAX_PINNED = 5

const ALL_METRICS = [
  { key: 'lead',                        label: 'Total Leads'          },
  { key: 'lead_assigned',               label: 'Lead Assigned'        },
  { key: 'live_transfer_successful',    label: 'Live Transfer ✓'      },
  { key: 'live_transfer_unsuccessful',  label: 'Live Transfer ✗'      },
  { key: 'appointment_set',             label: 'Appt Set'             },
  { key: 'appointment_held',            label: 'Appt Held'            },
  { key: 'no_show',                     label: 'No Show'              },
  { key: 'appointment_cancelled',       label: 'Appt Cancelled'       },
  { key: 'offer_made',                  label: 'Offer Made'           },
  { key: 'rejected_offer',              label: 'Offer Rejected'       },
  { key: 'contract_sent',               label: 'Contract Sent'        },
  { key: 'contract_rejected',           label: 'Contract Rejected'    },
  { key: 'contract_signed',             label: 'Contract Signed'      },
  { key: 'closed_deal',                 label: 'Closed Deal'          },
  { key: 'cancelled_deal',              label: 'Cancelled Deal'       },
  { key: 'contact_rate',                label: 'Contact Rate'         },
  { key: 'speed_to_first_contact',      label: 'Speed to Lead'        },
]

const ALL_KPI_STAGES = [
  { key: 'lead',                        label: 'Lead'                   },
  { key: 'lead_assigned',               label: 'Lead Assigned'          },
  { key: 'appointment_set',             label: 'Appointment Set'        },
  { key: 'appointment_held',            label: 'Appointment Held'       },
  { key: 'appointment_cancelled',       label: 'Appointment Canceled'   },
  { key: 'no_show',                     label: 'No Show'                },
  { key: 'live_transfer_successful',    label: 'Live Transfer Successful'},
  { key: 'live_transfer_unsuccessful',  label: 'Live Transfer Unsuccessful'},
  { key: 'offer_made',                  label: 'Offer Made'             },
  { key: 'rejected_offer',              label: 'Offer Rejected'         },
  { key: 'contract_sent',               label: 'Contract Sent'          },
  { key: 'contract_rejected',           label: 'Contract Rejected'      },
  { key: 'contract_signed',             label: 'Contract Signed'        },
  { key: 'closed_deal',                 label: 'Closed'                 },
  { key: 'cancelled_deal',              label: 'Canceled'               },
]

const FUS_STAGES = ALL_KPI_STAGES
const ACQ_STAGES = ALL_KPI_STAGES

const DISPO_STAGES = [
  { key: 'lead',                         label: 'Lead'                  },
  { key: 'lead_assigned',                label: 'Lead Assigned'         },
  { key: 'interested',                   label: 'Interested'            },
  { key: 'showing_requested',            label: 'Showing Requested'     },
  { key: 'showing_set',                  label: 'Showing Set'           },
  { key: 'showing_held',                 label: 'Showing Held'          },
  { key: 'no_show',                      label: 'No Show'               },
  { key: 'showing_cancelled',            label: 'Showing Cancelled'     },
  { key: 'offer_received',               label: 'Offer Received'        },
  { key: 'offer_rejected',               label: 'Offer Rejected'        },
  { key: 'contract_sent_received',       label: 'Contract Sent/Recv.'   },
  { key: 'contract_rejected',            label: 'Contract Rejected'     },
  { key: 'contract_signed',              label: 'Contract Signed'       },
  { key: 'cancelled_deal',               label: 'Cancelled Deal'        },
  { key: 'closed_deal',                  label: 'Closed Deal'           },
]

const FUNNEL_STAGES = [
  { key: 'lead',                     label: 'Lead'            },
  { key: 'lead_assigned',            label: 'Lead Assigned'   },
  { key: 'live_transfer_successful', label: 'Live Transfer'   },
  { key: 'appointment_set',          label: 'Appt Set'        },
  { key: 'appointment_held',         label: 'Appt Held'       },
  { key: 'offer_made',               label: 'Offer Made'      },
  { key: 'contract_sent',            label: 'Contract Sent'   },
  { key: 'contract_signed',          label: 'Contract Signed' },
  { key: 'closed_deal',              label: 'Closed Deal'     },
]

const SPEED_STEPS = FUNNEL_STAGES.flatMap((from, i) =>
  FUNNEL_STAGES.slice(i + 1).map(to => ({
    key:       `${from.key}→${to.key}`,
    fromLabel: from.label,
    toLabel:   to.label,
    label:     `${from.label} → ${to.label}`,
  }))
)

export default function SettingsClient({
  companyId: initialCompanyId,
  isSuperAdmin,
  companies,
  mappings: initialMappings,
  unmapped: initialUnmapped,
  speedGoals: initialSpeedGoals,
  repTargets: initialRepTargets,
  pinnedMetrics: initialPinnedMetrics,
}: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [activeTab, setActiveTab] = useState<'lead-sources' | 'acq-goals' | 'fus-goals' | 'dispo-goals' | 'dispo-lm-goals' | 'speed-goals'>('lead-sources')
  const [mappings, setMappings] = useState<Mapping[]>(initialMappings)
  const [unmapped, setUnmapped] = useState<string[]>(initialUnmapped)
  const [drafts,      setDrafts]      = useState<Record<string, string>>({})
  const [error,       setError]       = useState<string | null>(null)
  const [saved,       setSaved]       = useState<string | null>(null)

  // Unit helpers — shared by speed KPI goals and activity goals
  function detectUnit(hours: number | undefined): 'min' | 'hr' | 'day' {
    if (!hours) return 'hr'
    if (hours < 1)  return 'min'
    if (hours < 24) return 'hr'
    return 'day'
  }
  function toDisplayValue(hours: number | undefined, unit: 'min' | 'hr' | 'day'): string {
    if (!hours) return ''
    if (unit === 'min') return String(Math.round(hours * 60))
    if (unit === 'day') return String(parseFloat((hours / 24).toFixed(2)))
    return String(parseFloat(hours.toFixed(2)))
  }
  function displayToHours(val: string, unit: 'min' | 'hr' | 'day'): number {
    const n = Number(val)
    if (unit === 'min') return n / 60
    if (unit === 'day') return n * 24
    return n
  }

  // Speed KPI Goals — drafts stored in display unit, units tracked per step
  const [goalUnits, setGoalUnits] = useState<Record<string, 'min' | 'hr' | 'day'>>(() =>
    Object.fromEntries(SPEED_STEPS.map(s => [s.key, detectUnit(initialSpeedGoals[s.key])]))
  )
  const [goalDrafts, setGoalDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(SPEED_STEPS.map(s => {
      const unit = detectUnit(initialSpeedGoals[s.key])
      return [s.key, toDisplayValue(initialSpeedGoals[s.key], unit)]
    }))
  )
  const [goalError,   setGoalError]   = useState<string | null>(null)
  const [savedKeys,   setSavedKeys]   = useState<Set<string>>(new Set())
  const [savingKeys,  setSavingKeys]  = useState<Set<string>>(new Set())

  // Activity Goals (contact rate + speed to first contact)
  const [actSavedKeys,  setActSavedKeys]  = useState<Set<string>>(new Set())
  const [actSavingKeys, setActSavingKeys] = useState<Set<string>>(new Set())
  const [actError,      setActError]      = useState<string | null>(null)

  // Contact rate goal — stored as a percentage (0-100)
  const [crDraft, setCrDraft] = useState<string>(
    initialSpeedGoals['contact_rate'] != null ? String(initialSpeedGoals['contact_rate']) : ''
  )

  // Outbound calls / SMS daily targets — stored as raw count in goal_hours column
  const [callsDraft, setCallsDraft] = useState<string>(
    initialSpeedGoals['outbound_calls_daily'] != null ? String(initialSpeedGoals['outbound_calls_daily']) : ''
  )
  const [smsDraft, setSmsDraft] = useState<string>(
    initialSpeedGoals['outbound_sms_daily'] != null ? String(initialSpeedGoals['outbound_sms_daily']) : ''
  )

  // Speed to first contact — stored in hours; display in selected unit
  const initSfcHours = initialSpeedGoals['speed_to_first_contact']
  const initSfcUnit  = detectUnit(initSfcHours)
  const [sfcUnit,  setSfcUnit]  = useState<'min' | 'hr' | 'day'>(initSfcUnit)
  const [sfcDraft, setSfcDraft] = useState<string>(toDisplayValue(initSfcHours, initSfcUnit))

  // Rep KPI Targets
  const [repDrafts,     setRepDrafts]     = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(initialRepTargets).map(([k, v]) => [k, String(v)]))
  )
  const [repSavedKeys,  setRepSavedKeys]  = useState<Set<string>>(new Set())
  const [repSavingKeys, setRepSavingKeys] = useState<Set<string>>(new Set())
  const [repError,      setRepError]      = useState<string | null>(null)

  // Pinned speed keys
  const [pinnedKeys,    setPinnedKeys]    = useState<string[]>(initialPinnedMetrics.length > 0 ? initialPinnedMetrics : DEFAULT_SPEED_KEYS)
  const [pinnedSaving,  setPinnedSaving]  = useState(false)
  const [pinnedSaved,   setPinnedSaved]   = useState(false)
  const [pinnedError,   setPinnedError]   = useState<string | null>(null)

  function togglePin(key: string) {
    setPinnedKeys(prev => {
      if (prev.includes(key)) return prev.filter(k => k !== key)
      if (prev.length >= MAX_PINNED) return prev
      return [...prev, key]
    })
  }

  async function handleSavePinned() {
    if (!companyId) return
    setPinnedSaving(true)
    setPinnedError(null)
    try {
      const res = await savePinnedMetrics(companyId, pinnedKeys)
      if (res.error) { setPinnedError(res.error); return }
      setPinnedSaved(true)
      setTimeout(() => setPinnedSaved(false), 2000)
      router.refresh()
    } catch (e: any) { setPinnedError(e.message) }
    finally { setPinnedSaving(false) }
  }

  async function handleSaveRepTarget(repType: 'fus' | 'acq' | 'dispo' | 'dispo_lm', stageKey: string, rawValue: string) {
    if (!companyId) return
    const key = `${repType}:${stageKey}`
    const val = rawValue !== '' && Number(rawValue) > 0 ? Math.round(Number(rawValue)) : null
    const prev = initialRepTargets[key] ?? null
    if (val === prev) return
    if (val === null && prev === null) return
    setRepSavingKeys(k => new Set(k).add(key))
    setRepError(null)
    try {
      const res = await saveRepTarget(companyId, repType, stageKey, val)
      if (res.error) { setRepError(res.error); return }
      setRepSavedKeys(k => new Set(k).add(key))
      setTimeout(() => setRepSavedKeys(k => { const n = new Set(k); n.delete(key); return n }), 2000)
      router.refresh()
    } catch (e: any) { setRepError(e.message) }
    finally { setRepSavingKeys(k => { const n = new Set(k); n.delete(key); return n }) }
  }

  async function handleSaveActivity(key: string, rawValue: string, unit?: 'min' | 'hr' | 'day') {
    if (!companyId) return
    // compute stored value (hours for speed, raw % for contact_rate)
    let storedVal: number | null = null
    if (rawValue !== '' && Number(rawValue) > 0) {
      if (key === 'contact_rate' || key === 'outbound_calls_daily' || key === 'outbound_sms_daily') {
        storedVal = Math.max(0, Number(rawValue))
      } else {
        const n = Number(rawValue)
        if (unit === 'min')      storedVal = n / 60
        else if (unit === 'day') storedVal = n * 24
        else                     storedVal = n
      }
    }
    // Check if unchanged
    const prev = initialSpeedGoals[key]
    if (storedVal === null && (prev == null || prev === 0)) return
    if (storedVal != null && prev != null && Math.abs(storedVal - prev) < 0.0001) return

    setActSavingKeys(k => new Set(k).add(key))
    setActError(null)
    try {
      const goals: SpeedGoals = storedVal != null ? { [key]: storedVal } : {}
      const res = await saveSpeedGoals(companyId, goals)
      if (res.error) { setActError(res.error); return }
      setActSavedKeys(k => new Set(k).add(key))
      setTimeout(() => setActSavedKeys(k => { const n = new Set(k); n.delete(key); return n }), 2000)
      router.refresh()
    } catch (e: any) { setActError(e.message) }
    finally { setActSavingKeys(k => { const n = new Set(k); n.delete(key); return n }) }
  }

  const companyId = initialCompanyId

  async function handleSaveOne(stepKey: string, rawValue: string) {
    if (!companyId) return
    const unit = goalUnits[stepKey] ?? 'hr'
    const storedHours = rawValue !== '' && Number(rawValue) > 0 ? displayToHours(rawValue, unit) : 0
    const prev = initialSpeedGoals[stepKey] ?? 0
    if (Math.abs(storedHours - prev) < 0.0001) return // unchanged — skip
    setSavingKeys(k => new Set(k).add(stepKey))
    try {
      const goals: SpeedGoals = storedHours > 0 ? { [stepKey]: storedHours } : {}
      const res = await saveSpeedGoals(companyId, goals)
      if (res.error) { setGoalError(res.error); return }
      setSavedKeys(k => new Set(k).add(stepKey))
      setTimeout(() => setSavedKeys(k => { const n = new Set(k); n.delete(stepKey); return n }), 2000)
      router.refresh()
    } catch (e: any) { setGoalError(e.message) }
    finally { setSavingKeys(k => { const n = new Set(k); n.delete(stepKey); return n }) }
  }

const existingCategories = useMemo(() =>
    [...new Set(mappings.map(m => m.category_name))].sort()
  , [mappings])

  const grouped = useMemo(() => {
    const map = new Map<string, Mapping[]>()
    for (const m of mappings) {
      if (!map.has(m.category_name)) map.set(m.category_name, [])
      map.get(m.category_name)!.push(m)
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [mappings])

  async function handleSave(leadSource: string) {
    const cat = (drafts[leadSource] ?? '').trim()
    if (!cat || !companyId) return
    setError(null)
    startTransition(async () => {
      try {
        await saveMapping(companyId, leadSource, cat)
        setMappings(prev => [...prev, { id: crypto.randomUUID(), category_name: cat, lead_source: leadSource }])
        setUnmapped(prev => prev.filter(s => s !== leadSource))
        setDrafts(prev => { const n = { ...prev }; delete n[leadSource]; return n })
        setSaved(leadSource)
        setTimeout(() => setSaved(null), 2000)
        router.refresh()
      } catch (e: any) { setError(e.message) }
    })
  }

  async function handleDelete(mapping: Mapping) {
    setError(null)
    startTransition(async () => {
      try {
        await deleteMapping(mapping.id)
        setMappings(prev => prev.filter(m => m.id !== mapping.id))
        setUnmapped(prev => [...prev, mapping.lead_source].sort())
        router.refresh()
      } catch (e: any) { setError(e.message) }
    })
  }

  const bd = C.border

  return (
    <div style={{ padding: '32px 40px', minHeight: '100vh' }}>
      {/* Remove browser number-input spinners globally for this page */}
      <style>{`
        input[type=number]::-webkit-inner-spin-button,
        input[type=number]::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
        input[type=number] { -moz-appearance: textfield; }
      `}</style>
      <div style={{ maxWidth: 860, margin: '0 auto' }}>

      {/* ── Page header ── */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        marginBottom: 28, flexWrap: 'wrap', gap: 16,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{
            width: 44, height: 44, borderRadius: 12,
            background: 'linear-gradient(135deg, rgba(48,125,192,0.25), rgba(48,125,192,0.08))',
            border: `1px solid rgba(48,125,192,0.3)`,
            display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
          }}>
            <SlidersHorizontal size={20} style={{ color: C.blue }} />
          </div>
          <div>
            <h1 style={{ fontSize: 22, fontWeight: 700, color: C.white, margin: 0 }}>
              Lead Source Categories
            </h1>
          </div>
        </div>

        {/* Stats strip */}
        {companyId && (
          <div style={{ display: 'flex', gap: 12 }}>
            {[
              { label: 'Categories', value: existingCategories.length, color: C.blue },
              { label: 'Mapped',     value: mappings.length,            color: C.green },
              { label: 'Unmapped',   value: unmapped.length,            color: unmapped.length > 0 ? C.yellow : C.dimText },
            ].map(s => (
              <div key={s.label} style={{
                background: C.card, border: `1px solid ${bd}`, borderRadius: 10,
                padding: '8px 16px', textAlign: 'center', minWidth: 72,
              }}>
                <div style={{ fontSize: 20, fontWeight: 700, color: s.color, lineHeight: 1 }}>{s.value}</div>
                <div style={{ fontSize: 10, color: C.dimText, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', marginTop: 3 }}>{s.label}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Tab toggle ── */}
      {(() => {
        const tabs: { key: typeof activeTab; label: string }[] = [
          { key: 'lead-sources',  label: 'Lead Sources'  },
          { key: 'acq-goals',     label: 'ACQ Goals'     },
          { key: 'fus-goals',     label: 'FUS Goals'     },
          { key: 'dispo-goals',   label: 'Dispo Goals'   },
          { key: 'dispo-lm-goals',label: 'Dispo LM Goals'},
          { key: 'speed-goals',   label: 'Speed Goals'   },
        ]
        return (
          <div style={{
            display: 'flex', gap: 4, marginBottom: 24,
            background: 'rgba(255,255,255,0.04)', border: `1px solid ${C.border}`,
            borderRadius: 10, padding: 4,
          }}>
            {tabs.map(tab => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                style={{
                  flex: 1, padding: '8px 12px', border: 'none', borderRadius: 7,
                  fontSize: 13, fontWeight: 700, cursor: 'pointer', transition: 'all 0.15s',
                  background: activeTab === tab.key
                    ? 'linear-gradient(135deg, rgba(48,125,192,0.3), rgba(48,125,192,0.15))'
                    : 'transparent',
                  color: activeTab === tab.key ? C.white : C.dimText,
                  boxShadow: activeTab === tab.key ? `0 0 0 1px rgba(48,125,192,0.4)` : 'none',
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )
      })()}

      {/* Super admin company picker */}
      {isSuperAdmin && (
        <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 12, padding: '16px 20px', marginBottom: 24 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: C.dimText, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8 }}>Company</div>
          <select
            value={companyId ?? ''}
            onChange={e => router.push(`/kpi-dashboard/settings?company=${e.target.value}`)}
            style={{
              background: '#0D1C2A', border: `1px solid ${bd}`, borderRadius: 8,
              color: C.text, fontSize: 13, padding: '8px 12px', width: '100%', cursor: 'pointer',
            }}
          >
            <option value="">Select a company...</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      )}

      {!companyId && (
        <div style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          padding: '80px 0', gap: 12,
        }}>
          <SlidersHorizontal size={40} style={{ color: C.dimText, opacity: 0.4 }} />
          <div style={{ color: C.dimText, fontSize: 14 }}>
            {isSuperAdmin ? 'Select a company above to manage its lead source categories.' : 'No company assigned.'}
          </div>
        </div>
      )}

      {error && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8,
          background: 'rgba(237,31,36,0.1)', border: `1px solid ${C.red}`,
          borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: C.red,
        }}>
          <AlertCircle size={14} /> {error}
        </div>
      )}

      {/* ── Two-column layout ── */}
      {companyId && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>

          {/* ── Lead Sources tab ── */}
          {activeTab === 'lead-sources' && <>

          {/* Left — Unmapped lead sources */}
          <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden' }}>
            <div style={{
              padding: '14px 20px', borderBottom: `1px solid ${bd}`,
              display: 'flex', alignItems: 'center', gap: 8,
            }}>
              <AlertCircle size={14} style={{ color: C.yellow }} />
              <span style={{ fontSize: 14, fontWeight: 700, color: C.white }}>Unmapped Lead Sources</span>
              {unmapped.length > 0 && (
                <span style={{
                  fontSize: 11, background: 'rgba(252,175,23,0.15)', color: C.yellow,
                  borderRadius: 20, padding: '2px 8px', fontWeight: 700, marginLeft: 'auto',
                }}>
                  {unmapped.length} pending
                </span>
              )}
            </div>

            {unmapped.length === 0 ? (
              <div style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center',
                padding: '40px 20px', gap: 8,
              }}>
                <Tag size={28} style={{ color: C.dimText, opacity: 0.35 }} />
                <div style={{ fontSize: 13, color: C.dimText, textAlign: 'center' }}>
                  All Lead Sources Are Mapped.
                </div>
              </div>
            ) : (
              <div>
                {unmapped.map((ls, i) => (
                  <div
                    key={ls}
                    style={{
                      display: 'grid', gridTemplateColumns: '1fr auto',
                      alignItems: 'center', gap: 12,
                      padding: '12px 20px',
                      borderBottom: i < unmapped.length - 1 ? `1px solid ${bd}` : undefined,
                    }}
                  >
                    {/* Lead source tag */}
                    <div>
                      <div style={{
                        fontSize: 12, fontFamily: 'monospace',
                        color: C.text, fontWeight: 600,
                        background: 'rgba(255,255,255,0.05)', borderRadius: 6,
                        padding: '4px 8px', display: 'inline-block', marginBottom: 8,
                        border: `1px solid ${bd}`,
                      }}>
                        {ls}
                      </div>
                      <div style={{ position: 'relative', flex: 1 }}>
                        <select
                          value={drafts[ls] ?? ''}
                          onChange={e => setDrafts(prev => ({ ...prev, [ls]: e.target.value }))}
                          style={{
                            appearance: 'none', WebkitAppearance: 'none',
                            background: drafts[ls] ? 'rgba(48,125,192,0.08)' : '#0D1C2A',
                            border: `1px solid ${drafts[ls] ? 'rgba(48,125,192,0.4)' : bd}`,
                            borderRadius: 8, color: drafts[ls] ? C.text : C.dimText,
                            fontSize: 13, fontWeight: drafts[ls] ? 600 : 400,
                            padding: '8px 36px 8px 12px',
                            width: '100%', outline: 'none', cursor: 'pointer',
                            transition: 'border-color 0.15s, background 0.15s',
                          }}
                        >
                          <option value="" style={{ background: '#0D1C2A', color: '#6b7a8d' }}>Select category...</option>
                          {LEAD_SOURCE_CATEGORIES.map(cat => (
                            <option key={cat} value={cat} style={{ background: '#0D1C2A', color: '#e2e8f0' }}>{cat}</option>
                          ))}
                        </select>
                        <ChevronDown
                          size={14}
                          style={{
                            position: 'absolute', right: 10, top: '50%',
                            transform: 'translateY(-50%)',
                            color: drafts[ls] ? C.blue : C.dimText,
                            pointerEvents: 'none', transition: 'color 0.15s',
                          }}
                        />
                      </div>
                    </div>

                    {/* Assign button */}
                    <button
                      onClick={() => handleSave(ls)}
                      disabled={!drafts[ls]?.trim() || isPending}
                      style={{
                        background: saved === ls ? C.green : C.blue,
                        color: C.white, border: 'none', borderRadius: 8,
                        fontSize: 12, fontWeight: 700, padding: '8px 16px',
                        cursor: drafts[ls]?.trim() ? 'pointer' : 'not-allowed',
                        opacity: drafts[ls]?.trim() ? 1 : 0.35,
                        display: 'flex', alignItems: 'center', gap: 5,
                        whiteSpace: 'nowrap', transition: 'all 0.15s',
                        alignSelf: 'flex-end',
                      }}
                    >
                      <Plus size={12} />
                      {saved === ls ? 'Saved!' : 'Assign'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right — Existing categories */}
          <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden' }}>
            <div style={{ padding: '14px 20px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Tag size={14} style={{ color: C.green }} />
              <span style={{ fontSize: 14, fontWeight: 700, color: C.white }}>Active Categories</span>
              <span style={{ fontSize: 12, color: C.dimText, marginLeft: 'auto' }}>
                Each Creates A Sidebar Page
              </span>
            </div>

            {grouped.length === 0 ? (
              <div style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center',
                padding: '40px 20px', gap: 8,
              }}>
                <Tag size={28} style={{ color: C.dimText, opacity: 0.35 }} />
                <div style={{ fontSize: 13, color: C.dimText, textAlign: 'center' }}>
                  No categories yet.<br />Assign lead sources on the left to create them.
                </div>
              </div>
            ) : (
              <div>
                {grouped.map(([cat, items], i) => (
                  <div
                    key={cat}
                    style={{
                      padding: '14px 20px',
                      borderBottom: i < grouped.length - 1 ? `1px solid ${bd}` : undefined,
                    }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.025)')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    {/* Category label */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                      <span style={{
                        fontSize: 13, fontWeight: 700, color: C.blue,
                        background: 'rgba(48,125,192,0.12)', borderRadius: 7,
                        padding: '3px 10px', border: `1px solid rgba(48,125,192,0.25)`,
                      }}>
                        {cat}
                      </span>
                      <span style={{ fontSize: 11, color: C.dimText }}>
                        {items.length} source{items.length !== 1 ? 's' : ''}
                      </span>
                    </div>

                    {/* Lead source badges */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {items.map(m => (
                        <span key={m.id} style={{
                          display: 'inline-flex', alignItems: 'center', gap: 5,
                          fontSize: 11, background: 'rgba(255,255,255,0.05)',
                          color: C.mutedText, borderRadius: 20,
                          padding: '4px 10px 4px 12px',
                          border: `1px solid ${bd}`, fontFamily: 'monospace',
                        }}>
                          {m.lead_source}
                          <button
                            onClick={() => handleDelete(m)}
                            disabled={isPending}
                            title="Remove mapping"
                            style={{
                              background: 'none', border: 'none', cursor: 'pointer',
                              color: C.dimText, padding: '1px', display: 'flex',
                              alignItems: 'center', borderRadius: 4,
                              transition: 'color 0.15s',
                            }}
                            onMouseEnter={e => ((e.currentTarget as HTMLElement).style.color = C.red)}
                            onMouseLeave={e => ((e.currentTarget as HTMLElement).style.color = C.dimText)}
                          >
                            <Trash2 size={10} />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          </>}

          {/* ── Speed Goals tab ── */}
          {activeTab === 'speed-goals' && <>

          {/* ── Activity Goals ── */}
          <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden' }}>
            <div style={{ padding: '16px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 30, height: 30, borderRadius: 8, background: 'rgba(67,183,73,0.12)', border: '1px solid rgba(67,183,73,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Clock size={14} style={{ color: C.green }} />
              </div>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: C.white }}>Activity Goals</div>
                <div style={{ fontSize: 11, color: C.dimText, marginTop: 1 }}>Contact rate target and speed to first contact goal</div>
              </div>
            </div>

            <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: 16 }}>

              {/* Contact Rate goal */}
              {(() => {
                const key = 'contact_rate'
                const isSaved  = actSavedKeys.has(key)
                const isSaving = actSavingKeys.has(key)
                const hasVal   = crDraft !== '' && Number(crDraft) > 0
                return (
                  <div style={{
                    background: isSaved ? 'rgba(67,183,73,0.06)' : hasVal ? 'rgba(67,183,73,0.03)' : 'rgba(255,255,255,0.025)',
                    border: `1px solid ${isSaved ? C.green : hasVal ? 'rgba(67,183,73,0.3)' : bd}`,
                    borderRadius: 12, padding: '16px 18px', transition: 'all 0.2s',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: C.white }}>Contact Rate Goal</div>
                        <div style={{ fontSize: 11, color: C.dimText, marginTop: 2 }}>Minimum % of leads that should be contacted</div>
                      </div>
                      {isSaved  && <span style={{ fontSize: 11, fontWeight: 700, color: C.green }}>✓ Saved</span>}
                      {isSaving && <span style={{ fontSize: 11, color: C.dimText }}>Saving…</span>}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <input
                        type="number" min="0" max="100" step="1"
                        value={crDraft}
                        onChange={e => setCrDraft(e.target.value)}
                        onBlur={e => handleSaveActivity(key, e.target.value)}
                        placeholder="e.g. 70"
                        style={{
                          background: 'rgba(13,28,42,0.8)', border: `1px solid ${isSaved ? C.green : hasVal ? 'rgba(67,183,73,0.4)' : bd}`,
                          borderRadius: 7, color: C.text, fontSize: 14, padding: '8px 12px', width: 90, outline: 'none',
                        }}
                      />
                      <span style={{ fontSize: 14, fontWeight: 700, color: C.dimText }}>%</span>
                      {hasVal && <span style={{ fontSize: 12, color: C.green, fontWeight: 600, marginLeft: 4 }}>goal: {crDraft}%</span>}
                    </div>
                  </div>
                )
              })()}

              {/* Speed to First Contact goal */}
              {(() => {
                const key = 'speed_to_first_contact'
                const isSaved  = actSavedKeys.has(key)
                const isSaving = actSavingKeys.has(key)
                const hasVal   = sfcDraft !== '' && Number(sfcDraft) > 0
                const unitOptions: { value: 'min' | 'hr' | 'day'; label: string }[] = [
                  { value: 'min', label: 'Mins' },
                  { value: 'hr',  label: 'Hrs'  },
                  { value: 'day', label: 'Days' },
                ]
                const previewLabel = hasVal
                  ? sfcUnit === 'min' ? `${sfcDraft} min`
                  : sfcUnit === 'day' ? `${sfcDraft} day${Number(sfcDraft) !== 1 ? 's' : ''}`
                  : `${sfcDraft} hr${Number(sfcDraft) !== 1 ? 's' : ''}`
                  : null
                return (
                  <div style={{
                    background: isSaved ? 'rgba(48,125,192,0.06)' : hasVal ? 'rgba(48,125,192,0.03)' : 'rgba(255,255,255,0.025)',
                    border: `1px solid ${isSaved ? C.blue : hasVal ? 'rgba(48,125,192,0.3)' : bd}`,
                    borderRadius: 12, padding: '16px 18px', transition: 'all 0.2s',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: C.white }}>Speed to First Contact Goal</div>
                        <div style={{ fontSize: 11, color: C.dimText, marginTop: 2 }}>Max time allowed before first outbound touch on a new lead</div>
                      </div>
                      {isSaved  && <span style={{ fontSize: 11, fontWeight: 700, color: C.green }}>✓ Saved</span>}
                      {isSaving && <span style={{ fontSize: 11, color: C.dimText }}>Saving…</span>}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <input
                        type="number" min="0" step="1"
                        value={sfcDraft}
                        onChange={e => setSfcDraft(e.target.value)}
                        onBlur={e => handleSaveActivity(key, e.target.value, sfcUnit)}
                        placeholder="e.g. 5"
                        style={{
                          background: 'rgba(13,28,42,0.8)', border: `1px solid ${isSaved ? C.green : hasVal ? 'rgba(48,125,192,0.4)' : bd}`,
                          borderRadius: 7, color: C.text, fontSize: 14, padding: '8px 12px', width: 90, outline: 'none',
                        }}
                      />
                      <div style={{ display: 'flex', borderRadius: 8, border: `1px solid ${bd}`, overflow: 'hidden' }}>
                        {unitOptions.map(opt => (
                          <button
                            key={opt.value}
                            onClick={() => {
                              if (sfcDraft !== '' && Number(sfcDraft) > 0) {
                                const hours = displayToHours(sfcDraft, sfcUnit)
                                setSfcDraft(toDisplayValue(hours, opt.value))
                              }
                              setSfcUnit(opt.value)
                              if (sfcDraft !== '' && Number(sfcDraft) > 0) {
                                const hours = displayToHours(sfcDraft, sfcUnit)
                                const newDisplay = toDisplayValue(hours, opt.value)
                                handleSaveActivity(key, newDisplay, opt.value)
                              }
                            }}
                            style={{
                              padding: '5px 10px', border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700,
                              background: sfcUnit === opt.value ? C.blue : 'rgba(255,255,255,0.03)',
                              color: sfcUnit === opt.value ? '#fff' : C.dimText,
                              borderRight: opt.value !== 'day' ? `1px solid ${bd}` : 'none',
                              transition: 'all 0.15s',
                            }}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      {previewLabel && <span style={{ fontSize: 12, color: C.blue, fontWeight: 600, marginLeft: 4 }}>goal: {previewLabel}</span>}
                    </div>
                  </div>
                )
              })()}

              {/* Outbound Calls daily goal */}
              {(() => {
                const key = 'outbound_calls_daily'
                const isSaved  = actSavedKeys.has(key)
                const isSaving = actSavingKeys.has(key)
                const hasVal   = callsDraft !== '' && Number(callsDraft) > 0
                return (
                  <div style={{
                    background: isSaved ? 'rgba(67,183,73,0.06)' : hasVal ? 'rgba(252,175,23,0.03)' : 'rgba(255,255,255,0.025)',
                    border: `1px solid ${isSaved ? C.green : hasVal ? 'rgba(252,175,23,0.3)' : bd}`,
                    borderRadius: 12, padding: '16px 18px', transition: 'all 0.2s',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: C.white }}>Outbound Calls Daily Goal</div>
                        <div style={{ fontSize: 11, color: C.dimText, marginTop: 2 }}>Target number of outbound calls per rep per day</div>
                      </div>
                      {isSaved  && <span style={{ fontSize: 11, fontWeight: 700, color: C.green }}>✓ Saved</span>}
                      {isSaving && <span style={{ fontSize: 11, color: C.dimText }}>Saving…</span>}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <input
                        type="number" min="0" step="1"
                        value={callsDraft}
                        onChange={e => setCallsDraft(e.target.value)}
                        onBlur={e => handleSaveActivity(key, e.target.value)}
                        placeholder="e.g. 20"
                        style={{
                          background: 'rgba(13,28,42,0.8)', border: `1px solid ${isSaved ? C.green : hasVal ? 'rgba(252,175,23,0.4)' : bd}`,
                          borderRadius: 7, color: C.text, fontSize: 14, padding: '8px 12px', width: 90, outline: 'none',
                        }}
                      />
                      <span style={{ fontSize: 14, fontWeight: 700, color: C.dimText }}>/day</span>
                      {hasVal && <span style={{ fontSize: 12, color: C.yellow, fontWeight: 600, marginLeft: 4 }}>goal: {callsDraft} calls</span>}
                    </div>
                  </div>
                )
              })()}

              {/* Outbound SMS daily goal */}
              {(() => {
                const key = 'outbound_sms_daily'
                const isSaved  = actSavedKeys.has(key)
                const isSaving = actSavingKeys.has(key)
                const hasVal   = smsDraft !== '' && Number(smsDraft) > 0
                return (
                  <div style={{
                    background: isSaved ? 'rgba(67,183,73,0.06)' : hasVal ? 'rgba(67,183,73,0.03)' : 'rgba(255,255,255,0.025)',
                    border: `1px solid ${isSaved ? C.green : hasVal ? 'rgba(67,183,73,0.3)' : bd}`,
                    borderRadius: 12, padding: '16px 18px', transition: 'all 0.2s',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: C.white }}>Outbound SMS Daily Goal</div>
                        <div style={{ fontSize: 11, color: C.dimText, marginTop: 2 }}>Target number of outbound SMS per rep per day</div>
                      </div>
                      {isSaved  && <span style={{ fontSize: 11, fontWeight: 700, color: C.green }}>✓ Saved</span>}
                      {isSaving && <span style={{ fontSize: 11, color: C.dimText }}>Saving…</span>}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <input
                        type="number" min="0" step="1"
                        value={smsDraft}
                        onChange={e => setSmsDraft(e.target.value)}
                        onBlur={e => handleSaveActivity(key, e.target.value)}
                        placeholder="e.g. 30"
                        style={{
                          background: 'rgba(13,28,42,0.8)', border: `1px solid ${isSaved ? C.green : hasVal ? 'rgba(67,183,73,0.4)' : bd}`,
                          borderRadius: 7, color: C.text, fontSize: 14, padding: '8px 12px', width: 90, outline: 'none',
                        }}
                      />
                      <span style={{ fontSize: 14, fontWeight: 700, color: C.dimText }}>/day</span>
                      {hasVal && <span style={{ fontSize: 12, color: C.green, fontWeight: 600, marginLeft: 4 }}>goal: {smsDraft} SMS</span>}
                    </div>
                  </div>
                )
              })()}

              {actError && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(237,31,36,0.1)', border: `1px solid ${C.red}`, borderRadius: 8, padding: '8px 12px', fontSize: 12, color: C.red }}>
                  <AlertCircle size={12} /> {actError}
                </div>
              )}
            </div>
          </div>

          {/* ── Speed to KPI Goals ── */}
          <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden' }}>
            <div style={{ padding: '16px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 30, height: 30, borderRadius: 8, background: 'rgba(48,125,192,0.12)', border: '1px solid rgba(48,125,192,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Clock size={14} style={{ color: C.blue }} />
              </div>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: C.white }}>Speed to KPI Goals</div>
                <div style={{ fontSize: 11, color: C.dimText, marginTop: 1 }}>Set target hours for every forward stage pair (28 paths)</div>
              </div>
            </div>

            <div style={{ padding: '24px' }}>
              {FUNNEL_STAGES.slice(0, -1).map((fromStage, fromIdx) => {
                const groupSteps = SPEED_STEPS.filter(s => s.key.startsWith(fromStage.key + '→'))
                const groupColor = ['#7c3aed', C.blue, '#0891b2', C.yellow, '#f97316', '#10b981', C.green][fromIdx] ?? C.blue
                const filledCount = groupSteps.filter(s => goalDrafts[s.key] && Number(goalDrafts[s.key]) > 0).length
                return (
                  <div key={fromStage.key} style={{ marginBottom: 28 }}>
                    {/* group header */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, padding: '10px 14px', background: `${groupColor}0d`, border: `1px solid ${groupColor}25`, borderRadius: 10 }}>
                      <div style={{ width: 26, height: 26, borderRadius: 7, background: `${groupColor}20`, border: `1px solid ${groupColor}40`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <span style={{ fontSize: 11, fontWeight: 800, color: groupColor }}>{fromIdx + 1}</span>
                      </div>
                      <span style={{ fontSize: 13, fontWeight: 700, color: C.white }}>From: {fromStage.label}</span>
                      <span style={{ fontSize: 11, color: C.dimText }}>→ {groupSteps.length} paths</span>
                      {filledCount > 0 && (
                        <span style={{ marginLeft: 'auto', fontSize: 10, color: groupColor, background: `${groupColor}18`, borderRadius: 5, padding: '2px 8px', fontWeight: 700, border: `1px solid ${groupColor}30` }}>
                          {filledCount}/{groupSteps.length} set
                        </span>
                      )}
                    </div>

                    {/* inputs grid */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10 }}>
                      {groupSteps.map(step => {
                        const val     = goalDrafts[step.key] ?? ''
                        const hasVal  = val !== '' && Number(val) > 0
                        const isSaved = savedKeys.has(step.key)
                        const isSaving= savingKeys.has(step.key)
                        const borderColor = isSaved ? C.green : hasVal ? `${groupColor}35` : 'rgba(255,255,255,0.07)'
                        const bgColor     = isSaved ? 'rgba(67,183,73,0.06)' : hasVal ? `${groupColor}08` : 'rgba(255,255,255,0.025)'
                        return (() => {
                            const unit = goalUnits[step.key] ?? 'hr'
                            const unitLabels: { value: 'min' | 'hr' | 'day'; label: string }[] = [
                              { value: 'min', label: 'Mins' },
                              { value: 'hr',  label: 'Hrs'  },
                              { value: 'day', label: 'Days' },
                            ]
                            return (
                              <div key={step.key} style={{ background: bgColor, border: `1px solid ${borderColor}`, borderRadius: 10, padding: '12px 14px', transition: 'all 0.2s' }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                                  <div style={{ fontSize: 11, fontWeight: 600, color: isSaved ? C.green : hasVal ? groupColor : C.mutedText }}>→ {step.toLabel}</div>
                                  {isSaved  && <span style={{ fontSize: 9, fontWeight: 700, color: C.green }}>✓ Saved</span>}
                                  {isSaving && <span style={{ fontSize: 9, color: C.dimText }}>Saving…</span>}
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <input
                                    type="number" min="0" step="1"
                                    value={val}
                                    onChange={e => setGoalDrafts(prev => ({ ...prev, [step.key]: e.target.value }))}
                                    onBlur={e => handleSaveOne(step.key, e.target.value)}
                                    placeholder="—"
                                    style={{
                                      background: 'rgba(13,28,42,0.8)',
                                      border: `1px solid ${isSaved ? C.green : hasVal ? `${groupColor}40` : bd}`,
                                      borderRadius: 7, color: C.text, fontSize: 14,
                                      padding: '5px 8px', width: 60, outline: 'none',
                                      transition: 'border-color 0.2s',
                                    }}
                                  />
                                  <div style={{ display: 'flex', borderRadius: 6, border: `1px solid ${bd}`, overflow: 'hidden' }}>
                                    {unitLabels.map(opt => (
                                      <button
                                        key={opt.value}
                                        onClick={() => {
                                          const curVal = goalDrafts[step.key]
                                          const curUnit = goalUnits[step.key] ?? 'hr'
                                          // convert current display value to new unit
                                          if (curVal && Number(curVal) > 0) {
                                            const hours = displayToHours(curVal, curUnit)
                                            const newDisplay = toDisplayValue(hours, opt.value)
                                            setGoalDrafts(prev => ({ ...prev, [step.key]: newDisplay }))
                                          }
                                          setGoalUnits(prev => ({ ...prev, [step.key]: opt.value }))
                                          // re-save with new unit if there's a value
                                          if (curVal && Number(curVal) > 0) {
                                            const hours = displayToHours(curVal, curUnit)
                                            const newDisplay = toDisplayValue(hours, opt.value)
                                            handleSaveOne(step.key, newDisplay)
                                          }
                                        }}
                                        style={{
                                          padding: '4px 7px', border: 'none', cursor: 'pointer', fontSize: 11, fontWeight: 700,
                                          background: unit === opt.value ? groupColor : 'rgba(255,255,255,0.03)',
                                          color: unit === opt.value ? '#fff' : C.dimText,
                                          borderRight: opt.value !== 'day' ? `1px solid ${bd}` : 'none',
                                          transition: 'all 0.15s',
                                        }}
                                      >
                                        {opt.label}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            )
                          })()
                      })}
                    </div>
                  </div>
                )
              })}

              {goalError && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(237,31,36,0.1)', border: `1px solid ${C.red}`, borderRadius: 8, padding: '8px 12px', fontSize: 12, color: C.red }}>
                  <AlertCircle size={12} /> {goalError}
                </div>
              )}
            </div>
          </div>

          {/* ── Default speed metrics picker ── */}
          <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden' }}>
            <div style={{ padding: '16px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 30, height: 30, borderRadius: 8, background: 'rgba(48,125,192,0.12)', border: '1px solid rgba(48,125,192,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <SlidersHorizontal size={14} style={{ color: C.blue }} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: C.white }}>Default Speed Metrics</div>
                <div style={{ fontSize: 11, color: C.dimText, marginTop: 1 }}>
                  Choose up to {MAX_PINNED} speed paths shown by default on the ACQ page — others visible via "Show All"
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 11, color: pinnedKeys.length >= MAX_PINNED ? C.yellow : C.dimText, fontWeight: 700 }}>
                  {pinnedKeys.length}/{MAX_PINNED} selected
                </span>
                <button
                  onClick={handleSavePinned}
                  disabled={pinnedSaving}
                  style={{
                    background: pinnedSaved ? C.green : C.blue, color: C.white,
                    border: 'none', borderRadius: 8, fontSize: 12, fontWeight: 700,
                    padding: '7px 16px', cursor: 'pointer', opacity: pinnedSaving ? 0.6 : 1,
                    transition: 'all 0.15s',
                  }}
                >
                  {pinnedSaved ? '✓ Saved' : pinnedSaving ? 'Saving…' : 'Save'}
                </button>
              </div>
            </div>

            <div style={{ padding: '20px 24px', display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {SPEED_STEPS.map(step => {
                const isSelected = pinnedKeys.includes(step.key)
                const isDisabled = !isSelected && pinnedKeys.length >= MAX_PINNED
                return (
                  <button
                    key={step.key}
                    onClick={() => togglePin(step.key)}
                    disabled={isDisabled}
                    style={{
                      padding: '6px 12px', borderRadius: 20, fontSize: 11, fontWeight: 600,
                      cursor: isDisabled ? 'not-allowed' : 'pointer',
                      border: `1px solid ${isSelected ? 'rgba(48,125,192,0.5)' : bd}`,
                      background: isSelected
                        ? 'linear-gradient(135deg, rgba(48,125,192,0.25), rgba(48,125,192,0.1))'
                        : 'rgba(255,255,255,0.03)',
                      color: isSelected ? C.white : isDisabled ? C.dimText : C.mutedText,
                      opacity: isDisabled ? 0.4 : 1,
                      transition: 'all 0.15s',
                      boxShadow: isSelected ? `0 0 0 1px rgba(48,125,192,0.3)` : 'none',
                    }}
                  >
                    {isSelected && <span style={{ marginRight: 4, color: C.blue }}>✓</span>}
                    {step.fromLabel} → {step.toLabel}
                  </button>
                )
              })}
            </div>

            {pinnedError && (
              <div style={{ margin: '0 24px 16px', display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(237,31,36,0.1)', border: `1px solid ${C.red}`, borderRadius: 8, padding: '8px 12px', fontSize: 12, color: C.red }}>
                <AlertCircle size={12} /> {pinnedError}
              </div>
            )}
          </div>

          </>}

          {/* ── ACQ Goals tab ── */}
          {activeTab === 'acq-goals' && <>
          <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden' }}>
            <div style={{ padding: '16px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 30, height: 30, borderRadius: 8, background: 'rgba(252,175,23,0.12)', border: '1px solid rgba(252,175,23,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Tag size={14} style={{ color: C.yellow }} />
              </div>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: C.white }}>ACQ Monthly Goals</div>
                <div style={{ fontSize: 11, color: C.dimText, marginTop: 1 }}>How many of each stage should an ACQ closer hit per month</div>
              </div>
            </div>

            <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: 24 }}>
              {([
                { repType: 'acq' as const, label: 'ACQ (Closer)', color: C.yellow, stages: ACQ_STAGES },
              ]).map(({ repType, label, color, stages }) => (
                <div key={repType}>
                  {/* Group header */}
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14,
                    padding: '10px 14px', background: `${color}0d`,
                    border: `1px solid ${color}25`, borderRadius: 10,
                  }}>
                    <span style={{
                      fontSize: 11, fontWeight: 800, color,
                      background: `${color}20`, border: `1px solid ${color}40`,
                      borderRadius: 6, padding: '2px 8px',
                    }}>{repType.toUpperCase()}</span>
                    <span style={{ fontSize: 13, fontWeight: 700, color: C.white }}>{label}</span>
                    <span style={{ fontSize: 11, color: C.dimText }}>/ month</span>
                  </div>

                  {/* Stage inputs */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 10 }}>
                    {stages.map(stage => {
                      const key      = `${repType}:${stage.key}`
                      const val      = repDrafts[key] ?? ''
                      const hasVal   = val !== '' && Number(val) > 0
                      const isSaved  = repSavedKeys.has(key)
                      const isSaving = repSavingKeys.has(key)
                      return (
                        <div key={key} style={{
                          background: isSaved ? 'rgba(67,183,73,0.06)' : hasVal ? `${color}08` : 'rgba(255,255,255,0.025)',
                          border: `1px solid ${isSaved ? C.green : hasVal ? `${color}35` : 'rgba(255,255,255,0.07)'}`,
                          borderRadius: 10, padding: '12px 14px', transition: 'all 0.2s',
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                            <div style={{ fontSize: 11, fontWeight: 600, color: isSaved ? C.green : hasVal ? color : C.mutedText }}>
                              {stage.label}
                            </div>
                            {isSaved  && <span style={{ fontSize: 9, fontWeight: 700, color: C.green }}>✓ Saved</span>}
                            {isSaving && <span style={{ fontSize: 9, color: C.dimText }}>Saving…</span>}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <input
                              type="number" min="0" step="1"
                              value={val}
                              onChange={e => setRepDrafts(prev => ({ ...prev, [key]: e.target.value }))}
                              onBlur={e => handleSaveRepTarget(repType, stage.key, e.target.value)}
                              placeholder="—"
                              style={{
                                background: 'rgba(13,28,42,0.8)',
                                border: `1px solid ${isSaved ? C.green : hasVal ? `${color}40` : bd}`,
                                borderRadius: 7, color: C.text, fontSize: 14,
                                padding: '5px 8px', width: 70, outline: 'none',
                                transition: 'border-color 0.2s',
                              }}
                            />
                            <span style={{ fontSize: 12, color: C.dimText, fontWeight: 600 }}>/mo</span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}

              {repError && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(237,31,36,0.1)', border: `1px solid ${C.red}`, borderRadius: 8, padding: '8px 12px', fontSize: 12, color: C.red }}>
                  <AlertCircle size={12} /> {repError}
                </div>
              )}
            </div>
          </div>

          </>}

          {/* ── Dispo Goals tab ── */}
          {activeTab === 'dispo-goals' && <>
          <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden' }}>
            <div style={{ padding: '16px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 30, height: 30, borderRadius: 8, background: 'rgba(124,58,237,0.12)', border: '1px solid rgba(124,58,237,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Tag size={14} style={{ color: '#7c3aed' }} />
              </div>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: C.white }}>Dispo Monthly Goals</div>
                <div style={{ fontSize: 11, color: C.dimText, marginTop: 1 }}>How many of each stage should a Dispo manager hit per month</div>
              </div>
            </div>
            <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: 24 }}>
              <div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 10 }}>
                  {DISPO_STAGES.map(stage => {
                    const key      = `dispo:${stage.key}`
                    const val      = repDrafts[key] ?? ''
                    const hasVal   = val !== '' && Number(val) > 0
                    const isSaved  = repSavedKeys.has(key)
                    const isSaving = repSavingKeys.has(key)
                    const color    = '#7c3aed'
                    return (
                      <div key={key} style={{
                        background: isSaved ? 'rgba(67,183,73,0.06)' : hasVal ? 'rgba(124,58,237,0.08)' : 'rgba(255,255,255,0.025)',
                        border: `1px solid ${isSaved ? C.green : hasVal ? 'rgba(124,58,237,0.35)' : 'rgba(255,255,255,0.07)'}`,
                        borderRadius: 10, padding: '12px 14px', transition: 'all 0.2s',
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                          <div style={{ fontSize: 11, fontWeight: 600, color: isSaved ? C.green : hasVal ? color : C.mutedText }}>
                            {stage.label}
                          </div>
                          {isSaved  && <span style={{ fontSize: 9, fontWeight: 700, color: C.green }}>✓ Saved</span>}
                          {isSaving && <span style={{ fontSize: 9, color: C.dimText }}>Saving…</span>}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <input
                            type="number" min="0" step="1"
                            value={val}
                            onChange={e => setRepDrafts(prev => ({ ...prev, [key]: e.target.value }))}
                            onBlur={e => handleSaveRepTarget('dispo', stage.key, e.target.value)}
                            placeholder="—"
                            style={{
                              background: 'rgba(13,28,42,0.8)',
                              border: `1px solid ${isSaved ? C.green : hasVal ? 'rgba(124,58,237,0.4)' : bd}`,
                              borderRadius: 7, color: C.text, fontSize: 14,
                              padding: '5px 8px', width: 70, outline: 'none',
                              transition: 'border-color 0.2s',
                            }}
                          />
                          <span style={{ fontSize: 12, color: C.dimText, fontWeight: 600 }}>/mo</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
              {repError && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(237,31,36,0.1)', border: `1px solid ${C.red}`, borderRadius: 8, padding: '8px 12px', fontSize: 12, color: C.red }}>
                  <AlertCircle size={12} /> {repError}
                </div>
              )}
            </div>
          </div>
          </>}

          {/* ── Dispo LM Goals tab ── */}
          {activeTab === 'dispo-lm-goals' && <>
          <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden' }}>
            <div style={{ padding: '16px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 30, height: 30, borderRadius: 8, background: 'rgba(8,145,178,0.12)', border: '1px solid rgba(8,145,178,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Tag size={14} style={{ color: '#0891b2' }} />
              </div>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: C.white }}>Dispo Lead Manager Monthly Goals</div>
                <div style={{ fontSize: 11, color: C.dimText, marginTop: 1 }}>How many of each stage should a Dispo lead manager hit per month</div>
              </div>
            </div>
            <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: 24 }}>
              <div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 10 }}>
                  {DISPO_STAGES.map(stage => {
                    const key      = `dispo_lm:${stage.key}`
                    const val      = repDrafts[key] ?? ''
                    const hasVal   = val !== '' && Number(val) > 0
                    const isSaved  = repSavedKeys.has(key)
                    const isSaving = repSavingKeys.has(key)
                    const color    = '#0891b2'
                    return (
                      <div key={key} style={{
                        background: isSaved ? 'rgba(67,183,73,0.06)' : hasVal ? 'rgba(8,145,178,0.08)' : 'rgba(255,255,255,0.025)',
                        border: `1px solid ${isSaved ? C.green : hasVal ? 'rgba(8,145,178,0.35)' : 'rgba(255,255,255,0.07)'}`,
                        borderRadius: 10, padding: '12px 14px', transition: 'all 0.2s',
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                          <div style={{ fontSize: 11, fontWeight: 600, color: isSaved ? C.green : hasVal ? color : C.mutedText }}>
                            {stage.label}
                          </div>
                          {isSaved  && <span style={{ fontSize: 9, fontWeight: 700, color: C.green }}>✓ Saved</span>}
                          {isSaving && <span style={{ fontSize: 9, color: C.dimText }}>Saving…</span>}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <input
                            type="number" min="0" step="1"
                            value={val}
                            onChange={e => setRepDrafts(prev => ({ ...prev, [key]: e.target.value }))}
                            onBlur={e => handleSaveRepTarget('dispo_lm', stage.key, e.target.value)}
                            placeholder="—"
                            style={{
                              background: 'rgba(13,28,42,0.8)',
                              border: `1px solid ${isSaved ? C.green : hasVal ? 'rgba(8,145,178,0.4)' : bd}`,
                              borderRadius: 7, color: C.text, fontSize: 14,
                              padding: '5px 8px', width: 70, outline: 'none',
                              transition: 'border-color 0.2s',
                            }}
                          />
                          <span style={{ fontSize: 12, color: C.dimText, fontWeight: 600 }}>/mo</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
              {repError && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(237,31,36,0.1)', border: `1px solid ${C.red}`, borderRadius: 8, padding: '8px 12px', fontSize: 12, color: C.red }}>
                  <AlertCircle size={12} /> {repError}
                </div>
              )}
            </div>
          </div>
          </>}

          {/* ── FUS Goals tab ── */}
          {activeTab === 'fus-goals' && <>
          <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 14, overflow: 'hidden' }}>
            <div style={{ padding: '16px 24px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 30, height: 30, borderRadius: 8, background: 'rgba(48,125,192,0.12)', border: '1px solid rgba(48,125,192,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Tag size={14} style={{ color: C.blue }} />
              </div>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: C.white }}>FUS Monthly Goals</div>
                <div style={{ fontSize: 11, color: C.dimText, marginTop: 1 }}>How many of each stage should a FUS setter hit per month</div>
              </div>
            </div>
            <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: 24 }}>
              {([
                { repType: 'fus' as const, label: 'FUS (Setter)', color: C.blue, stages: FUS_STAGES },
              ]).map(({ repType, label, color, stages }) => (
                <div key={repType}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 10 }}>
                    {stages.map(stage => {
                      const key      = `${repType}:${stage.key}`
                      const val      = repDrafts[key] ?? ''
                      const hasVal   = val !== '' && Number(val) > 0
                      const isSaved  = repSavedKeys.has(key)
                      const isSaving = repSavingKeys.has(key)
                      return (
                        <div key={key} style={{
                          background: isSaved ? 'rgba(67,183,73,0.06)' : hasVal ? `${color}08` : 'rgba(255,255,255,0.025)',
                          border: `1px solid ${isSaved ? C.green : hasVal ? `${color}35` : 'rgba(255,255,255,0.07)'}`,
                          borderRadius: 10, padding: '12px 14px', transition: 'all 0.2s',
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                            <div style={{ fontSize: 11, fontWeight: 600, color: isSaved ? C.green : hasVal ? color : C.mutedText }}>
                              {stage.label}
                            </div>
                            {isSaved  && <span style={{ fontSize: 9, fontWeight: 700, color: C.green }}>✓ Saved</span>}
                            {isSaving && <span style={{ fontSize: 9, color: C.dimText }}>Saving…</span>}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <input
                              type="number" min="0" step="1"
                              value={val}
                              onChange={e => setRepDrafts(prev => ({ ...prev, [key]: e.target.value }))}
                              onBlur={e => handleSaveRepTarget(repType, stage.key, e.target.value)}
                              placeholder="—"
                              style={{
                                background: 'rgba(13,28,42,0.8)',
                                border: `1px solid ${isSaved ? C.green : hasVal ? `${color}40` : bd}`,
                                borderRadius: 7, color: C.text, fontSize: 14,
                                padding: '5px 8px', width: 70, outline: 'none',
                              }}
                            />
                            <span style={{ fontSize: 12, color: C.dimText, fontWeight: 600 }}>/mo</span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
              {repError && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(237,31,36,0.1)', border: `1px solid ${C.red}`, borderRadius: 8, padding: '8px 12px', fontSize: 12, color: C.red }}>
                  <AlertCircle size={12} /> {repError}
                </div>
              )}
            </div>
          </div>
          </>}

        </div>
      )}
      </div>
    </div>
  )
}
