'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

type Referral = { code: string; link: string; invites: number; conversions: number; qualified: number; rewards: number; wallet?: { availableCents: number; pendingCents: number; reservedCents: number; redeemedCents: number; entries: { amountCents: number; status: string; createdAt: string; expiresAt: string | null }[] } }

export default function SaasReferralPanel() {
  const [data, setData] = useState<Referral | null>(null)
  const [message, setMessage] = useState('')
  useEffect(() => {
    let active = true
    void (async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return
      try {
        await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/saas/referrals/complete-signup`, {
          method: 'POST', headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store',
        })
        const response = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/saas/referrals/me`, {
          headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store',
        })
        if (!response.ok) throw new Error()
        const value = await response.json()
        if (active) setData(value)
      } catch { if (active) setMessage('Inviti temporaneamente non disponibili.') }
    })()
    return () => { active = false }
  }, [])
  async function share() {
    if (!data) return
    try {
      if (navigator.share) await navigator.share({ title: 'PreviCloud', url: data.link })
      else { await navigator.clipboard.writeText(data.link); setMessage('Link copiato.') }
    } catch { setMessage('Condivisione annullata.') }
  }
  return <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
    <h2 className="font-semibold text-brand-navy">Invita un collega</h2>
    <p className="mt-1 text-sm text-brand-muted">€3 di credito dopo il primo pagamento valido e verificato del nuovo cliente; massimo 5 premi ogni 365 giorni. Utilizzabile per abbonamenti futuri, non prelevabile né trasferibile. La sola registrazione non assegna credito.</p>
    {data ? <div className="mt-4 flex flex-wrap items-center gap-3">
      <code className="rounded bg-slate-100 px-3 py-2">{data.code}</code>
      <button onClick={share} className="rounded-lg bg-brand-teal px-4 py-2 text-sm font-medium text-white">Condividi link</button>
      <span className="text-sm text-slate-600">Inviti {data.invites} · Conversioni verificate {data.qualified} · Premi {data.rewards}</span>
      <div className="w-full text-sm text-slate-700" aria-label="Saldo e storico premi referral">
        <p>Credito referral disponibile: €{((data.wallet?.availableCents || 0) / 100).toFixed(2)} · In Checkout: €{((data.wallet?.reservedCents || 0) / 100).toFixed(2)} · Usato: €{((data.wallet?.redeemedCents || 0) / 100).toFixed(2)}</p>
        {data.wallet?.entries?.length ? <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">{data.wallet.entries.map((entry, index) => <li key={`${entry.createdAt}-${index}`}>€{(entry.amountCents / 100).toFixed(2)} · {entry.status}{entry.expiresAt ? ` · scade ${new Date(entry.expiresAt).toLocaleDateString('it-IT')}` : ''}</li>)}</ul> : <p className="mt-1 text-xs text-slate-500">Nessun premio registrato.</p>}
      </div>
    </div> : <p className="mt-3 text-sm text-slate-500">{message || 'Caricamento…'}</p>}
    {data && message && <p role="status" className="mt-2 text-sm">{message}</p>}
  </section>
}
