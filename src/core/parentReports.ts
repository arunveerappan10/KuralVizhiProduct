import { completion, weekStart, weekTime, type LessonActivity, type LessonSummary } from './activity.ts'
import type { Doubt } from './doubts.ts'
import { questionMap, type PartOutline, type QuestionPart } from './insights.ts'
import type { Language } from './models'

// The weekly report for each student's family: what the student studied, asked and found hard in the seven days in
// India up to the report, today included. The class teacher or the principal sends it on WhatsApp, prints it, or plays it aloud.

/** One family's weekly report. Lessons are named by id; the report set lists them. */
export interface ParentReport {
  student: { id: string; name: string; nameTa: string; language: Language }
  /** Where the report goes: a parent's number, or the student's own number when no parent's number is saved. */
  phone: string
  toParent: boolean
  /** Study time in the last seven days. */
  timeMs: number
  /** Lessons opened in the week, the latest first, with how far the student has reached in each. */
  lessons: { id: string; progress: number }[]
  /** Published lessons for the student's class that the student has not opened yet. */
  notStarted: string[]
  /** Questions the student asked KuralVizhi in the week, and the latest three. */
  asked: number
  questions: { text: string; lessonId: string }[]
  /** The part of a lesson where the student asked the most this week, when they asked there at least twice. */
  hardest?: { lessonId: string; index: number; part: QuestionPart }
  /** Questions a teacher answered in the week. */
  answered: { question: string; lessonId: string; teacherName: string; teacherNameTa: string; confirmed: boolean }[]
  /** Questions still waiting for a teacher. */
  waiting: number
}

/** The reports for one class, with the lessons they name and who sends them. */
export interface ParentReportSet {
  generatedAt: string
  /** The start of the week reported: midnight in India, six days before the report. */
  since: string
  classId: string
  /** The class teacher, who usually sends the reports. */
  classTeacher?: { name: string; nameTa: string }
  lessons: LessonSummary[]
  reports: ParentReport[]
}

/** A student's report for the week before `now`. `lessons` are the published lessons for the student's class. */
export function parentReport(input: {
  student: ParentReport['student'] & { phone: string; parentPhone?: string }
  lessons: LessonSummary[]
  records: LessonActivity[]
  outlines: Map<string, PartOutline[]>
  doubts: Doubt[]
  teacherNames: (id: string | undefined) => { name: string; nameTa: string }
  now?: Date
}): ParentReport {
  const { student, lessons, outlines, teacherNames, now = new Date() } = input
  const since = weekStart(now)
  const inWeek = (iso: string | undefined) => iso !== undefined && Date.parse(iso) >= since
  const offered = new Map(lessons.map((lesson) => [lesson.id, lesson]))
  const records = input.records.filter((record) => record.studentId === student.id && offered.has(record.lessonId))
  const opened = new Set(records.map((record) => record.lessonId))
  const thisWeek = records.map((record) => ({ ...record, recent: record.recent.filter((entry) => inWeek(entry.at)) }))
  const questions = thisWeek.flatMap((record) => record.recent.map((entry) => ({ ...entry, lessonId: record.lessonId })))
    .sort((a, b) => b.at.localeCompare(a.at))

  // The busiest part of any lesson, counting only this week's questions.
  let hardest: ParentReport['hardest']
  for (const record of thisWeek) {
    const map = questionMap(record.lessonId, outlines.get(record.lessonId) ?? [], [record])
    const part = map?.parts[map.busiest]
    if (map && part && part.questions >= 2 && part.questions > (hardest?.part.questions ?? 0)) {
      hardest = { lessonId: record.lessonId, index: map.busiest, part }
    }
  }

  const doubts = input.doubts.filter((doubt) => doubt.studentId === student.id)
  return {
    student: { id: student.id, name: student.name, nameTa: student.nameTa, language: student.language },
    phone: student.parentPhone || student.phone,
    toParent: Boolean(student.parentPhone),
    timeMs: records.reduce((total, record) => total + weekTime(record, now), 0),
    lessons: records.filter((record) => inWeek(record.lastAt)).sort((a, b) => b.lastAt.localeCompare(a.lastAt))
      .map((record) => ({ id: record.lessonId, progress: completion(record, offered.get(record.lessonId)!.durationMs) })),
    notStarted: lessons.filter((lesson) => !opened.has(lesson.id)).map((lesson) => lesson.id),
    asked: questions.length,
    questions: questions.slice(0, 3).map(({ text, lessonId }) => ({ text, lessonId })),
    ...(hardest ? { hardest } : {}),
    answered: doubts.filter((doubt) => doubt.status === 'answered' && inWeek(doubt.answeredAt))
      .sort((a, b) => (b.answeredAt ?? '').localeCompare(a.answeredAt ?? ''))
      .map((doubt) => {
        const teacher = teacherNames(doubt.teacherId)
        return { question: doubt.question, lessonId: doubt.lessonId, teacherName: teacher.name, teacherNameTa: teacher.nameTa, confirmed: Boolean(doubt.confirmed) }
      }),
    waiting: doubts.filter((doubt) => doubt.status === 'open').length,
  }
}
