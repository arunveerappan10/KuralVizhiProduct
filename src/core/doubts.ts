import { normalize } from './matching.ts'
import type { Language } from './models'
import type { SubjectId } from './school.ts'

/**
 * A question a student sent to their teachers, because the lesson could not answer it or because the student
 * asked for the teacher. Teachers of the subject in the student's class answer it, and the student sees the answer.
 */
export interface Doubt {
  id: string
  studentId: string
  /** The student's class, such as "9" for Class 9. */
  classId: string
  lessonId: string
  lessonKind: 'board' | 'video'
  /** The lesson's title when the question was asked. */
  lessonTitle: string
  subjectId: SubjectId
  grade: number
  question: string
  language: Language
  /** Where the student was: the time in the class video, or on the board lesson's clock. */
  atMs?: number
  /** The lesson had no answer, or the student asked for the teacher. */
  reason: 'unanswered' | 'student'
  /** What KuralVizhi explained to the student before the question reached the teacher. */
  aiAnswer?: string
  askedAt: string
  status: 'open' | 'answered' | 'closed'
  answer?: string
  /** The teacher confirmed KuralVizhi's explanation instead of writing their own. */
  confirmed?: boolean
  /** The teacher who answered or closed the question. */
  teacherId?: string
  answeredAt?: string
  /** When the student first saw the answer. */
  seenAt?: string
}

/** A question with the names its reader needs. */
export interface DoubtView extends Doubt {
  studentName: string
  studentNameTa: string
  teacherName?: string
  teacherNameTa?: string
  /** The teachers who can answer it. Empty when nobody teaches this subject in the student's class. */
  teachers: { id: string; name: string; nameTa: string }[]
}

/** What a student's browser sends. The server adds the class, subject and lesson details. */
export interface NewDoubt {
  lessonId: string
  question: string
  language: Language
  atMs?: number
  reason: Doubt['reason']
  /** KuralVizhi's explanation, so the teacher can check it. */
  aiAnswer?: string
}

/** Questions with the same words about the same lesson are answered together. */
export const doubtGroupKey = (doubt: Pick<Doubt, 'lessonId' | 'question'>) => doubt.lessonId + ' ' + normalize(doubt.question)

/** An unanswered question goes to the teacher when it has at least two words, so a stray sound is not sent. */
export function worthSending(question: string): boolean {
  return normalize(question).split(' ').filter(Boolean).length >= 2
}

/** Tamil when the text is written in Tamil script, so it is read aloud with a Tamil voice. */
export const textLanguage = (text: string): Language => (/[஀-௿]/u.test(text) ? 'ta' : 'en')
