'use client'

import { useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'

type User = { user_id: string; nome_azienda: string; email: string | null }
type Grant = { id: string; plan: string; kind: string; ends_at: string; revoked_at: string | null }
type Overview = {
  entitlement: { status: string; plan: string | null; source: string; conflicting_contracts: boolean }
  trial: { started_at: string | null; ends_at: string | null }
  contracts: { provider?: string; environment?: string; external_id?: string; subscription_id?: string; plan: string; status: string; period_end: string; revision: number }[]
  grants: Grant[]
  audit: { actor_id: string; grant_id: string; action: string; reason: string; recorded_at: string }[]
}
const date = (value: string | null) => value ? new Date(value).toLocaleString('it-IT') : '—'
const planName = (plan: string | null) => plan === 'ai' ? 'Pro' : plan === 'base' ? 'Base' : '—'

async function request(id: string, body?: object) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Accedi per continuare.')
  const response = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/saas/admin/accounts/${encodeURIComponent(id)}${body ? '/grants' : ''}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error(response.status === 403 ? 'Accesso amministrativo negato.' :
    response.status === 400 ? 'Controlla motivazione e data di fine.' :
    response.status === 404 ? 'Account o concessione non disponibili.' : 'Operazione non verificata. Riprova.')
  return response.json()
}

export default function SaasAdminPanel({ users, initialUserId = '' }: { users: User[]; initialUserId?: string }) {
  const [id, setId] = useState(initialUserId)
  const [overview, setOverview] = useState<Overview | null>(null)
  const [plan, setPlan] = useState('base')
  const [kind, setKind] = useState('manual')
  const [ends, setEnds] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const pending = useRef<{ key: string; operationId: string } | null>(null)
  async function run(action?: 'grant' | 'revoke', grantId?: string) {
    if (!id || busy) return
    setBusy(true)
    setMessage('')
    let applied = false
    try {
      if (action) {
        const body = action === 'grant' ? { action, reason: reason.trim(), plan, kind, endsAt: new Date(ends).toISOString() } :
          { action, reason: reason.trim(), grantId }
        const key = JSON.stringify({ id, body })
        if (pending.current?.key !== key) pending.current = { key, operationId: crypto.randomUUID() }
        await request(id, { ...body, operationId: pending.current.operationId })
        applied = true
        pending.current = null
        setReason('')
      }
      setOverview(await request(id))
      if (action) setMessage('Modifica registrata.')
    } catch (error) {
      setMessage(applied ? 'Modifica registrata. Ricarica la scheda per vedere il nuovo stato.' :
        error instanceof Error ? error.message : 'Stato temporaneamente non disponibile.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-label="Abbonamenti SaaS" className="mb-5 rounded-xl border border-gray-200 bg-white p-4 text-sm text-slate-900">
      <h2 className="font-semibold text-brand-navy">Abbonamenti SaaS</h2>
      <p className="mb-3 text-slate-600">Stato SaaS e concessioni amministrative. Ogni modifica richiede una motivazione ed è registrata dal backend.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1">Account
          <select className="rounded border px-2 py-1" value={id} disabled={busy} onChange={(e) => { setId(e.target.value); setOverview(null); setReason(''); setMessage('') }}>
            <option value="">Seleziona un utente</option>
            {users.map((u) => <option key={u.user_id} value={u.user_id}>{u.nome_azienda || u.email || u.user_id}</option>)}
          </select>
        </label>
        <button type="button" className="rounded border px-3 py-1" disabled={!id || busy} onClick={() => void run()}>Carica stato SaaS</button>
      </div>
      <p role="status" className="mt-2">{busy ? 'Aggiornamento…' : message}</p>
      {overview && (
        <div className="mt-3 grid gap-3">
          <p>Stato {overview.entitlement.status} · Piano {planName(overview.entitlement.plan)} · Origine {overview.entitlement.source}</p>
          <p>Trial dal {date(overview.trial.started_at)} al {date(overview.trial.ends_at)}</p>
          {overview.entitlement.conflicting_contracts && <p>Più contratti attivi. Verifica i provider prima di avviare un acquisto.</p>}
          <details open><summary className="cursor-pointer font-medium">Contratti e periodi</summary>
            {overview.contracts.length === 0 && <p>Nessun contratto.</p>}
            <ul>{overview.contracts.map((c) => <li key={`${c.environment || c.provider}:${c.subscription_id || c.external_id}`}>{c.environment || c.provider} · {planName(c.plan)} · {c.status} · fine periodo {date(c.period_end)} · revisione {c.revision}</li>)}</ul>
          </details>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run('grant') }}>
            <label className="grid gap-1">Piano<select className="rounded border px-2 py-1" value={plan} onChange={(e) => setPlan(e.target.value)}><option value="base">Base</option><option value="ai">Pro</option></select></label>
            <label className="grid gap-1">Tipo<select className="rounded border px-2 py-1" value={kind} onChange={(e) => setKind(e.target.value)}><option value="manual">Manuale</option><option value="promotion">Promozione gratuita</option><option value="extension">Proroga</option></select></label>
            <label className="grid gap-1">Valida fino al<input className="rounded border px-2 py-1" type="datetime-local" required value={ends} onChange={(e) => setEnds(e.target.value)} /></label>
            <label className="grid gap-1">Motivazione<input className="rounded border px-2 py-1" required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
            <button className="rounded bg-brand-teal px-3 py-1 text-white disabled:opacity-50" disabled={busy || !reason.trim() || !ends} type="submit">Aggiungi concessione</button>
          </form>
          <details open><summary className="cursor-pointer font-medium">Concessioni</summary>
            {overview.grants.length === 0 && <p>Nessuna concessione.</p>}
            <ul>{overview.grants.map((g) => <li key={g.id} className="py-1">{planName(g.plan)} · {g.kind} · fine {date(g.ends_at)}
              {g.revoked_at ? ` · revocata il ${date(g.revoked_at)}` : <> <button type="button" className="underline disabled:opacity-50" disabled={busy || !reason.trim()} onClick={() => void run('revoke', g.id)}>Revoca</button></>}
            </li>)}</ul>
          </details>
          <details><summary className="cursor-pointer font-medium">Cronologia amministrativa</summary>
            <p>Importi e dettagli delle fatture non sono esposti da questa vista.</p>
            <ul>{overview.audit.map((a) => <li key={a.grant_id + ':' + a.action}>{date(a.recorded_at)} · {a.action} · {a.reason} · amministratore {a.actor_id}</li>)}</ul>
          </details>
        </div>
      )}
    </section>
  )
}
