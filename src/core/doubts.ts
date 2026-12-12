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
  /** The earlier question in the same conversation, which a teacher had replied to before the student asked this one. */
  followUpOf?: string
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
  /** The question this one follows up, in the same conversation with the teacher. */
  followUpOf?: string
}

/**
 * Questions with the same words about the same lesson are answered together. A follow-up belongs to its own
 * conversation, so it is never answered together with another student's question.
 */
export const doubtGroupKey = (doubt: Pick<Doubt, 'lessonId' | 'question' | 'followUpOf'>) =>
  (doubt.followUpOf ? 'follow-up ' + doubt.followUpOf : doubt.lessonId) + ' ' + normalize(doubt.question)

type Linked = Pick<Doubt, 'id' | 'askedAt' | 'followUpOf'>

/** Each conversation with the teachers, oldest first: a question, then each follow-up the student asked after a reply. */
export function conversations<T extends Linked>(doubts: T[]): T[][] {
  const known = new Set(doubts.map((doubt) => doubt.id))
  const next = new Map<string, T>()
  for (const doubt of [...doubts].sort((a, b) => a.askedAt.localeCompare(b.askedAt))) {
    if (doubt.followUpOf && known.has(doubt.followUpOf) && !next.has(doubt.followUpOf)) next.set(doubt.followUpOf, doubt)
  }
  const following = new Set([...next.values()].map((doubt) => doubt.id))
  return doubts.filter((doubt) => !following.has(doubt.id)).map((first) => {
    const thread = [first]
    for (let item = next.get(first.id); item && !thread.includes(item); item = next.get(item.id)) thread.push(item)
    return thread
  })
}

/** The questions before this one in its conversation, oldest first. */
export function earlierInConversation<T extends Linked>(doubt: T, all: T[]): T[] {
  const byId = new Map(all.map((item) => [item.id, item]))
  const earlier: T[] = []
  for (let parent = doubt.followUpOf ? byId.get(doubt.followUpOf) : undefined; parent && parent !== doubt && !earlier.includes(parent);
    parent = parent.followUpOf ? byId.get(parent.followUpOf) : undefined) earlier.unshift(parent)
  return earlier
}

/** An unanswered question goes to the teacher when it has at least two words, so a stray sound is not sent. */
export function worthSending(question: string): boolean {
  return normalize(question).split(' ').filter(Boolean).length >= 2
}

/** Tamil when the text is written in Tamil script, so it is read aloud with a Tamil voice. */
export const textLanguage = (text: string): Language => (/[஀-௿]/u.test(text) ? 'ta' : 'en')
