import type { Language, SubjectId, TutorReply, TutorRequest, VideoLesson } from './core'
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

const json = (method: string, body: unknown): RequestInit =>
  ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export const videoUrl = (id: string) => `/api/videos/${encodeURIComponent(id)}/media`
export const frameUrl = (id: string, frameId: string) => `/api/videos/${encodeURIComponent(id)}/frames/${encodeURIComponent(frameId)}.jpg`

/** An empty list when the server has class videos turned off, as on the Vercel demo. */
export async function listVideos(): Promise<VideoLesson[]> {
  const response = await fetch('/api/videos', { cache: 'no-store' })
  if (response.status === 404) return []
  if (response.status === 401) sessionExpired()
  if (!response.ok) throw new Error('Class videos could not be loaded.')
  return response.json()
}

export const getVideo = (id: string) => request<VideoLesson>('/api/videos/' + encodeURIComponent(id))
export const updateVideo = (id: string, changes: { title?: string; subjectId?: SubjectId; grade?: number; published?: boolean }) =>
  request<VideoLesson>('/api/videos/' + encodeURIComponent(id), json('PATCH', changes))
export const deleteVideo = (id: string) => request<void>('/api/videos/' + encodeURIComponent(id), { method: 'DELETE' })
export const retryVideo = (id: string) => request<VideoLesson>('/api/videos/' + encodeURIComponent(id) + '/retry', { method: 'POST' })
export const askVideo = (id: string, question: TutorRequest) =>
  request<TutorReply>('/api/videos/' + encodeURIComponent(id) + '/ask', json('POST', question))
export interface TutorStatus { ai: boolean; provider: string | null; model: string | null; speech: string }
export const tutorStatus = () => request<TutorStatus>('/api/tutor')

/** Uploads with progress, which fetch cannot report. */
export function uploadVideo(file: File, details: { title: string; subjectId: SubjectId; grade: number; language: Language },
  onProgress: (fraction: number) => void): { done: Promise<VideoLesson>; cancel: () => void } {
  const xhr = new XMLHttpRequest()
  const done = new Promise<VideoLesson>((resolve, reject) => {
    const query = new URLSearchParams({ ...details, grade: String(details.grade) })
    xhr.open('POST', '/api/videos?' + query)
    xhr.setRequestHeader('Content-Type', file.type || 'video/mp4')
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(event.loaded / event.total) }
    xhr.onload = () => {
      let body: { error?: string } & Partial<VideoLesson> = {}
      try { body = JSON.parse(xhr.responseText) } catch { /* A proxy can answer with HTML. */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as VideoLesson)
      else reject(new Error(body.error || 'The upload failed. Check the connection and try again.'))
    }
    xhr.onerror = () => reject(new Error('The upload failed. Check the connection and try again.'))
    xhr.onabort = () => reject(new Error('The upload was cancelled.'))
    xhr.send(file)
  })
  return { done, cancel: () => xhr.abort() }
}
