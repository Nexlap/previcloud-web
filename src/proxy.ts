import { createServerClient } from '@supabase/ssr'
import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { assertLocalTestUrl } from '@/lib/localTestSafety'

export async function proxy(request: NextRequest) {
  assertLocalTestUrl(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.PC_ENVIRONMENT ?? process.env.NEXT_PUBLIC_PC_ENVIRONMENT,
  )
  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()

  if (!user && (
    request.nextUrl.pathname.startsWith('/dashboard') ||
    request.nextUrl.pathname === '/admin' || request.nextUrl.pathname.startsWith('/admin/') ||
    request.nextUrl.pathname === '/benvenuto' ||
    request.nextUrl.pathname === '/scarica'
  )) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.searchParams.set('next', request.nextUrl.pathname)
    return NextResponse.redirect(url)
  }

  if (user && (request.nextUrl.pathname.startsWith('/dashboard/admin') || request.nextUrl.pathname === '/admin' || request.nextUrl.pathname.startsWith('/admin/'))) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('is_admin')
      .eq('id', user.id)
      .single()
    if (!profile?.is_admin) {
      const url = request.nextUrl.clone()
      url.pathname = '/dashboard'
      return NextResponse.redirect(url)
    }
  }

  return supabaseResponse
}

export { proxy as middleware }

export const config = {
  matcher: ['/dashboard/:path*', '/admin/:path*', '/benvenuto', '/scarica'],
}
