import { randomUUID } from 'node:crypto'
import { mkdir, open, readdir, readFile, rename, unlink } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { createDemoLessons } from '../src/core/demos'
import type { Lesson } from '../src/core/models'
import { lessonSchema, type StoredLesson } from './schema'

export class RequestError extends Error {
  constructor(public readonly status: number, message: string) { super(message) }
}

export const lessonByteLimit = 12 * 1024 * 1024
const maximumLessons = 200
const demoLessons = createDemoLessons()
const reserved = new Set(demoLessons.map(lesson => lesson.id))
const renameDelays = [40, 100, 240, 500, 1000]
const windowsFileLocks = new Set(['EBUSY', 'EPERM', 'EACCES'])

/** A Windows sync client can briefly hold the destination open during replacement. */
export async function replaceLessonFile(temporary: string, destination: string, platform = process.platform, move = rename): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await move(temporary, destination)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      if (platform !== 'win32' || !code || !windowsFileLocks.has(code) || attempt >= renameDelays.length) throw error
      await delay(renameDelays[attempt])
    }
  }
}

/** Replaces a JSON file in one step, so a crash never leaves half a file. */
export async function writeJsonFile(directory: string, fileName: string, value: unknown): Promise<void> {
  await mkdir(directory, { recursive: true })
  const temporary = path.join(directory, '.writing-' + randomUUID())
  const file = await open(temporary, 'wx', 0o600)
  try {
    try {
      await file.writeFile(JSON.stringify(value), 'utf8')
      await file.sync()
    } finally {
      await file.close()
    }
    await replaceLessonFile(temporary, path.join(directory, fileName))
  } catch (error) {
    await unlink(temporary).catch(() => undefined)
    throw error
  }
}

export class LessonStore {
  private readonly lessons = new Map<string, StoredLesson>()
  private pending: Promise<unknown> = Promise.resolve()

  private constructor(private readonly directory: string) {}

  static async open(directory: string): Promise<LessonStore> {
    const store = new LessonStore(directory)
    await mkdir(directory, { recursive: true })
    for (const file of await readdir(directory, { withFileTypes: true })) {
      if (!file.isFile() || !/^lesson-[a-zA-Z0-9_-]{1,128}\.json$/.test(file.name)) continue
      const text = await readFile(path.join(directory, file.name), 'utf8')
      const lesson = lessonSchema.parse(JSON.parse(text))
      if (!lesson.revision || lesson.isDemo || reserved.has(lesson.id) || file.name !== 'lesson-' + lesson.id + '.json')
        throw new Error('Invalid stored lesson in ' + file.name)
      store.lessons.set(lesson.id, { ...lesson, revision: lesson.revision })
    }
    return store
  }

  list(): Lesson[] {
    return [...demoLessons, ...[...this.lessons.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt))]
  }

  /** A saved or demonstration lesson. */
  find(id: string): Lesson | undefined {
    return this.lessons.get(id) ?? demoLessons.find((lesson) => lesson.id === id)
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const work = this.pending.then(operation)
    // A failed write leaves the last committed state available to future requests.
    this.pending = work.catch(() => undefined)
    return work
  }

  save(lesson: Lesson & { revision?: number }): Promise<StoredLesson> {
    return this.serialize(async () => {
      if (lesson.isDemo || reserved.has(lesson.id)) throw new RequestError(403, 'Demonstration lessons are read-only.')
      const current = this.lessons.get(lesson.id)
      if (current?.revision !== lesson.revision)
        throw new RequestError(409, 'This lesson changed in another session. Reload before editing it again.')
      if (current && !isDeepStrictEqual(current.snapshots, lesson.snapshots.slice(0, current.snapshots.length)))
        throw new RequestError(409, 'Existing board history is preserved. Add a new board state to change the board.')
      if (!current && this.lessons.size >= maximumLessons)
        throw new RequestError(409, 'The lesson library is full. Delete a lesson to make room.')
      const saved = { ...lesson, revision: (current?.revision ?? 0) + 1 }
      const json = JSON.stringify(saved)
      if (Buffer.byteLength(json) > lessonByteLimit) throw new RequestError(413, 'Lesson exceeds the 12 MiB size limit.')
      const destination = path.join(this.directory, 'lesson-' + saved.id + '.json')
      const temporary = path.join(this.directory, '.writing-' + randomUUID())
      const file = await open(temporary, 'wx', 0o600)
      try {
        try {
          await file.writeFile(json, 'utf8')
          await file.sync()
        } finally {
          await file.close()
        }
        await replaceLessonFile(temporary, destination)
      } catch (error) {
        await unlink(temporary).catch(() => undefined)
        throw error
      }
      this.lessons.set(saved.id, saved)
      return saved
    })
  }

  delete(id: string): Promise<void> {
    return this.serialize(async () => {
      if (reserved.has(id)) throw new RequestError(403, 'Demonstration lessons are read-only.')
      if (!this.lessons.has(id)) throw new RequestError(404, 'Lesson could not be found.')
      await unlink(path.join(this.directory, 'lesson-' + id + '.json'))
      this.lessons.delete(id)
    })
  }
}
