import express, { type ErrorRequestHandler, type Express } from 'express'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { canEdit, canFile, canView, subjectOf } from '../src/auth/access'
import { demoSchool } from '../src/auth/accounts'
import type { Site } from '../src/core'
import { ActivityStore } from './activity'
import { boardTutorRoutes } from './boardTutor'
import { DoubtStore, doubtRoutes } from './doubts'
import { PeopleStore } from './people'
import { SignInLimits } from './pins'
import { identifier, lessonSchema } from './schema'
import { lessonSummaries, schoolRoutes } from './school'
import { Sessions, sessionRoutes, sessionSecret, signedIn, signedInAs } from './session'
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
  /** Signs session cookies. By default SESSION_SECRET, or a random secret saved in the data directory. */
  sessionSecret?: string
  /** Sample viewing history for the demonstration lessons, on by default. */
  sampleActivity?: boolean
  /** One-click sample accounts and the demo PIN. By default on, unless DEMO_ACCOUNTS is "off". */
  demoAccounts?: boolean
  /** The school's name and the address students open, for slips and messages. By default from the environment. */
  site?: Site
  /** Which proxies to believe about the visitor's address and HTTPS. By default TRUST_PROXY, or proxies on private networks. */
  trustProxy?: string | boolean | number
}

/** An Express app that can also write pending changes to disk, before the server stops. */
export type KuralVizhiApp = Express & { flush(): Promise<void> }

/**
 * Which proxies in front of the server to believe about the visitor's address and whether they used HTTPS.
 * By default those on this computer and on private networks, such as Caddy or nginx beside the server or Docker's
 * network. TRUST_PROXY takes Express's settings: "false", a number of proxies, or addresses and subnets.
 */
export function trustProxySetting(value = process.env.TRUST_PROXY): string | boolean | number {
  const setting = value?.trim()
  if (!setting) return 'loopback, linklocal, uniquelocal'
  if (setting === 'true' || setting === 'false') return setting === 'true'
  return /^\d+$/u.test(setting) ? Number(setting) : setting
}

/** The address people open, such as https://school.example.org, from PUBLIC_URL. Null when it is not set. */
export function publicUrl(value = process.env.PUBLIC_URL): string | null {
  const setting = value?.trim()
  if (!setting) return null
  let url: URL
  try {
    url = new URL(setting)
  } catch {
    throw new Error('PUBLIC_URL must be a full address, such as https://school.example.org.')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('PUBLIC_URL must start with https:// or http://.')
  return url.origin
}

/** The school's name, from SCHOOL_NAME and SCHOOL_NAME_TA, and the public address, from PUBLIC_URL. */
export function siteSettings(env = process.env): Site {
  const name = env.SCHOOL_NAME?.trim().slice(0, 120)
  const nameTa = env.SCHOOL_NAME_TA?.trim().slice(0, 120)
  return {
    school: name ? { name, nameTa: nameTa || name } : { ...demoSchool },
    publicUrl: publicUrl(env.PUBLIC_URL),
  }
}

/**
 * What the built pages may load: only their own scripts, styles, fonts, pictures and recordings, plus pictures and
 * recordings the browser makes itself or that a lesson carries inside it, as teachers' recorded explanations are.
 * No other site can frame them. The development server's pages are left out, because Vite adds inline scripts.
 */
export const contentSecurityPolicy = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "media-src 'self' blob: data:", "font-src 'self' data:", "connect-src 'self'", "object-src 'none'", "base-uri 'self'",
  "form-action 'self'", "frame-ancestors 'self'",
].join('; ')

export async function createApp(dataDirectory: string, staticDirectory?: string, options: AppOptions = {}): Promise<KuralVizhiApp> {
  const demoAccounts = options.demoAccounts ?? process.env.DEMO_ACCOUNTS?.trim().toLowerCase() !== 'off'
  const site = options.site ?? siteSettings()
  const store = await LessonStore.open(dataDirectory)
  const people = await PeopleStore.open(dataDirectory)
  if (!demoAccounts && people.list().some((person) => person.role === 'admin' && !people.pinIssuedAt(person.id)))
    console.warn('Demo accounts are off, but the principal has no PIN of their own, so nobody can sign in as the principal. '
      + 'Start once without DEMO_ACCOUNTS=off and give the principal their own PIN on the dashboard.')
  const sessions = new Sessions(await sessionSecret(dataDirectory, options.sessionSecret ?? process.env.SESSION_SECRET), people)
  const limits = new SignInLimits()
  const activity = await ActivityStore.open(dataDirectory, { samples: options.sampleActivity })
  const doubts = await DoubtStore.open(dataDirectory)
  // One AI tutor serves class videos and board lessons. Board lessons can use it even where videos are off.
  const tutor = options.tutor !== undefined ? options.tutor : chooseTutor()
  const videos = options.videos === false ? null : await VideoStore.open(path.join(dataDirectory, 'videos'), {
    transcriber: options.transcriber ?? whisperTranscriber(path.join(dataDirectory, 'models')),
    tutor,
  })
  const app = express()
  app.disable('x-powered-by')
  // Behind a proxy that ends HTTPS, the proxy says what the visitor used, so the origin check and secure cookies work.
  app.set('trust proxy', options.trustProxy ?? trustProxySetting())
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
    // The page's own address, or the public address when a proxy does not pass the host name on.
    const allowed = [request.protocol + '://' + request.host, site.publicUrl]
    if (request.get('sec-fetch-site') === 'cross-site' || (origin && !allowed.includes(origin))) {
      throw new RequestError(403, 'Changes must come from the same origin.')
    }
    next()
  })
  api.use((request, response, next) => {
    response.locals.account = sessions.read(request)
    next()
  })
  api.get('/health', (_request, response) => { response.json({ status: 'ok' }) })
  api.get('/site', (_request, response) => { response.json(site) })
  api.use(sessionRoutes(sessions, people, limits, { demoAccounts }))
  // Teachers see their own subjects, students see their class's published lessons, and the principal sees all.
  api.get('/lessons', (_request, response) => {
    const account = signedIn(response)
    response.json(store.list().filter((lesson) => canView(account, lesson)))
  })
  api.put('/lessons/:id', express.json({ limit: lessonByteLimit, inflate: false }), async (request, response) => {
    const account = signedInAs(response, 'teacher')
    if (!request.is('application/json')) throw new RequestError(415, 'Send the lesson as application/json.')
    const result = lessonSchema.safeParse(request.body)
    if (!result.success) {
      const issue = result.error.issues[0]
      throw new RequestError(400, 'Invalid lesson' + (issue.path.length ? ' (' + issue.path.join('.') + ')' : '') + '. ' + issue.message)
    }
    if (result.data.id !== request.params.id) throw new RequestError(400, 'Lesson identifiers must match.')
    const existing = store.find(result.data.id)
    if (existing && !canEdit(account, existing)) throw new RequestError(403, 'This lesson belongs to a subject you do not teach.')
    if (!canFile(account, subjectOf(result.data), result.data.grade))
      throw new RequestError(403, 'Choose one of your own subjects and classes for this lesson.')
    // The server records who created a lesson. A lesson saved before accounts existed goes to its next editor.
    const saved = await store.save({ ...result.data, teacherId: existing?.teacherId ?? account.id })
    response.status(saved.revision === 1 ? 201 : 200).json(saved)
  })
  api.delete('/lessons/:id', async (request, response) => {
    const account = signedInAs(response, 'teacher')
    if (!identifier.safeParse(request.params.id).success) throw new RequestError(400, 'Invalid lesson identifier.')
    const existing = store.find(request.params.id)
    if (existing && !canEdit(account, existing)) throw new RequestError(403, 'This lesson belongs to a subject you do not teach.')
    await store.delete(request.params.id)
    response.sendStatus(204)
  })
  api.use(boardTutorRoutes({ lessons: store, tutor, doubts }))
  if (videos) api.use(videoRoutes(videos, doubts))
  api.use(schoolRoutes({ lessons: store, videos, activity, people, doubts, limits, sessions }))
  api.use(doubtRoutes({ doubts, people, lessons: () => lessonSummaries({ lessons: store, videos }) }))
  api.use((_request, response) => { response.status(404).json({ error: 'API route could not be found.' }) })
  app.use('/api', api)
  if (staticDirectory) {
    const assets = path.resolve(staticDirectory)
    app.use((_request, response, next) => {
      response.set('Content-Security-Policy', contentSecurityPolicy)
      next()
    })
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
      const limit = Number(error?.limit)
      const size = limit >= 1024 * 1024 ? Math.round(limit / 1024 / 1024) + ' MB' : Math.round(limit / 1024) + ' KB'
      response.status(413).json({ error: Number.isFinite(limit) && limit > 0 ? `This is too large to send. The limit is ${size}.` : 'This is too large to send.' })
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
  return Object.assign(app, {
    /** Writes viewing history that is waiting to be saved. */
    async flush() {
      await activity.flush()
    },
  })
}

/** Whether a folder is inside one that a cloud drive keeps in sync, such as OneDrive, Dropbox or Google Drive. */
export function syncedFolder(directory: string): string | undefined {
  const parts = path.resolve(directory).split(/[\\/]/u)
  return parts.find((part) => /^(?:OneDrive(?:\b.*)?|Dropbox(?:\b.*)?|Google ?Drive|My Drive|iCloud ?Drive|iCloudDrive|Box Sync)$/iu.test(part))
}

export function settings() {
  // Keys such as GEMINI_API_KEY can live in a .env file next to package.json.
  if (existsSync('.env')) process.loadEnvFile('.env')
  const port = Number(process.env.PORT || 3000)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer between 1 and 65535.')
  // Only this computer can reach the server unless HOST says otherwise, such as 0.0.0.0 for every network.
  const host = process.env.HOST?.trim() || '127.0.0.1'
  const dataDirectory = path.resolve(process.env.DATA_DIR || './data')
  const synced = syncedFolder(dataDirectory)
  if (synced) {
    console.warn(`The data folder ${dataDirectory} is inside ${synced}, which copies it to the cloud, sign-in secrets included, `
      + 'and can lock files while it syncs. Set DATA_DIR to a folder outside it.')
  }
  return { port, host, dataDirectory }
}
