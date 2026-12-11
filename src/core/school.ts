import { normalize } from './matching.ts'

/** The school subjects that lessons, teachers and the student library are organised by. */
export type SubjectId = 'tamil' | 'english' | 'mathematics' | 'science' | 'social'

export interface Subject {
  id: SubjectId
  name: string
  nameTa: string
  /** Words that name the subject in a typed or spoken title, in English and Tamil. */
  words: string[]
}

/** In the order of a Tamil Nadu school timetable. */
export const subjects: Subject[] = [
  { id: 'tamil', name: 'Tamil', nameTa: 'தமிழ்', words: ['tamil', 'தமிழ்'] },
  { id: 'english', name: 'English', nameTa: 'ஆங்கிலம்', words: ['english', 'ஆங்கிலம்'] },
  {
    id: 'mathematics', name: 'Mathematics', nameTa: 'கணிதம்',
    words: ['mathematics', 'maths', 'math', 'algebra', 'geometry', 'arithmetic', 'கணிதம்', 'கணக்கு', 'இயற்கணிதம்', 'வடிவியல்'],
  },
  {
    id: 'science', name: 'Science', nameTa: 'அறிவியல்',
    words: ['science', 'physics', 'chemistry', 'biology', 'அறிவியல்', 'இயற்பியல்', 'வேதியியல்', 'உயிரியல்'],
  },
  {
    id: 'social', name: 'Social Science', nameTa: 'சமூக அறிவியல்',
    words: ['social', 'history', 'geography', 'civics', 'economics', 'சமூக', 'வரலாறு', 'புவியியல்', 'குடிமையியல்'],
  },
]

export const subjectIds = subjects.map((subject) => subject.id) as [SubjectId, ...SubjectId[]]

export function subjectById(id: SubjectId): Subject {
  return subjects.find((subject) => subject.id === id)!
}

export function subjectName(id: SubjectId, tamil = false): string {
  const subject = subjectById(id)
  return tamil ? subject.nameTa : subject.name
}

// Social Science is checked before Science, so that "social science" is not read as Science.
const matchingOrder: SubjectId[] = ['social', 'mathematics', 'science', 'tamil', 'english']

// Tamil case endings replace a word's final consonant: அறிவியல் → அறிவியலில், கணிதம் → கணிதத்தில்.
const stem = (word: string) => word.replace(/[க-ஹ]்$/u, '')

/** The subject named in a title or a spoken request, such as "maths", "Geometry" or "அறிவியல் பாடங்கள்". */
export function subjectFromText(text: string): SubjectId | undefined {
  const words = normalize(text).split(' ')
  return matchingOrder.find((id) => subjectById(id).words.some((known) => {
    const root = stem(known)
    return words.some((word) => word === known || (root.length >= 4 && word.startsWith(root)))
  }))
}

/** Classes (standards) run from 1 to 12. */
export const isGrade = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 12

export function gradeName(grade: number, tamil = false): string {
  return tamil ? `${grade}ஆம் வகுப்பு` : `Class ${grade}`
}

/** What the server says about the school it serves, for the pages and the messages they make. */
export interface Site {
  /** The school's name in English and Tamil, from SCHOOL_NAME and SCHOOL_NAME_TA, or the demonstration school's. */
  school: { name: string; nameTa: string }
  /** The address people open to sign in, such as https://school.example.org, when PUBLIC_URL is set. */
  publicUrl: string | null
}
