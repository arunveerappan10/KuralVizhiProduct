import { normalize } from './matching.ts'
import type { Language } from './models'
import type { SubjectId } from './school.ts'

/** All times are milliseconds from the start of the class video. */
export interface VideoFrame {
  id: string
  at: number
  width: number
  height: number
}

export interface TranscriptLine {
  start: number
  end: number
  text: string
}

/** One part of the class, as understood from the teacher's words and the board. */
export interface LessonSection {
  start: number
  end: number
  title: string
  titleTa: string
  /** A faithful summary of what the teacher said in this part. */
  teacherSaid: string
  /** What is written or drawn on the board, as plain text. */
  board: string
  /** The frame that best shows the board for this part, or an empty string. */
  frameId: string
  /** A detailed explanation for a student, including steps the teacher skipped. */
  explanation: string
}

/** A step, definition or piece of background the teacher skipped or assumed. The tutor explains it to students. */
export interface SkippedStep {
  /** One sentence naming what was skipped, in English. */
  text: string
  /** The same in Tamil. Empty for notes written before Tamil was asked for. */
  textTa: string
  /** Where in the class it was skipped, or null when it concerns the whole class. */
  at: number | null
}

export interface LessonNotes {
  title: string
  subject: string
  summary: string
  summaryTa: string
  sections: LessonSection[]
  concepts: { term: string; termTa: string; meaning: string }[]
  /** Steps or background the teacher assumed without explaining. */
  gaps: SkippedStep[]
  questions: { en: string[]; ta: string[] }
}

/** A skipped step from saved notes. Notes written before steps had times hold plain sentences. */
export function skippedStep(value: unknown): SkippedStep | null {
  if (typeof value === 'string') return value.trim() ? { text: value.trim(), textTa: '', at: null } : null
  const step = value as Partial<SkippedStep> | null
  if (!step || typeof step.text !== 'string' || !step.text.trim()) return null
  return { text: step.text.trim(), textTa: typeof step.textTa === 'string' ? step.textTa.trim() : '', at: Number.isFinite(step.at) ? Math.max(0, Math.round(step.at as number)) : null }
}

export type VideoStage = 'reading' | 'frames' | 'transcribing' | 'understanding'

export interface VideoLesson {
  id: string
  title: string
  subject: string
  /** The school subject. Lessons saved before subjects were chosen from a list have only the subject text. */
  subjectId?: SubjectId
  /** The class (standard) the lesson is for. Students see published lessons for their own class. */
  grade?: number
  /** The teacher who created the lesson. */
  teacherId?: string
  /** The language the teacher speaks in the video. */
  language: Language
  createdAt: string
  published: boolean
  status: 'processing' | 'ready' | 'failed'
  stage?: VideoStage
  /** Progress of the current stage, from 0 to 1. */
  progress: number
  error?: string
  /** Explains why AI notes are missing from a ready lesson. */
  notice?: string
  durationMs: number
  bytes: number
  mime: string
  frames: VideoFrame[]
  transcript: TranscriptLine[]
  notes?: LessonNotes
}

export interface TutorTurn {
  role: 'student' | 'tutor'
  text: string
}

export interface TutorRequest {
  question: string
  language: Language
  history: TutorTurn[]
  /** Where the student is in the video, so "this" can refer to the board on screen. */
  atMs?: number
}

export interface TutorReply {
  /** Plain words to speak aloud. */
  speech: string
  /** The same answer for the screen, where symbols such as = and ² are fine. */
  display: string
  /** Whether the answer comes from the class, from the tutor, or from both. */
  source: 'teacher' | 'teacher_and_tutor' | 'tutor'
  /** The moment in the video that this answer refers to. */
  momentMs: number | null
  /** True when nothing in the class answers the question, so it goes to the student's teacher. */
  unanswered?: boolean
  /**
   * The student's teacher already answered an alike question about this lesson, or confirmed KuralVizhi's explanation
   * of it, so this is that answer and the AI was not asked.
   */
  fromTeacher?: 'answered' | 'confirmed'
}

export const isVideoLessonId = (id: string) => /^v-[a-z0-9]{6,32}$/.test(id)

export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${String(minutes).padStart(2, '0')}:${seconds}`
}

/** A time the student can hear, such as "2 minutes 5 seconds" or "2 நிமிடம் 5 விநாடி". */
export function spokenClock(ms: number, language: Language): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  if (language === 'ta') return [minutes && `${minutes} நிமிடம்`, (seconds || !minutes) && `${seconds} விநாடி`].filter(Boolean).join(' ')
  const unit = (count: number, name: string) => `${count} ${name}${count === 1 ? '' : 's'}`
  return [minutes && unit(minutes, 'minute'), (seconds || !minutes) && unit(seconds, 'second')].filter(Boolean).join(' ')
}

export function transcriptText(lines: TranscriptLine[]): string {
  return lines.map((line) => `[${clock(line.start)}–${clock(line.end)}] ${line.text}`).join('\n')
}

/** The last frame shown at or before a moment, so "this" means the board on screen. */
export function frameAt<T extends { at: number }>(frames: T[], at: number): T | undefined {
  let found: T | undefined
  for (const frame of frames) {
    if (frame.at <= at) found = frame
    else break
  }
  return found ?? frames[0]
}

export function sectionAt(sections: LessonSection[], at: number): LessonSection | undefined {
  return sections.find((section) => at >= section.start && at < section.end)
    ?? [...sections].reverse().find((section) => section.start <= at)
}

const stopWords = new Set(('a an the is are was were be to of in on at for and or but what which who why how when where ' +
  'did do does i you we he she it this that these those can could would should will with from by about as so ' +
  'teacher sir miss explain tell me please say said').split(' '))

/** Words that carry meaning, with spoken numbers as digits, so "seven" finds "7". */
export function meaningWords(text: string): string[] {
  return normalize(text).split(' ').filter((word) => word && !stopWords.has(word))
}

/** The same word in another form, such as subtract and subtracting, or முக்கோணம் and முக்கோணங்கள். */
function alike(a: string, b: string): boolean {
  if (a === b) return true
  if (Math.min(a.length, b.length) < 4) return false
  if (a.startsWith(b) || b.startsWith(a)) return true
  let shared = 0
  while (shared < a.length && a[shared] === b[shared]) shared++
  return shared >= 5
}

/**
 * Without the AI tutor, find the stretch of class where the teacher's words best match a question.
 * Words the teacher rarely says count for more than words repeated throughout the class.
 * Returns a window of up to three consecutive lines, or null when nothing matches.
 */
export function findInTranscript(lines: TranscriptLine[], question: string): { start: number; end: number; text: string } | null {
  const wanted = [...new Set(meaningWords(question))]
  if (!wanted.length || !lines.length) return null
  const spoken = lines.map((line) => [...new Set(meaningWords(line.text))])
  const found = (term: string, said: string[]) => said.some((word) => alike(term, word))
  const weight = new Map(wanted.map((term) => {
    const count = spoken.filter((said) => found(term, said)).length
    return [term, count ? Math.log(1 + lines.length / count) : 0]
  }))
  let best = 0
  let bestIndex = -1
  spoken.forEach((said, index) => {
    const score = wanted.reduce((total, term) => total + (found(term, said) ? weight.get(term)! : 0), 0)
    if (score > best + 1e-9) {
      best = score
      bestIndex = index
    }
  })
  if (bestIndex < 0) return null
  const window = lines.slice(Math.max(0, bestIndex - 1), bestIndex + 2)
  return { start: window[0].start, end: window[window.length - 1].end, text: window.map((line) => line.text.trim()).join(' ') }
}
