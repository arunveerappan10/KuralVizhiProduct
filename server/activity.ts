import { readFile, rename } from 'node:fs/promises'
import path from 'node:path'
import { applyActivity, createDemoLessons, maximumReportMs, sessionTime, studyDay, type ActivityEvent, type LessonActivity } from '../src/core'
import { demoAccounts, isStudent, studentGrade } from '../src/auth/accounts'
import { writeJsonFile } from './store'

const fileName = 'activity.json'
/** Study time reported in quick succession waits this long before it is written, at most. Shutdown writes it at once. */
export const saveDelayMs = 5000
/**
 * The study time a student can report ahead of the clock. Time is credited no faster than it passes, across all of a
 * student's open lessons, with this much to spare for a slow network or a timer that fires early.
 */
export const studyAllowanceMs = maximumReportMs + 15_000
const day = 24 * 60 * 60 * 1000
const key = (record: { studentId: string; lessonId: string }) => record.studentId + ' ' + record.lessonId

function looksValid(record: unknown): record is LessonActivity {
  const item = record as LessonActivity
  return Boolean(item) && typeof item.studentId === 'string' && typeof item.lessonId === 'string'
    && typeof item.lastAt === 'string' && Number.isFinite(item.timeMs) && Array.isArray(item.recent)
    && (item.daily === undefined || (typeof item.daily === 'object' && item.daily !== null && !Array.isArray(item.daily)))
}

/** A stable number from 0 to 1 for a piece of text, so sample history is the same on every start. */
function roll(text: string): number {
  let hash = 2166136261
  for (const character of text) hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619)
  return (hash >>> 0) / 2 ** 32
}

/** The step students find hardest in each demonstration lesson, which most sample questions are about. */
const hardConcepts = new Set(['linear-balance-rule', 'geo-hypotenuse-concept', 'frac-same-denominator', 'matter-change-concept'])

/**
 * Viewing history for the demonstration lessons, so the principal's dashboard has something to show before
 * students use it. Each record is marked as a sample, and a student's real use replaces it.
 */
export function sampleActivity(now = new Date()): LessonActivity[] {
  const records: LessonActivity[] = []
  for (const lesson of createDemoLessons()) {
    const duration = sessionTime(lesson)
    // Each question is asked on the board step where the teacher explains its answer.
    const concepts = lesson.concepts.map((concept) => {
      const start = lesson.segments.find((segment) => segment.id === concept.segmentIds[0])?.start ?? 0
      return {
        en: concept.label, ta: concept.aliases.find((alias) => /[஀-௿]/u.test(alias)) ?? concept.label,
        atMs: Math.max(0, ...lesson.snapshots.filter((step) => step.at <= start).map((step) => step.at)),
      }
    })
    const hard = lesson.concepts.findIndex((concept) => hardConcepts.has(concept.id))
    for (const student of demoAccounts.filter(isStudent)) {
      if (studentGrade(student) !== lesson.grade) continue
      const chance = roll(student.id + lesson.id)
      // About a third of each class has not opened the lesson yet.
      if (chance < 0.32) continue
      const spread = roll(lesson.id + student.id)
      const reached = Math.min(1, 0.25 + chance * 0.85)
      const lastAt = now.getTime() - Math.round(spread * 8 * day) - 2 * 60 * 60 * 1000
      const questions = Math.floor(chance * 10) % 4
      records.push({
        studentId: student.id, lessonId: lesson.id, sample: true,
        firstAt: new Date(lastAt - Math.round(roll(student.id) * 3 * day)).toISOString(),
        lastAt: new Date(lastAt).toISOString(),
        opens: 1 + Math.floor(spread * 3),
        timeMs: Math.round((2 + chance * 7) * 60_000),
        // The sample's study time all falls on its last day.
        daily: { [studyDay(lastAt)]: Math.round((2 + chance * 7) * 60_000) },
        furthestMs: Math.round(duration * reached),
        questions,
        recent: Array.from({ length: questions }, (_, index) => {
          // About half of the questions are about the lesson's hardest step.
          const asked = concepts[hard >= 0 && roll(student.id + lesson.id + index) < 0.5 ? hard : (index + Math.floor(spread * 7)) % concepts.length]
          return { at: new Date(lastAt - index * 40 * 60 * 1000).toISOString(), text: student.language === 'ta' ? asked.ta : asked.en, atMs: asked.atMs }
        }),
      })
    }
  }
  return records
}

/**
 * How much study time each student may still report: it grows as the clock runs, up to the allowance. A browser
 * that reports more time than has passed, or two tabs that each report the same minutes, get only the time that passed.
 */
export class StudyClock {
  private readonly allowances = new Map<string, { ms: number; at: number }>()

  constructor(private readonly now: () => number = Date.now) {}

  /** The part of the reported time that is credited, which is then used up. */
  credit(studentId: string, reportedMs: number): number {
    const now = this.now()
    const last = this.allowances.get(studentId)
    const available = last ? Math.min(studyAllowanceMs, last.ms + Math.max(0, now - last.at)) : studyAllowanceMs
    const credited = Math.max(0, Math.min(reportedMs, available))
    this.allowances.set(studentId, { ms: available - credited, at: now })
    return credited
  }
}

/** What each student opened, how far they got and what they asked. Saved as one JSON file. */
export class ActivityStore {
  private readonly records = new Map<string, LessonActivity>()
  private readonly clock = new StudyClock()
  private writes: Promise<void> = Promise.resolve()
  private timer: NodeJS.Timeout | undefined

  private constructor(private readonly directory: string, private samples: LessonActivity[]) {}

  static async open(directory: string, options: { samples?: boolean } = {}): Promise<ActivityStore> {
    const store = new ActivityStore(directory, options.samples === false ? [] : sampleActivity())
    const file = path.join(directory, fileName)
    try {
      const saved: unknown = JSON.parse(await readFile(file, 'utf8'))
      if (!Array.isArray(saved)) throw new Error('The file does not hold a list.')
      for (const record of saved) if (looksValid(record)) store.records.set(key(record), record)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return store
      // Keep a damaged file for inspection rather than overwriting it.
      const aside = path.join(directory, 'activity.damaged-' + Date.now() + '.json')
      await rename(file, aside).catch(() => undefined)
      console.error('Viewing history could not be read and was moved to ' + aside + '.', error instanceof Error ? error.message : '')
    }
    return store
  }

  record(studentId: string, event: ActivityEvent, durationMs: number): LessonActivity {
    const id = studentId + ' ' + event.lessonId
    const credited: ActivityEvent = event.kind === 'progress' ? { ...event, timeMs: this.clock.credit(studentId, event.timeMs) } : event
    const next = applyActivity(this.records.get(id), studentId, credited, durationMs)
    this.records.set(id, next)
    this.scheduleSave()
    return next
  }

  /** Real records, plus sample history for any student and lesson without real use. */
  list(): LessonActivity[] {
    const real = [...this.records.values()]
    const taken = new Set(real.map(key))
    return [...real, ...this.samples.filter((sample) => !taken.has(key(sample)))]
  }

  /** Deletes a student's history, when the principal removes them from the school. */
  forget(studentId: string) {
    this.samples = this.samples.filter((record) => record.studentId !== studentId)
    let changed = false
    for (const [id, record] of this.records) {
      if (record.studentId !== studentId) continue
      this.records.delete(id)
      changed = true
    }
    if (changed) this.scheduleSave()
  }

  /** Writes any pending changes now, for tests and shutdown. */
  flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = undefined
      return this.save()
    }
    return this.writes
  }

  private scheduleSave() {
    if (this.timer) return
    // Progress arrives every few seconds from every student studying, so the whole file is written at most every five seconds.
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.save()
    }, saveDelayMs)
    this.timer.unref?.()
  }

  private save(): Promise<void> {
    const work = this.writes.then(() => writeJsonFile(this.directory, fileName, [...this.records.values()]))
    this.writes = work.catch((error) => {
      console.error('Viewing history could not be saved:', error instanceof Error ? error.message : error)
    })
    return this.writes
  }
}
