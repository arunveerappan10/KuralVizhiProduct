import { normalize } from './matching.ts'
import { meaningWords } from './video.ts'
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

/** Question words that do not say what a question is about, in English and Tamil, on top of the usual stop words. */
const askingWords = new Set(('mean means meaning define definition find out know understand understood again ' +
  'doubt question kindly us our my your there here then just only also really ' +
  'என்ன எப்படி ஏன் எது எங்கே எப்போது யார் எவ்வளவு எத்தனை என்றால் இது அது இந்த அந்த ஒரு ' +
  'ஐயா அம்மா டீச்சர் சார் மிஸ் சொல்லுங்கள் சொல்லு சொல்லுங்க விளக்குங்கள் விளக்கு புரியவில்லை').split(' '))

/** The words that say what a question is about, such as ["lcm"] for "What is LCM?". */
export function questionTerms(question: string): string[] {
  return [...new Set(meaningWords(question))].filter((word) => !askingWords.has(word))
}

/**
 * How alike two questions are, from 0 to 1: the share of their meaningful words found in the other question, where
 * forms of a word count as the same. "What is LCM?" and "LCM means what?" give 1;
 * "area of a triangle" and "perimeter of a triangle" give 0.5. Questions with no meaningful words, such as
 * "what is this?", count as alike only when their words are the same.
 */
export function questionLikeness(a: string, b: string): number {
  const first = questionTerms(a)
  const second = questionTerms(b)
  if (!first.length || !second.length) return normalize(a) === normalize(b) ? 1 : 0
  const found = (words: string[], other: string[]) => words.filter((word) => other.some((term) => sameWord(word, term))).length
  return (found(first, second) + found(second, first)) / (first.length + second.length)
}

/**
 * The same word in another form: subtract and subtracting, or முக்கோணம் and முக்கோணத்தின். They must share a start of at
 * least five letters that covers most of the shorter word, so photosynthesis and photograph stay different words.
 */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true
  const shorter = Math.min(a.length, b.length)
  if (shorter < 4) return false
  let shared = 0
  while (shared < shorter && a[shared] === b[shared]) shared++
  return shared === shorter || (shared >= 5 && shared >= 0.75 * shorter)
}

/** Questions this alike are shown to a teacher as one question, answered once. The teacher still reads each wording. */
export const groupLikeness = 0.6
/** A teacher's earlier answer is given straight to a student only for a question at least this alike. */
export const reuseLikeness = 0.75

/**
 * Students' questions answered together: about the same lesson, and asked in alike words, such as "What is LCM?"
 * and "LCM means what?". Each group is compared with its first question, so unlike questions do not drift together
 * one small step at a time. A follow-up stays on its own, in its own conversation. Groups keep the key of their
 * first question, so a key stays the same as later students join.
 */
export function groupDoubts<T extends Pick<Doubt, 'lessonId' | 'question' | 'followUpOf' | 'askedAt'>>(doubts: T[]): { key: string; doubts: T[] }[] {
  const found: { key: string; scope: string; doubts: T[] }[] = []
  for (const doubt of [...doubts].sort((a, b) => a.askedAt.localeCompare(b.askedAt))) {
    const scope = doubt.followUpOf ? 'follow-up ' + doubt.followUpOf : doubt.lessonId
    const key = doubtGroupKey(doubt)
    const group = found.find((item) => item.scope === scope
      && (item.key === key || (!doubt.followUpOf && questionLikeness(item.doubts[0].question, doubt.question) >= groupLikeness)))
    if (group) group.doubts.push(doubt)
    else found.push({ key, scope, doubts: [doubt] })
  }
  return found.map(({ key, doubts: items }) => ({ key, doubts: items }))
}

/** Whether two questions are about the same lesson and alike enough to be answered together. */
export function sameQuestion(a: Pick<Doubt, 'lessonId' | 'question' | 'followUpOf'>, b: Pick<Doubt, 'lessonId' | 'question' | 'followUpOf'>): boolean {
  if (a.followUpOf || b.followUpOf) return doubtGroupKey(a) === doubtGroupKey(b)
  return a.lessonId === b.lessonId && questionLikeness(a.question, b.question) >= groupLikeness
}

/**
 * The answer a teacher already gave, or KuralVizhi's explanation a teacher confirmed, for a question like this one
 * about the same lesson, so the student hears it at once and the teacher is not asked again. Only an answer in the
 * student's language, to a first question rather than a follow-up, and to a question that names what it is about.
 * The most alike question wins, then the latest answer.
 */
export function teacherAnswerFor<T extends Pick<Doubt, 'lessonId' | 'question' | 'followUpOf' | 'status' | 'answer' | 'answeredAt'>>(
  doubts: T[], lessonId: string, question: string, language: Language,
): T | undefined {
  if (!questionTerms(question).length) return undefined
  let best: { doubt: T; likeness: number } | undefined
  for (const doubt of doubts) {
    if (doubt.lessonId !== lessonId || doubt.status !== 'answered' || !doubt.answer?.trim() || doubt.followUpOf) continue
    if (textLanguage(doubt.answer) !== language) continue
    const likeness = questionLikeness(question, doubt.question)
    if (likeness < reuseLikeness) continue
    if (!best || likeness > best.likeness || (likeness === best.likeness && (doubt.answeredAt ?? '') > (best.doubt.answeredAt ?? ''))) best = { doubt, likeness }
  }
  return best?.doubt
}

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
