import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import express, { type Request, type Response } from 'express'
import { z } from 'zod'
import { demoOtp, type Account, type Role } from '../src/auth/accounts'
import type { PeopleStore } from './people'
import { RequestError, replaceLessonFile } from './store'

// Sign-in sessions live in a signed, HTTP-only cookie. Every API route reads the account from it,
// so a browser cannot claim another role or subject. Only the sign-in step itself is a demonstration:
// the one-time code is always 123456 and the sample accounts can be chosen with one click.
// The account is looked up on every request, so a person the principal removes is signed out at once.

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
  constructor(private readonly secret: Buffer, private readonly people: Pick<PeopleStore, 'find'>) {}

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
    const age = Date.now() - parseInt(issued, 36)
    if (!(age > -60_000 && age < lifetimeMs)) return null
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

const role = z.enum(['admin', 'teacher', 'student'])
const phone = z.string().regex(/^\d{10}$/)
const signInSchema = z.union([
  z.object({ accountId: z.string().max(64) }).strict(),
  z.object({ role, phone, code: z.string().max(12) }).strict(),
])
const codeSchema = z.object({ role, phone }).strict()

/** GET, POST and DELETE /api/session, the sample accounts, and the one-time code step. */
export function sessionRoutes(sessions: Sessions, people: Pick<PeopleStore, 'find' | 'findByPhone' | 'list'>) {
  const router = express.Router()
  router.get('/session', (_request, response) => {
    response.json({ account: (response.locals.account as Account | null) ?? null })
  })
  // The sample accounts offered on the sign-in page. People the principal adds are not listed.
  router.get('/session/accounts', (_request, response) => {
    response.json({ accounts: people.list().filter((person) => person.featured) })
  })
  // A real deployment sends the code by SMS here. The demonstration only checks that the number is registered.
  router.post('/session/code', express.json({ limit: '4kb' }), (request, response) => {
    const result = codeSchema.safeParse(request.body)
    if (!result.success) throw new RequestError(400, 'Send a role and a ten-digit mobile number.')
    if (!people.findByPhone(result.data.role, result.data.phone)) throw new RequestError(404, 'No demonstration account matches.')
    response.sendStatus(204)
  })
  router.post('/session', express.json({ limit: '4kb' }), (request, response) => {
    const result = signInSchema.safeParse(request.body)
    if (!result.success) throw new RequestError(400, 'Send an account, or a role, a ten-digit mobile number and a code.')
    const body = result.data
    // The demonstration accepts a sample account directly, or a registered number with the code 123456.
    const account = 'accountId' in body ? people.find(body.accountId) : people.findByPhone(body.role, body.phone)
    if (!account) throw new RequestError(404, 'No demonstration account matches.')
    if ('code' in body && body.code.trim() !== demoOtp) throw new RequestError(401, 'That code is not right.')
    sessions.issue(request, response, account)
    response.json({ account })
  })
  router.delete('/session', (request, response) => {
    sessions.clear(request, response)
    response.sendStatus(204)
  })
  return router
}
