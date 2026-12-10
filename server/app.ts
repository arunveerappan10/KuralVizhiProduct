import express, { type ErrorRequestHandler } from 'express'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { identifier, lessonSchema } from './schema'
import { LessonStore, RequestError, lessonByteLimit } from './store'
import { videoRoutes } from './video/routes'
import { VideoStore } from './video/store'
import { whisperTranscriber, type Transcriber } from './video/transcribe'
import { chooseTutor } from './video/providers'
import type { Tutor } from './video/prompts'

export interface AppOptions {
  /** Class-video uploads need ffmpeg and local speech recognition, so serverless hosts turn them off. */
  videos?: boolean
  transcriber?: Transcriber
  /** Null turns the AI tutor off. By default the environment chooses Claude, Gemini or a local Ollama model. */
  tutor?: Tutor | null
}

export async function createApp(dataDirectory: string, staticDirectory?: string, options: AppOptions = {}) {
  const store = await LessonStore.open(dataDirectory)
  const videos = options.videos === false ? null : await VideoStore.open(path.join(dataDirectory, 'videos'), {
    transcriber: options.transcriber ?? whisperTranscriber(path.join(dataDirectory, 'models')),
    tutor: options.tutor !== undefined ? options.tutor : chooseTutor(),
  })
  const app = express()
  app.disable('x-powered-by')
  app.use((_request, response, next) => {
    response.set('X-Content-Type-Options', 'nosniff')
    response.set('Referrer-Policy', 'same-origin')
    response.set('X-Frame-Options', 'SAMEORIGIN')
    next()
  })

  const api = express.Router()
  api.use((request, response, next) => {
    response.set('Cache-Control', 'no-store')
    if (request.method === 'GET' || request.method === 'HEAD') return next()
    const origin = request.get('origin')
    if (request.get('sec-fetch-site') === 'cross-site' ||
        (origin && origin !== request.protocol + '://' + request.get('host'))) {
      throw new RequestError(403, 'Changes must come from the same origin.')
    }
    next()
  })
  api.get('/health', (_request, response) => { response.json({ status: 'ok' }) })
  api.get('/lessons', (_request, response) => { response.json(store.list()) })
  api.put('/lessons/:id', express.json({ limit: lessonByteLimit, inflate: false }), async (request, response) => {
    if (!request.is('application/json')) throw new RequestError(415, 'Send the lesson as application/json.')
    const result = lessonSchema.safeParse(request.body)
    if (!result.success) {
      const issue = result.error.issues[0]
      throw new RequestError(400, 'Invalid lesson' + (issue.path.length ? ' (' + issue.path.join('.') + ')' : '') + '. ' + issue.message)
    }
    if (result.data.id !== request.params.id) throw new RequestError(400, 'Lesson identifiers must match.')
    const saved = await store.save(result.data)
    response.status(saved.revision === 1 ? 201 : 200).json(saved)
  })
  api.delete('/lessons/:id', async (request, response) => {
    if (!identifier.safeParse(request.params.id).success) throw new RequestError(400, 'Invalid lesson identifier.')
    await store.delete(request.params.id)
    response.sendStatus(204)
  })
  if (videos) api.use(videoRoutes(videos))
  api.use((_request, response) => { response.status(404).json({ error: 'API route could not be found.' }) })
  app.use('/api', api)
  if (staticDirectory) {
    const assets = path.resolve(staticDirectory)
    app.use(express.static(assets))
    app.get(/.*/, (request, response) => {
      if (path.extname(request.path) || !request.accepts('html')) { response.sendStatus(404); return }
      response.sendFile(path.join(assets, 'index.html'))
    })
  }
  const handleError: ErrorRequestHandler = (error, _request, response, next) => {
    if (response.headersSent) return next(error)
    if (error instanceof RequestError) {
      response.status(error.status).json({ error: error.message })
      return
    }
    if (error?.status === 413 || error?.type === 'entity.too.large') {
      response.status(413).json({ error: 'Lesson exceeds the 12 MiB size limit.' })
      return
    }
    if (error?.status >= 400 && error?.status < 500) {
      response.status(error.status).json({ error: 'Invalid request. Check its content and encoding.' })
      return
    }
    console.error('Lesson server operation failed:', error instanceof Error ? error.message : 'Unknown error')
    response.status(500).json({ error: 'Could not complete the request. Check that the lesson storage directory is writable.' })
  }
  app.use(handleError)
  return app
}

export function settings() {
  // Keys such as ANTHROPIC_API_KEY can live in a .env file next to package.json.
  if (existsSync('.env')) process.loadEnvFile('.env')
  const port = Number(process.env.PORT || 3000)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer between 1 and 65535.')
  return { port, dataDirectory: path.resolve(process.env.DATA_DIR || './data') }
}
