import { subjectFromText, type SubjectId } from '../core'
import { studentGrade, teacherGrades, type Account } from './accounts'

// Who may see and change which lessons. The server applies these rules to every request,
// and the interface uses them to decide what to offer.

/** The parts of a board lesson or class video that decide who may see it. */
export interface Filed {
  subject: string
  subjectId?: SubjectId
  grade?: number
  published: boolean
  /** The teacher who created it. Lessons saved before accounts existed have none. */
  teacherId?: string
}

/** The lesson's school subject. Lessons saved before subjects came from a list have only the subject text. */
export function subjectOf(lesson: { subject: string; subjectId?: SubjectId }): SubjectId | undefined {
  return lesson.subjectId ?? subjectFromText(lesson.subject)
}

/**
 * The principal sees everything. A teacher sees their own lessons, and lessons in their own subjects for the classes
 * they teach. A lesson without a subject or class yet is a draft that only its teacher sees; one saved before
 * accounts existed has no teacher, so any teacher can file it. A student sees published lessons that have a subject
 * and are for their class.
 */
export function canView(account: Account, lesson: Filed): boolean {
  if (account.role === 'admin') return true
  const subject = subjectOf(lesson)
  if (account.role === 'teacher') {
    if (lesson.teacherId === account.id) return true
    if (!subject || lesson.grade === undefined) return lesson.teacherId === undefined
    return account.subjects.includes(subject) && teacherGrades(account).includes(lesson.grade)
  }
  return lesson.published && subject !== undefined && lesson.grade !== undefined && lesson.grade === studentGrade(account)
}

/** Only teachers change lessons, and only lessons they can see. */
export function canEdit(account: Account, lesson: Filed): boolean {
  return account.role === 'teacher' && canView(account, lesson)
}

/** Teachers answer students' questions in their own subjects, from students in the classes they teach. */
export function canAnswer(account: Account, doubt: { subjectId: SubjectId; classId: string }): boolean {
  return account.role === 'teacher' && account.subjects.includes(doubt.subjectId) && account.classIds.includes(doubt.classId)
}

/** A teacher files lessons under their own subjects and classes. A draft can leave either one unset. */
export function canFile(account: Account, subjectId: SubjectId | undefined, grade: number | undefined): boolean {
  return account.role === 'teacher'
    && (subjectId === undefined || account.subjects.includes(subjectId))
    && (grade === undefined || teacherGrades(account).includes(grade))
}
