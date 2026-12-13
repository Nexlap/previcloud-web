import { createClient } from '@supabase/supabase-js'

const LOCAL_TEST_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '10.0.2.2', 'host.docker.internal'])

function isLocalTest(environment = process.env.PC_ENVIRONMENT ?? process.env.NEXT_PUBLIC_PC_ENVIRONMENT) {
  return environment === 'local-test'
}

export function assertLocalTestUrl(
  urlValue: string | undefined,
  environment = process.env.PC_ENVIRONMENT ?? process.env.NEXT_PUBLIC_PC_ENVIRONMENT,
) {
  if (!isLocalTest(environment)) return
  if (!urlValue) throw new Error('local-test richiede un URL di servizio locale.')

  let url: URL
  try {
    url = new URL(urlValue)
  } catch {
    throw new Error('URL non valido per local-test.')
  }

  if (!['http:', 'https:'].includes(url.protocol) || !LOCAL_TEST_HOSTS.has(url.hostname)) {
    throw new Error('local-test rifiuta URL non locali.')
  }
}

export function assertTestStripeKey(
  key: string | undefined,
  environment = process.env.PC_ENVIRONMENT ?? process.env.NEXT_PUBLIC_PC_ENVIRONMENT,
) {
  if (!isLocalTest(environment) || !key) return
  if (!/^(sk|rk)_test_/.test(key)) {
    throw new Error('local-test rifiuta chiavi Stripe diverse dalla modalità test.')
  }
}

export function assertExternalServiceDisabled(
  service: string,
  environment = process.env.PC_ENVIRONMENT ?? process.env.NEXT_PUBLIC_PC_ENVIRONMENT,
) {
  if (isLocalTest(environment)) {
    throw new Error(`Servizio esterno ${service} disabilitato in local-test.`)
  }
}

export function assertServerSupabaseTarget() {
  assertLocalTestUrl(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.PC_ENVIRONMENT ?? process.env.NEXT_PUBLIC_PC_ENVIRONMENT,
  )
}

export function createSafeSupabaseClient(
  url: string,
  key: string,
  options?: Parameters<typeof createClient>[2],
) {
  assertLocalTestUrl(url, process.env.PC_ENVIRONMENT ?? process.env.NEXT_PUBLIC_PC_ENVIRONMENT)
  assertLocalTestUrl(
    process.env.NEXT_PUBLIC_BACKEND_URL,
    process.env.PC_ENVIRONMENT ?? process.env.NEXT_PUBLIC_PC_ENVIRONMENT,
  )
  return createClient(url, key, options)
}
