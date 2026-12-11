import type { ActivityEvent, DoubtView, NewDoubt, ParentReportSet, SchoolReport } from './core'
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

/** The people a file added, with their PINs, and the rows that were not added, by their place in the list sent. */
export interface ImportResult { added: IssuedPin[]; problems: { row: number; message: string }[] }
/** Adds teachers or students from the principal's file. With `check`, the server only checks the rows. */
export const importPeople = (people: NewPerson[], check = false) =>
  request<ImportResult>('/api/school/people/import', jsonBody('POST', check ? { people, check } : { people }))
/** New PINs for every student in a class. Their old PINs stop working, and they are signed out everywhere. */
export const newClassPins = (classId: string) =>
  request<{ issued: IssuedPin[] }>('/api/school/classes/' + encodeURIComponent(classId) + '/pins', { method: 'POST' })
/** This week's report for each family in a class, for its class teacher or the principal. */
export const parentReports = (classId: string) => request<ParentReportSet>('/api/school/parent-reports?classId=' + encodeURIComponent(classId))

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
/** With `confirm`, `answer` is the KuralVizhi explanation the teacher read, and every student chosen heard that explanation. */
export const answerDoubts = (ids: string[], answer: string, confirm = false) =>
  request<DoubtView[]>('/api/doubts/answer', jsonBody('POST', confirm ? { ids, answer, confirm } : { ids, answer }))
export const closeDoubts = (ids: string[]) => request<DoubtView[]>('/api/doubts/close', jsonBody('POST', { ids }))
export const markDoubtsSeen = (ids: string[]) => request<void>('/api/doubts/seen', jsonBody('POST', { ids }))
export const withdrawDoubt = (id: string) => request<void>('/api/doubts/' + encodeURIComponent(id), { method: 'DELETE' })
