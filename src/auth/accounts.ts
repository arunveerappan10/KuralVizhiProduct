import { gradeName, subjectName, type Language, type SubjectId } from '../core'

// The demonstration school. Every person, school and phone number here is fictional.
// The server starts with these people and saves the principal's changes in people.json. They sign in with the
// demo PIN until the principal gives them their own. A real deployment would load accounts from the school's records.

export type Role = 'admin' | 'teacher' | 'student'

interface Person {
  id: string
  name: string
  nameTa: string
  /** Ten digits, shown after +91. */
  phone: string
  /** The language the interface switches to after sign-in. */
  language: Language
  color: string
  /** Offered as a one-click account on the sign-in page while it uses the demo PIN. */
  featured?: boolean
  /** Only in the principal's school list: when the principal gave this person their own sign-in PIN. Without it, they use the demo PIN. */
  pinIssuedAt?: string
}

/** The principal sees every class, teacher, student and lesson. */
export interface Principal extends Person { role: 'admin' }

export interface Teacher extends Person {
  role: 'teacher'
  /** A teacher sees and changes lessons in these subjects only. */
  subjects: SubjectId[]
  /** The classes the teacher teaches, such as ["5", "9"]. */
  classIds: string[]
  classTeacherOf?: string
}

export interface Student extends Person {
  role: 'student'
  /** A student sees the published lessons for this class. */
  classId: string
  /** A parent's mobile number for the weekly report, when the student's own number is not a parent's phone. */
  parentPhone?: string
}

export type Account = Principal | Teacher | Student

/** A school has one class for each standard. Its id is the standard, such as "9" for Class 9. */
export interface SchoolClass {
  id: string
  /** The standard, such as 5 for Class 5. */
  grade: number
}

/** The sign-in PIN of the demonstration school's people, until the principal gives them their own. */
export const demoPin = '123456'

export const demoSchool = { name: 'Kalvi Demo Higher Secondary School', nameTa: 'கல்வி மாதிரி மேல்நிலைப் பள்ளி' }

/** The standards the school teaches: Class 1 to Class 10. */
export const standards = Array.from({ length: 10 }, (_, index) => index + 1)

const classOf = (grade: number): SchoolClass => ({ id: String(grade), grade })

/** Every class the principal can choose, from Class 1 to Class 10. */
export const allClasses: SchoolClass[] = standards.map(classOf)

/** The classes the demonstration school starts with. The school's classes are the ones its people are in. */
export const demoClasses: SchoolClass[] = [5, 9, 10].map(classOf)

/** Class ids were once a standard and a section, such as 9-A. Saved ids like that now name the standard's class. */
export const currentClassId = (id: string) => id.replace(/^(\d{1,2})-[A-Z]$/u, '$1')

const palette = ['#126c54', '#3b3f8f', '#8a4b0c', '#9b3a31', '#245f55', '#6b3f8c', '#1f5f8b', '#8c3d62']
/** The colour behind a person's initials, chosen by their place in the school list. */
export const colorFor = (index: number) => palette[index % palette.length]
const demoClassIds = demoClasses.map((item) => item.id)

type StudentRow = [id: string, name: string, nameTa: string, phone: string, classId: string, language: Language, featured?: boolean]

const studentRows: StudentRow[] = [
  ['priya', 'Priya S', 'பிரியா எஸ்', '9000000201', '5', 'ta', true],
  ['karthik', 'Karthik M', 'கார்த்திக் எம்', '9000000202', '9', 'en', true],
  ['divya', 'Divya P', 'திவ்யா பி', '9000000203', '10', 'en', true],
  ['arjun', 'Arjun K', 'அர்ஜுன் கே', '9000000204', '5', 'en'],
  ['nila', 'Nila V', 'நிலா வி', '9000000205', '5', 'ta'],
  ['irfan', 'Mohammed Irfan', 'முகமது இர்பான்', '9000000206', '5', 'en'],
  ['harini', 'Harini R', 'ஹரிணி ஆர்', '9000000207', '5', 'ta'],
  ['dinesh', 'Dinesh S', 'தினேஷ் எஸ்', '9000000208', '5', 'en'],
  ['sneha', 'Sneha J', 'சினேகா ஜே', '9000000209', '9', 'en'],
  ['vignesh', 'Vignesh T', 'விக்னேஷ் டி', '9000000210', '9', 'ta'],
  ['fathima', 'Fathima B', 'பாத்திமா பி', '9000000211', '9', 'en'],
  ['surya', 'Surya P', 'சூர்யா பி', '9000000212', '9', 'ta'],
  ['keerthana', 'Keerthana L', 'கீர்த்தனா எல்', '9000000213', '9', 'en'],
  ['gokul', 'Gokul R', 'கோகுல் ஆர்', '9000000214', '10', 'en'],
  ['swetha', 'Swetha N', 'ஸ்வேதா என்', '9000000215', '10', 'ta'],
  ['aravind', 'Aravind K', 'அரவிந்த் கே', '9000000216', '10', 'en'],
  ['janani', 'Janani M', 'ஜனனி எம்', '9000000217', '10', 'ta'],
]

const students: Student[] = studentRows.map(([id, name, nameTa, phone, classId, language, featured = false], index) => ({
  id: 'student-' + id, role: 'student', name, nameTa, phone, classId, language, featured, color: colorFor(index + 2),
}))

/** The people the demonstration school starts with. The principal can add and remove teachers and students. */
export const demoAccounts: Account[] = [
  {
    id: 'admin-revathi', role: 'admin', name: 'Revathi Sundaram', nameTa: 'ரேவதி சுந்தரம்', phone: '9000000001',
    language: 'en', color: '#5b3f8c', featured: true,
  },
  {
    id: 'teacher-kavitha', role: 'teacher', name: 'Kavitha Raman', nameTa: 'கவிதா ராமன்', phone: '9000000101', language: 'en',
    color: '#126c54', featured: true, subjects: ['mathematics'], classIds: demoClassIds, classTeacherOf: '9',
  },
  {
    id: 'teacher-senthil', role: 'teacher', name: 'Senthil Kumar', nameTa: 'செந்தில் குமார்', phone: '9000000102', language: 'en',
    color: '#3b3f8f', featured: true, subjects: ['science'], classIds: demoClassIds, classTeacherOf: '10',
  },
  {
    id: 'teacher-meena', role: 'teacher', name: 'Meena Lakshmi', nameTa: 'மீனா லட்சுமி', phone: '9000000103', language: 'ta',
    color: '#8a4b0c', featured: true, subjects: ['tamil'], classIds: demoClassIds, classTeacherOf: '5',
  },
  {
    id: 'teacher-anitha', role: 'teacher', name: 'Anitha Joseph', nameTa: 'அனிதா ஜோசப்', phone: '9000000104', language: 'en',
    color: '#1f5f8b', subjects: ['english'], classIds: demoClassIds,
  },
  {
    id: 'teacher-ramesh', role: 'teacher', name: 'Ramesh Babu', nameTa: 'ரமேஷ் பாபு', phone: '9000000105', language: 'en',
    color: '#8c3d62', subjects: ['social'], classIds: ['9', '10'],
  },
  ...students,
]

/** The class an id names, such as "9" for Class 9, when it is a standard from 1 to 10. */
export function classById(id: string): SchoolClass | undefined {
  return allClasses.find((item) => item.id === id)
}

export const compareClasses = (a: SchoolClass, b: SchoolClass) => a.grade - b.grade

export const isTeacher = (account: Account): account is Teacher => account.role === 'teacher'
export const isStudent = (account: Account): account is Student => account.role === 'student'

/** The school's classes: every class a student is in or a teacher teaches, in order. */
export function classesIn(people: Account[]): SchoolClass[] {
  const ids = new Set<string>()
  for (const person of people) {
    if (person.role === 'student') ids.add(person.classId)
    if (person.role === 'teacher') {
      for (const id of person.classIds) ids.add(id)
      if (person.classTeacherOf) ids.add(person.classTeacherOf)
    }
  }
  return [...ids].map(classById).filter((item): item is SchoolClass => item !== undefined).sort(compareClasses)
}

/** A teacher or student the principal adds. The server gives them an id and a colour. */
export type NewPerson =
  | { role: 'teacher'; name: string; nameTa?: string; phone: string; language: Language; subjects: SubjectId[]; classIds: string[]; classTeacherOf?: string }
  | { role: 'student'; name: string; nameTa?: string; phone: string; language: Language; classId: string; parentPhone?: string }

export const studentGrade = (student: Student) => classById(student.classId)?.grade

/** The standards a teacher teaches, in order. */
export function teacherGrades(teacher: Teacher): number[] {
  return [...new Set(teacher.classIds.map((id) => classById(id)?.grade).filter((grade): grade is number => grade !== undefined))]
    .sort((a, b) => a - b)
}

/** "Class 9", or "9ஆம் வகுப்பு" in Tamil. */
export const classLabel = (item: SchoolClass, tamil = false) => gradeName(item.grade, tamil)

export function roleName(role: Role, tamil = false): string {
  if (role === 'admin') return tamil ? 'தலைமை ஆசிரியர்' : 'Principal'
  if (role === 'teacher') return tamil ? 'ஆசிரியர்' : 'Teacher'
  return tamil ? 'மாணவர்' : 'Student'
}

/** "A, B and C" in either language. */
function listed(items: string[], tamil: boolean): string {
  if (items.length < 2) return items.join('')
  return items.slice(0, -1).join(', ') + (tamil ? ', ' : ' and ') + items[items.length - 1]
}

/** The standards a teacher teaches, such as "5, 9 and 10". */
export function teacherClassList(teacher: Teacher, tamil = false): string {
  return listed(teacherGrades(teacher).map(String), tamil)
}

/** "Class 9", or "Classes 5, 9 and 10", in either language. */
export function teacherClasses(teacher: Teacher, tamil = false): string {
  const grades = teacherGrades(teacher)
  if (grades.length === 1) return gradeName(grades[0], tamil)
  return tamil ? `${teacherClassList(teacher, true)} வகுப்புகள்` : `Classes ${teacherClassList(teacher)}`
}

/** A short line under a person's name, such as "Mathematics · Classes 5, 9 and 10". */
export function describeAccount(account: Account, tamil = false): string {
  if (account.role === 'admin') return roleName('admin', tamil)
  if (account.role === 'student') {
    const item = classById(account.classId)
    return item ? classLabel(item, tamil) : ''
  }
  const subjects = account.subjects.map((id) => subjectName(id, tamil)).join(', ')
  return account.classIds.length ? `${subjects} · ${teacherClasses(account, tamil)}` : subjects
}

export function initials(account: Account): string {
  return account.name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()
}

/** Formats ten digits as 90000 00101. */
export const formatPhone = (digits: string) => digits.replace(/^(\d{5})(\d{5})$/, '$1 $2')

/** Where each role starts after signing in. */
export function homeRoute(account: Account): string {
  return account.role === 'admin' ? 'school' : account.role === 'teacher' ? 'upload' : 'library'
}
