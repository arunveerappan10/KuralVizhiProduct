import type { Lesson } from './core'
import { sessionExpired } from './auth/session'

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, { cache: 'no-store', ...options })
  if (response.status === 401) sessionExpired()
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}))
    throw new Error(problem.error || 'The workspace could not complete this request.')
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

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
