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

/** Runs at most `size` pieces of work at once. The rest wait their turn, first come first served. */
class Limiter {
  private active = 0
  private readonly queue: (() => void)[] = []

  constructor(private readonly size: number) {}

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.active < this.size) this.active++
    else await new Promise<void>((resolve) => this.queue.push(resolve))
    try {
      return await work()
    } finally {
      // A finished piece of work hands its place straight to the next one.
      const next = this.queue.shift()
      if (next) next()
      else this.active--
    }
  }
}

// Each hash takes about 16 MB of memory and one of the four threads Node uses for files and hashing, for a moment.
// At most two hashes run at once, so a flood of sign-ins cannot hold up the reading and saving of files.
const hashing = new Limiter(2)
/** Sign-ins that may wait for a hash at once. Beyond this, the server is busy and asks people to try again. */
const maximumWaitingSignIns = 64
let waitingSignIns = 0

/** Too many people are signing in at the same moment. */
export class SignInsBusy extends Error {
  constructor() { super('Many people are signing in at once. Try again in a minute.') }
}

/** Whether another sign-in would have to be turned away now. */
export const signInsBusy = () => waitingSignIns >= maximumWaitingSignIns

function derive(pin: string, salt: Buffer): Promise<Buffer> {
  return hashing.run(() => new Promise((resolve, reject) => {
    scrypt(pin, salt, 32, { N: 16384, r: 8, p: 1 }, (error, key) => (error ? reject(error) : resolve(key)))
  }))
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

async function matches(pin: string, record: PinRecord | undefined): Promise<boolean> {
  const key = await derive(pin, record ? Buffer.from(record.salt, 'base64url') : spareSalt)
  return record !== undefined && timingSafeEqual(key, Buffer.from(record.hash, 'base64url'))
}

/**
 * Whether the PIN someone typed to sign in matches the record. Without a record the PIN is hashed anyway, so every
 * check takes as long. Throws SignInsBusy when too many sign-ins are already waiting.
 */
export async function pinMatches(pin: string, record: PinRecord | undefined): Promise<boolean> {
  if (signInsBusy()) throw new SignInsBusy()
  waitingSignIns++
  try {
    return await matches(pin, record)
  } finally {
    waitingSignIns--
  }
}

/** Whether a new PIN is the same as a saved one, so that people who share a number never get the same PIN. */
export const samePin = (pin: string, record: PinRecord) => matches(pin, record)

/** Tries a mobile number may have before it must wait. A successful sign-in starts the count again. */
export const allowedTries = 5
/**
 * Tries one network address may have without signing in. The computers of a school, or the phones on one mobile
 * network, can share an address, so this is generous, and a successful sign-in gives its try back.
 */
export const allowedAddressTries = 100
/** How long a number or address waits after its tries without signing in, and how long a try is remembered. */
export const lockMs = 15 * 60 * 1000
/** How long anyone waits when the server is remembering as many numbers as it can, all of them waiting. */
export const fullWaitMs = 60 * 1000
const remembered = 20_000

interface Tries { count: number; lastAt: number }

/** The part of an address that one person controls: an IPv4 address, or the first half of an IPv6 address. */
export function addressKey(address: string | undefined): string {
  const plain = (address ?? '').replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/u, '')
  return plain.includes(':') ? plain.split(':').slice(0, 4).join(':') : plain
}

/**
 * Counts sign-in tries for each mobile number, whether or not anyone has the number, so the limit does not reveal
 * who is registered, and for each network address, so one device cannot try many numbers. A try is counted before
 * its PIN is checked, so tries sent at the same time cannot get past the limit. After five tries within 15 minutes
 * without signing in, the number waits 15 minutes. The count is kept in memory.
 */
export class SignInLimits {
  private readonly numbers = new Map<string, Tries>()
  private readonly addresses = new Map<string, Tries>()

  constructor(private readonly now: () => number = Date.now) {}

  /** Counts a try for the number and returns 0, or returns how many milliseconds it must still wait. */
  attempt(phone: string): number {
    return this.count(this.numbers, phone, allowedTries)
  }

  /** Counts a try from a network address and returns 0, or returns how many milliseconds it must still wait. */
  attemptFrom(address: string | undefined): number {
    return this.count(this.addresses, addressKey(address), allowedAddressTries)
  }

  /** Forgets the tries of a number, after a successful sign-in or when the principal gives a new PIN. */
  clear(phone: string) {
    this.numbers.delete(phone)
  }

  /** Gives an address back the try of a successful sign-in. */
  succeeded(address: string | undefined) {
    const entry = this.addresses.get(addressKey(address))
    if (entry && entry.count > 0) entry.count--
  }

  private count(tries: Map<string, Tries>, key: string, allowed: number): number {
    const now = this.now()
    const entry = tries.get(key)
    const recent = entry !== undefined && now - entry.lastAt < lockMs
    if (recent && entry.count >= allowed) return entry.lastAt + lockMs - now
    if (!entry && tries.size >= remembered && !this.makeRoom(tries, allowed, now)) return fullWaitMs
    // Each try moves its entry to the end, so the map runs from the oldest try to the newest.
    tries.delete(key)
    tries.set(key, { count: recent ? entry.count + 1 : 1, lastAt: now })
    return 0
  }

  /**
   * Forgets tries that are over, then the oldest tries of numbers that are not waiting. A number that is waiting is
   * never forgotten early, so a flood of other numbers cannot end its wait. False when every entry is waiting.
   */
  private makeRoom(tries: Map<string, Tries>, allowed: number, now: number): boolean {
    for (const [key, value] of tries) if (now - value.lastAt >= lockMs) tries.delete(key)
    for (const [key, value] of tries) {
      if (tries.size < remembered) break
      if (value.count < allowed) tries.delete(key)
    }
    return tries.size < remembered
  }
}
