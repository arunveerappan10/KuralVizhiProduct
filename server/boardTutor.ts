import express from 'express'
import { sessionTime, type Lesson, type LessonSection } from '../src/core'
import { canView } from '../src/auth/access'
import { signedIn } from './session'
import { RequestError, type LessonStore } from './store'
import { teacherReply, type DoubtStore } from './doubts'
import { askSchema } from './video/routes'
import type { Tutor, TutorLesson } from './video/prompts'

// When a board lesson has no saved explanation for a question, the AI tutor explains it from the lesson's
// board states and the teacher's recorded words, and says when the explanation is its own.

const hasTamil = (text: string) => /[஀-௿]/u.test(text)

/** A board lesson in the shape the tutor reads: each board state as a part of the class, and the teacher's words. */
export function boardTutorLesson(lesson: Lesson): TutorLesson {
  const segments = [...lesson.segments].sort((a, b) => a.start - b.start)
  const end = sessionTime(lesson)
  // An explanation belongs to the board its binding names, or else to the board shown when it started.
  const boardOf = (segmentId: string, start: number) => {
    const bound = lesson.bindings.find((binding) => binding.segmentId === segmentId)?.snapshotId
    if (bound) return bound
    return [...lesson.snapshots].reverse().find((snapshot) => snapshot.at <= start)?.id ?? lesson.snapshots[0]?.id
  }
  const sections: LessonSection[] = lesson.snapshots.map((snapshot, index) => {
    const next = lesson.snapshots[index + 1]
    return {
      start: snapshot.at,
      end: Math.max(snapshot.at, next ? next.at : end),
      title: snapshot.label,
      titleTa: '',
      teacherSaid: segments.filter((segment) => boardOf(segment.id, segment.start) === snapshot.id).map((segment) => segment.text).join(' '),
      board: snapshot.objects.length
        ? snapshot.objects.map((object) => (object.description && object.description !== object.label ? `${object.label} (${object.description})` : object.label)).join('; ')
        : 'The board is empty.',
      frameId: '',
      explanation: '',
    }
  })
  return {
    kind: 'board',
    title: lesson.title,
    subject: lesson.subject,
    language: lesson.language,
    durationMs: end,
    transcript: segments.map((segment) => ({ start: segment.start, end: segment.end, text: segment.text })),
    notes: {
      title: lesson.title, subject: lesson.subject, summary: '', summaryTa: '', sections,
      concepts: lesson.concepts.map((concept) => ({ term: concept.label, termTa: concept.aliases.find(hasTamil) ?? '', meaning: '' })),
      gaps: [], questions: { en: [], ta: [] },
    },
  }
}

/**
 * POST /api/lessons/:id/ask: the AI tutor's answer about a board lesson the account can see, or the teacher's answer
 * when the teacher has already answered an alike question about it.
 */
export function boardTutorRoutes(stores: { lessons: LessonStore; tutor: Tutor | null; doubts?: DoubtStore }) {
  const router = express.Router()
  router.post('/lessons/:id/ask', express.json({ limit: '128kb' }), async (request, response) => {
    const account = signedIn(response)
    const lesson = stores.lessons.find(request.params.id)
    if (!lesson || !canView(account, lesson)) throw new RequestError(404, 'Lesson could not be found.')
    const result = askSchema.safeParse(request.body)
    if (!result.success) throw new RequestError(400, 'Invalid request. ' + result.error.issues[0].message)
    const answered = teacherReply(stores.doubts, account, lesson.id, result.data)
    if (answered) return void response.json(answered)
    if (!stores.tutor) throw new RequestError(503, 'The AI tutor is off on this server.')
    try {
      response.json(await stores.tutor.answer(boardTutorLesson(lesson), result.data))
    } catch (error) {
      console.error('Tutor request for a board lesson failed:', error instanceof Error ? error.message : error)
      throw new RequestError(502, 'The AI tutor could not answer just now.')
    }
  })
  return router
}
