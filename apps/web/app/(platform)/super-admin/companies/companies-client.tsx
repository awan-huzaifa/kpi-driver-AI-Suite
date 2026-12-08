'use client'

import { useState, useTransition, useRef } from 'react'
import { Building2, Plus, Pencil, Trash2, X, Loader2, AlertTriangle, ImagePlus, Upload, Wallet, CreditCard, Zap } from 'lucide-react'
import type { PlanId } from '@kpidriver/auth/types'
import PlatformShell, { type Access } from '@/components/platform/PlatformShell'
import { C } from '@/components/platform/brand'
import { createCompany, updateCompanyAdmin, deleteCompany, addWalletCredits } from '@/app/actions/super-admin/companies'
import { SelectInline } from '@/components/ui/select'
import { createClient } from '@/lib/supabase/client'
import { TOP_UP_OPTIONS } from '@kpidriver/stripe/topup'

const TIMEZONES = [
  { label: 'US / Canada', options: [
    { value: 'America/New_York',    label: 'Eastern Time (ET)' },
    { value: 'America/Chicago',     label: 'Central Time (CT)' },
    { value: 'America/Denver',      label: 'Mountain Time (MT)' },
    { value: 'America/Phoenix',     label: 'Arizona (no DST)' },
    { value: 'America/Los_Angeles', label: 'Pacific Time (PT)' },
    { value: 'America/Anchorage',   label: 'Alaska (AKT)' },
    { value: 'Pacific/Honolulu',    label: 'Hawaii (HST)' },
  ]},
  { label: 'Europe', options: [
    { value: 'Europe/London',    label: 'London (GMT/BST)' },
    { value: 'Europe/Paris',     label: 'Paris / Berlin (CET)' },
    { value: 'Europe/Helsinki',  label: 'Helsinki / Athens (EET)' },
    { value: 'Europe/Moscow',    label: 'Moscow (MSK)' },
  ]},
  { label: 'Asia / Pacific', options: [
    { value: 'Asia/Dubai',       label: 'Dubai (GST)' },
    { value: 'Asia/Karachi',     label: 'Karachi / Islamabad (PKT)' },
    { value: 'Asia/Kolkata',     label: 'India (IST)' },
    { value: 'Asia/Dhaka',       label: 'Dhaka (BST)' },
    { value: 'Asia/Bangkok',     label: 'Bangkok / Jakarta (ICT)' },
    { value: 'Asia/Singapore',   label: 'Singapore / KL (SGT)' },
    { value: 'Asia/Tokyo',       label: 'Tokyo (JST)' },
    { value: 'Australia/Sydney', label: 'Sydney (AEST)' },
    { value: 'Pacific/Auckland', label: 'Auckland (NZST)' },
  ]},
]

interface Company {
  id:                  string
  name:                string
  ghl_sub_account_id:  string | null
  stripe_customer_id:  string | null
  timezone:            string
  wallet_balance:      number
  created_at:          string
  user_count:          number
  logo_url:            string | null
  total_billed:        number
  total_cost:          number
  profit:              number

}

interface Props {
  companies:   Company[]
  currentUser: { email: string; fullName: string | null }
  planId:      PlanId | null
  access:      Access
}

interface FormState {
  name:               string
  ghl_sub_account_id: string
  stripe_customer_id: string
  timezone:           string
}

const EMPTY_FORM: FormState = { name: '', ghl_sub_account_id: '', stripe_customer_id: '', timezone: 'America/New_York' }

export default function CompaniesClient({ companies: initial, currentUser, planId, access }: Props) {
  const [companies, setCompanies]     = useState(initial)
  const [modal, setModal]             = useState<'create' | Company | null>(null)
  const [form, setForm]               = useState<FormState>(EMPTY_FORM)
  const [error, setError]             = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Company | null>(null)
  const [isPending, startTransition]  = useTransition()

  // Credits modal state
  const [creditsTarget, setCreditsTarget]   = useState<Company | null>(null)
  const [creditsAmount, setCreditsAmount]   = useState('')
  const [creditsNote, setCreditsNote]       = useState('')
  const [creditsError, setCreditsError]     = useState<string | null>(null)
  const [creditsSuccess, setCreditsSuccess] = useState<string | null>(null)
  const [selectedPriceId, setSelectedPriceId] = useState<string>(TOP_UP_OPTIONS[0].priceId)
  const [stripeLoading, setStripeLoading]   = useState(false)

  // Logo upload state (edit mode only)
  const [logoFile, setLogoFile]       = useState<File | null>(null)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const [uploading, setUploading]     = useState(false)
  const fileInputRef                  = useRef<HTMLInputElement>(null)

  function openCreate() {
    setForm(EMPTY_FORM)
    setError(null)
    setLogoFile(null)
    setLogoPreview(null)
    setModal('create')
  }

  function openEdit(c: Company) {
    setForm({
      name:               c.name,
      ghl_sub_account_id: c.ghl_sub_account_id ?? '',
      stripe_customer_id: c.stripe_customer_id ?? '',
      timezone:           c.timezone ?? 'America/New_York',
    })
    setError(null)
    setLogoFile(null)
    setLogoPreview(c.logo_url)
    setModal(c)
  }

  function closeModal() { setModal(null); setError(null); setLogoFile(null); setLogoPreview(null) }

  function openCredits(c: Company) {
    setCreditsTarget(c)
    setCreditsAmount('')
    setCreditsNote('')
    setCreditsError(null)
    setCreditsSuccess(null)
    setSelectedPriceId(TOP_UP_OPTIONS[0].priceId)
  }

  async function handleStripeCharge() {
    if (!creditsTarget) return
    if (!creditsTarget.stripe_customer_id) {
      setCreditsError('This company has no Stripe customer ID saved. Add one in Edit first.')
      return
    }
    setCreditsError(null)
    setCreditsSuccess(null)
    setStripeLoading(true)
    try {
      const res = await fetch('/api/stripe/topup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ priceId: selectedPriceId, companyId: creditsTarget.id }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (data.error === 'no_saved_card') {
          setCreditsError('No saved card on file for this company. They need to add one from their billing page first.')
        } else {
          setCreditsError(data.error ?? 'Stripe charge failed')
        }
        return
      }
      if (data.url) {
        window.open(data.url, '_blank')
        setCreditsSuccess('Stripe Checkout opened in a new tab.')
      } else if (data.success) {
        const option = TOP_UP_OPTIONS.find(o => o.priceId === selectedPriceId)
        setCompanies(prev => prev.map(c => c.id === creditsTarget.id ? { ...c, wallet_balance: data.newBalance } : c))
        setCreditsSuccess(`Charged $${option?.amount.toFixed(2) ?? ''} via saved card. New balance: $${data.newBalance.toFixed(2)}`)
      }
    } catch (e) {
      setCreditsError(e instanceof Error ? e.message : 'Request failed')
    } finally {
      setStripeLoading(false)
    }
  }

  function closeCredits() { setCreditsTarget(null); setCreditsError(null); setCreditsSuccess(null) }

  function handleAddCredits() {
    if (!creditsTarget) return
    const amount = parseFloat(creditsAmount)
    if (!creditsAmount || isNaN(amount) || amount <= 0) {
      setCreditsError('Enter a valid amount greater than $0')
      return
    }
    setCreditsError(null)
    startTransition(async () => {
      try {
        const { newBalance } = await addWalletCredits(creditsTarget.id, amount, creditsNote)
        setCompanies(prev => prev.map(c => c.id === creditsTarget.id ? { ...c, wallet_balance: newBalance } : c))
        setCreditsSuccess(`Added $${amount.toFixed(2)}. New balance: $${newBalance.toFixed(2)}`)
        setCreditsAmount('')
        setCreditsNote('')
      } catch (e) {
        setCreditsError(e instanceof Error ? e.message : 'Failed to add credits')
      }
    })
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) { setError('Please select an image file'); return }
    if (file.size > 2 * 1024 * 1024) { setError('Image must be under 2 MB'); return }
    setLogoFile(file)
    setLogoPreview(URL.createObjectURL(file))
    setError(null)
  }

  async function uploadLogo(companyId: string): Promise<string | null> {
    if (!logoFile) return null
    setUploading(true)
    try {
      const supabase = createClient()
      const ext  = logoFile.name.split('.').pop() ?? 'png'
      const path = `${companyId}/${Date.now()}.${ext}`
      const { error: upErr } = await supabase.storage
        .from('company-logos')
        .upload(path, logoFile, { upsert: true, contentType: logoFile.type })
      if (upErr) throw new Error(upErr.message)
      const { data } = supabase.storage.from('company-logos').getPublicUrl(path)
      return data.publicUrl
    } finally {
      setUploading(false)
    }
  }

  function handleDelete() {
    if (!deleteTarget) return
    startTransition(async () => {
      try {
        await deleteCompany(deleteTarget.id)
        setCompanies((prev) => prev.filter((c) => c.id !== deleteTarget.id))
        setDeleteTarget(null)
      } catch (e) {
        setDeleteTarget(null)
        setError(e instanceof Error ? e.message : 'Delete Failed')
      }
    })
  }

  function handleSubmit() {
    if (!form.name.trim()) { setError('Company Name Is Required'); return }
    setError(null)
    startTransition(async () => {
      try {
        if (modal === 'create') {
          await createCompany(form)
        } else if (modal && typeof modal === 'object') {
          let logoUrl: string | null | undefined = undefined
          if (logoFile) {
            logoUrl = await uploadLogo(modal.id)
          }
          await updateCompanyAdmin(modal.id, { ...form, ...(logoUrl !== undefined ? { logo_url: logoUrl } : {}) })
          setCompanies((prev) => prev.map((c) =>
            c.id === modal.id
              ? {
                  ...c,
                  name:               form.name,
                  ghl_sub_account_id: form.ghl_sub_account_id || null,
                  stripe_customer_id: form.stripe_customer_id || null,
                  timezone:           form.timezone || 'America/New_York',
                  logo_url:           logoUrl !== undefined ? logoUrl : c.logo_url,
                }
              : c
          ))
        }
        closeModal()
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Something Went Wrong')
      }
    })
  }

  const isEditing   = modal !== null && modal !== 'create'
  const currentLogo = isEditing ? (logoPreview ?? (modal as Company).logo_url) : null

  return (
    <PlatformShell planId={planId} pageTitle="Companies">
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 32 }}>
        <div>
          <h1 style={{ fontSize: 32, fontWeight: 900, color: C.white, letterSpacing: '-0.02em', margin: '0 0 6px' }}>
            Companies
          </h1>
          <p style={{ fontSize: 14, fontWeight: 500, color: C.bodyText, margin: 0 }}>
            Manage All Client Companies, Their GHL Accounts, And Stripe Customers.
          </p>
        </div>
        <button onClick={openCreate} className="btn-primary" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <Plus size={15} /> New Company
        </button>
      </div>

      {/* Table */}
      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, overflow: 'hidden' }}>
        <div style={{ padding: '16px 22px', borderBottom: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <p style={{ fontSize: 14, fontWeight: 700, color: C.text, margin: 0 }}>All Companies</p>
          <span style={{ fontSize: 12, fontWeight: 600, color: C.dimText }}>{companies.length} Total</span>
        </div>

        {companies.length === 0 ? (
          <div style={{ padding: '64px 24px', textAlign: 'center' }}>
            <div style={{ width: 52, height: 52, borderRadius: 16, margin: '0 auto 16px', background: 'rgba(48,125,192,0.10)', border: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Building2 size={22} style={{ color: C.blue }} strokeWidth={1.5} />
            </div>
            <p style={{ fontSize: 14, fontWeight: 700, color: C.text, margin: '0 0 6px' }}>No Companies Yet</p>
            <p style={{ fontSize: 13, color: C.dimText, margin: 0 }}>Click "New Company" To Add Your First Client.</p>
          </div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${C.border}` }}>
                {['Company', 'GHL Sub-Account ID', 'Stripe Customer ID', 'Wallet', 'Total Billed', 'Total Cost', 'Profit', 'Users', 'Created', ''].map((h, i) => (
                  <th key={h || i} style={{
                    textAlign: (i >= 3 && i <= 8) ? 'right' : 'left',
                    padding: i === 0 ? '10px 22px' : i === 9 ? '10px 22px' : '10px 12px',
                    fontSize: 10, fontWeight: 700, color: C.dimText,
                    textTransform: 'uppercase', letterSpacing: '0.06em',
                  }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {companies.map((c) => (
                <tr key={c.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                  <td style={{ padding: '14px 22px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{ width: 32, height: 32, borderRadius: 8, overflow: 'hidden', background: 'rgba(48,125,192,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        {c.logo_url
                          ? <img src={c.logo_url} alt={c.name} style={{ width: 32, height: 32, objectFit: 'cover' }} />
                          : <Building2 size={14} style={{ color: C.blue }} />
                        }
                      </div>
                      <div>
                        <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{c.name}</span>
                        <p style={{ fontSize: 10, color: C.dimText, margin: '2px 0 0', fontVariantNumeric: 'tabular-nums' }}>{c.timezone ?? 'America/New_York'}</p>
                      </div>
                    </div>
                  </td>
                  <td style={{ padding: '14px 12px' }}>
                    <span style={{ fontSize: 12, color: c.ghl_sub_account_id ? C.bodyText : C.dimText, fontFamily: 'monospace' }}>
                      {c.ghl_sub_account_id ?? '—'}
                    </span>
                  </td>
                  <td style={{ padding: '14px 12px' }}>
                    <span style={{ fontSize: 12, color: c.stripe_customer_id ? C.green : C.dimText, fontFamily: 'monospace' }}>
                      {c.stripe_customer_id ?? '—'}
                    </span>
                  </td>
                  <td style={{ padding: '14px 12px', textAlign: 'right' }}>
                    <span style={{ fontSize: 13, fontWeight: 700, color: (c.wallet_balance ?? 0) > 0 ? C.green : C.dimText, fontVariantNumeric: 'tabular-nums' }}>
                      ${(c.wallet_balance ?? 0).toFixed(2)}
                    </span>
                  </td>
                  <td style={{ padding: '14px 12px', textAlign: 'right' }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: C.white, fontVariantNumeric: 'tabular-nums' }}>
                      ${(c.total_billed ?? 0).toFixed(2)}
                    </span>
                  </td>
                  <td style={{ padding: '14px 12px', textAlign: 'right' }}>
                    <span style={{ fontSize: 12, color: C.red, fontVariantNumeric: 'tabular-nums' }}>
                      ${(c.total_cost ?? 0).toFixed(2)}
                    </span>
                  </td>
                  <td style={{ padding: '14px 12px', textAlign: 'right' }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: (c.profit ?? 0) > 0 ? C.green : C.dimText, fontVariantNumeric: 'tabular-nums' }}>
                      ${(c.profit ?? 0).toFixed(2)}
                    </span>
                  </td>
                  <td style={{ padding: '14px 12px', textAlign: 'right' }}>
                    <span style={{ fontSize: 13, color: C.bodyText }}>{c.user_count}</span>
                  </td>
                  <td style={{ padding: '14px 12px' }}>
                    <span style={{ fontSize: 12, color: C.dimText }}>
                      {new Date(c.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </span>
                  </td>
                  <td style={{ padding: '14px 22px', textAlign: 'right' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
                      <button
                        onClick={() => openCredits(c)}
                        title="Add Credits"
                        style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: C.dimText, padding: 4 }}
                        onMouseEnter={(e) => (e.currentTarget.style.color = C.green)}
                        onMouseLeave={(e) => (e.currentTarget.style.color = C.dimText)}
                      >
                        <Wallet size={14} />
                      </button>
                      <button
                        onClick={() => openEdit(c)}
                        style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: C.dimText, padding: 4 }}
                        onMouseEnter={(e) => (e.currentTarget.style.color = C.blue)}
                        onMouseLeave={(e) => (e.currentTarget.style.color = C.dimText)}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        onClick={() => setDeleteTarget(c)}
                        style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: C.dimText, padding: 4 }}
                        onMouseEnter={(e) => (e.currentTarget.style.color = C.red)}
                        onMouseLeave={(e) => (e.currentTarget.style.color = C.dimText)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modal !== null && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 100,
          background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
          display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
          padding: 24, paddingLeft: 272, paddingTop: 80, overflowY: 'auto',
        }} onClick={(e) => e.target === e.currentTarget && closeModal()}>
          <div style={{
            background: C.card, border: `1px solid ${C.border}`,
            borderRadius: 16, padding: 28, width: '100%', maxWidth: 480,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
              <h2 style={{ fontSize: 18, fontWeight: 800, color: C.white, margin: 0 }}>
                {modal === 'create' ? 'New Company' : 'Edit Company'}
              </h2>
              <button onClick={closeModal} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.dimText }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <Field label="Company Name *" value={form.name} onChange={(v) => setForm((f) => ({ ...f, name: v }))} placeholder="Acme Real Estate" />
              <Field label="GHL Sub-Account ID" value={form.ghl_sub_account_id} onChange={(v) => setForm((f) => ({ ...f, ghl_sub_account_id: v }))} placeholder="abc123xyz" mono />
              <Field
                label="Stripe Customer ID"
                value={form.stripe_customer_id}
                onChange={(v) => setForm((f) => ({ ...f, stripe_customer_id: v }))}
                placeholder="cus_xxxxxxxxxx"
                mono
                hint="Paste The Existing Stripe Customer ID From GHL. One-Click Top-Up Will Use This Customer's Saved Card."
              />
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: C.dimText, letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 6 }}>
                  Timezone
                </label>
                <SelectInline
                  value={form.timezone}
                  onValueChange={(v) => setForm((f) => ({ ...f, timezone: v }))}
                  placeholder="Select timezone"
                  groups={TIMEZONES}
                />
              </div>

              {/* Logo upload — edit mode only */}
              {isEditing && (
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: C.dimText, letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 8 }}>
                    Company Logo
                  </label>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                    {/* Preview */}
                    <div style={{
                      width: 72, height: 72, borderRadius: 12, flexShrink: 0,
                      background: 'rgba(255,255,255,0.04)', border: `1px solid ${C.border}`,
                      display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
                    }}>
                      {currentLogo
                        ? <img src={currentLogo} alt="Logo Preview" style={{ width: 72, height: 72, objectFit: 'cover' }} />
                        : <ImagePlus size={24} style={{ color: C.dimText }} />
                      }
                    </div>

                    <div style={{ flex: 1 }}>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 7,
                          padding: '8px 14px', borderRadius: 9,
                          background: 'rgba(48,125,192,0.10)', border: `1px solid rgba(48,125,192,0.25)`,
                          color: C.blue, fontSize: 12, fontWeight: 600, cursor: 'pointer',
                        }}
                      >
                        <Upload size={13} />
                        {currentLogo ? 'Replace Logo' : 'Upload Logo'}
                      </button>
                      <p style={{ fontSize: 11, color: C.dimText, margin: '6px 0 0', lineHeight: 1.5 }}>
                        PNG, JPG, or WebP · Max 2 MB
                      </p>
                      {logoFile && (
                        <p style={{ fontSize: 11, color: C.green, margin: '4px 0 0' }}>
                          {logoFile.name} selected
                        </p>
                      )}
                    </div>
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleFileChange}
                    style={{ display: 'none' }}
                  />
                </div>
              )}
            </div>

            {error && <p style={{ color: C.red, fontSize: 12, margin: '16px 0 0' }}>{error}</p>}

            <div style={{ display: 'flex', gap: 10, marginTop: 24 }}>
              <button
                onClick={handleSubmit}
                disabled={isPending || uploading}
                className="btn-primary"
                style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7 }}
              >
                {(isPending || uploading) && <Loader2 size={14} className="animate-spin" />}
                {uploading ? 'Uploading Logo...' : modal === 'create' ? 'Create Company' : 'Save Changes'}
              </button>
              <button
                onClick={closeModal}
                disabled={isPending || uploading}
                style={{ padding: '10px 18px', borderRadius: 10, background: 'transparent', border: `1px solid ${C.border}`, color: C.mutedText, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation modal */}
      {deleteTarget && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 100,
          background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
          display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
          padding: 24, paddingLeft: 272, paddingTop: 80, overflowY: 'auto',
        }} onClick={(e) => e.target === e.currentTarget && setDeleteTarget(null)}>
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 28, width: '100%', maxWidth: 420 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <div style={{ width: 40, height: 40, borderRadius: 10, background: 'rgba(237,31,36,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <AlertTriangle size={18} style={{ color: C.red }} />
              </div>
              <div>
                <p style={{ fontSize: 16, fontWeight: 800, color: C.white, margin: 0 }}>Delete Company</p>
                <p style={{ fontSize: 12, color: C.dimText, margin: '2px 0 0' }}>This Action Cannot Be Undone</p>
              </div>
            </div>
            <p style={{ fontSize: 13, color: C.bodyText, margin: '0 0 24px', lineHeight: 1.6 }}>
              Are You Sure You Want To Delete <strong style={{ color: C.white }}>{deleteTarget.name}</strong>?
              All Associated Users, Calls, And Wallet Data Will Be Permanently Removed.
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={handleDelete}
                disabled={isPending}
                style={{
                  flex: 1, padding: '10px 18px', borderRadius: 10, border: 'none', cursor: 'pointer',
                  background: C.red, color: '#fff', fontSize: 13, fontWeight: 700,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                  opacity: isPending ? 0.6 : 1,
                }}
              >
                {isPending && <Loader2 size={13} className="animate-spin" />}
                Delete Company
              </button>
              <button
                onClick={() => setDeleteTarget(null)}
                disabled={isPending}
                style={{ padding: '10px 18px', borderRadius: 10, background: 'transparent', border: `1px solid ${C.border}`, color: C.mutedText, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Add Credits Modal */}
      {creditsTarget && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 100,
          background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
          display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
          padding: 24, paddingLeft: 272, paddingTop: 80, overflowY: 'auto',
        }} onClick={(e) => e.target === e.currentTarget && closeCredits()}>
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 28, width: '100%', maxWidth: 420 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: 'rgba(67,183,73,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Wallet size={16} style={{ color: C.green }} />
                </div>
                <div>
                  <p style={{ fontSize: 16, fontWeight: 800, color: C.white, margin: 0 }}>Add Credits</p>
                  <p style={{ fontSize: 12, color: C.dimText, margin: '2px 0 0' }}>{creditsTarget.name}</p>
                </div>
              </div>
              <button onClick={closeCredits} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.dimText }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ background: 'rgba(67,183,73,0.06)', border: `1px solid rgba(67,183,73,0.18)`, borderRadius: 10, padding: '10px 14px', marginBottom: 20 }}>
              <p style={{ fontSize: 11, color: C.dimText, margin: '0 0 2px', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700 }}>Current Balance</p>
              <p style={{ fontSize: 20, fontWeight: 800, color: C.green, margin: 0, fontVariantNumeric: 'tabular-nums' }}>
                ${(creditsTarget.wallet_balance ?? 0).toFixed(2)}
              </p>
            </div>

            {/* Stripe charge section */}
            <div style={{ border: `1px solid ${C.border}`, borderRadius: 12, padding: 16, marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <CreditCard size={14} style={{ color: C.blue }} />
                <span style={{ fontSize: 12, fontWeight: 700, color: C.text, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Charge via Stripe</span>
                {!creditsTarget?.stripe_customer_id && (
                  <span style={{ fontSize: 11, color: C.yellow, marginLeft: 'auto' }}>No Stripe ID saved</span>
                )}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                {TOP_UP_OPTIONS.map(opt => (
                  <button
                    key={opt.priceId}
                    onClick={() => setSelectedPriceId(opt.priceId)}
                    style={{
                      padding: '7px 14px', borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: 'pointer',
                      background: selectedPriceId === opt.priceId ? C.blue : 'rgba(255,255,255,0.04)',
                      border: `1px solid ${selectedPriceId === opt.priceId ? C.blue : C.border}`,
                      color: selectedPriceId === opt.priceId ? '#fff' : C.bodyText,
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <button
                onClick={handleStripeCharge}
                disabled={stripeLoading || !creditsTarget?.stripe_customer_id}
                style={{
                  width: '100%', padding: '10px 18px', borderRadius: 10, border: 'none', cursor: creditsTarget?.stripe_customer_id ? 'pointer' : 'not-allowed',
                  background: creditsTarget?.stripe_customer_id ? C.blue : 'rgba(255,255,255,0.06)',
                  color: creditsTarget?.stripe_customer_id ? '#fff' : C.dimText,
                  fontSize: 13, fontWeight: 700,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                  opacity: stripeLoading ? 0.6 : 1,
                }}
              >
                {stripeLoading ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}
                {stripeLoading ? 'Charging...' : `Charge ${TOP_UP_OPTIONS.find(o => o.priceId === selectedPriceId)?.label ?? ''} via Stripe`}
              </button>
            </div>

            {/* Manual credit section */}
            <div style={{ border: `1px solid ${C.border}`, borderRadius: 12, padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <Wallet size={14} style={{ color: C.green }} />
                <span style={{ fontSize: 12, fontWeight: 700, color: C.text, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Manual Credit (No Charge)</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ position: 'relative' }}>
                  <span style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: C.dimText, fontSize: 14, fontWeight: 700 }}>$</span>
                  <input
                    type="number" min="0.01" step="0.01"
                    value={creditsAmount}
                    onChange={(e) => { setCreditsAmount(e.target.value); setCreditsError(null); setCreditsSuccess(null) }}
                    placeholder="20.00"
                    style={{
                      width: '100%', boxSizing: 'border-box',
                      padding: '10px 12px 10px 26px', borderRadius: 9,
                      background: 'rgba(255,255,255,0.04)', border: `1px solid ${C.border}`,
                      color: C.text, fontSize: 14, fontVariantNumeric: 'tabular-nums', outline: 'none',
                    }}
                  />
                </div>
                <input
                  type="text" value={creditsNote}
                  onChange={(e) => setCreditsNote(e.target.value)}
                  placeholder="Note (e.g. Onboarding credit)"
                  style={{
                    width: '100%', boxSizing: 'border-box',
                    padding: '10px 12px', borderRadius: 9,
                    background: 'rgba(255,255,255,0.04)', border: `1px solid ${C.border}`,
                    color: C.text, fontSize: 13, outline: 'none',
                  }}
                />
                <button
                  onClick={handleAddCredits}
                  disabled={isPending}
                  style={{
                    width: '100%', padding: '10px 18px', borderRadius: 10, border: `1px solid rgba(67,183,73,0.3)`, cursor: 'pointer',
                    background: 'rgba(67,183,73,0.15)',
                    color: C.green, fontSize: 13, fontWeight: 700,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                    opacity: isPending ? 0.6 : 1,
                  } as React.CSSProperties}
                >
                  {isPending && <Loader2 size={13} className="animate-spin" />}
                  Add Manual Credit
                </button>
              </div>
            </div>

            {creditsError   && <p style={{ color: C.red,   fontSize: 12, margin: '14px 0 0' }}>{creditsError}</p>}
            {creditsSuccess && <p style={{ color: C.green, fontSize: 12, margin: '14px 0 0', fontWeight: 600 }}>{creditsSuccess}</p>}

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
              <button
                onClick={closeCredits}
                style={{ padding: '10px 18px', borderRadius: 10, background: 'transparent', border: `1px solid ${C.border}`, color: C.mutedText, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </PlatformShell>
  )
}

function Field({ label, value, onChange, placeholder, mono, hint }: {
  label:       string
  value:       string
  onChange:    (v: string) => void
  placeholder: string
  mono?:       boolean
  hint?:       string
}) {
  return (
    <div>
      <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: C.dimText, letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 6 }}>
        {label}
      </label>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        style={{
          width: '100%', boxSizing: 'border-box',
          padding: '10px 12px', borderRadius: 9,
          background: 'rgba(255,255,255,0.04)', border: `1px solid ${C.border}`,
          color: C.text, fontSize: mono ? 12 : 13, fontFamily: mono ? 'monospace' : undefined,
          outline: 'none',
        }}
      />
      {hint && <p style={{ fontSize: 11, color: C.dimText, margin: '5px 0 0', lineHeight: 1.5 }}>{hint}</p>}
    </div>
  )
}
