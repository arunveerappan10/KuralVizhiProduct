import { randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'

// Teachers and students sign in with their mobile number and a six-digit PIN that the principal gives them, so no
// SMS is needed. The server saves only a salted scrypt hash of each PIN. The PIN itself is shown to the principal once.

export const pinRecordSchema = z.object({
  salt: z.string().regex(/^[\w-]{22}$/u),
  hash: z.string().regex(/^[\w-]{43}$/u),
  issuedAt: z.iso.datetime(),
}).strict()
export type PinRecord = z.infer<typeof pinRecordSchema>

function derive(pin: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(pin, salt, 32, { N: 16384, r: 8, p: 1 }, (error, key) => (error ? reject(error) : resolve(key)))
  })
}

/** Whether a PIN is too easy to guess: the same step between every pair of digits, as in 000000, 123456 or 975319. */
export function guessablePin(pin: string): boolean {
  const steps = new Set([...pin].slice(1).map((digit, index) => (Number(digit) - Number(pin[index]) + 10) % 10))
  return steps.size === 1
}

/** A random six-digit PIN that is not easy to guess, and so is never the demo PIN 123456. */
export function newPin(): string {
  for (;;) {
    const pin = String(randomInt(0, 1_000_000)).padStart(6, '0')
    if (!guessablePin(pin)) return pin
  }
}

/** What the server saves for a PIN. */
export async function pinRecord(pin: string, issuedAt = new Date()): Promise<PinRecord> {
  const salt = randomBytes(16)
  return { salt: salt.toString('base64url'), hash: (await derive(pin, salt)).toString('base64url'), issuedAt: issuedAt.toISOString() }
}

const spareSalt = randomBytes(16)

/** Whether the PIN matches the record. Without a record the PIN is hashed anyway, so every check takes as long. */
export async function pinMatches(pin: string, record: PinRecord | undefined): Promise<boolean> {
  const key = await derive(pin, record ? Buffer.from(record.salt, 'base64url') : spareSalt)
  return record !== undefined && timingSafeEqual(key, Buffer.from(record.hash, 'base64url'))
}

/** Tries a mobile number may have before it must wait. A successful sign-in starts the count again. */
export const allowedTries = 5
/** How long a number waits after five tries without signing in, and how long a try is remembered. */
export const lockMs = 15 * 60 * 1000
const rememberedNumbers = 20_000

/**
 * Counts sign-in tries for each mobile number, whether or not anyone has the number, so the limit does not reveal
 * who is registered. A try is counted before its PIN is checked, so tries sent at the same time cannot get past the
 * limit. After five tries within 15 minutes without signing in, the number waits 15 minutes. The count is kept in memory.
 */
export class SignInLimits {
  private readonly tries = new Map<string, { count: number; lastAt: number }>()

  constructor(private readonly now: () => number = Date.now) {}

  /** Counts a try for the number and returns 0, or returns how many milliseconds it must still wait. */
  attempt(phone: string): number {
    const now = this.now()
    const entry = this.tries.get(phone)
    const recent = entry !== undefined && now - entry.lastAt < lockMs
    if (recent && entry.count >= allowedTries) return entry.lastAt + lockMs - now
    this.tries.delete(phone)
    this.tries.set(phone, { count: recent ? entry.count + 1 : 1, lastAt: now })
    if (this.tries.size > rememberedNumbers) {
      for (const [key, value] of this.tries) if (now - value.lastAt >= lockMs) this.tries.delete(key)
      // The oldest entries come first, so a flood of numbers forgets them before recent ones.
      for (const key of this.tries.keys()) {
        if (this.tries.size <= rememberedNumbers) break
        this.tries.delete(key)
      }
    }
    return 0
  }

  /** Forgets the tries of a number, after a successful sign-in or when the principal gives a new PIN. */
  clear(phone: string) {
    this.tries.delete(phone)
  }
}
