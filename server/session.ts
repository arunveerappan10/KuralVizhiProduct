import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import express, { type Request, type Response } from 'express'
import { z } from 'zod'
import type { Account, Role } from '../src/auth/accounts'
import type { PeopleStore } from './people'
import { SignInsBusy, signInsBusy, type SignInLimits } from './pins'
import { RequestError, replaceLessonFile } from './store'

// Sign-in sessions live in a signed, HTTP-only cookie. Every API route reads the account from it,
// so a browser cannot claim another role or subject. People sign in with their mobile number and PIN.
// The demonstration's sample accounts can also be chosen with one click until the principal gives them their own PIN,
// or until demo accounts are turned off. The account is looked up on every request, so a person the principal removes
// is signed out at once, and a new PIN or signing out ends the sessions that began before it.

const cookieName = 'kuralvizhi_session'
const lifetimeMs = 7 * 24 * 60 * 60 * 1000
const secretFile = 'session-secret'

/** SESSION_SECRET, or a random secret kept in the data directory so that sessions survive a restart. */
export async function sessionSecret(directory: string, configured?: string): Promise<Buffer> {
  if (configured) {
    if (configured.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters long.')
    return Buffer.from(configured)
  }
  const file = path.join(directory, secretFile)
  try {
    const saved = Buffer.from((await readFile(file, 'utf8')).trim(), 'hex')
    if (saved.length >= 32) return saved
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  const secret = randomBytes(32)
  const temporary = path.join(directory, '.writing-' + randomUUID())
  await writeFile(temporary, secret.toString('hex'), { mode: 0o600, flag: 'wx' })
  try {
    await replaceLessonFile(temporary, file)
  } catch (error) {
    await unlink(temporary).catch(() => undefined)
    throw error
  }
  return secret
}

function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const split = part.indexOf('=')
    if (split > 0 && part.slice(0, split).trim() === name) return part.slice(split + 1).trim()
  }
}

export class Sessions {
  constructor(private readonly secret: Buffer, private readonly people: Pick<PeopleStore, 'find' | 'sessionsFrom'>) {}

  private sign(value: string): string {
    return createHmac('sha256', this.secret).update(value).digest('base64url')
  }

  /** The account of a valid, unexpired session cookie, or null. */
  read(request: Request): Account | null {
    const [id, issued, signature, extra] = (readCookie(request.get('cookie'), cookieName) ?? '').split('.')
    if (!id || !issued || !signature || extra !== undefined) return null
    const expected = Buffer.from(this.sign(id + '.' + issued))
    const given = Buffer.from(signature)
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null
    const issuedAt = parseInt(issued, 36)
    const age = Date.now() - issuedAt
    if (!(age > -60_000 && age < lifetimeMs)) return null
    const from = this.people.sessionsFrom(id)
    if (from && issuedAt < Date.parse(from)) return null
    return this.people.find(id) ?? null
  }

  issue(request: Request, response: Response, account: Account) {
    const value = account.id + '.' + Date.now().toString(36)
    response.cookie(cookieName, value + '.' + this.sign(value), {
      httpOnly: true, sameSite: 'lax', secure: request.secure, maxAge: lifetimeMs, path: '/',
    })
  }

  clear(request: Request, response: Response) {
    response.clearCookie(cookieName, { httpOnly: true, sameSite: 'lax', secure: request.secure, path: '/' })
  }
}

/** The signed-in account. Throws 401 when there is none. */
export function signedIn(response: Response): Account {
  const account = response.locals.account as Account | null | undefined
  if (!account) throw new RequestError(401, 'Sign in to continue.')
  return account
}

/** The signed-in account when it has one of these roles. Throws 403 otherwise. */
export function signedInAs<R extends Role>(response: Response, ...roles: R[]): Extract<Account, { role: R }> {
  const account = signedIn(response)
  if (!(roles as Role[]).includes(account.role)) throw new RequestError(403, 'Your account cannot do this.')
  return account as Extract<Account, { role: R }>
}

const signInSchema = z.union([
  z.object({ accountId: z.string().max(64) }).strict(),
  z.object({ phone: z.string().regex(/^\d{10}$/u), pin: z.string().regex(/^\d{6}$/u) }).strict(),
])

/**
 * What the sign-in page shows of a sample account, which anyone can see: the demo person's name, role, classes and
 * demo number. Nothing else on their record, such as a parent's number, is sent.
 */
export function publicSample(person: Account): Account {
  const base = { id: person.id, name: person.name, nameTa: person.nameTa, phone: person.phone, language: person.language, color: person.color, featured: true }
  if (person.role === 'teacher') {
    return { ...base, role: 'teacher', subjects: person.subjects, classIds: person.classIds, ...(person.classTeacherOf ? { classTeacherOf: person.classTeacherOf } : {}) }
  }
  return person.role === 'student' ? { ...base, role: 'student', classId: person.classId } : { ...base, role: 'admin' }
}

function wait(response: Response, ms: number) {
  response.set('Retry-After', String(Math.ceil(ms / 1000)))
  return Math.ceil(ms / 60_000)
}

/**
 * GET, POST and DELETE /api/session, and the sample accounts. With `demoAccounts` off, nobody opens with one click
 * and the demo PIN signs nobody in, so everyone needs a PIN of their own, the principal included.
 */
export function sessionRoutes(sessions: Sessions, people: Pick<PeopleStore, 'find' | 'list' | 'pinIssuedAt' | 'signIn' | 'signOut'>,
  limits: SignInLimits, options: { demoAccounts?: boolean } = {}) {
  const router = express.Router()
  const demoAccounts = options.demoAccounts !== false
  // A sample account opens with one click while it uses the demo PIN. People the principal adds are never samples.
  const isSample = (person: Account) => demoAccounts && person.featured === true && !people.pinIssuedAt(person.id)
  router.get('/session', (_request, response) => {
    response.json({ account: (response.locals.account as Account | null) ?? null })
  })
  router.get('/session/accounts', (_request, response) => {
    response.json({ accounts: people.list().filter(isSample).map(publicSample) })
  })
  router.post('/session', express.json({ limit: '4kb' }), async (request, response) => {
    const result = signInSchema.safeParse(request.body)
    if (!result.success) throw new RequestError(400, 'Send a sample account, or a ten-digit mobile number and a six-digit PIN.')
    const body = result.data
    let account: Account | undefined
    if ('accountId' in body) {
      account = people.find(body.accountId)
      if (!account || !isSample(account)) throw new RequestError(404, 'No sample account matches.')
    } else {
      // One device can try only so many numbers, and each number only five PINs, before it waits.
      const fromAddress = limits.attemptFrom(request.ip)
      if (fromAddress) {
        const minutes = wait(response, fromAddress)
        throw new RequestError(429, `Too many sign-in tries from this device. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`)
      }
      if (signInsBusy()) {
        wait(response, 30_000)
        throw new RequestError(503, new SignInsBusy().message)
      }
      const forNumber = limits.attempt(body.phone)
      if (forNumber) {
        const minutes = wait(response, forNumber)
        throw new RequestError(429, `Too many wrong PINs for this number. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}, or ask the principal for a new PIN.`)
      }
      // A wrong number and a wrong PIN get the same answer, so sign-in does not reveal who is registered.
      try {
        account = await people.signIn(body.phone, body.pin, demoAccounts)
      } catch (error) {
        if (!(error instanceof SignInsBusy)) throw error
        wait(response, 30_000)
        throw new RequestError(503, error.message)
      }
      if (!account) throw new RequestError(401, 'The mobile number and PIN do not match.')
      limits.clear(body.phone)
      limits.succeeded(request.ip)
    }
    sessions.issue(request, response, account)
    response.json({ account })
  })
  // Signing out ends the person's sessions on every device, so a copy of the cookie stops working too. The shared
  // sample accounts are the exception: everyone trying the demo uses them, so one person signing out ends only their own.
  router.delete('/session', async (request, response) => {
    const account = response.locals.account as Account | null
    if (account && !isSample(account)) await people.signOut(account.id)
    sessions.clear(request, response)
    response.sendStatus(204)
  })
  return router
}
