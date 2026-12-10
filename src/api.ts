import type { Lesson, TutorReply, TutorRequest } from './core'
import { sessionExpired } from './auth/session'

/** A JSON request to the KuralVizhi server. Errors carry the server's message. */
export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, { cache: 'no-store', ...options })
  if (response.status === 401) sessionExpired()
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}))
    throw new Error(problem.error || 'The workspace could not complete this request.')
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

export const jsonBody = (method: string, body: unknown): RequestInit =>
  ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export function listLessons(): Promise<Lesson[]> {
  return request('/api/lessons')
}

export function saveLesson(lesson: Lesson): Promise<Lesson> {
  return request('/api/lessons/' + encodeURIComponent(lesson.id), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(lesson),
  })
}

export function deleteLesson(id: string): Promise<void> {
  return request('/api/lessons/' + encodeURIComponent(id), { method: 'DELETE' })
}

/**
 * The AI tutor's answer about a board lesson, for a question the lesson's saved explanations do not answer.
 * "off" when the server has no AI tutor, and "failed" when it could not answer now.
 */
export async function askLesson(id: string, question: TutorRequest): Promise<TutorReply | 'off' | 'failed'> {
  try {
    const response = await fetch('/api/lessons/' + encodeURIComponent(id) + '/ask', { cache: 'no-store', ...jsonBody('POST', question) })
    if (response.status === 401) sessionExpired()
    if (response.status === 503) return 'off'
    if (!response.ok) return 'failed'
    return await response.json() as TutorReply
  } catch {
    return 'failed'
  }
}
