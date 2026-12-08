'use client'

import { useState, useTransition, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { Trash2, Plus, SlidersHorizontal, Tag, AlertCircle, Pencil, Check, X, Clock } from 'lucide-react'
import { C } from '@/components/platform/brand'
import { saveMapping, deleteMapping, renameCategory } from '@/app/actions/kpi/lead-source-categories'
import { saveSpeedGoals, type SpeedGoals } from '@/app/actions/kpi/speed-goals'

interface Mapping { id: string; category_name: string; lead_source: string }
interface Company  { id: string; name: string }

interface Props {
  companyId:    string | null
  isSuperAdmin: boolean
  companies:    Company[]
  mappings:     Mapping[]
  unmapped:     string[]
  speedGoals:   SpeedGoals
}

const FUNNEL_STAGES = [
  { key: 'lead',             label: 'Lead'            },
  { key: 'lead_assigned',    label: 'Lead Assigned'   },
  { key: 'appointment_set',  label: 'Appt Set'        },
  { key: 'appointment_held', label: 'Appt Held'       },
  { key: 'offer_made',       label: 'Offer Made'      },
  { key: 'contract_sent',    label: 'Contract Sent'   },
  { key: 'contract_signed',  label: 'Contract Signed' },
  { key: 'closed_deal',      label: 'Closed Deal'     },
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
}: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [mappings, setMappings] = useState<Mapping[]>(initialMappings)
  const [unmapped, setUnmapped] = useState<string[]>(initialUnmapped)
  const [drafts,      setDrafts]      = useState<Record<string, string>>({})
  const [error,       setError]       = useState<string | null>(null)
  const [saved,       setSaved]       = useState<string | null>(null)
  const [renamingCat, setRenamingCat] = useState<string | null>(null)
  const [renameVal,   setRenameVal]   = useState('')

  // Speed KPI Goals
  const [goalDrafts,  setGoalDrafts]  = useState<Record<string, string>>(
    Object.fromEntries(SPEED_STEPS.map(s => [s.key, initialSpeedGoals[s.key] != null ? String(initialSpeedGoals[s.key]) : '']))
  )
  const [goalSaved,   setGoalSaved]   = useState(false)
  const [goalError,   setGoalError]   = useState<string | null>(null)
  const [savedKeys,   setSavedKeys]   = useState<Set<string>>(new Set())
  const [savingKeys,  setSavingKeys]  = useState<Set<string>>(new Set())

  const companyId = initialCompanyId

  async function handleSaveOne(stepKey: string, rawValue: string) {
    if (!companyId) return
    const v = Number(rawValue)
    const prev = initialSpeedGoals[stepKey]
    const prevStr = prev != null ? String(prev) : ''
    if (rawValue === prevStr) return // unchanged — skip
    setSavingKeys(k => new Set(k).add(stepKey))
    try {
      const goals: SpeedGoals = rawValue !== '' && v > 0 ? { [stepKey]: v } : {}
      const res = await saveSpeedGoals(companyId, goals)
      if (res.error) { setGoalError(res.error); return }
      setSavedKeys(k => new Set(k).add(stepKey))
      setTimeout(() => setSavedKeys(k => { const n = new Set(k); n.delete(stepKey); return n }), 2000)
      router.refresh()
    } catch (e: any) { setGoalError(e.message) }
    finally { setSavingKeys(k => { const n = new Set(k); n.delete(stepKey); return n }) }
  }

  async function handleSaveGoals() {
    if (!companyId) return
    setGoalError(null)
    const goals: SpeedGoals = {}
    for (const step of SPEED_STEPS) {
      const v = Number(goalDrafts[step.key])
      if (goalDrafts[step.key] !== '' && v > 0) goals[step.key] = v
    }
    startTransition(async () => {
      try {
        const res = await saveSpeedGoals(companyId, goals)
        if (res.error) { setGoalError(res.error); return }
        setGoalSaved(true)
        setTimeout(() => setGoalSaved(false), 2500)
        router.refresh()
      } catch (e: any) { setGoalError(e.message) }
    })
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

  function startRename(cat: string) {
    setRenamingCat(cat)
    setRenameVal(cat)
  }

  async function handleRename(oldName: string) {
    const newName = renameVal.trim()
    if (!newName || newName === oldName || !companyId) { setRenamingCat(null); return }
    setError(null)
    startTransition(async () => {
      try {
        await renameCategory(companyId, oldName, newName)
        setMappings(prev => prev.map(m => m.category_name === oldName ? { ...m, category_name: newName } : m))
        setRenamingCat(null)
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
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <input
                          list={`cats-${i}`}
                          value={drafts[ls] ?? ''}
                          onChange={e => setDrafts(prev => ({ ...prev, [ls]: e.target.value }))}
                          onKeyDown={e => { if (e.key === 'Enter') handleSave(ls) }}
                          placeholder="Category name, e.g. PPC"
                          style={{
                            background: '#0D1C2A', border: `1px solid ${bd}`, borderRadius: 7,
                            color: C.text, fontSize: 13, padding: '7px 10px',
                            flex: 1, minWidth: 0, outline: 'none',
                          }}
                        />
                        <datalist id={`cats-${i}`}>
                          {existingCategories.map(c => <option key={c} value={c} />)}
                        </datalist>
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
                      {renamingCat === cat ? (
                        <>
                          <input
                            autoFocus
                            value={renameVal}
                            onChange={e => setRenameVal(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') handleRename(cat); if (e.key === 'Escape') setRenamingCat(null) }}
                            style={{
                              background: '#0D1C2A', border: `1px solid ${C.blue}`, borderRadius: 7,
                              color: C.text, fontSize: 13, fontWeight: 700, padding: '4px 10px',
                              outline: 'none', width: 180,
                            }}
                          />
                          <button onClick={() => handleRename(cat)} disabled={isPending} title="Confirm" style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.green, padding: 2, display: 'flex', alignItems: 'center' }}>
                            <Check size={14} />
                          </button>
                          <button onClick={() => setRenamingCat(null)} title="Cancel" style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.dimText, padding: 2, display: 'flex', alignItems: 'center' }}>
                            <X size={14} />
                          </button>
                        </>
                      ) : (
                        <>
                          <span style={{
                            fontSize: 13, fontWeight: 700, color: C.blue,
                            background: 'rgba(48,125,192,0.12)', borderRadius: 7,
                            padding: '3px 10px', border: `1px solid rgba(48,125,192,0.25)`,
                          }}>
                            {cat}
                          </span>
                          <button onClick={() => startRename(cat)} title="Rename category" style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.dimText, padding: 2, display: 'flex', alignItems: 'center', opacity: 0.6 }}
                            onMouseEnter={e => ((e.currentTarget as HTMLElement).style.opacity = '1')}
                            onMouseLeave={e => ((e.currentTarget as HTMLElement).style.opacity = '0.6')}
                          >
                            <Pencil size={12} />
                          </button>
                          <span style={{ fontSize: 11, color: C.dimText }}>
                            {items.length} source{items.length !== 1 ? 's' : ''}
                          </span>
                        </>
                      )}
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

          {/* ── Speed KPI Goals ── */}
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
                        return (
                          <div key={step.key} style={{ background: bgColor, border: `1px solid ${borderColor}`, borderRadius: 10, padding: '12px 14px', transition: 'all 0.2s' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                              <div style={{ fontSize: 11, fontWeight: 600, color: isSaved ? C.green : hasVal ? groupColor : C.mutedText }}>→ {step.toLabel}</div>
                              {isSaved && <span style={{ fontSize: 9, fontWeight: 700, color: C.green }}>✓ Saved</span>}
                              {isSaving && <span style={{ fontSize: 9, color: C.dimText }}>Saving…</span>}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={val}
                                onChange={e => setGoalDrafts(prev => ({ ...prev, [step.key]: e.target.value }))}
                                onBlur={e => handleSaveOne(step.key, e.target.value)}
                                placeholder="—"
                                style={{
                                  background: 'rgba(13,28,42,0.8)',
                                  border: `1px solid ${isSaved ? C.green : hasVal ? `${groupColor}40` : bd}`,
                                  borderRadius: 7, color: C.text, fontSize: 14, fontWeight: 400,
                                  padding: '6px 10px', width: 72, outline: 'none',
                                  transition: 'border-color 0.2s',
                                }}
                              />
                              <span style={{ fontSize: 12, color: C.dimText }}>hrs</span>
                              {hasVal && (
                                <span style={{ marginLeft: 'auto', fontSize: 10, color: isSaved ? C.green : groupColor, fontWeight: 700 }}>
                                  {Number(val) >= 24 ? `${(Number(val) / 24).toFixed(1)}d` : `${val}h`}
                                </span>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}

              {goalError && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(237,31,36,0.1)', border: `1px solid ${C.red}`, borderRadius: 8, padding: '8px 12px', marginBottom: 12, fontSize: 12, color: C.red }}>
                  <AlertCircle size={12} /> {goalError}
                </div>
              )}

              <button
                onClick={handleSaveGoals}
                disabled={isPending}
                style={{
                  background: goalSaved ? C.green : C.blue,
                  color: C.white, border: 'none', borderRadius: 8,
                  fontSize: 13, fontWeight: 700, padding: '10px 24px',
                  cursor: isPending ? 'not-allowed' : 'pointer',
                  opacity: isPending ? 0.6 : 1,
                  display: 'flex', alignItems: 'center', gap: 6,
                  transition: 'all 0.15s',
                }}
              >
                {goalSaved ? <><Check size={14} /> Saved!</> : 'Save Goals'}
              </button>
            </div>
          </div>

        </div>
      )}
      </div>
    </div>
  )
}
