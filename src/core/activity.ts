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
  recent: { at: string; text: string }[]
  /** Generated history for the demonstration school, replaced by the student's real use. */
  sample?: boolean
}

/** What a student's browser reports while they study. */
export type ActivityEvent =
  | { kind: 'open'; lessonId: string }
  | { kind: 'progress'; lessonId: string; timeMs: number; positionMs: number }
  | { kind: 'ask'; lessonId: string; question: string }

/** The longest study time one progress report can add. Browsers report every 15 seconds. */
export const maximumReportMs = 60_000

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
  activity: LessonActivity[]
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
    next.timeMs += Math.min(Math.max(0, event.timeMs), maximumReportMs)
    const position = Math.max(0, event.positionMs)
    next.furthestMs = Math.max(next.furthestMs, durationMs > 0 ? Math.min(position, durationMs) : position)
  }
  if (event.kind === 'ask') {
    next.questions += 1
    next.recent = [{ at, text: event.question.trim().slice(0, 200) }, ...next.recent].slice(0, 5)
  }
  return next
}

/** How much of the lesson the student has reached, from 0 to 1. */
export function completion(record: LessonActivity | undefined, durationMs: number): number {
  if (!record) return 0
  if (durationMs <= 0) return record.furthestMs > 0 ? 1 : 0
  return Math.min(1, record.furthestMs / durationMs)
}
