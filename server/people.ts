import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { subjectIds } from '../src/core/school'
import {
  allClasses, classById, colorFor, compareClasses, currentClassId, demoAccounts, demoPin, type Account, type SchoolClass, type Teacher,
} from '../src/auth/accounts'
import { newPin, pinMatches, pinRecord, pinRecordSchema, type PinRecord } from './pins'
import { RequestError, writeJsonFile } from './store'

// The school's teachers and students. The demonstration school is the starting point, and the principal's
// changes are saved in people.json in the data directory, with a hash of each sign-in PIN the principal has given.
// The people of the demonstration school, and anyone added before PINs existed, sign in with the demo PIN 123456
// until the principal gives them their own.

const fileName = 'people.json'
/** Enough for a large school, and small enough to keep in memory. */
const maximumPeople = 3000
const language = z.enum(['en', 'ta'])
// One class for each standard from 1 to 10, such as "7".
const classMessage = 'Choose a class from 1 to 10.'
const classId = z.string(classMessage).max(8, classMessage).refine((id) => classById(id) !== undefined, classMessage)
const tidy = (value: string) => value.trim().replace(/\s+/gu, ' ')
const name = z.string().max(200).transform(tidy)
  .pipe(z.string().min(2, 'Enter a name of at least two letters.').max(60, 'Names can be up to 60 characters.'))
const tamilName = z.string().max(200).transform(tidy).pipe(z.string().max(60, 'Names can be up to 60 characters.'))
// Accepts 98765 43210, +91 98765 43210 and 098765 43210.
const digitsOf = (value: string) => value.replace(/[\s-]/gu, '').replace(/^(?:\+91|91|0)(?=\d{10}$)/u, '')
const mobile = z.string().max(24).transform(digitsOf)
  .pipe(z.string().regex(/^[6-9]\d{9}$/u, 'Enter a 10-digit mobile number that starts with 6, 7, 8 or 9.'))
// A parent's number is optional. Brothers and sisters can share one, so it need not be unique.
const parentMobile = z.string().max(24).transform(digitsOf)
  .pipe(z.string().regex(/^(?:[6-9]\d{9})?$/u, 'Enter the parent’s 10-digit mobile number, or leave it empty.'))

const newPersonSchema = z.discriminatedUnion('role', [
  z.object({
    role: z.literal('teacher'), name, nameTa: tamilName.optional(), phone: mobile, language,
    subjects: z.array(z.enum(subjectIds)).min(1, 'Choose at least one subject.').max(subjectIds.length),
    classIds: z.array(classId).min(1, 'Choose at least one class.').max(allClasses.length),
    classTeacherOf: classId.optional(),
  }).strict(),
  z.object({ role: z.literal('student'), name, nameTa: tamilName.optional(), phone: mobile, language, classId, parentPhone: parentMobile.optional() }).strict(),
], { error: 'Choose whether to add a teacher or a student.' })
type PersonDetails = z.infer<typeof newPersonSchema>

// Classes were once saved with a section, such as 9-A, and are read as the standard's class. A saved class the
// school no longer has is dropped from a teacher's list; a student in one stays listed, so the principal can move them.
const savedClass = z.string().max(8).transform(currentClassId)
const savedClasses = z.array(savedClass).transform((ids) => [...new Set(ids)].filter((id) => classById(id) !== undefined))
const stored = {
  id: z.string().regex(/^[a-z]+-[a-z0-9-]{1,48}$/u),
  name: z.string().min(1).max(60),
  nameTa: z.string().max(60),
  phone: z.string().regex(/^\d{10}$/u),
  language,
  color: z.string().regex(/^#[0-9a-f]{6}$/iu),
  featured: z.boolean().optional(),
}
const fileSchema = z.object({
  version: z.literal(1),
  people: z.array(z.discriminatedUnion('role', [
    z.object({ ...stored, role: z.literal('admin') }),
    z.object({
      ...stored, role: z.literal('teacher'), subjects: z.array(z.enum(subjectIds)), classIds: savedClasses, classTeacherOf: savedClass.optional(),
    }).transform(({ classTeacherOf, ...teacher }): Teacher => (classTeacherOf && teacher.classIds.includes(classTeacherOf) ? { ...teacher, classTeacherOf } : teacher)),
    z.object({ ...stored, role: z.literal('student'), classId: savedClass, parentPhone: z.string().regex(/^\d{10}$/u).optional() }),
  ])).max(maximumPeople),
  pins: z.record(z.string(), pinRecordSchema).optional(),
})

/** A teacher or student with the sign-in PIN they were just given. Only the principal sees it, once. */
export interface IssuedPin { person: Account; pin: string }

/** A row of the principal's file that was not added, by its place in the list sent, and why. */
export interface ImportProblem { row: number; message: string }

/** At most this many people are added from one file, so that making their PINs stays quick. */
export const maximumImport = 500

function withoutLead(teacher: Teacher): Teacher {
  const { classTeacherOf: _lead, ...rest } = teacher
  return rest
}

/** The person the principal's details describe, with the id, colour and sample-account flag they keep. */
function personFrom(details: PersonDetails, kept: { id: string; color: string; featured?: boolean }): Account {
  const base = {
    ...kept, name: details.name, nameTa: details.nameTa || details.name, phone: details.phone, language: details.language,
  }
  if (details.role === 'student') {
    return { ...base, role: 'student', classId: details.classId, ...(details.parentPhone ? { parentPhone: details.parentPhone } : {}) }
  }
  // Subjects and classes are kept in timetable and school order.
  const classIds = [...new Set(details.classIds)].map(classById).filter((item): item is SchoolClass => item !== undefined)
    .sort(compareClasses).map((item) => item.id)
  if (details.classTeacherOf && !classIds.includes(details.classTeacherOf)) throw new RequestError(400, 'A class teacher must also teach that class.')
  return {
    ...base, role: 'teacher', subjects: subjectIds.filter((id) => details.subjects.includes(id)), classIds,
    ...(details.classTeacherOf ? { classTeacherOf: details.classTeacherOf } : {}),
  }
}

function parse(input: unknown): PersonDetails {
  const result = newPersonSchema.safeParse(input)
  if (!result.success) throw new RequestError(400, result.error.issues[0].message)
  return result.data
}

export class PeopleStore {
  private pending: Promise<unknown> = Promise.resolve()

  private constructor(private readonly directory: string, private people: Account[], private pins = new Map<string, PinRecord>()) {}

  /** The saved school list, or the demonstration school when nothing has been changed yet. */
  static async open(directory: string): Promise<PeopleStore> {
    let saved: unknown
    try {
      saved = JSON.parse(await readFile(path.join(directory, fileName), 'utf8'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new PeopleStore(directory, structuredClone(demoAccounts))
      throw new Error(`The school list in ${fileName} could not be read. ${error instanceof Error ? error.message : ''}`)
    }
    const result = fileSchema.safeParse(saved)
    if (!result.success) throw new Error(`The school list in ${fileName} is not valid: ${result.error.issues[0].message}`)
    const { people, pins = {} } = result.data
    const ids = new Set(people.map((person) => person.id))
    return new PeopleStore(directory, people, new Map(Object.entries(pins).filter(([id]) => ids.has(id))))
  }

  list(): Account[] {
    return this.people
  }

  find(id: string): Account | undefined {
    return this.people.find((person) => person.id === id)
  }

  /** When the principal gave this person their own PIN. Without one, they sign in with the demo PIN. */
  pinIssuedAt(id: string): string | undefined {
    return this.pins.get(id)?.issuedAt
  }

  /** The person with this mobile number, when the PIN is theirs. */
  async signIn(phone: string, pin: string): Promise<Account | undefined> {
    const person = this.people.find((item) => item.phone === phone)
    const record = person ? this.pins.get(person.id) : undefined
    // The PIN is hashed even for an unknown number, so the answer takes as long whether or not the number is registered.
    const matches = await pinMatches(pin, record)
    if (!person || !(record ? matches : pin === demoPin)) return undefined
    // The person may have been removed, or given a new PIN, while the PIN was checked.
    const current = this.find(person.id)
    return current && this.pins.get(person.id) === record ? current : undefined
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const work = this.pending.then(operation)
    this.pending = work.catch(() => undefined)
    return work
  }

  private async save(people: Account[], pins = this.pins) {
    await writeJsonFile(this.directory, fileName, { version: 1, people, pins: Object.fromEntries(pins) })
    this.people = people
    this.pins = pins
  }

  /** The PINs with a new one for this person, and the PIN, which is returned only this once. */
  private async withNewPin(id: string): Promise<{ pins: Map<string, PinRecord>; pin: string }> {
    const pin = newPin()
    return { pins: new Map(this.pins).set(id, await pinRecord(pin)), pin }
  }

  private checkPhone(phone: string, except?: string) {
    const owner = this.people.find((person) => person.phone === phone && person.id !== except)
    if (owner) throw new RequestError(409, `This mobile number already belongs to ${owner.name}.`)
  }

  /** The school list with the person in place. A new class teacher takes over the class from the previous one. */
  private withPerson(person: Account, people = this.people): Account[] {
    const lead = person.role === 'teacher' ? person.classTeacherOf : undefined
    const others = people.filter((other) => other.id !== person.id)
      .map((other) => lead && other.role === 'teacher' && other.classTeacherOf === lead ? withoutLead(other) : other)
    const place = people.findIndex((other) => other.id === person.id)
    return place < 0 ? [...others, person] : [...others.slice(0, place), person, ...others.slice(place)]
  }

  /** New PINs for these people, hashed side by side, and the PINs, which are returned only this once. */
  private async withNewPins(people: Account[]): Promise<{ pins: Map<string, PinRecord>; issued: IssuedPin[] }> {
    const made = await Promise.all(people.map(async (person) => {
      const pin = newPin()
      return { person, pin, record: await pinRecord(pin) }
    }))
    const pins = new Map(this.pins)
    for (const { person, record } of made) pins.set(person.id, record)
    return { pins, issued: made.map(({ person, pin }) => ({ person, pin })) }
  }

  /**
   * Adds the teachers or students in the principal's file, each with their own sign-in PIN. Rows with a problem are
   * left out and reported, and the rest are added together. With `check`, nothing is added: the rows are only checked.
   */
  addMany(inputs: unknown[], check = false): Promise<{ added: IssuedPin[]; problems: ImportProblem[] }> {
    if (inputs.length > maximumImport) return Promise.reject(new RequestError(400, `Add up to ${maximumImport} people at a time.`))
    return this.serialize(async () => {
      const problems: ImportProblem[] = []
      const accepted: Account[] = []
      const phones = new Set<string>()
      const leads = new Set<string>()
      inputs.forEach((input, row) => {
        const result = newPersonSchema.safeParse(input)
        const problem = (message: string) => problems.push({ row, message })
        if (!result.success) return problem(result.error.issues[0].message)
        const details = result.data
        const owner = this.people.find((person) => person.phone === details.phone)
        if (owner) return problem(`This mobile number already belongs to ${owner.name}.`)
        if (phones.has(details.phone)) return problem('Another row has the same mobile number.')
        const lead = details.role === 'teacher' ? details.classTeacherOf : undefined
        if (lead && leads.has(lead)) return problem('Another row makes someone class teacher of the same class.')
        if (this.people.length + accepted.length >= maximumPeople) return problem('The school list is full. Remove someone to add another person.')
        try {
          accepted.push(personFrom(details, {
            id: details.role + '-' + randomUUID().replace(/-/gu, '').slice(0, 10), color: colorFor(this.people.length + accepted.length),
          }))
        } catch (error) {
          return problem(error instanceof Error ? error.message : 'This row could not be added.')
        }
        phones.add(details.phone)
        if (lead) leads.add(lead)
      })
      if (check || !accepted.length) return { added: [], problems }
      const { pins, issued } = await this.withNewPins(accepted)
      await this.save(accepted.reduce((people, person) => this.withPerson(person, people), this.people), pins)
      return { added: issued, problems }
    })
  }

  /**
   * New PINs for every student in a class, for example when the printed slips are lost. Their old PINs, or the demo
   * PIN, stop working, and the sessions they began before end.
   */
  newClassPins(classId: string): Promise<IssuedPin[]> {
    return this.serialize(async () => {
      if (!classById(classId)) throw new RequestError(404, 'This class is not in the school.')
      const students = this.people.filter((person) => person.role === 'student' && person.classId === classId)
      if (!students.length) throw new RequestError(404, 'This class has no students.')
      const { pins, issued } = await this.withNewPins(students)
      await this.save(this.people, pins)
      return issued
    })
  }

  /** Adds a teacher or a student, with their own sign-in PIN. */
  add(input: unknown): Promise<IssuedPin> {
    let details: PersonDetails
    try {
      details = parse(input)
    } catch (error) {
      return Promise.reject(error)
    }
    return this.serialize(async () => {
      if (this.people.length >= maximumPeople) throw new RequestError(409, 'The school list is full. Remove someone to add another person.')
      this.checkPhone(details.phone)
      const person = personFrom(details, { id: details.role + '-' + randomUUID().replace(/-/gu, '').slice(0, 10), color: colorFor(this.people.length) })
      const { pins, pin } = await this.withNewPin(person.id)
      await this.save(this.withPerson(person), pins)
      return { person, pin }
    })
  }

  /**
   * Changes a teacher's or student's details, subjects or classes. They keep their id, so their lessons, study history
   * and questions stay theirs, and a signed-in person sees the change on their next request. The role cannot change.
   */
  update(id: string, input: unknown): Promise<Account> {
    let details: PersonDetails
    try {
      details = parse(input)
    } catch (error) {
      return Promise.reject(error)
    }
    return this.serialize(async () => {
      const current = this.find(id)
      if (!current) throw new RequestError(404, 'This person is not on the school list.')
      if (current.role === 'admin') throw new RequestError(403, 'The principal’s account cannot be changed here.')
      if (current.role !== details.role) throw new RequestError(400, `A ${current.role} cannot become a ${details.role}. Remove them and add them again.`)
      this.checkPhone(details.phone, id)
      const person = personFrom(details, { id, color: current.color, ...(current.featured === undefined ? {} : { featured: current.featured }) })
      await this.save(this.withPerson(person))
      return person
    })
  }

  /**
   * Gives a teacher or student a new PIN, for example when they forget theirs. The old PIN, or the demo PIN, stops
   * working, and the sessions they began before it end.
   */
  resetPin(id: string): Promise<IssuedPin> {
    return this.serialize(async () => {
      const person = this.find(id)
      if (!person) throw new RequestError(404, 'This person is not on the school list.')
      if (person.role === 'admin') throw new RequestError(403, 'The principal’s PIN cannot be changed here.')
      const { pins, pin } = await this.withNewPin(id)
      await this.save(this.people, pins)
      return { person, pin }
    })
  }

  /** Removes a teacher or a student, and their PIN. They can no longer sign in. The principal cannot be removed. */
  remove(id: string): Promise<Account> {
    return this.serialize(async () => {
      const person = this.find(id)
      if (!person) throw new RequestError(404, 'This person is not on the school list.')
      if (person.role === 'admin') throw new RequestError(403, 'The principal’s account cannot be removed.')
      const pins = new Map(this.pins)
      pins.delete(id)
      await this.save(this.people.filter((item) => item.id !== id), pins)
      return person
    })
  }
}
