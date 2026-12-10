import type { ActivityEvent, SchoolReport } from './core'
import { sessionExpired } from './auth/session'

/** Lessons and viewing history the signed-in teacher or principal may see. */
export async function schoolReport(): Promise<SchoolReport> {
  const response = await fetch('/api/school/report', { cache: 'no-store' })
  if (response.status === 401) sessionExpired()
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}))
    throw new Error(problem.error || 'The class report could not be loaded.')
  }
  return response.json()
}

/** Reports study activity. A lost report only makes the history less complete, so failures are ignored. */
export function reportActivity(event: ActivityEvent, leavingPage = false) {
  void fetch('/api/activity', {
    method: 'POST', cache: 'no-store', keepalive: leavingPage,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(event),
  }).then((response) => { if (response.status === 401) sessionExpired() }).catch(() => undefined)
}
