import type { LessonActivity } from './activity.ts'
import { sessionTime } from './history.ts'
import { normalize } from './matching.ts'
import type { Lesson } from './models'
import type { VideoLesson } from './video.ts'

// Two views of students' questions for teachers and the principal: where in each lesson students asked KuralVizhi
// the most ("where the class got lost"), and how much teacher time KuralVizhi saved by answering questions itself.

/** One part of a lesson on the question map: a board step, a part of a class video, or a stretch of a video without notes. */
export interface QuestionPart {
  start: number
  end: number
  /** The board step, so that the Tamil names of the demonstration boards can be shown. */
  boardId?: string
  /** The board step or the title of the part. Empty for a stretch of a class video without notes. */
  label: string
  labelTa?: string
  /** What the teacher said in this part, shortened, and in Tamil when the lesson has it. */
  said?: string
  saidTa?: string
  /** Steps that KuralVizhi found the teacher skipped in this part. */
  skipped: { text: string; textTa: string }[]
  /** Questions students asked KuralVizhi in this part, and how many students asked them. */
  questions: number
  students: number
  /** The questions asked most often in this part, most first. */
  top: { text: string; count: number }[]
}

/** A lesson's parts, before questions are counted. */
export type PartOutline = Omit<QuestionPart, 'questions' | 'students' | 'top'>

/** Where students asked the most in one lesson. */
export interface QuestionMap {
  lessonId: string
  /** Questions with a known place in the lesson. Questions asked before places were recorded are left out. */
  placed: number
  parts: QuestionPart[]
  /** The part with the most questions. */
  busiest: number
}

/** Teacher time saved in the week before the report. */
export interface TimeSaved {
  /** The start of the week counted. */
  since: string
  /** Questions students asked KuralVizhi. */
  asked: number
  /** Questions sent on to a teacher, because KuralVizhi could not answer them or the student asked for the teacher. */
  sent: number
  /** Questions KuralVizhi answered without a teacher. */
  answered: number
  /** The teacher time those answers saved. */
  minutes: number
}

/** The time a teacher would take to answer one student's question, one to one. A cautious estimate. */
export const minutesPerQuestion = 3
/** The most stretches a class video without notes is cut into. */
const maximumStretches = 12
const week = 7 * 24 * 60 * 60 * 1000

/** Text shortened at a word, for a part's summary. */
function shorten(text: string, length = 220): string {
  const tidy = text.trim().replace(/\s+/gu, ' ')
  if (tidy.length <= length) return tidy
  const cut = tidy.slice(0, length)
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), length / 2)).replace(/[,;:]$/u, '') + '…'
}

/** A board lesson's parts are its board steps, which students move through one at a time. */
export function boardOutline(lesson: Lesson): PartOutline[] {
  const steps = [...lesson.snapshots].sort((a, b) => a.at - b.at)
  const end = sessionTime(lesson)
  return steps.map((step, index) => {
    const next = steps[index + 1]
    const spoken = lesson.segments.filter((segment) => segment.start >= step.at && (!next || segment.start < next.at))
      .sort((a, b) => a.start - b.start)
    const said = spoken.map((segment) => segment.text.trim()).filter(Boolean).join(' ')
    const saidTa = spoken.every((segment) => segment.translationTa?.trim())
      ? spoken.map((segment) => segment.translationTa!.trim()).join(' ') : ''
    return {
      start: step.at, end: next ? next.at : Math.max(end, step.at), boardId: step.id, label: step.label,
      ...(said ? { said: shorten(said) } : {}), ...(saidTa ? { saidTa: shorten(saidTa) } : {}), skipped: [],
    }
  })
}

/** A class video's parts come from its AI notes. Without notes, the class is cut into stretches of at least a minute. */
export function videoOutline(video: VideoLesson): PartOutline[] {
  const sections = [...(video.notes?.sections ?? [])].sort((a, b) => a.start - b.start)
  const gaps = video.notes?.gaps ?? []
  if (sections.length) {
    return sections.map((section, index) => {
      const next = sections[index + 1]
      const end = next ? next.start : Math.max(section.end, video.durationMs, section.start)
      const skipped = gaps.filter((gap) => gap.at !== null && gap.at >= section.start && gap.at < end)
        .map((gap) => ({ text: gap.text, textTa: gap.textTa }))
      return {
        start: section.start, end, label: section.title, ...(section.titleTa ? { labelTa: section.titleTa } : {}),
        ...(section.teacherSaid.trim() ? { said: shorten(section.teacherSaid) } : {}), skipped,
      }
    })
  }
  const duration = Math.max(1, video.durationMs)
  const count = Math.min(maximumStretches, Math.max(1, Math.ceil(duration / 60_000)))
  return Array.from({ length: count }, (_, index) => {
    const start = Math.round((index * duration) / count)
    const end = Math.round(((index + 1) * duration) / count)
    const said = video.transcript.filter((line) => line.start >= start && line.start < end).map((line) => line.text.trim()).join(' ')
    return { start, end, label: '', ...(said ? { said: shorten(said) } : {}), skipped: [] }
  })
}

/** The part a question belongs to: the last part that starts at or before it. */
function partAt(outline: PartOutline[], atMs: number): number {
  let found = 0
  outline.forEach((part, index) => { if (part.start <= atMs) found = index })
  return found
}

/**
 * Places each question students asked on the lesson part where they asked it, and finds the part with the most.
 * Questions with the same words are counted together. Returns null when no question has a place in this lesson.
 */
export function questionMap(lessonId: string, outline: PartOutline[], records: LessonActivity[]): QuestionMap | null {
  if (!outline.length) return null
  const tallies = outline.map(() => ({ questions: 0, students: new Set<string>(), asked: new Map<string, { text: string; count: number; at: string }>() }))
  let placed = 0
  for (const record of records) {
    if (record.lessonId !== lessonId) continue
    for (const entry of record.recent) {
      if (entry.atMs === undefined || !Number.isFinite(entry.atMs)) continue
      const tally = tallies[partAt(outline, entry.atMs)]
      tally.questions += 1
      tally.students.add(record.studentId)
      const key = normalize(entry.text) || entry.text
      const same = tally.asked.get(key)
      if (!same) tally.asked.set(key, { text: entry.text, count: 1, at: entry.at })
      else {
        same.count += 1
        // The latest wording stands for the group.
        if (entry.at > same.at) Object.assign(same, { text: entry.text, at: entry.at })
      }
      placed += 1
    }
  }
  if (!placed) return null
  const parts = outline.map((part, index): QuestionPart => ({
    ...part,
    questions: tallies[index].questions,
    students: tallies[index].students.size,
    top: [...tallies[index].asked.values()].sort((a, b) => b.count - a.count || b.at.localeCompare(a.at))
      .slice(0, 3).map(({ text, count }) => ({ text, count })),
  }))
  // More questions first, then more students. An earlier part wins a tie, as students reach it first.
  const busiest = parts.reduce((best, part, index) =>
    part.questions > parts[best].questions || (part.questions === parts[best].questions && part.students > parts[best].students) ? index : best, 0)
  return { lessonId, placed, parts, busiest }
}

/**
 * Questions students asked KuralVizhi in the week before `now`, the ones sent on to teachers, and the teacher time
 * saved by the rest. A question sent on was asked first, so the questions asked are never fewer than those sent.
 */
export function timeSaved(records: LessonActivity[], sent: { askedAt: string }[], now = new Date()): TimeSaved {
  const from = now.getTime() - week
  const inWeek = (iso: string) => Date.parse(iso) >= from
  const toTeachers = sent.filter((doubt) => inWeek(doubt.askedAt)).length
  const asked = Math.max(toTeachers, records.reduce((total, record) => total + record.recent.filter((entry) => inWeek(entry.at)).length, 0))
  const answered = asked - toTeachers
  return { since: new Date(from).toISOString(), asked, sent: toTeachers, answered, minutes: answered * minutesPerQuestion }
}
