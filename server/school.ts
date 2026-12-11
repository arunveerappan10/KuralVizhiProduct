import express from 'express'
import { z } from 'zod'
import {
  boardOutline, questionMap, reportedQuestions, sessionTime, timeSaved, videoOutline,
  type LessonActivity, type LessonSummary, type PartOutline, type QuestionMap,
} from '../src/core'
import { canAnswer, canView, subjectOf } from '../src/auth/access'
import { isStudent, type Account, type Student } from '../src/auth/accounts'
import type { ActivityStore } from './activity'
import type { DoubtStore } from './doubts'
import type { PeopleStore } from './people'
import type { SignInLimits } from './pins'
import { identifier } from './schema'
import { signedIn, signedInAs } from './session'
import { RequestError, type LessonStore } from './store'
import type { VideoStore } from './video/store'

const eventSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('open'), lessonId: identifier }).strict(),
  z.object({
    kind: z.literal('progress'), lessonId: identifier,
    timeMs: z.number().int().min(0).max(10 * 60 * 1000), positionMs: z.number().int().min(0).max(24 * 60 * 60 * 1000),
  }).strict(),
  z.object({
    kind: z.literal('ask'), lessonId: identifier, question: z.string().trim().min(1).max(1000),
    atMs: z.number().int().min(0).max(24 * 60 * 60 * 1000).optional(),
  }).strict(),
])

/** Every board lesson and class video, in the form the school report and students' questions use. */
export function lessonSummaries(stores: { lessons: LessonStore; videos: VideoStore | null }): LessonSummary[] {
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

/** Viewing reports from students, the class report for the principal and teachers, and the school's people. */
export function schoolRoutes(stores: {
  lessons: LessonStore; videos: VideoStore | null; activity: ActivityStore; people: PeopleStore; doubts: DoubtStore; limits: SignInLimits
}) {
  const router = express.Router()
  const summaries = () => lessonSummaries(stores)
  // The principal's list says who has their own PIN. The PIN itself is never sent again.
  const listed = (person: Account): Account => {
    const pinIssuedAt = stores.people.pinIssuedAt(person.id)
    return pinIssuedAt ? { ...person, pinIssuedAt } : person
  }

  /** Where students asked the most in each lesson that has placed questions. */
  function questionMaps(lessons: LessonSummary[], activity: LessonActivity[]): QuestionMap[] {
    const outlines = new Map<string, PartOutline[]>([
      ...stores.lessons.list().map((lesson) => [lesson.id, boardOutline(lesson)] as const),
      ...(stores.videos?.list() ?? []).map((video) => [video.id, videoOutline(video)] as const),
    ])
    const byLesson = new Map<string, LessonActivity[]>()
    for (const record of activity) {
      const list = byLesson.get(record.lessonId)
      if (list) list.push(record)
      else byLesson.set(record.lessonId, [record])
    }
    return lessons.flatMap((lesson) => {
      const map = questionMap(lesson.id, outlines.get(lesson.id) ?? [], byLesson.get(lesson.id) ?? [])
      return map ? [map] : []
    })
  }

  router.get('/school/report', (_request, response) => {
    const account = signedIn(response)
    if (account.role === 'student') throw new RequestError(403, 'Class reports are for teachers and the principal.')
    const lessons = summaries().filter((lesson) => canView(account, lesson))
    const byId = new Map(lessons.map((lesson) => [lesson.id, lesson]))
    // History of students who have left the school is not reported.
    const students = new Map(stores.people.list().filter(isStudent).map((student): [string, Student] => [student.id, student]))
    const activity = stores.activity.list().filter((record) => byId.has(record.lessonId) && students.has(record.studentId))
    // A teacher's time is saved on questions they would answer: their subjects, from students in their classes.
    const theirs = (subjectId: LessonSummary['subjectId'], classId: string) => account.role === 'admin' || (subjectId !== undefined && canAnswer(account, { subjectId, classId }))
    const now = new Date()
    response.json({
      generatedAt: now.toISOString(),
      lessons,
      // The latest questions of each record. The rest stay here, for the question maps and the week's count.
      activity: activity.map((record) => record.recent.length > reportedQuestions ? { ...record, recent: record.recent.slice(0, reportedQuestions) } : record),
      maps: questionMaps(lessons, activity),
      saved: timeSaved(
        activity.filter((record) => theirs(byId.get(record.lessonId)!.subjectId, students.get(record.studentId)!.classId)),
        stores.doubts.list().filter((doubt) => theirs(doubt.subjectId, doubt.classId)),
        now,
      ),
    })
  })

  // The principal sees everyone. A teacher sees the other teachers and the students in their own classes,
  // without phone numbers.
  router.get('/school/people', (_request, response) => {
    const account = signedIn(response)
    if (account.role === 'student') throw new RequestError(403, 'The school list is for teachers and the principal.')
    if (account.role === 'admin') {
      response.json(stores.people.list().map(listed))
      return
    }
    const classes = new Set(account.classIds)
    response.json(stores.people.list()
      .filter((person) => person.role === 'teacher' || (person.role === 'student' && classes.has(person.classId)))
      .map((person) => ({ ...person, phone: '' })))
  })

  // A new teacher or student comes with their sign-in PIN, which the principal sees only in this response.
  router.post('/school/people', express.json({ limit: '8kb' }), async (request, response) => {
    signedInAs(response, 'admin')
    const { person, pin } = await stores.people.add(request.body)
    response.status(201).json({ person: listed(person), pin })
  })

  // A new PIN for someone who forgot theirs, or whose PIN others know. They are signed out everywhere.
  router.post('/school/people/:id/pin', async (request, response) => {
    signedInAs(response, 'admin')
    const { person, pin } = await stores.people.resetPin(request.params.id)
    stores.limits.clear(person.phone)
    response.json({ person: listed(person), pin })
  })

  // The principal changes a teacher's or student's details, subjects or classes.
  router.put('/school/people/:id', express.json({ limit: '8kb' }), async (request, response) => {
    signedInAs(response, 'admin')
    response.json(listed(await stores.people.update(request.params.id, request.body)))
  })

  // A removed student's study history and questions are deleted. A removed teacher's lessons stay with the school.
  router.delete('/school/people/:id', async (request, response) => {
    signedInAs(response, 'admin')
    const person = await stores.people.remove(request.params.id)
    if (person.role === 'student') {
      stores.activity.forget(person.id)
      await stores.doubts.forgetStudent(person.id)
    }
    response.sendStatus(204)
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
