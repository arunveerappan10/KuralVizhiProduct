import type { QuestionMap, TimeSaved } from './insights.ts'
import type { SubjectId } from './school.ts'

/** A student's history with one lesson. Times on the lesson clock are in milliseconds. */
export interface LessonActivity {
  studentId: string
  lessonId: string
  /** ISO times of the first and latest visit. */
  firstAt: string
  lastAt: string
  opens: number
  /** Time spent with a board lesson open, or with a class video playing. */
  timeMs: number
  /** The furthest point reached in the lesson. */
  furthestMs: number
  questions: number
  /** The latest questions, newest first. */
  recent: AskedQuestion[]
  /** Study time on each day, by date in India such as "2026-12-11", for the weekly report. The last fourteen days are kept. */
  daily?: Record<string, number>
  /** Generated history for the demonstration school, replaced by the student's real use. */
  sample?: boolean
}

/** One question a student asked KuralVizhi about a lesson. */
export interface AskedQuestion {
  /** When it was asked, as an ISO time. */
  at: string
  text: string
  /** Where the student was on the lesson clock: the time in the class video, or the board step they were on. */
  atMs?: number
}

/** What a student's browser reports while they study. */
export type ActivityEvent =
  | { kind: 'open'; lessonId: string }
  | { kind: 'progress'; lessonId: string; timeMs: number; positionMs: number }
  | { kind: 'ask'; lessonId: string; question: string; atMs?: number }

/** The longest study time one progress report can add. Browsers report every 15 seconds. */
export const maximumReportMs = 60_000
/** The most questions kept on one student's record of one lesson, for the question map and the week's count. */
export const keptQuestions = 50
/** The questions of each record that a class report carries. The rest stay on the server. */
export const reportedQuestions = 5
const day = 24 * 60 * 60 * 1000
/** India Standard Time, five and a half hours ahead of UTC, all year. */
const indiaOffsetMs = 5.5 * 60 * 60 * 1000
const keptDays = 14

/** The date in India, such as "2026-12-11", that study at this moment counts towards. */
export const studyDay = (at: Date | number) => new Date((typeof at === 'number' ? at : at.getTime()) + indiaOffsetMs).toISOString().slice(0, 10)

/** The start of the week a report covers: midnight in India six days ago, so the week is today and the six days before. */
export const weekStart = (now = new Date()) => Date.parse(studyDay(now.getTime() - 6 * day) + 'T00:00:00+05:30')

/** Study time in the seven days in India up to and including today. */
export function weekTime(record: Pick<LessonActivity, 'daily'>, now = new Date()): number {
  const first = studyDay(weekStart(now))
  return Object.entries(record.daily ?? {}).reduce((total, [date, ms]) => total + (date >= first && Number.isFinite(ms) ? ms : 0), 0)
}

/** One board lesson or class video in a school report. */
export interface LessonSummary {
  id: string
  kind: 'board' | 'video'
  title: string
  subject: string
  subjectId?: SubjectId
  grade?: number
  teacherId?: string
  published: boolean
  isDemo: boolean
  createdAt: string
  durationMs: number
  status?: 'processing' | 'ready' | 'failed'
}

export interface SchoolReport {
  generatedAt: string
  lessons: LessonSummary[]
  /** Each record carries only its latest questions. */
  activity: LessonActivity[]
  /** Where students asked the most, for each lesson with placed questions. */
  maps: QuestionMap[]
  /** The questions KuralVizhi answered this week for this teacher, or for the whole school. */
  saved: TimeSaved
}

/** Adds one report to a student's record. Real use replaces generated sample history. */
export function applyActivity(record: LessonActivity | undefined, studentId: string, event: ActivityEvent,
  durationMs: number, now = new Date()): LessonActivity {
  const at = now.toISOString()
  const next: LessonActivity = record && !record.sample
    ? { ...record, recent: [...record.recent] }
    : { studentId, lessonId: event.lessonId, firstAt: at, lastAt: at, opens: 0, timeMs: 0, furthestMs: 0, questions: 0, recent: [] }
  next.lastAt = at
  if (event.kind === 'open') next.opens += 1
  if (event.kind === 'progress') {
    const added = Math.min(Math.max(0, event.timeMs), maximumReportMs)
    next.timeMs += added
    if (added > 0) {
      const today = studyDay(now)
      const oldest = studyDay(now.getTime() - (keptDays - 1) * day)
      const kept = Object.entries(next.daily ?? {}).filter(([date]) => date >= oldest && date !== today)
      next.daily = Object.fromEntries([...kept, [today, (next.daily?.[today] ?? 0) + added]])
    }
    const position = Math.max(0, event.positionMs)
    next.furthestMs = Math.max(next.furthestMs, durationMs > 0 ? Math.min(position, durationMs) : position)
  }
  if (event.kind === 'ask') {
    next.questions += 1
    const asked: AskedQuestion = { at, text: event.question.trim().slice(0, 200) }
    if (event.atMs !== undefined && Number.isFinite(event.atMs)) {
      const position = Math.round(Math.max(0, event.atMs))
      asked.atMs = durationMs > 0 ? Math.min(position, durationMs) : position
    }
    next.recent = [asked, ...next.recent].slice(0, keptQuestions)
  }
  return next
}

/** How much of the lesson the student has reached, from 0 to 1. */
export function completion(record: LessonActivity | undefined, durationMs: number): number {
  if (!record) return 0
  if (durationMs <= 0) return record.furthestMs > 0 ? 1 : 0
  return Math.min(1, record.furthestMs / durationMs)
}
