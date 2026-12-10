import { useEffect, useState } from 'react'
import { accountById, type Account, type Role } from './accounts'

// The server keeps the session in a signed, HTTP-only cookie and checks it on every request.
// This browser remembers only which account was signed in, so the first screen can render at once.

const cacheKey = 'kuralvizhi.session'
const expiredEvent = 'kuralvizhi:session-expired'

function cachedAccount(): Account | null {
  try {
    const saved = localStorage.getItem(cacheKey)
    const accountId = saved ? (JSON.parse(saved) as { accountId?: string }).accountId : undefined
    return (accountId && accountById(accountId)) || null
  } catch {
    return null
  }
}

function remember(account: Account | null) {
  try {
    if (account) localStorage.setItem(cacheKey, JSON.stringify({ accountId: account.id }))
    else localStorage.removeItem(cacheKey)
  } catch {
    /* Without storage the session still works. The first screen waits for the server. */
  }
}

/** API helpers call this when the server answers 401, for example after the session expired. */
export function sessionExpired() {
  remember(null)
  window.dispatchEvent(new Event(expiredEvent))
}

export type SignInRequest = { accountId: string } | { role: Role; phone: string; code: string }

export class SignInError extends Error {
  constructor(public readonly status: number, message: string) { super(message) }
}

export function useSession() {
  const [account, setAccount] = useState<Account | null>(cachedAccount)
  // Until the server confirms the session, protected pages show a loading state.
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let active = true
    fetch('/api/session', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('Session check failed')
        const body = await response.json() as { account: Account | null }
        if (!active) return
        const confirmed = body.account ? accountById(body.account.id) ?? null : null
        remember(confirmed)
        setAccount(confirmed)
      })
      .catch(() => {
        // Without the server, keep the remembered account. Lesson requests will report the problem.
      })
      .finally(() => { if (active) setReady(true) })
    const sync = (event: StorageEvent) => { if (event.key === cacheKey) setAccount(cachedAccount()) }
    const expire = () => setAccount(null)
    window.addEventListener('storage', sync)
    window.addEventListener(expiredEvent, expire)
    return () => {
      active = false
      window.removeEventListener('storage', sync)
      window.removeEventListener(expiredEvent, expire)
    }
  }, [])

  return {
    account,
    ready,
    async signIn(request: SignInRequest): Promise<Account> {
      const response = await fetch('/api/session', {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request),
      })
      const body = await response.json().catch(() => ({})) as { account?: Account; error?: string }
      const next = body.account && accountById(body.account.id)
      if (!response.ok || !next) throw new SignInError(response.status, body.error || 'Could not sign in.')
      remember(next)
      setAccount(next)
      return next
    },
    async signOut() {
      await fetch('/api/session', { method: 'DELETE', cache: 'no-store' }).catch(() => undefined)
      remember(null)
      setAccount(null)
    },
  }
}
