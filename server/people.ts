import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { subjectIds } from '../src/core/school'
import {
  classById, colorFor, compareClasses, demoAccounts, sections, standards, type Account, type Role, type SchoolClass, type Teacher,
} from '../src/auth/accounts'
import { RequestError, writeJsonFile } from './store'

// The school's teachers and students. The demonstration school is the starting point, and the principal's
// changes are saved in people.json in the data directory.

const fileName = 'people.json'
/** Enough for a large school, and small enough to keep in memory. */
const maximumPeople = 3000
const language = z.enum(['en', 'ta'])
// Any standard from 1 to 12 with one of the sections, such as 7-B.
const classId = z.string().max(5).refine((id) => classById(id) !== undefined, 'Choose a class from 1 to 12 and a section from A to H.')
const allClassCount = standards.length * sections.length
const tidy = (value: string) => value.trim().replace(/\s+/gu, ' ')
const name = z.string().max(200).transform(tidy)
  .pipe(z.string().min(2, 'Enter a name of at least two letters.').max(60, 'Names can be up to 60 characters.'))
const tamilName = z.string().max(200).transform(tidy).pipe(z.string().max(60, 'Names can be up to 60 characters.'))
// Accepts 98765 43210, +91 98765 43210 and 098765 43210.
const mobile = z.string().max(24).transform((value) => value.replace(/[\s-]/gu, '').replace(/^(?:\+91|91|0)(?=\d{10}$)/u, ''))
  .pipe(z.string().regex(/^[6-9]\d{9}$/u, 'Enter a 10-digit mobile number that starts with 6, 7, 8 or 9.'))

const newPersonSchema = z.discriminatedUnion('role', [
  z.object({
    role: z.literal('teacher'), name, nameTa: tamilName.optional(), phone: mobile, language,
    subjects: z.array(z.enum(subjectIds)).min(1, 'Choose at least one subject.').max(subjectIds.length),
    classIds: z.array(classId).min(1, 'Choose at least one class.').max(allClassCount),
    classTeacherOf: classId.optional(),
  }).strict(),
  z.object({ role: z.literal('student'), name, nameTa: tamilName.optional(), phone: mobile, language, classId }).strict(),
], { error: 'Choose whether to add a teacher or a student.' })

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
    z.object({ ...stored, role: z.literal('teacher'), subjects: z.array(z.enum(subjectIds)), classIds: z.array(classId), classTeacherOf: classId.optional() }),
    z.object({ ...stored, role: z.literal('student'), classId }),
  ])).max(maximumPeople),
})

function withoutLead(teacher: Teacher): Teacher {
  const { classTeacherOf: _lead, ...rest } = teacher
  return rest
}

export class PeopleStore {
  private pending: Promise<unknown> = Promise.resolve()

  private constructor(private readonly directory: string, private people: Account[]) {}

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
    return new PeopleStore(directory, result.data.people)
  }

  list(): Account[] {
    return this.people
  }

  find(id: string): Account | undefined {
    return this.people.find((person) => person.id === id)
  }

  findByPhone(role: Role, phone: string): Account | undefined {
    return this.people.find((person) => person.role === role && person.phone === phone)
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const work = this.pending.then(operation)
    this.pending = work.catch(() => undefined)
    return work
  }

  private async save(people: Account[]) {
    await writeJsonFile(this.directory, fileName, { version: 1, people })
    this.people = people
  }

  /** Adds a teacher or a student. A teacher made class teacher takes over that class from the previous one. */
  add(input: unknown): Promise<Account> {
    const result = newPersonSchema.safeParse(input)
    if (!result.success) return Promise.reject(new RequestError(400, result.error.issues[0].message))
    const details = result.data
    return this.serialize(async () => {
      if (this.people.length >= maximumPeople) throw new RequestError(409, 'The school list is full. Remove someone to add another person.')
      const owner = this.people.find((person) => person.phone === details.phone)
      if (owner) throw new RequestError(409, `This mobile number already belongs to ${owner.name}.`)
      const base = {
        id: details.role + '-' + randomUUID().replace(/-/gu, '').slice(0, 10),
        name: details.name, nameTa: details.nameTa || details.name, phone: details.phone, language: details.language,
        color: colorFor(this.people.length),
      }
      let people = this.people
      let person: Account
      if (details.role === 'teacher') {
        // Subjects and classes are kept in timetable and school order.
        const classes = [...new Set(details.classIds)].map(classById).filter((item): item is SchoolClass => item !== undefined)
          .sort(compareClasses).map((item) => item.id)
        if (details.classTeacherOf && !classes.includes(details.classTeacherOf)) throw new RequestError(400, 'A class teacher must also teach that class.')
        person = {
          ...base, role: 'teacher', subjects: subjectIds.filter((id) => details.subjects.includes(id)), classIds: classes,
          ...(details.classTeacherOf ? { classTeacherOf: details.classTeacherOf } : {}),
        }
        if (details.classTeacherOf) {
          people = people.map((other) => other.role === 'teacher' && other.classTeacherOf === details.classTeacherOf ? withoutLead(other) : other)
        }
      } else {
        person = { ...base, role: 'student', classId: details.classId }
      }
      await this.save([...people, person])
      return person
    })
  }

  /** Removes a teacher or a student. They can no longer sign in. The principal cannot be removed. */
  remove(id: string): Promise<Account> {
    return this.serialize(async () => {
      const person = this.find(id)
      if (!person) throw new RequestError(404, 'This person is not on the school list.')
      if (person.role === 'admin') throw new RequestError(403, 'The principal’s account cannot be removed.')
      await this.save(this.people.filter((item) => item.id !== id))
      return person
    })
  }
}
