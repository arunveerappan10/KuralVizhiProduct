import express from 'express'
import { z } from 'zod'
import { sessionTime, type LessonSummary } from '../src/core'
import { canView, subjectOf } from '../src/auth/access'
import type { ActivityStore } from './activity'
import { identifier } from './schema'
import { signedIn } from './session'
import { RequestError, type LessonStore } from './store'
import type { VideoStore } from './video/store'

const eventSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('open'), lessonId: identifier }).strict(),
  z.object({
    kind: z.literal('progress'), lessonId: identifier,
    timeMs: z.number().int().min(0).max(10 * 60 * 1000), positionMs: z.number().int().min(0).max(24 * 60 * 60 * 1000),
  }).strict(),
  z.object({ kind: z.literal('ask'), lessonId: identifier, question: z.string().trim().min(1).max(1000) }).strict(),
])

/** Viewing reports from students, and the class report for the principal and teachers. */
export function schoolRoutes(stores: { lessons: LessonStore; videos: VideoStore | null; activity: ActivityStore }) {
  const router = express.Router()

  function summaries(): LessonSummary[] {
    const board = stores.lessons.list().map((lesson): LessonSummary => ({
      id: lesson.id, kind: 'board', title: lesson.title, subject: lesson.subject, subjectId: subjectOf(lesson),
      grade: lesson.grade, teacherId: lesson.teacherId, published: lesson.published, isDemo: lesson.isDemo,
      createdAt: lesson.createdAt, durationMs: sessionTime(lesson),
    }))
    const videos = (stores.videos?.list() ?? []).map((video): LessonSummary => ({
      id: video.id, kind: 'video', title: video.title, subject: video.subject, subjectId: subjectOf(video),
      grade: video.grade, teacherId: video.teacherId, published: video.published, isDemo: false,
      createdAt: video.createdAt, durationMs: video.durationMs, status: video.status,
    }))
    return [...videos, ...board]
  }

  router.get('/school/report', (_request, response) => {
    const account = signedIn(response)
    if (account.role === 'student') throw new RequestError(403, 'Class reports are for teachers and the principal.')
    const lessons = summaries().filter((lesson) => canView(account, lesson))
    const visible = new Set(lessons.map((lesson) => lesson.id))
    response.json({
      generatedAt: new Date().toISOString(),
      lessons,
      activity: stores.activity.list().filter((record) => visible.has(record.lessonId)),
    })
  })

  router.post('/activity', express.json({ limit: '8kb' }), (request, response) => {
    const account = signedIn(response)
    const result = eventSchema.safeParse(request.body)
    if (!result.success) throw new RequestError(400, 'Invalid activity report.')
    // Teachers and the principal preview lessons without being counted as viewers.
    if (account.role !== 'student') {
      response.sendStatus(204)
      return
    }
    const lesson = summaries().find((item) => item.id === result.data.lessonId)
    if (!lesson || !canView(account, lesson)) throw new RequestError(404, 'Lesson could not be found.')
    stores.activity.record(account.id, result.data, lesson.durationMs)
    response.sendStatus(204)
  })

  return router
}
