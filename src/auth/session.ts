import { useEffect, useState } from 'react'
import { accountById, type Account } from './accounts'

// The demonstration session lives in this browser only. A real deployment would keep the session
// on the server in an HTTP-only cookie, and every API route would check the signed-in role.

const storageKey = 'kuralvizhi.session'

export function readSession(): Account | null {
  try {
    const saved = localStorage.getItem(storageKey)
    if (!saved) return null
    const { accountId } = JSON.parse(saved) as { accountId?: string }
    return (accountId && accountById(accountId)) || null
  } catch {
    return null
  }
}

export function useSession() {
  const [account, setAccount] = useState<Account | null>(readSession)
  useEffect(() => {
    // Signing in or out in another tab applies here too.
    const sync = (event: StorageEvent) => { if (event.key === storageKey) setAccount(readSession()) }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  return {
    account,
    signIn(next: Account) {
      try {
        localStorage.setItem(storageKey, JSON.stringify({ accountId: next.id, signedInAt: new Date().toISOString() }))
      } catch {
        /* Without storage the session lasts until the page closes. */
      }
      setAccount(next)
    },
    signOut() {
      try {
        localStorage.removeItem(storageKey)
      } catch {
        /* Nothing was stored. */
      }
      setAccount(null)
    },
  }
}
