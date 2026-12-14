'use client'

import { FormEvent, useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

type Promo = { id: string; code: string; status: string; discountKind: string; discountValue: number; uses: number; conversions: number }
type RewardConfig = { enabled: boolean; approvalState: string; kind: string | null; value: number | null; recipient: string | null; qualificationEvent: string; maxRewardsPerAccount: number; rollingWindowDays: number; expiryDays: number | null; plans: string[]; periods: string[] }
function readableApiError(error: unknown, fallback: string) {
  if (error instanceof TypeError || (error instanceof Error && /failed to fetch|networkerror|load failed/i.test(error.message))) {
    return 'Non riesco a raggiungere il backend (connessione o configurazione CORS). Verifica la connessione, aggiorna la pagina e riprova.'
  }
  const code = error instanceof Error ? error.message : ''
  const messages: Record<string, string> = {
    'Sessione non disponibile': 'La sessione è scaduta. Accedi di nuovo e riprova.',
    ADMIN_REQUIRED: 'Il tuo account non è autorizzato a gestire i codici promozionali.',
    UNAUTHORIZED: 'La sessione è scaduta. Accedi di nuovo e riprova.',
    INVALID_PROMOTION_STATUS: 'Stato promozione non valido. Aggiorna l’elenco e riprova.',
    PROMOTIONS_UNAVAILABLE: 'Il servizio promozioni non è momentaneamente disponibile. Riprova tra poco.',
    PROMOTION_NOT_FOUND: 'Il codice non è più disponibile. Aggiorna l’elenco.',
    revoked_immutable: 'Il codice è stato revocato e non può essere riattivato.',
  }
  return messages[code] || (code ? `Operazione non completata: ${code}.` : fallback)
}
export default function SaasPromotionsPanel() {
  const [rows, setRows] = useState<Promo[]>([])
  const [reward, setReward] = useState<RewardConfig | null>(null)
  const [redemptions, setRedemptions] = useState<Record<string, unknown[]> | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [kind, setKind] = useState<'percent' | 'fixed'>('percent')
  const api = useCallback(async (path: string, init?: RequestInit) => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) throw new Error('Sessione non disponibile')
    let response: Response
    try {
      response = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/saas/admin/${path}`, {
        ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, ...init?.headers }, cache: 'no-store',
      })
    } catch (error) {
      throw new Error(readableApiError(error, 'Servizio non raggiungibile. Riprova tra poco.'))
    }
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(readableApiError(new Error(payload.code || ''), 'Operazione non disponibile'))
    return payload
  }, [])
  const refresh = useCallback(async () => {
    try {
      const [promos, config] = await Promise.all([api('promotions'), api('referrals/reward-config')])
      setRows(promos.promotions || []); setReward(config.config || null); setError('')
    }
    catch (e) { setError(readableApiError(e, 'Accesso admin non disponibile')) }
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
      const selectedKind = String(form.get('kind')) as 'percent' | 'fixed'
      const rawValue = String(form.get('value') || '').trim()
      let discountValue: number
      if (selectedKind === 'fixed') {
        const normalizedEuros = rawValue.replace(',', '.')
        if (!/^\d+(\.\d{1,2})?$/.test(normalizedEuros)) {
          throw new Error('Inserisci l’importo in euro, con al massimo due decimali (es. 5 oppure 5,50).')
        }
        discountValue = Math.round(Number(normalizedEuros) * 100)
      } else {
        if (!/^\d+$/.test(rawValue)) throw new Error('Inserisci una percentuale intera, da 1 a 100.')
        discountValue = Number(rawValue)
      }
      if (!Number.isSafeInteger(discountValue) || discountValue <= 0) {
        throw new Error(selectedKind === 'fixed' ? 'L’importo deve essere almeno 0,01 €.' : 'La percentuale deve essere almeno 1%.')
      }
      if (selectedKind === 'percent' && discountValue > 100) throw new Error('La percentuale deve essere compresa tra 1 e 100.')
      if (selectedKind === 'fixed') {
        const prices = { base: { monthly: 399, annual: 3830 }, pro: { monthly: 999, annual: 9590 } } as const
        const exceedsSelectedPrice = plans.some((plan) => periods.some((period) => discountValue >= prices[plan as keyof typeof prices][period as 'monthly' | 'annual']))
        if (exceedsSelectedPrice) {
          throw new Error('Lo sconto deve essere inferiore al prezzo di tutte le combinazioni selezionate. Per esempio, 5 € non si applica a Base mensile: deselezionalo oppure riduci lo sconto.')
        }
      }
      await api('promotions', { method: 'POST', body: JSON.stringify({
        code: String(form.get('code') || '').trim() ? String(form.get('code')).trim().toUpperCase() : undefined, discountKind: selectedKind, discountValue,
        plans, periods, duration, durationMonths: duration === 'repeating' ? Number(form.get('durationMonths')) : null,
        expiresAt: form.get('expiresAt') ? new Date(String(form.get('expiresAt'))).toISOString() : null, maxRedemptions: form.get('maxRedemptions') ? Number(form.get('maxRedemptions')) : null,
        perUserLimit: Number(form.get('perUserLimit')),
      }) })
      formElement.reset(); await refresh()
      setKind('percent')
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Creazione non riuscita'
      setError(message === 'DISCOUNT_EXCEEDS_PRICE'
        ? 'Lo sconto deve essere inferiore al prezzo di tutte le combinazioni selezionate.'
        : message)
    }
    finally { setBusy(false) }
  }
  async function showRedemptions(promo: Promo) {
    try { const result = await api(`promotions/${promo.id}/redemptions`); setRedemptions({ [promo.id]: result.redemptions || [] }) }
    catch (e) { setError(readableApiError(e, 'Utilizzi non disponibili')) }
  }
  async function setStatus(id: string, status: string) {
    try { await api(`promotions/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }); await refresh() }
    catch (e) { setError(readableApiError(e, 'Aggiornamento non riuscito')) }
  }
  return <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
    <h2 className="text-lg font-semibold">Codici promozionali (solo amministratori)</h2>
    <p className="mt-1 text-sm text-slate-600">I codici vengono creati disabilitati e applicabili solo al Checkout Stripe Test. L'autorizzazione è verificata dal backend.</p>
    <form onSubmit={create} className="mt-4 flex flex-wrap gap-2">
      <input name="code" placeholder="CODICE (facoltativo)" className="rounded border px-3 py-2" />
      <select name="kind" value={kind} onChange={(event) => setKind(event.target.value as 'percent' | 'fixed')} className="rounded border px-3 py-2">
        <option value="percent">Sconto percentuale (%)</option><option value="fixed">Importo in euro (€)</option>
      </select>
      <label className="flex items-center gap-1 rounded border px-3 py-2">
        <input name="value" type="text" inputMode={kind === 'fixed' ? 'decimal' : 'numeric'} required placeholder={kind === 'fixed' ? 'es. 5 oppure 5,50' : 'es. 20'} aria-label={kind === 'fixed' ? 'Importo sconto in euro' : 'Percentuale di sconto'} className="w-32 outline-none" />
        <span className="text-slate-500">{kind === 'fixed' ? '€' : '%'}</span>
      </label>
      {kind === 'fixed' && <p className="w-full text-xs text-slate-500">Inserisci euro, non centesimi: 5 equivale a 5,00 €. L’importo deve essere inferiore al prezzo di ogni piano e periodo selezionato.</p>}
      <span className="w-full text-xs text-slate-500">Ambito</span>
      <label className="text-sm"><input type="checkbox" name="plan" value="base" defaultChecked /> Base</label><label className="text-sm"><input type="checkbox" name="plan" value="pro" defaultChecked /> Pro</label>
      <label className="text-sm"><input type="checkbox" name="period" value="monthly" defaultChecked /> Mensile</label><label className="text-sm"><input type="checkbox" name="period" value="annual" defaultChecked /> Annuale</label>
      <label className="flex flex-col gap-1 text-xs text-slate-600">Scadenza (facoltativa)
        <input name="expiresAt" type="datetime-local" aria-label="Scadenza" className="rounded border px-3 py-2 text-sm" />
      </label>
      <p className="w-full text-xs text-slate-500">La scadenza limita fino a quando il codice può essere usato; non cambia la durata dello sconto scelta sotto. Se resta vuota, il codice non scade e potrai disattivarlo o revocarlo manualmente.</p>
      <input name="maxRedemptions" type="number" min="1" placeholder="Utilizzi totali illimitati" className="rounded border px-3 py-2" />
      <input name="perUserLimit" type="number" min="1" max="100" defaultValue="1" aria-label="Limite per utente" className="w-36 rounded border px-3 py-2" />
      <select name="duration" className="rounded border px-3 py-2"><option value="once">Solo primo periodo</option><option value="repeating">Numero di mesi</option><option value="forever">Ricorrente</option></select>
      <input name="durationMonths" type="number" min="1" max="36" placeholder="mesi" className="w-24 rounded border px-3 py-2" />
      <button disabled={busy} className="rounded bg-brand-teal px-4 py-2 text-white disabled:opacity-50">Crea codice (inattivo)</button>
    </form>
    {error && <p role="status" className="mt-3 text-sm text-rose-700">{error}</p>}
    <div className="mt-4 space-y-2">{rows.map((row) => <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-sm">
      <span><code>{row.code}</code> · {row.discountKind === 'percent' ? `${row.discountValue}%` : `${(row.discountValue / 100).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`} · {row.uses} utilizzi / {row.conversions} conversioni · {row.status}</span>
      <div className="flex gap-2"><button className="underline" onClick={() => void showRedemptions(row)}>Dettaglio utilizzi</button>{row.status === 'disabled' && <button className="underline" onClick={() => void setStatus(row.id, 'active')}>Attiva Test</button>}{row.status === 'active' && <button className="underline" onClick={() => void setStatus(row.id, 'disabled')}>Disattiva</button>}{row.status !== 'revoked' && <button className="underline" onClick={() => void setStatus(row.id, 'revoked')}>Revoca</button>}</div>
    </div>)}</div>
    {redemptions && <div className="mt-3 rounded bg-slate-50 p-3 text-xs"><button className="mb-2 underline" onClick={() => setRedemptions(null)}>Chiudi dettagli</button>{Object.values(redemptions).flat().length ? Object.values(redemptions).flat().map((entry, index) => <pre key={index} className="overflow-auto border-t py-2">{JSON.stringify(entry, null, 2)}</pre>) : <p>Nessun utilizzo registrato.</p>}</div>}
    <div className="mt-6 border-t pt-4"><h3 className="font-semibold">Regola referral approvata</h3>
      <p className="mt-1 text-sm text-slate-600">€3 di credito per l’invitante dopo il primo pagamento valido e verificato del nuovo cliente; massimo 5 premi per utente in ogni finestra mobile di 365 giorni. Credito per abbonamenti futuri, non prelevabile né trasferibile. Google Play resta separato.</p>
      <p role="status" className="mt-2 text-sm">Qualificazione: {reward?.qualificationEvent || 'primo pagamento Stripe Test verificato'} · Stato: {reward?.approvalState || 'in attesa migration'} · Attivo: {reward?.enabled ? 'sì' : 'no'}</p>
    </div>
  </section>
}
