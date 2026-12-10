import { useEffect, useState } from 'react'
import type { Account, Role } from './accounts'

// The server keeps the session in a signed, HTTP-only cookie and checks it on every request.
// This browser remembers the signed-in account only so that the first screen can render at once.

const cacheKey = 'kuralvizhi.session'
const expiredEvent = 'kuralvizhi:session-expired'

/** The account the server last confirmed, when it has the fields every page reads. */
function cachedAccount(): Account | null {
  try {
    const saved = localStorage.getItem(cacheKey)
    const account = saved ? (JSON.parse(saved) as { account?: Account }).account : undefined
    const complete = account && typeof account.id === 'string' && typeof account.name === 'string' && typeof account.nameTa === 'string'
      && (account.role === 'admin' || (account.role === 'teacher' && Array.isArray(account.subjects) && Array.isArray(account.classIds))
        || (account.role === 'student' && typeof account.classId === 'string'))
    return complete ? account : null
  } catch {
    return null
  }
}

function remember(account: Account | null) {
  try {
    if (account) localStorage.setItem(cacheKey, JSON.stringify({ account }))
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
        const confirmed = body.account ?? null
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
      const next = body.account
      if (!response.ok || !next) throw new SignInError(response.status, body.error || 'Could not sign in.')
      remember(next)
      setAccount(next)
      return next
    },
    /** Asks the server to send a one-time code. In the demonstration it only checks that the number is registered. */
    async requestCode(role: Role, phone: string): Promise<void> {
      const response = await fetch('/api/session/code', {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role, phone }),
      })
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as { error?: string }
        throw new SignInError(response.status, body.error || 'Could not send a code.')
      }
    },
    async signOut() {
      await fetch('/api/session', { method: 'DELETE', cache: 'no-store' }).catch(() => undefined)
      remember(null)
      setAccount(null)
    },
  }
}
