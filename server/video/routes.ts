import express from 'express'
import { z } from 'zod'
import { RequestError } from '../store'
import { whisperModel } from './transcribe'
import { acceptedMediaTypes, type VideoStore } from './store'

const language = z.enum(['en', 'ta'])
const text = (max: number) => z.string().max(max).transform((value) => value.trim())

const askSchema = z.object({
  question: z.string().min(1).max(1000).refine((value) => Boolean(value.trim()), 'Ask a question.'),
  language,
  history: z.array(z.object({ role: z.enum(['student', 'tutor']), text: z.string().max(4000) })).max(40).default([]),
  atMs: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
})

const updateSchema = z.object({
  title: text(120).optional(),
  subject: text(80).optional(),
  published: z.boolean().optional(),
}).strict()

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body)
  if (!result.success) throw new RequestError(400, 'Invalid request. ' + result.error.issues[0].message)
  return result.data
}

/** Class-video routes under /api. Media files are served with range support so the player can seek. */
export function videoRoutes(store: VideoStore) {
  const router = express.Router()
  router.get('/tutor', (_request, response) => {
    const tutor = store.tutorInfo()
    response.json({ ai: Boolean(tutor), provider: tutor?.provider ?? null, model: tutor?.model ?? null, speech: whisperModel() })
  })
  router.get('/videos', (_request, response) => { response.json(store.list()) })
  router.post('/videos', async (request, response) => {
    const mime = (request.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (!acceptedMediaTypes.includes(mime)) throw new RequestError(415, 'Upload an MP4, WebM, MOV or MKV video, or an audio recording.')
    const query = parse(z.object({ title: text(120).default(''), subject: text(80).default(''), language: language.default('en') }), request.query)
    const lesson = await store.create(request, { ...query, mime })
    response.status(202).json(lesson)
  })
  router.get('/videos/:id', (request, response) => { response.json(store.get(request.params.id)) })
  router.patch('/videos/:id', express.json({ limit: '16kb' }), async (request, response) => {
    response.json(await store.update(request.params.id, parse(updateSchema, request.body)))
  })
  router.delete('/videos/:id', async (request, response) => {
    await store.delete(request.params.id)
    response.sendStatus(204)
  })
  router.post('/videos/:id/retry', (request, response) => { response.status(202).json(store.retry(request.params.id)) })
  router.post('/videos/:id/ask', express.json({ limit: '128kb' }), async (request, response) => {
    response.json(await store.answer(request.params.id, parse(askSchema, request.body)))
  })
  router.get('/videos/:id/media', (request, response, next) => {
    response.set('Cache-Control', 'private, max-age=3600')
    response.sendFile(store.mediaFile(request.params.id), (error) => { if (error && !response.headersSent) next(error) })
  })
  router.get('/videos/:id/frames/:frame', (request, response, next) => {
    const frame = request.params.frame.replace(/\.jpg$/, '')
    response.set('Cache-Control', 'private, max-age=3600')
    response.sendFile(store.frameFile(request.params.id, frame), (error) => { if (error && !response.headersSent) next(error) })
  })
  return router
}
