'use client'

import { FormEvent, useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

type Promo = { id: string; code: string; status: string; discountKind: string; discountValue: number; uses: number; conversions: number }
type RewardConfig = { enabled: boolean; approvalState: string; kind: string | null; value: number | null; recipient: string | null; qualificationEvent: string; maxRewardsPerAccount: number; rollingWindowDays: number; expiryDays: number | null; plans: string[]; periods: string[] }
export default function SaasPromotionsPanel() {
  const [rows, setRows] = useState<Promo[]>([])
  const [reward, setReward] = useState<RewardConfig | null>(null)
  const [redemptions, setRedemptions] = useState<Record<string, unknown[]> | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const api = useCallback(async (path: string, init?: RequestInit) => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) throw new Error('Sessione non disponibile')
    const response = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/saas/admin/${path}`, {
      ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, ...init?.headers }, cache: 'no-store',
    })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(payload.code || 'Operazione non disponibile')
    return payload
  }, [])
  const refresh = useCallback(async () => {
    try {
      const [promos, config] = await Promise.all([api('promotions'), api('referrals/reward-config')])
      setRows(promos.promotions || []); setReward(config.config || null); setError('')
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Accesso admin non disponibile') }
  }, [api])
  useEffect(() => { void refresh() }, [refresh])
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true)
    const formElement = event.currentTarget
    try {
      const form = new FormData(formElement)
      const plans = form.getAll('plan').map(String)
      const periods = form.getAll('period').map(String)
      const duration = String(form.get('duration'))
      await api('promotions', { method: 'POST', body: JSON.stringify({
        code: String(form.get('code') || '').trim() ? String(form.get('code')).trim().toUpperCase() : undefined, discountKind: form.get('kind'), discountValue: Number(form.get('value')),
        plans, periods, duration, durationMonths: duration === 'repeating' ? Number(form.get('durationMonths')) : null,
        expiresAt: form.get('expiresAt') ? new Date(String(form.get('expiresAt'))).toISOString() : null, maxRedemptions: form.get('maxRedemptions') ? Number(form.get('maxRedemptions')) : null,
        perUserLimit: Number(form.get('perUserLimit')),
      }) })
      formElement.reset(); await refresh()
    } catch (e) { setError(e instanceof Error ? e.message : 'Creazione non riuscita') }
    finally { setBusy(false) }
  }
  async function showRedemptions(promo: Promo) {
    try { const result = await api(`promotions/${promo.id}/redemptions`); setRedemptions({ [promo.id]: result.redemptions || [] }) }
    catch (e) { setError(e instanceof Error ? e.message : 'Utilizzi non disponibili') }
  }
  async function setStatus(id: string, status: string) {
    try { await api(`promotions/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }); await refresh() }
    catch (e) { setError(e instanceof Error ? e.message : 'Aggiornamento non riuscito') }
  }
  return <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
    <h2 className="text-lg font-semibold">Codici promozionali (solo amministratori)</h2>
    <p className="mt-1 text-sm text-slate-600">I codici vengono creati disabilitati e applicabili solo al Checkout Stripe Test. L'autorizzazione è verificata dal backend.</p>
    <form onSubmit={create} className="mt-4 flex flex-wrap gap-2">
      <input name="code" placeholder="CODICE (facoltativo)" className="rounded border px-3 py-2" />
      <select name="kind" className="rounded border px-3 py-2"><option value="percent">Percentuale</option><option value="fixed">Importo centesimi</option></select>
      <input name="value" type="number" min="1" max="9590" required placeholder="Sconto" className="w-28 rounded border px-3 py-2" />
      <span className="w-full text-xs text-slate-500">Ambito</span>
      <label className="text-sm"><input type="checkbox" name="plan" value="base" defaultChecked /> Base</label><label className="text-sm"><input type="checkbox" name="plan" value="pro" defaultChecked /> Pro</label>
      <label className="text-sm"><input type="checkbox" name="period" value="monthly" defaultChecked /> Mensile</label><label className="text-sm"><input type="checkbox" name="period" value="annual" defaultChecked /> Annuale</label>
      <input name="expiresAt" type="datetime-local" aria-label="Scadenza" className="rounded border px-3 py-2" />
      <input name="maxRedemptions" type="number" min="1" placeholder="Utilizzi totali illimitati" className="rounded border px-3 py-2" />
      <input name="perUserLimit" type="number" min="1" max="100" defaultValue="1" aria-label="Limite per utente" className="w-36 rounded border px-3 py-2" />
      <select name="duration" className="rounded border px-3 py-2"><option value="once">Solo primo periodo</option><option value="repeating">Numero di mesi</option><option value="forever">Ricorrente</option></select>
      <input name="durationMonths" type="number" min="1" max="36" placeholder="mesi" className="w-24 rounded border px-3 py-2" />
      <button disabled={busy} className="rounded bg-brand-teal px-4 py-2 text-white disabled:opacity-50">Crea codice (inattivo)</button>
    </form>
    {error && <p role="status" className="mt-3 text-sm text-rose-700">{error}</p>}
    <div className="mt-4 space-y-2">{rows.map((row) => <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-sm">
      <span><code>{row.code}</code> · {row.discountKind === 'percent' ? `${row.discountValue}%` : `${row.discountValue} cent`} · {row.uses} utilizzi / {row.conversions} conversioni · {row.status}</span>
      <div className="flex gap-2"><button className="underline" onClick={() => void showRedemptions(row)}>Dettaglio utilizzi</button>{row.status === 'disabled' && <button className="underline" onClick={() => void setStatus(row.id, 'active')}>Attiva Test</button>}{row.status === 'active' && <button className="underline" onClick={() => void setStatus(row.id, 'disabled')}>Disattiva</button>}<button className="underline" onClick={() => void setStatus(row.id, 'revoked')}>Revoca</button></div>
    </div>)}</div>
    {redemptions && <div className="mt-3 rounded bg-slate-50 p-3 text-xs"><button className="mb-2 underline" onClick={() => setRedemptions(null)}>Chiudi dettagli</button>{Object.values(redemptions).flat().length ? Object.values(redemptions).flat().map((entry, index) => <pre key={index} className="overflow-auto border-t py-2">{JSON.stringify(entry, null, 2)}</pre>) : <p>Nessun utilizzo registrato.</p>}</div>}
    <div className="mt-6 border-t pt-4"><h3 className="font-semibold">Regola referral approvata</h3>
      <p className="mt-1 text-sm text-slate-600">€3 di credito per l’invitante dopo il primo pagamento valido e verificato del nuovo cliente; massimo 5 premi per utente in ogni finestra mobile di 365 giorni. Credito per abbonamenti futuri, non prelevabile né trasferibile. Google Play resta separato.</p>
      <p role="status" className="mt-2 text-sm">Qualificazione: {reward?.qualificationEvent || 'primo pagamento Stripe Test verificato'} · Stato: {reward?.approvalState || 'in attesa migration'} · Attivo: {reward?.enabled ? 'sì' : 'no'}</p>
    </div>
  </section>
}
