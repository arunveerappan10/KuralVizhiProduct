import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, open, readdir, readFile, rename, unlink } from 'node:fs/promises'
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

/**
 * Replaces a file in one step, so a crash never leaves half a file: the text is written to a new file and flushed to
 * the disk, then the new file takes the old one's place. With `backup`, the file being replaced is first copied to
 * that name, so a damaged file can be recovered from the version before it.
 */
export async function writeTextFile(directory: string, fileName: string, text: string, options: { backup?: string } = {}): Promise<void> {
  await mkdir(directory, { recursive: true })
  const temporary = path.join(directory, '.writing-' + randomUUID())
  const destination = path.join(directory, fileName)
  const file = await open(temporary, 'wx', 0o600)
  try {
    try {
      await file.writeFile(text, 'utf8')
      await file.sync()
    } finally {
      await file.close()
    }
    if (options.backup) {
      // The copy is a convenience: the new file is saved even when it cannot be made.
      await copyFile(destination, path.join(directory, options.backup)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') console.error(`A backup of ${fileName} could not be made:`, error.message)
      })
    }
    await replaceLessonFile(temporary, destination)
  } catch (error) {
    await unlink(temporary).catch(() => undefined)
    throw error
  }
}

/** Replaces a JSON file in one step, so a crash never leaves half a file. */
export function writeJsonFile(directory: string, fileName: string, value: unknown, options: { backup?: string } = {}): Promise<void> {
  return writeTextFile(directory, fileName, JSON.stringify(value), options)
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
      // One damaged lesson is left out, so the rest of the school can still start.
      try {
        const text = await readFile(path.join(directory, file.name), 'utf8')
        const lesson = lessonSchema.parse(JSON.parse(text))
        if (!lesson.revision || lesson.isDemo || reserved.has(lesson.id) || file.name !== 'lesson-' + lesson.id + '.json')
          throw new Error('It is not a saved lesson.')
        store.lessons.set(lesson.id, { ...lesson, revision: lesson.revision })
      } catch (error) {
        console.error(`The lesson in ${file.name} could not be read and is left out.`, error instanceof Error ? error.message.slice(0, 300) : '')
      }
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
      await writeTextFile(this.directory, 'lesson-' + saved.id + '.json', json)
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
