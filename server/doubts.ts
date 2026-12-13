import { randomUUID } from 'node:crypto'
import { readFile, rename } from 'node:fs/promises'
import path from 'node:path'
import express from 'express'
import { z } from 'zod'
import { doubtGroupKey, teacherAnswerFor, type Doubt, type DoubtView, type LessonSummary, type TutorReply, type TutorRequest } from '../src/core'
import { canAnswer, canView } from '../src/auth/access'
import { currentClassId, isTeacher, type Account } from '../src/auth/accounts'
import type { PeopleStore } from './people'
import { identifier } from './schema'
import { signedIn, signedInAs } from './session'
import { RequestError, writeJsonFile } from './store'

// Students' questions for their teachers: questions a lesson could not answer, and questions a student chose to
// send. Teachers of the subject in the student's class answer them, and the student sees and hears the answer.

const fileName = 'doubts.json'
/** Beyond this many, the oldest answered questions are dropped. */
const maximumDoubts = 5000
/** How many questions one student can have waiting at once. */
export const waitingLimit = 20

function looksValid(item: unknown): item is Doubt {
  const doubt = item as Doubt
  return Boolean(doubt) && typeof doubt.id === 'string' && typeof doubt.studentId === 'string' && typeof doubt.classId === 'string'
    && typeof doubt.lessonId === 'string' && typeof doubt.question === 'string' && typeof doubt.askedAt === 'string'
    && typeof doubt.subjectId === 'string' && Number.isInteger(doubt.grade) && ['open', 'answered', 'closed'].includes(doubt.status)
}

function trim(doubts: Doubt[]): Doubt[] {
  const settled = doubts.filter((doubt) => doubt.status !== 'open').sort((a, b) => a.askedAt.localeCompare(b.askedAt))
  const dropped = new Set(settled.slice(0, doubts.length - maximumDoubts).map((doubt) => doubt.id))
  return doubts.filter((doubt) => !dropped.has(doubt.id)).slice(-maximumDoubts)
}

/** All questions, saved as one JSON file and changed one request at a time. */
export class DoubtStore {
  private pending: Promise<unknown> = Promise.resolve()

  private constructor(private readonly directory: string, private doubts: Doubt[]) {}

  static async open(directory: string): Promise<DoubtStore> {
    const file = path.join(directory, fileName)
    try {
      const saved: unknown = JSON.parse(await readFile(file, 'utf8'))
      if (!Array.isArray(saved)) throw new Error('The file does not hold a list.')
      // Questions saved when classes had sections, such as 9-A, belong to the standard's class.
      return new DoubtStore(directory, saved.filter(looksValid).map((doubt) => ({ ...doubt, classId: currentClassId(doubt.classId) })))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        // Keep a damaged file for inspection rather than overwriting it.
        const aside = path.join(directory, 'doubts.damaged-' + Date.now() + '.json')
        await rename(file, aside).catch(() => undefined)
        console.error('Student questions could not be read and were moved to ' + aside + '.', error instanceof Error ? error.message : '')
      }
      return new DoubtStore(directory, [])
    }
  }

  list(): Doubt[] {
    return this.doubts
  }

  /** Applies one change and saves it. Return the same list to leave the file untouched. */
  change<T>(update: (doubts: Doubt[]) => { doubts: Doubt[]; result: T }): Promise<T> {
    const work = this.pending.then(async () => {
      const { doubts, result } = update(this.doubts)
      if (doubts !== this.doubts) {
        const kept = doubts.length > maximumDoubts ? trim(doubts) : doubts
        await writeJsonFile(this.directory, fileName, kept)
        this.doubts = kept
      }
      return result
    })
    this.pending = work.catch(() => undefined)
    return work
  }

  /** Deletes a student's questions, when the principal removes them from the school. */
  forgetStudent(studentId: string): Promise<void> {
    return this.change((all) => {
      const kept = all.filter((doubt) => doubt.studentId !== studentId)
      return { doubts: kept.length === all.length ? all : kept, result: undefined }
    })
  }
}

const tidy = (value: string) => value.trim().replace(/\s+/gu, ' ')
const askSchema = z.object({
  lessonId: identifier,
  question: z.string().max(2000).transform(tidy).pipe(z.string().min(2, 'Ask a question.').max(500, 'Questions can be up to 500 characters.')),
  language: z.enum(['en', 'ta']),
  atMs: z.number().int().min(0).max(24 * 60 * 60 * 1000).optional(),
  reason: z.enum(['unanswered', 'student']),
  aiAnswer: z.string().max(8000).transform((value) => value.trim()).pipe(z.string().max(4000, 'The explanation is too long.')).optional(),
  followUpOf: identifier.optional(),
}).strict()
const ids = z.array(z.string().max(64)).min(1).max(100)
const answerSchema = z.object({
  ids,
  answer: z.string().max(8000).transform((value) => value.trim()).pipe(z.string().min(1, 'Write an answer.').max(4000, 'Answers can be up to 4000 characters.')),
  // The teacher agrees with KuralVizhi's explanation, sent as `answer` exactly as the teacher read it. Only the
  // students who heard that explanation can be chosen.
  confirm: z.boolean().optional(),
}).strict()
const idsSchema = z.object({ ids }).strict()

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body)
  if (!result.success) throw new RequestError(400, result.error.issues[0].message)
  return result.data
}

/**
 * The teacher's earlier answer to an alike question about this lesson, as a tutor reply, so a student hears it at once,
 * without asking the AI and without the question reaching the teacher again. A student hears only answers given in
 * their own class. Null when no teacher has answered an alike question.
 */
export function teacherReply(doubts: DoubtStore | undefined, account: Account, lessonId: string, request: TutorRequest): TutorReply | null {
  if (!doubts) return null
  const mine = account.role === 'student' ? doubts.list().filter((doubt) => doubt.classId === account.classId) : doubts.list()
  const found = teacherAnswerFor(mine, lessonId, request.question, request.language)
  if (!found?.answer) return null
  const tamil = request.language === 'ta'
  const lead = found.confirmed
    ? (tamil ? 'உங்கள் ஆசிரியர் சரிபார்த்த விளக்கம் இது. ' : 'Here is an explanation your teacher checked. ')
    : (tamil ? 'இந்தக் கேள்விக்கு உங்கள் ஆசிரியர் ஏற்கெனவே பதில் சொல்லியிருக்கிறார். ' : 'Your teacher has already answered this question. ')
  return { speech: lead + found.answer, display: found.answer, source: 'teacher', momentMs: null, fromTeacher: found.confirmed ? 'confirmed' : 'answered' }
}

/** The student who asked sees a question, teachers see the questions they can answer, and the principal sees all. */
function visibleTo(account: Account, doubt: Doubt): boolean {
  if (account.role === 'admin') return true
  if (account.role === 'student') return doubt.studentId === account.id
  return canAnswer(account, doubt)
}

/** /api/doubts: send, list, answer, close, mark as seen and withdraw students' questions. */
export function doubtRoutes(stores: { doubts: DoubtStore; people: PeopleStore; lessons: () => LessonSummary[] }) {
  const router = express.Router()

  function views(items: Doubt[]): DoubtView[] {
    const titles = new Map(stores.lessons().map((lesson) => [lesson.id, lesson.title]))
    const teachers = stores.people.list().filter(isTeacher)
    return items.map((doubt) => {
      const student = stores.people.find(doubt.studentId)
      const teacher = doubt.teacherId ? stores.people.find(doubt.teacherId) : undefined
      return {
        ...doubt,
        lessonTitle: titles.get(doubt.lessonId) || doubt.lessonTitle,
        studentName: student?.name ?? 'Former student',
        studentNameTa: student?.nameTa ?? 'முன்னாள் மாணவர்',
        ...(doubt.teacherId ? { teacherName: teacher?.name ?? 'Former teacher', teacherNameTa: teacher?.nameTa ?? 'முன்னாள் ஆசிரியர்' } : {}),
        teachers: teachers.filter((item) => canAnswer(item, doubt)).map(({ id, name, nameTa }) => ({ id, name, nameTa })),
      }
    })
  }

  /** The chosen questions, when the teacher can answer every one of them. */
  function answerable(account: Account, all: Doubt[], wanted: Set<string>): void {
    const chosen = all.filter((doubt) => wanted.has(doubt.id))
    if (chosen.length !== wanted.size || chosen.some((doubt) => !canAnswer(account, doubt)))
      throw new RequestError(404, 'Some of these questions could not be found.')
  }

  router.get('/doubts', (_request, response) => {
    const account = signedIn(response)
    const visible = stores.doubts.list().filter((doubt) => visibleTo(account, doubt))
      .sort((a, b) => b.askedAt.localeCompare(a.askedAt))
    response.json(views(visible))
  })

  router.post('/doubts', express.json({ limit: '16kb' }), async (request, response) => {
    const account = signedInAs(response, 'student')
    const body = parse(askSchema, request.body)
    const lesson = stores.lessons().find((item) => item.id === body.lessonId)
    if (!lesson || !canView(account, lesson) || !lesson.subjectId || lesson.grade === undefined)
      throw new RequestError(404, 'Lesson could not be found.')
    const { subjectId, grade } = lesson
    const key = doubtGroupKey(body)
    const { doubt, created } = await stores.doubts.change((all) => {
      const waiting = all.filter((item) => item.studentId === account.id && item.status === 'open')
      // Asking the same question again does not send it twice.
      const same = waiting.find((item) => doubtGroupKey(item) === key)
      if (same) return { doubts: all, result: { doubt: same, created: false } }
      if (body.followUpOf) {
        // A follow-up continues the student's own conversation about this lesson, after a reply to its latest question.
        const earlier = all.find((item) => item.id === body.followUpOf && item.studentId === account.id)
        if (!earlier || earlier.lessonId !== lesson.id) throw new RequestError(404, 'This question could not be found.')
        if (earlier.status === 'open') throw new RequestError(409, 'Wait for your teacher to reply before asking a follow-up.')
        if (all.some((item) => item.followUpOf === earlier.id))
          throw new RequestError(409, 'This conversation already has a newer question. Reload your questions.')
      }
      if (waiting.length >= waitingLimit)
        throw new RequestError(429, `You have ${waitingLimit} questions waiting for your teachers. Wait for some answers before sending more.`)
      const item: Doubt = {
        id: 'q-' + randomUUID().replace(/-/gu, '').slice(0, 12), studentId: account.id, classId: account.classId,
        lessonId: lesson.id, lessonKind: lesson.kind, lessonTitle: lesson.title, subjectId, grade,
        question: body.question, language: body.language, ...(body.atMs !== undefined ? { atMs: body.atMs } : {}),
        reason: body.reason, ...(body.aiAnswer ? { aiAnswer: body.aiAnswer } : {}), askedAt: new Date().toISOString(), status: 'open',
        ...(body.followUpOf ? { followUpOf: body.followUpOf } : {}),
      }
      return { doubts: [...all, item], result: { doubt: item, created: true } }
    })
    response.status(created ? 201 : 200).json(views([doubt])[0])
  })

  router.post('/doubts/answer', express.json({ limit: '32kb' }), async (request, response) => {
    const account = signedInAs(response, 'teacher')
    const { ids: chosen, answer, confirm } = parse(answerSchema, request.body)
    const wanted = new Set(chosen)
    const answeredAt = new Date().toISOString()
    const changed = await stores.doubts.change((all) => {
      answerable(account, all, wanted)
      // A teacher confirms only what they read, so every student chosen must have heard that same explanation.
      if (confirm && all.some((doubt) => wanted.has(doubt.id) && doubt.aiAnswer !== answer))
        throw new RequestError(409, 'Some of these students heard a different explanation. Reload the questions to read each one.')
      // A changed answer is new to the student again.
      const next = all.map((doubt): Doubt => {
        if (!wanted.has(doubt.id)) return doubt
        const { seenAt: _seen, confirmed: _confirmed, ...rest } = doubt
        return { ...rest, status: 'answered', answer, ...(confirm ? { confirmed: true } : {}), teacherId: account.id, answeredAt }
      })
      return { doubts: next, result: next.filter((doubt) => wanted.has(doubt.id)) }
    })
    response.json(views(changed))
  })

  router.post('/doubts/close', express.json({ limit: '16kb' }), async (request, response) => {
    const account = signedInAs(response, 'teacher')
    const wanted = new Set(parse(idsSchema, request.body).ids)
    const answeredAt = new Date().toISOString()
    const changed = await stores.doubts.change((all) => {
      answerable(account, all, wanted)
      const next = all.map((doubt): Doubt => {
        if (!wanted.has(doubt.id)) return doubt
        const { seenAt: _seen, answer: _answer, confirmed: _confirmed, ...rest } = doubt
        return { ...rest, status: 'closed', teacherId: account.id, answeredAt }
      })
      return { doubts: next, result: next.filter((doubt) => wanted.has(doubt.id)) }
    })
    response.json(views(changed))
  })

  router.post('/doubts/seen', express.json({ limit: '16kb' }), async (request, response) => {
    const account = signedInAs(response, 'student')
    const wanted = new Set(parse(idsSchema, request.body).ids)
    const seenAt = new Date().toISOString()
    await stores.doubts.change((all) => {
      let changed = false
      const next = all.map((doubt) => {
        if (!wanted.has(doubt.id) || doubt.studentId !== account.id || doubt.status === 'open' || doubt.seenAt) return doubt
        changed = true
        return { ...doubt, seenAt }
      })
      return { doubts: changed ? next : all, result: undefined }
    })
    response.sendStatus(204)
  })

  router.delete('/doubts/:id', async (request, response) => {
    const account = signedInAs(response, 'student')
    const id = request.params.id
    await stores.doubts.change((all) => {
      const doubt = all.find((item) => item.id === id && item.studentId === account.id)
      if (!doubt) throw new RequestError(404, 'This question could not be found.')
      if (doubt.status !== 'open') throw new RequestError(409, 'Your teacher has already replied to this question.')
      return { doubts: all.filter((item) => item !== doubt), result: undefined }
    })
    response.sendStatus(204)
  })

  return router
}
