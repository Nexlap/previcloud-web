'use client'

import { FormEvent, useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import SaasAdminPanel from '@/components/SaasAdminPanel'
import SaasPromotionsPanel from '@/components/SaasPromotionsPanel'
import { Activity, BadgePercent, CreditCard, LayoutDashboard, RefreshCw, Search, ShieldCheck, Users, UserRound } from 'lucide-react'

type Section = 'overview' | 'users' | 'subscriptions' | 'promotions' | 'referrals' | 'system'
type UserRow = { id: string; email: string | null; company: string | null; isAdmin: boolean; createdAt: string; status: string; plan: string | null; legacyPlan: string | null; source: string; accessEndsAt: string | null; trialEndsAt: string | null }
type Summary = {
  users: { total: number }
  trials: { total: number; active: number }
  subscriptions: { liveActive: number; testActive: number; baseActive: number; proActive: number; monthly: number; annual: number; pastDue: number; testPastDue: number }
  promotions: { total: number; active: number; paidRedemptions: number }
  referrals: { total: number; qualified: number; reversed: number; creditsAvailableCents: number; creditsRedeemedCents: number }
  revenue: { available: boolean; reason?: string }
}
type SubscriptionRow = { environment: string; account_id: string; subscription_id: string; plan: string; status: string; billing_period: string; period_start: string; period_end: string; first_paid_at: string | null; revision: number; cancel_at_period_end: boolean | null }
type ReferralRow = { invited_account: string; referrer_account: string | null; referral_code: string | null; status: string; created_at: string; qualified_at: string | null; rewards: { status: string; role: string | null; amountCents: number | null; createdAt: string }[]; remaining_credit_cents: number }
type ReferralReport = { total: number; qualified: number; reversed: number; claimsRejected: number; items: ReferralRow[] }
type SystemStatus = { backend: string; database: string; environment: string; flags: Record<string, boolean>; billingQueue: { testBillingEventsDead?: number; testBillingEventsRetry?: number; testBillingEventsProcessing?: number; testWorkerLeaseOwned?: boolean; testBillingRecentFailures?: { state: string; eventType: string; errorCode: string | null; receivedAt: string }[] } }

const sections: { id: Section; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Panoramica', icon: LayoutDashboard },
  { id: 'users', label: 'Utenti', icon: Users },
  { id: 'subscriptions', label: 'Abbonamenti', icon: CreditCard },
  { id: 'promotions', label: 'Promozioni', icon: BadgePercent },
  { id: 'referrals', label: 'Referral', icon: UserRound },
  { id: 'system', label: 'Sistema', icon: Activity },
]

function euro(cents: number) { return `€${(cents / 100).toFixed(2)}` }
function date(value: string | null | undefined) { return value ? new Date(value).toLocaleDateString('it-IT') : '—' }
function planLabel(value: string | null) { return value === 'ai' ? 'Pro' : value === 'base' ? 'Base' : '—' }
function shortId(value: string | null) { return value ? `${value.slice(0, 8)}…${value.slice(-4)}` : '—' }

export default function SaasControlCenter() {
  const [section, setSection] = useState<Section>('overview')
  const [summary, setSummary] = useState<Summary | null>(null)
  const [users, setUsers] = useState<UserRow[]>([])
  const [subscriptions, setSubscriptions] = useState<SubscriptionRow[]>([])
  const [referrals, setReferrals] = useState<ReferralReport | null>(null)
  const [system, setSystem] = useState<SystemStatus | null>(null)
  const [query, setQuery] = useState('')
  const [submittedQuery, setSubmittedQuery] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<UserRow | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const api = useCallback(async <T,>(path: string): Promise<T> => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) throw new Error('Sessione scaduta. Accedi di nuovo.')
    const response = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/saas/admin/${path}`, {
      headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store', signal: AbortSignal.timeout(12000),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(response.status === 403 ? 'Autorizzazione amministratore negata.' : body.code || 'Dati amministrativi non disponibili.')
    return body as T
  }, [])

  const postAdmin = useCallback(async (path: string, value: unknown): Promise<void> => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) throw new Error('Sessione scaduta. Accedi di nuovo.')
    const response = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/saas/admin/${path}`, {
      method: 'POST', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(value), cache: 'no-store', signal: AbortSignal.timeout(12000),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(response.status === 403 ? 'Autorizzazione amministratore negata.' : body.code || 'Operazione non disponibile.')
  }, [])

  const load = useCallback(async () => {
    if (section === 'promotions') return
    setLoading(true); setError('')
    try {
      if (section === 'overview') setSummary(await api<Summary>('dashboard'))
      if (section === 'users') {
        const result = await api<{ users: UserRow[] }>(`users?q=${encodeURIComponent(submittedQuery)}&page=${page}&pageSize=25`)
        setUsers(result.users || [])
      }
      if (section === 'subscriptions') {
        const result = await api<{ items: SubscriptionRow[] }>('subscriptions?limit=200')
        setSubscriptions(result.items || [])
      }
      if (section === 'referrals') setReferrals(await api<ReferralReport>('referrals/report?limit=100'))
      if (section === 'system') setSystem(await api<SystemStatus>('system'))
    } catch (e) { setError(e instanceof Error ? e.message : 'Errore di caricamento.') }
    finally { setLoading(false) }
  }, [api, page, section, submittedQuery])

  useEffect(() => { void load() }, [load])

  function search(event: FormEvent) { event.preventDefault(); setPage(1); setSubmittedQuery(query.trim()) }

  async function setTestCancellation(subscription: SubscriptionRow, cancelAtPeriodEnd: boolean) {
    const label = cancelAtPeriodEnd ? 'programmare la disdetta a fine periodo' : 'riattivare il rinnovo automatico'
    const reason = window.prompt(`Motivo per ${label} (${subscription.subscription_id})`)
    if (!reason?.trim()) return
    setLoading(true); setError('')
    try {
      await postAdmin(`subscriptions/${encodeURIComponent(subscription.subscription_id)}/test-cancellation`, {
        operationId: crypto.randomUUID(), cancelAtPeriodEnd, reason: reason.trim(),
      })
      await load()
    } catch (e) { setError(e instanceof Error ? e.message : 'Operazione non disponibile.') }
    finally { setLoading(false) }
  }

  return <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div><p className="text-xs font-semibold uppercase tracking-[.18em] text-brand-teal">PreviCloud · controllo</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-brand-navy">Amministrazione</h1>
        <p className="mt-1 text-sm text-slate-500">Dati SaaS e strumenti admin, protetti dall’account esistente.</p></div>
      <button onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Aggiorna</button>
    </header>
    <nav aria-label="Sezioni amministrazione" className="mb-6 flex gap-1 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5">
      {sections.map(item => { const Icon = item.icon; return <button key={item.id} onClick={() => { setSection(item.id); setError('') }} className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-sm transition ${section === item.id ? 'bg-brand-navy text-white' : 'text-slate-600 hover:bg-slate-100'}`}><Icon size={16} />{item.label}</button> })}
    </nav>
    {error && <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
    {loading && <p role="status" className="mb-4 text-sm text-slate-500">Caricamento dati…</p>}

    {section === 'overview' && summary && <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric title="Utenti" value={summary.users.total} caption="profili registrati" />
        <Metric title="Trial" value={`${summary.trials.active} / ${summary.trials.total}`} caption="attivi / complessivi" />
        <Metric title="Abbonamenti attivi" value={summary.subscriptions.liveActive + summary.subscriptions.testActive} caption={`Base ${summary.subscriptions.baseActive} · Pro ${summary.subscriptions.proActive}`} />
        <Metric title="Conversioni referral" value={summary.referrals.qualified} caption={`${summary.promotions.paidRedemptions} riscatto promo pagato`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Piani e periodo"><div className="grid grid-cols-2 gap-3"><Mini label="Base" value={summary.subscriptions.baseActive} /><Mini label="Pro" value={summary.subscriptions.proActive} /><Mini label="Mensili" value={summary.subscriptions.monthly} /><Mini label="Annuali" value={summary.subscriptions.annual} /></div><p className="mt-3 text-xs text-slate-500">Le disdette a fine periodo non sono registrate nello schema SaaS attuale.</p></Card>
        <Card title="Referral e credito"><div className="grid grid-cols-2 gap-3"><Mini label="Inviti" value={summary.referrals.total} /><Mini label="Credito disponibile" value={euro(summary.referrals.creditsAvailableCents)} /><Mini label="Credito utilizzato" value={euro(summary.referrals.creditsRedeemedCents)} /><Mini label="Premi reversi" value={summary.referrals.reversed} /></div></Card>
      </div>
      <Card title="Incassi SaaS"><p className="text-sm font-medium text-slate-800">Non disponibili nel database SaaS.</p><p className="mt-1 text-sm text-slate-500">Le migration persistono stato e conversioni, ma non l’importo verificato delle fatture. Non stimiamo gli incassi dal prezzo di listino.</p></Card>
    </div>}

    {section === 'users' && <div className="space-y-4">
      <Card title="Ricerca utenti"><form onSubmit={search} className="flex gap-2"><div className="relative flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={query} onChange={e => setQuery(e.target.value)} maxLength={120} placeholder="Email, azienda o ID account" className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-brand-teal" /></div><button className="rounded-xl bg-brand-navy px-4 text-sm font-medium text-white">Cerca</button></form></Card>
      <Card title={`${users.length} account nella pagina`}><div className="divide-y divide-slate-100">{users.map(u => <button key={u.id} onClick={() => setSelected(u)} className="flex w-full flex-wrap items-center justify-between gap-3 py-3 text-left hover:bg-slate-50"><span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-900">{u.company || u.email || shortId(u.id)}</span><span className="block truncate text-xs text-slate-500">{u.email || shortId(u.id)} · {shortId(u.id)}</span></span><span className="text-right text-xs text-slate-600">{u.status} · {planLabel(u.plan || u.legacyPlan)}{u.trialEndsAt ? ` · trial fino ${date(u.trialEndsAt)}` : ''}{u.isAdmin ? ' · admin' : ''}</span></button>)}</div><div className="mt-3 flex justify-end gap-2"><button disabled={page<=1} onClick={() => setPage(p=>p-1)} className="rounded-lg border px-3 py-1.5 text-xs disabled:opacity-40">Precedente</button><span className="px-2 py-2 text-xs text-slate-500">Pagina {page}</span><button disabled={users.length<25} onClick={() => setPage(p=>p+1)} className="rounded-lg border px-3 py-1.5 text-xs disabled:opacity-40">Successiva</button></div></Card>
      {selected && <div><div className="mb-2 flex items-center justify-between"><h2 className="font-semibold text-brand-navy">Gestione account · {selected.company || selected.email || shortId(selected.id)}</h2><button onClick={() => setSelected(null)} className="text-xs text-slate-500 underline">Chiudi</button></div><SaasAdminPanel key={selected.id} users={[{ user_id: selected.id, nome_azienda: selected.company || '', email: selected.email }]} initialUserId={selected.id} /></div>}
    </div>}

    {section === 'subscriptions' && <Card title="Stato abbonamenti"><p className="mb-4 text-xs text-slate-500">Live e Test sono separati. Le azioni disponibili riguardano esclusivamente Stripe Test e richiedono Billing Test attivo. Gli importi fattura non sono archiviati.</p><div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="border-b text-xs text-slate-500"><tr><th className="py-2">Ambiente</th><th>Piano</th><th>Stato</th><th>Periodo</th><th>Fine accesso</th><th>Account</th><th>Azioni</th></tr></thead><tbody className="divide-y divide-slate-100">{subscriptions.map((s,i)=><tr key={`${s.environment}:${s.subscription_id}:${i}`}><td className="py-2">{s.environment === 'stripe_test' ? 'Stripe Test' : 'Stripe Live'}</td><td>{planLabel(s.plan)} · {s.billing_period === 'annual' ? 'annuale' : 'mensile'}</td><td>{s.status}</td><td>{date(s.period_start)} – {date(s.period_end)}</td><td>{s.cancel_at_period_end == null ? 'non registrato' : s.cancel_at_period_end ? 'disdetta a fine periodo' : 'rinnovo previsto'}</td><td><button className="text-brand-teal underline" onClick={() => { setSection('users'); setQuery(s.account_id); setSubmittedQuery(s.account_id); setPage(1) }}>{shortId(s.account_id)}</button></td><td>{s.environment === 'stripe_test' && ['active','past_due','canceled'].includes(s.status) && Date.parse(s.period_end)>Date.now() && <button className="text-brand-teal underline" onClick={() => void setTestCancellation(s, !s.cancel_at_period_end)}>{s.cancel_at_period_end ? 'Ripristina rinnovo Test' : 'Disdici a fine periodo'}</button>}</td></tr>)}</tbody></table>{subscriptions.length===0&&<p className="py-8 text-center text-sm text-slate-500">Nessun abbonamento registrato.</p>}</div></Card>}

    {section === 'promotions' && <SaasPromotionsPanel />}

    {section === 'referrals' && referrals && <div className="space-y-4"><div className="grid gap-3 sm:grid-cols-4"><Metric title="Inviti" value={referrals.total} /><Metric title="Qualificati" value={referrals.qualified} /><Metric title="Stornati" value={referrals.reversed} /><Metric title="Claim respinti/scaduti" value={referrals.claimsRejected} /></div><Card title="Inviti recenti"><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="border-b text-xs text-slate-500"><tr><th className="py-2">Data</th><th>Codice</th><th>Referrer</th><th>Invitato</th><th>Stato</th><th>Premio</th><th>Credito residuo</th></tr></thead><tbody className="divide-y divide-slate-100">{referrals.items.map(item=><tr key={item.invited_account}><td className="py-2">{date(item.created_at)}</td><td><code>{item.referral_code || '—'}</code></td><td>{shortId(item.referrer_account)}</td><td>{shortId(item.invited_account)}</td><td>{item.status}</td><td>{item.rewards.map((r,i)=><span key={i} className="block">{r.status}{r.amountCents ? ` · ${euro(r.amountCents)}` : ''}</span>)}</td><td>{euro(item.remaining_credit_cents)}</td></tr>)}</tbody></table>{referrals.items.length===0&&<p className="py-8 text-center text-sm text-slate-500">Nessun invito registrato.</p>}</div><p className="mt-3 text-xs text-slate-500">Gli identificativi sono abbreviati; email e token referral non vengono esposti.</p></Card></div>}

    {section === 'system' && system && <div className="space-y-4"><Card title="Servizi"><div className="grid gap-3 sm:grid-cols-3"><Mini label="Backend" value={system.backend} /><Mini label="Database" value={system.database} /><Mini label="Ambiente" value={system.environment} /></div></Card><Card title="Flag runtime"><div className="grid gap-2 sm:grid-cols-2">{Object.entries(system.flags).map(([name,value])=><div key={name} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm"><span>{name}</span><span className={value?'font-medium text-emerald-700':'text-slate-500'}>{value?'attivo':'disabilitato'}</span></div>)}</div></Card><Card title="Coda Billing Test"><div className="grid gap-3 sm:grid-cols-4"><Mini label="In retry" value={system.billingQueue.testBillingEventsRetry ?? '—'} /><Mini label="Dead letter" value={system.billingQueue.testBillingEventsDead ?? '—'} /><Mini label="In lavorazione" value={system.billingQueue.testBillingEventsProcessing ?? '—'} /><Mini label="Worker lease" value={system.billingQueue.testWorkerLeaseOwned ? 'occupata':'libera'} /></div><p className="mt-3 text-xs text-slate-500">Nessun payload evento o messaggio interno viene mostrato.</p><div className="mt-3 border-t pt-3"><h3 className="text-xs font-medium text-slate-700">Errori Billing Test recenti</h3>{system.billingQueue.testBillingRecentFailures?.length ? <ul className="mt-2 space-y-1 text-xs text-slate-600">{system.billingQueue.testBillingRecentFailures.map((failure,index)=><li key={`${failure.receivedAt}-${index}`}>{date(failure.receivedAt)} · {failure.state} · {failure.eventType} · {failure.errorCode || 'codice non disponibile'}</li>)}</ul> : <p className="mt-1 text-xs text-slate-500">Nessun retry/dead letter registrato.</p>}</div></Card></div>}
  </div>
}

function Metric({ title, value, caption }: { title: string; value: string | number; caption?: string }) { return <div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">{title}</p><p className="mt-1 text-2xl font-semibold text-brand-navy">{value}</p>{caption&&<p className="mt-1 text-xs text-slate-500">{caption}</p>}</div> }
function Mini({ label, value }: { label: string; value: string | number }) { return <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-lg font-semibold text-slate-800">{value}</p></div> }
function Card({ title, children }: { title: string; children: React.ReactNode }) { return <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"><h2 className="mb-3 text-sm font-semibold text-brand-navy">{title}</h2>{children}</section> }
