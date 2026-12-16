'use client'

import { FormEvent, useCallback, useEffect, useState } from 'react'
import { Cpu, RefreshCw, ShieldAlert } from 'lucide-react'
import { supabase } from '@/lib/supabase'

type PlanLimit = { plan_code: string; enabled: boolean; monthly_request_limit: number | null; monthly_input_token_limit: number | null; monthly_output_token_limit: number | null; monthly_audio_seconds_limit: number | null; monthly_cost_limit_usd_micros: number | null; trial_total_request_limit: number | null; trial_total_audio_seconds_limit: number | null; trial_total_cost_limit_usd_micros: number | null }
type Snapshot = { available: boolean; estimatedCostUsdMicros: number; requests: number; inputTokens: number; outputTokens: number; audioSeconds: number; byProvider: { provider: string; model: string; requests: number; estimated_cost_usd_micros: number }[]; byPlan: { plan_code: string; requests: number; estimated_cost_usd_micros: number; audio_seconds: number }[]; topAccounts: { account_id: string; requests: number; estimated_cost_usd_micros: number }[]; limits: PlanLimit[]; control: { enforcement_enabled: boolean; hard_disabled: boolean; monthly_global_cost_cap_usd_micros: number | null } }

function dollars(micros: number | null | undefined) { return micros == null ? 'Senza limite' : `$${(micros / 1_000_000).toFixed(4)}` }
function shortAccount(id: string) { return `${id.slice(0, 8)}…${id.slice(-4)}` }
function positiveInt(value: FormDataEntryValue | null) { if (value == null || value === '') return null; const n = Number(value); return Number.isSafeInteger(n) && n >= 0 ? n : NaN }

export default function SaasAiPanel() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [daily, setDaily] = useState<Snapshot | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  const api = useCallback(async (path: string, init?: RequestInit) => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) throw new Error('Sessione scaduta. Accedi di nuovo.')
    const response = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/saas/admin/ai${path}`, {
      ...init, headers: { Authorization: `Bearer ${session.access_token}`, ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers },
      cache: 'no-store', signal: AbortSignal.timeout(12000),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(response.status === 403 ? 'Autorizzazione amministratore negata.' : body.code || 'Dati AI non disponibili.')
    return body
  }, [])

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const [month, today] = await Promise.all([
        api('') as Promise<Snapshot>,
        api(`?since=${encodeURIComponent(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z')}`) as Promise<Snapshot>,
      ])
      setSnapshot(month); setDaily(today)
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Dati AI non disponibili.'); setSnapshot(null); setDaily(null) }
    finally { setLoading(false) }
  }, [api])
  useEffect(() => { void load() }, [load])

  async function savePolicy(event: FormEvent<HTMLFormElement>, policy: PlanLimit) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const requests = positiveInt(form.get('requests'))
    const input = positiveInt(form.get('input'))
    const output = positiveInt(form.get('output'))
    const audio = positiveInt(form.get('audio'))
    const cost = positiveInt(form.get('cost'))
    const trialRequests = positiveInt(form.get('trialRequests'))
    const trialAudio = positiveInt(form.get('trialAudio'))
    const trialCost = positiveInt(form.get('trialCost'))
    if ([requests,input,output,audio,cost,trialRequests,trialAudio,trialCost].some(Number.isNaN)) { setError('Inserisci limiti numerici pari o superiori a zero.'); return }
    const nextEnabled = form.get('enabled') === 'on'
    if (nextEnabled && !policy.enabled && !window.confirm(`Attivare il limite configurato per ${policy.plan_code}?`)) return
    setBusy(true); setError('')
    try {
      await api('/policy', { method: 'PATCH', body: JSON.stringify({ plan: policy.plan_code, enabled: nextEnabled,
        monthlyRequests: requests, monthlyInputTokens: input, monthlyOutputTokens: output, monthlyAudioSeconds: audio,
        monthlyCostUsd: cost === null ? null : cost / 100, trialTotalRequests: trialRequests, trialTotalAudioSeconds: trialAudio,
        trialTotalCostUsd: trialCost === null ? null : trialCost / 100,
        enforcementEnabled: snapshot?.control.enforcement_enabled ?? false,
        hardDisabled: snapshot?.control.hard_disabled ?? false,
        globalCostUsd: snapshot?.control.monthly_global_cost_cap_usd_micros == null ? null : snapshot.control.monthly_global_cost_cap_usd_micros / 1_000_000 }) })
      await load()
    } catch (e) { setError(e instanceof Error ? e.message : 'Salvataggio non riuscito.') }
    finally { setBusy(false) }
  }

  async function updateGlobal(enforcementEnabled: boolean, hardDisabled: boolean, cap: number | null) {
    if (!snapshot) return
    if ((enforcementEnabled || hardDisabled) && !window.confirm('Confermi la modifica dei controlli globali AI?')) return
    setBusy(true); setError('')
    try {
      const current = snapshot.limits[0]
      await api('/policy', { method: 'PATCH', body: JSON.stringify({ plan: current.plan_code, enabled: current.enabled,
        monthlyRequests: current.monthly_request_limit, monthlyInputTokens: current.monthly_input_token_limit,
        monthlyOutputTokens: current.monthly_output_token_limit, monthlyAudioSeconds: current.monthly_audio_seconds_limit,
        monthlyCostUsd: current.monthly_cost_limit_usd_micros == null ? null : current.monthly_cost_limit_usd_micros / 1_000_000,
        trialTotalRequests: current.trial_total_request_limit,
        trialTotalAudioSeconds: current.trial_total_audio_seconds_limit,
        trialTotalCostUsd: current.trial_total_cost_limit_usd_micros == null ? null : current.trial_total_cost_limit_usd_micros / 1_000_000,
        enforcementEnabled, hardDisabled, globalCostUsd: cap }) })
      await load()
    } catch (e) { setError(e instanceof Error ? e.message : 'Salvataggio non riuscito.') }
    finally { setBusy(false) }
  }

  async function suspendAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const id = String(form.get('accountId') || '').trim()
    const suspended = form.get('suspended') === 'on'
    const limitsOverrideEnabled = form.get('limitsOverrideEnabled') === 'on'
    const reasonCode = String(form.get('reason') || '').trim() || null
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) { setError('Inserisci l’identificativo UUID dell’account.'); return }
    if (!window.confirm(`${suspended ? 'Sospendere' : 'Riattivare'} l’accesso AI per questo account?`)) return
    const accountValue = (name: string) => positiveInt(form.get(name))
    const monthlyRequests = accountValue('accountRequests'), monthlyInputTokens = accountValue('accountInput'), monthlyOutputTokens = accountValue('accountOutput')
    const monthlyAudioSeconds = accountValue('accountAudio'), monthlyCostUsd = accountValue('accountCost')
    const trialTotalRequests = accountValue('accountTrialRequests'), trialTotalAudioSeconds = accountValue('accountTrialAudio'), trialTotalCostUsd = accountValue('accountTrialCost')
    if ([monthlyRequests,monthlyInputTokens,monthlyOutputTokens,monthlyAudioSeconds,monthlyCostUsd,trialTotalRequests,trialTotalAudioSeconds,trialTotalCostUsd].some(Number.isNaN)) { setError('Inserisci limiti numerici pari o superiori a zero.'); return }
    setBusy(true); setError('')
    try { await api(`/accounts/${id}`, { method: 'PATCH', body: JSON.stringify({ suspended, reasonCode, limitsOverrideEnabled,
      monthlyRequests, monthlyInputTokens, monthlyOutputTokens, monthlyAudioSeconds,
      monthlyCostUsd: monthlyCostUsd === null ? null : monthlyCostUsd / 100,
      trialTotalRequests, trialTotalAudioSeconds, trialTotalCostUsd: trialTotalCostUsd === null ? null : trialTotalCostUsd / 100 }) }); await load() }
    catch (e) { setError(e instanceof Error ? e.message : 'Operazione non riuscita.') }
    finally { setBusy(false) }
  }

  return <div className="space-y-4">
    <div className="flex items-center justify-between"><div><h2 className="flex items-center gap-2 text-lg font-semibold text-brand-navy"><Cpu size={18}/>Consumi AI</h2><p className="text-sm text-slate-500">Costi stimati dal ledger PreviCloud, non importi fatturati dai provider.</p></div><button onClick={() => void load()} disabled={loading || busy} className="rounded-lg border px-3 py-2 text-sm"><RefreshCw size={15} className="inline mr-2"/>Aggiorna</button></div>
    {error && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{error}</div>}
    {!snapshot && !loading && <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">{error.includes('AI_ADMIN_UNAVAILABLE') ? 'La migration AI non è ancora applicata o il meter non è disponibile. Nessun dato viene stimato in assenza del ledger.' : 'Statistiche AI non disponibili: nessun valore è stato inventato.'}</div>}
    {snapshot && <>
      <div className="grid gap-3 sm:grid-cols-3">{[['Richieste mese',snapshot.requests],['Costo stimato oggi (UTC)',dollars(daily?.estimatedCostUsdMicros)],['Costo stimato mese',dollars(snapshot.estimatedCostUsdMicros)]].map(([label,value])=><div key={String(label)} className="rounded-2xl border bg-white p-4"><div className="text-xs text-slate-500">{label}</div><div className="mt-1 text-xl font-semibold text-brand-navy">{value}</div></div>)}</div>
      <div className="grid gap-3 sm:grid-cols-3"><div className="rounded-2xl border bg-white p-4"><div className="text-xs text-slate-500">Token input questo mese</div><div className="mt-1 text-xl font-semibold text-brand-navy">{snapshot.inputTokens.toLocaleString('it-IT')}</div></div><div className="rounded-2xl border bg-white p-4"><div className="text-xs text-slate-500">Token output questo mese</div><div className="mt-1 text-xl font-semibold text-brand-navy">{snapshot.outputTokens.toLocaleString('it-IT')}</div></div><div className="rounded-2xl border bg-white p-4"><div className="text-xs text-slate-500">Audio questo mese</div><div className="mt-1 text-xl font-semibold text-brand-navy">{Math.round(snapshot.audioSeconds/60)} min</div></div></div>
      <div className="rounded-2xl border bg-white p-4"><h3 className="font-semibold text-brand-navy">Per provider e modello</h3><div className="mt-3 space-y-2">{snapshot.byProvider.length ? snapshot.byProvider.map(row=><div key={`${row.provider}:${row.model}`} className="flex justify-between border-b pb-2 text-sm"><span>{row.provider} · {row.model} · {row.requests} richieste</span><span>{dollars(row.estimated_cost_usd_micros)}</span></div>) : <p className="text-sm text-slate-500">Nessun consumo registrato nel periodo.</p>}</div></div>
      <div className="rounded-2xl border bg-white p-4"><h3 className="font-semibold text-brand-navy">Per policy (Legacy separato)</h3><div className="mt-3 space-y-2">{snapshot.byPlan.length ? snapshot.byPlan.map(row=><div key={row.plan_code} className="flex justify-between border-b pb-2 text-sm"><span>{row.plan_code==='ai'?'Pro':row.plan_code==='trial'?'Trial':row.plan_code==='base'?'Base':'Legacy'} · {row.requests} richieste · {Math.round(row.audio_seconds/60)} min voce</span><span>{dollars(row.estimated_cost_usd_micros)}</span></div>) : <p className="text-sm text-slate-500">Nessun consumo registrato nel periodo.</p>}</div></div>
      <div className="rounded-2xl border bg-white p-4"><h3 className="font-semibold text-brand-navy">Account con costo stimato più alto</h3><div className="mt-3 space-y-2">{snapshot.topAccounts.map(row=><div key={row.account_id} className="flex justify-between text-sm"><span>{shortAccount(row.account_id)} · {row.requests} richieste</span><span>{dollars(row.estimated_cost_usd_micros)}</span></div>)}</div><p className="mt-2 text-xs text-slate-500">Gli identificativi sono abbreviati; nessuna email è esposta.</p></div>
      <div className="rounded-2xl border bg-white p-4"><h3 className="font-semibold text-brand-navy">Limiti e policy per piano</h3><p className="mb-4 text-xs text-slate-500">I limiti operano con enforcement globale attivo. Base non include AI; Pro e Trial hanno le soglie approvate. Gli account Legacy conservano l’accesso precedente e sono conteggiati separatamente, senza ricevere automaticamente limiti Pro.</p><div className="grid gap-3 lg:grid-cols-2">{snapshot.limits.map(policy=><form key={policy.plan_code} onSubmit={e=>void savePolicy(e,policy)} className="rounded-xl border p-3"><h4 className="font-medium capitalize text-brand-navy">{policy.plan_code==='ai'?'Pro':policy.plan_code}</h4><div className="mt-2 grid grid-cols-2 gap-2 text-xs"><label>Richieste/mese<input name="requests" type="number" min="0" defaultValue={policy.monthly_request_limit ?? ''} className="mt-1 w-full rounded border p-2"/></label><label>Token input/mese<input name="input" type="number" min="0" defaultValue={policy.monthly_input_token_limit ?? ''} className="mt-1 w-full rounded border p-2"/></label><label>Token output/mese<input name="output" type="number" min="0" defaultValue={policy.monthly_output_token_limit ?? ''} className="mt-1 w-full rounded border p-2"/></label><label>Secondi audio/mese<input name="audio" type="number" min="0" defaultValue={policy.monthly_audio_seconds_limit ?? ''} className="mt-1 w-full rounded border p-2"/></label><label>Budget USD/mese<input name="cost" type="number" min="0" step="0.01" defaultValue={policy.monthly_cost_limit_usd_micros == null ? '' : (policy.monthly_cost_limit_usd_micros/1_000_000).toFixed(2)} className="mt-1 w-full rounded border p-2"/></label><label className="flex items-center gap-2 pt-5"><input name="enabled" type="checkbox" defaultChecked={policy.enabled}/>Applica limite</label>{policy.plan_code==='trial'&&<><label>Richieste totali trial<input name="trialRequests" type="number" min="0" defaultValue={policy.trial_total_request_limit ?? ''} className="mt-1 w-full rounded border p-2"/></label><label>Secondi audio totali trial<input name="trialAudio" type="number" min="0" defaultValue={policy.trial_total_audio_seconds_limit ?? ''} className="mt-1 w-full rounded border p-2"/></label><label>Budget totale trial USD<input name="trialCost" type="number" min="0" step="0.01" defaultValue={policy.trial_total_cost_limit_usd_micros == null ? '' : (policy.trial_total_cost_limit_usd_micros/1_000_000).toFixed(2)} className="mt-1 w-full rounded border p-2"/></label></>}</div><button disabled={busy} className="mt-3 rounded-lg bg-brand-navy px-3 py-2 text-xs text-white disabled:opacity-50">Salva {policy.plan_code}</button></form>)}</div></div>
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4"><h3 className="flex items-center gap-2 font-semibold text-amber-950"><ShieldAlert size={16}/>Controlli globali</h3><p className="my-2 text-xs text-amber-900">L’attivazione del gate AI o l’interruttore di emergenza cambia il comportamento degli account. Non abilitarli senza approvazione commerciale.</p><GlobalControls snapshot={snapshot} busy={busy} onSave={updateGlobal}/></div>
      <form onSubmit={e=>void suspendAccount(e)} className="rounded-2xl border bg-white p-4"><h3 className="font-semibold text-brand-navy">Accesso e limiti AI per account</h3><p className="mt-1 text-xs text-slate-500">Inserisci l’UUID; i campi vuoti significano nessun limite personalizzato quando l’override è attivo. L’override non assegna capability AI a Base.</p><div className="mt-3 grid gap-2 sm:grid-cols-4"><input name="accountId" placeholder="UUID account" className="rounded-lg border px-3 py-2 text-sm sm:col-span-2"/><input name="reason" placeholder="Codice motivo (opzionale)" className="rounded-lg border px-3 py-2 text-sm"/><label className="flex items-center gap-2 text-sm"><input name="suspended" type="checkbox"/>Sospendi AI</label><label className="flex items-center gap-2 text-sm sm:col-span-2"><input name="limitsOverrideEnabled" type="checkbox"/>Usa limiti personalizzati</label>{[['accountRequests','Richieste/mese'],['accountInput','Token input/mese'],['accountOutput','Token output/mese'],['accountAudio','Secondi audio/mese'],['accountCost','Budget USD/mese'],['accountTrialRequests','Richieste totali trial'],['accountTrialAudio','Secondi audio totali trial'],['accountTrialCost','Budget totale trial USD']].map(([name,label])=><label key={name} className="text-xs">{label}<input name={name} type="number" min="0" step={String(name).toLowerCase().includes('cost')?'0.01':'1'} className="mt-1 w-full rounded border p-2"/></label>)}</div><button disabled={busy} className="mt-3 rounded-lg border px-3 py-2 text-sm">Applica controlli account</button></form>
    </>}
  </div>
}

function GlobalControls({ snapshot, busy, onSave }: { snapshot: Snapshot; busy: boolean; onSave: (enforcement: boolean, disabled: boolean, cap: number | null) => Promise<void> }) {
  const [cap, setCap] = useState(snapshot.control.monthly_global_cost_cap_usd_micros == null ? '' : (snapshot.control.monthly_global_cost_cap_usd_micros / 1_000_000).toFixed(2))
  const capValue = cap === '' ? null : Number(cap)
  return <div className="flex flex-wrap items-center gap-4 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={snapshot.control.enforcement_enabled} onChange={e=>void onSave(e.target.checked,snapshot.control.hard_disabled,capValue)}/>Verifica entitlement e limiti</label><label className="flex items-center gap-2"><input type="checkbox" checked={snapshot.control.hard_disabled} onChange={e=>void onSave(snapshot.control.enforcement_enabled,e.target.checked,capValue)}/>Sospensione globale</label><label>Tetto mensile stimato (USD)<input type="number" min="0" step="0.01" value={cap} onChange={e=>setCap(e.target.value)} className="ml-2 w-28 rounded border px-2 py-1"/></label><button disabled={busy} onClick={()=>void onSave(snapshot.control.enforcement_enabled,snapshot.control.hard_disabled,capValue)} className="rounded-lg border border-amber-400 px-3 py-2 text-xs">Salva controlli</button></div>
}
