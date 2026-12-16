'use client'

import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

type Usage = { available?: boolean; limitsEnabled?: boolean; requests?: number; requestsRemaining?: number | null; requestLimit?: number | null; periodResetAt?: string; periodLabel?: string; audioSeconds?: number; audioSecondsLimit?: number | null }

export default function AiUsageCard() {
  const [usage, setUsage] = useState<Usage | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    setError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return
      const response = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/ai/usage`, { headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store' })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.code === 'AI_USAGE_UNAVAILABLE' ? 'Utilizzo AI momentaneamente non disponibile.' : 'Non è stato possibile aggiornare l’utilizzo AI.')
      setUsage(body)
    } catch (e) { setError(e instanceof Error ? e.message : 'Utilizzo AI non disponibile.') }
  }, [])
  useEffect(() => { void load() }, [load])
  const reset = usage?.periodResetAt ? new Date(usage.periodResetAt).toLocaleDateString('it-IT') : null

  return <section className="mb-4 rounded-2xl border border-brand-border bg-white p-5 shadow-card" aria-label="Utilizzo AI">
    <h2 className="text-base font-semibold text-brand-navy">Utilizzo AI</h2>
    {error ? <p role="status" className="mt-2 text-sm text-amber-800">{error}</p> : !usage || !usage.available
      ? <p className="mt-2 text-sm text-brand-muted">Le funzioni AI dipendono dal piano attivo. Il contatore mensile non è ancora configurato.</p>
      : <><p className="mt-2 text-sm text-brand-muted">Hai usato {usage.requests ?? 0} richieste AI {usage.periodLabel || 'questo mese'}. La disponibilità dipende anche dai limiti del piano e dall&apos;uso vocale.</p>
        {usage.audioSecondsLimit != null && <p className="mt-1 text-sm text-brand-muted">{`Uso vocale: ${Math.floor((usage.audioSeconds || 0)/60)} min su ${Math.floor(usage.audioSecondsLimit/60)} min.`}</p>}
        {reset && <p className="mt-1 text-xs text-brand-muted">La disponibilità si rinnova il {reset}.</p>}
      </>}
  </section>
}
