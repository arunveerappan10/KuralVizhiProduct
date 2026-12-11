import express from 'express'
import { z } from 'zod'
import {
  boardOutline, parentReport, questionMap, reportedQuestions, sessionTime, timeSaved, videoOutline, weekStart,
  type LessonActivity, type LessonSummary, type ParentReportSet, type PartOutline, type QuestionMap,
} from '../src/core'
import { canAnswer, canView, subjectOf } from '../src/auth/access'
import { classById, isStudent, isTeacher, studentGrade, type Account, type Student } from '../src/auth/accounts'
import type { ActivityStore } from './activity'
import type { DoubtStore } from './doubts'
import type { PeopleStore } from './people'
import type { SignInLimits } from './pins'
import { identifier } from './schema'
import { signedIn, signedInAs, type Sessions } from './session'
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
  sessions: Sessions
}) {
  const router = express.Router()
  const summaries = () => lessonSummaries(stores)
  // The principal's list says who has their own PIN. The PIN itself is never sent again.
  const listed = (person: Account): Account => {
    const pinIssuedAt = stores.people.pinIssuedAt(person.id)
    return pinIssuedAt ? { ...person, pinIssuedAt } : person
  }

  /** The parts of every board lesson and class video. */
  const lessonOutlines = () => new Map<string, PartOutline[]>([
    ...stores.lessons.list().map((lesson) => [lesson.id, boardOutline(lesson)] as const),
    ...(stores.videos?.list() ?? []).map((video) => [video.id, videoOutline(video)] as const),
  ])

  /** Where students asked the most in each lesson that has placed questions. */
  function questionMaps(lessons: LessonSummary[], activity: LessonActivity[]): QuestionMap[] {
    const outlines = lessonOutlines()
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
    // History of students who have left the school is not reported, and a teacher sees only their own classes.
    const students = new Map(stores.people.list().filter(isStudent)
      .filter((student) => account.role === 'admin' || account.classIds.includes(student.classId))
      .map((student): [string, Student] => [student.id, student]))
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
      .map((person) => {
        const { parentPhone: _parent, ...rest } = person as Student
        return { ...rest, phone: '' }
      }))
  })

  // The principal adds the teachers or students in a file. With `check`, the rows are only checked. Each person added
  // comes with their PIN, which the principal sees only in this response.
  const importSchema = z.object({ people: z.array(z.unknown()).min(1, 'The file has no rows to add.'), check: z.boolean().optional() }).strict()
  router.post('/school/people/import', express.json({ limit: '512kb' }), async (request, response) => {
    signedInAs(response, 'admin')
    const body = importSchema.safeParse(request.body)
    if (!body.success) throw new RequestError(400, body.error.issues[0].message)
    const { added, problems } = await stores.people.addMany(body.data.people, body.data.check)
    response.status(added.length ? 201 : 200).json({ added: added.map(({ person, pin }) => ({ person: listed(person), pin })), problems })
  })

  // New PINs for every student in a class, when the slips are lost. They are signed out everywhere.
  router.post('/school/classes/:classId/pins', async (request, response) => {
    signedInAs(response, 'admin')
    const issued = await stores.people.newClassPins(request.params.classId)
    for (const { person } of issued) stores.limits.clear(person.phone)
    response.json({ issued: issued.map(({ person, pin }) => ({ person: listed(person), pin })) })
  })

  // The weekly report for each family in a class, for its class teacher or the principal. It includes the number
  // each report goes to: a parent's, or the student's own.
  router.get('/school/parent-reports', (request, response) => {
    const account = signedIn(response)
    const classId = typeof request.query.classId === 'string' ? request.query.classId : ''
    const item = classById(classId)
    if (account.role === 'student' || (account.role === 'teacher' && account.classTeacherOf !== classId))
      throw new RequestError(403, 'Parent reports are for the class teacher and the principal.')
    if (!item) throw new RequestError(404, 'This class is not in the school.')
    const people = stores.people.list()
    const students = people.filter(isStudent).filter((student) => student.classId === classId)
      .sort((a, b) => a.name.localeCompare(b.name))
    // The lessons students of this class can open.
    const lessons = summaries().filter((lesson) => lesson.published && lesson.subjectId && lesson.grade === item.grade
      && (lesson.kind === 'board' || lesson.status === 'ready'))
    const outlines = lessonOutlines()
    const activity = stores.activity.list()
    const doubts = stores.doubts.list()
    const teacherNames = (id: string | undefined) => {
      const teacher = id ? stores.people.find(id) : undefined
      return teacher ? { name: teacher.name, nameTa: teacher.nameTa } : { name: 'Former teacher', nameTa: 'முன்னாள் ஆசிரியர்' }
    }
    const classTeacher = people.filter(isTeacher).find((teacher) => teacher.classTeacherOf === classId)
    const now = new Date()
    const set: ParentReportSet = {
      generatedAt: now.toISOString(), since: new Date(weekStart(now)).toISOString(), classId,
      ...(classTeacher ? { classTeacher: { name: classTeacher.name, nameTa: classTeacher.nameTa } } : {}),
      lessons,
      reports: students.filter((student) => studentGrade(student) === item.grade).map((student) => parentReport({
        student, lessons, outlines, teacherNames, now,
        records: activity.filter((record) => record.studentId === student.id),
        doubts: doubts.filter((doubt) => doubt.studentId === student.id),
      })),
    }
    response.json(set)
  })

  // A new teacher or student comes with their sign-in PIN, which the principal sees only in this response.
  router.post('/school/people', express.json({ limit: '8kb' }), async (request, response) => {
    signedInAs(response, 'admin')
    const { person, pin } = await stores.people.add(request.body)
    response.status(201).json({ person: listed(person), pin })
  })

  // A new PIN for someone who forgot theirs, or whose PIN others know. They are signed out everywhere. The principal
  // can give themselves their own PIN too; they stay signed in here, and are no longer a one-click demo account.
  router.post('/school/people/:id/pin', async (request, response) => {
    const account = signedInAs(response, 'admin')
    const { person, pin } = await stores.people.resetPin(request.params.id)
    stores.limits.clear(person.phone)
    if (person.id === account.id) stores.sessions.issue(request, response, person)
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
