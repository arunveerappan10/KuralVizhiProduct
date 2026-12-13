import express, { type Response } from 'express'
import { z } from 'zod'
import { subjectIds, subjectName } from '../../src/core'
import { canEdit, canFile, canView, subjectOf } from '../../src/auth/access'
import { signedIn, signedInAs } from '../session'
import { RequestError } from '../store'
import { whisperModel } from './transcribe'
import { acceptedMediaTypes, type VideoStore } from './store'
import { teacherReply, type DoubtStore } from '../doubts'

const language = z.enum(['en', 'ta'])
const text = (max: number) => z.string().max(max).transform((value) => value.trim())
const grade = z.number().int().min(1).max(12)

export const askSchema = z.object({
  question: z.string().min(1).max(1000).refine((value) => Boolean(value.trim()), 'Ask a question.'),
  language,
  history: z.array(z.object({ role: z.enum(['student', 'tutor']), text: z.string().max(4000) })).max(40).default([]),
  atMs: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
})

const updateSchema = z.object({
  title: text(120).optional(),
  subjectId: z.enum(subjectIds).optional(),
  grade: grade.optional(),
  published: z.boolean().optional(),
}).strict()

const uploadSchema = z.object({
  title: text(120).default(''),
  subjectId: z.enum(subjectIds).optional(),
  grade: z.coerce.number().pipe(grade).optional(),
  language: language.default('en'),
})

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body)
  if (!result.success) throw new RequestError(400, 'Invalid request. ' + result.error.issues[0].message)
  return result.data
}

/**
 * Class-video routes under /api. Media files are served with range support so the player can seek. With the students'
 * questions, a question a teacher has already answered gets that answer without asking the AI.
 */
export function videoRoutes(store: VideoStore, doubts?: DoubtStore) {
  const router = express.Router()

  /** A video the signed-in account may see. Others get the same answer as a missing video. */
  function visible(response: Response, id: string) {
    const account = signedIn(response)
    const lesson = store.get(id)
    if (!canView(account, lesson)) throw new RequestError(404, 'Class video could not be found.')
    return { account, lesson }
  }

  function editable(response: Response, id: string) {
    const found = visible(response, id)
    if (!canEdit(found.account, found.lesson)) throw new RequestError(403, 'Only a teacher of this subject can change this video.')
    return found
  }

  router.get('/tutor', (_request, response) => {
    const tutor = store.tutorInfo()
    response.json({ ai: Boolean(tutor), provider: tutor?.provider ?? null, model: tutor?.model ?? null, speech: whisperModel() })
  })
  router.get('/videos', (_request, response) => {
    const account = signedIn(response)
    response.json(store.list().filter((lesson) => canView(account, lesson)))
  })
  router.post('/videos', async (request, response) => {
    const account = signedInAs(response, 'teacher')
    const mime = (request.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (!acceptedMediaTypes.includes(mime)) throw new RequestError(415, 'Upload an MP4, WebM, MOV or MKV video, or an audio recording.')
    const query = parse(uploadSchema, request.query)
    if (!canFile(account, query.subjectId, query.grade)) throw new RequestError(403, 'Choose one of your own subjects and classes for this video.')
    const lesson = await store.create(request, {
      ...query, subject: query.subjectId ? subjectName(query.subjectId) : '', teacherId: account.id, mime,
    })
    response.status(202).json(lesson)
  })
  router.get('/videos/:id', (request, response) => { response.json(visible(response, request.params.id).lesson) })
  router.patch('/videos/:id', express.json({ limit: '16kb' }), async (request, response) => {
    const { account, lesson } = editable(response, request.params.id)
    const changes = parse(updateSchema, request.body)
    if (!canFile(account, changes.subjectId ?? subjectOf(lesson), changes.grade ?? lesson.grade))
      throw new RequestError(403, 'Choose one of your own subjects and classes for this video.')
    response.json(await store.update(lesson.id, { ...changes, ...(changes.subjectId ? { subject: subjectName(changes.subjectId) } : {}) }))
  })
  router.delete('/videos/:id', async (request, response) => {
    await store.delete(editable(response, request.params.id).lesson.id)
    response.sendStatus(204)
  })
  router.post('/videos/:id/retry', (request, response) => {
    response.status(202).json(store.retry(editable(response, request.params.id).lesson.id))
  })
  router.post('/videos/:id/ask', express.json({ limit: '128kb' }), async (request, response) => {
    const { account, lesson } = visible(response, request.params.id)
    const asked = parse(askSchema, request.body)
    response.json(teacherReply(doubts, account, lesson.id, asked) ?? await store.answer(lesson.id, asked))
  })
  router.get('/videos/:id/media', (request, response, next) => {
    const { lesson } = visible(response, request.params.id)
    response.set('Cache-Control', 'private, max-age=3600')
    response.sendFile(store.mediaFile(lesson.id), (error) => { if (error && !response.headersSent) next(error) })
  })
  router.get('/videos/:id/frames/:frame', (request, response, next) => {
    const { lesson } = visible(response, request.params.id)
    const frame = request.params.frame.replace(/\.jpg$/, '')
    response.set('Cache-Control', 'private, max-age=3600')
    response.sendFile(store.frameFile(lesson.id, frame), (error) => { if (error && !response.headersSent) next(error) })
  })
  return router
}
