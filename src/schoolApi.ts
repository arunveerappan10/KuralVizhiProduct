import type { ActivityEvent, DoubtView, NewDoubt, SchoolReport } from './core'
import type { Account, NewPerson } from './auth/accounts'
import { sessionExpired } from './auth/session'
import { jsonBody, request } from './api'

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

/** A teacher or student with the sign-in PIN they were just given. The server shows the PIN only this once. */
export interface IssuedPin { person: Account; pin: string }

/** The principal gets everyone. A teacher gets the teachers and the students in their own classes. */
export const listPeople = () => request<Account[]>('/api/school/people')
export const addPerson = (person: NewPerson) => request<IssuedPin>('/api/school/people', jsonBody('POST', person))
/** A new PIN for a teacher or student. Their old PIN stops working, and they are signed out everywhere. */
export const resetPin = (id: string) => request<IssuedPin>('/api/school/people/' + encodeURIComponent(id) + '/pin', { method: 'POST' })
export const updatePerson = (id: string, person: NewPerson) => request<Account>('/api/school/people/' + encodeURIComponent(id), jsonBody('PUT', person))
export const removePerson = (id: string) => request<void>('/api/school/people/' + encodeURIComponent(id), { method: 'DELETE' })

const doubtsEvent = 'kuralvizhi:doubts-changed'

/** Tells open pages, such as the navigation badge, that questions changed. */
export function doubtsChanged() {
  window.dispatchEvent(new Event(doubtsEvent))
}

/** Calls back when questions change in this tab, and returns a function that stops listening. */
export function onDoubtsChanged(callback: () => void): () => void {
  window.addEventListener(doubtsEvent, callback)
  return () => window.removeEventListener(doubtsEvent, callback)
}

/** A student's own questions, the questions a teacher can answer, or every question for the principal. */
export const listDoubts = () => request<DoubtView[]>('/api/doubts')
export const sendDoubt = (doubt: NewDoubt) => request<DoubtView>('/api/doubts', jsonBody('POST', doubt))
/** With `confirm`, each student gets the KuralVizhi explanation they heard, now checked by the teacher. */
export const answerDoubts = (ids: string[], answer: string, confirm = false) =>
  request<DoubtView[]>('/api/doubts/answer', jsonBody('POST', confirm ? { ids, answer, confirm } : { ids, answer }))
export const closeDoubts = (ids: string[]) => request<DoubtView[]>('/api/doubts/close', jsonBody('POST', { ids }))
export const markDoubtsSeen = (ids: string[]) => request<void>('/api/doubts/seen', jsonBody('POST', { ids }))
export const withdrawDoubt = (id: string) => request<void>('/api/doubts/' + encodeURIComponent(id), { method: 'DELETE' })
