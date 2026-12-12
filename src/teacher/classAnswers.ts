import {
  completion, doubtGroupKey, minutesPerQuestion, subjectIds, subjectName, textLanguage,
  type DoubtView, type Language, type LessonActivity, type SchoolReport, type SubjectId, type TimeSaved,
} from '../core'
import { normalize } from '../core/matching'
import { classById, isStudent, isTeacher, studentGrade, type Account, type Teacher } from '../auth/accounts'
import { ago, day, latest, mean, sum } from '../school/dashboardParts'
import { parseSchoolQuestion, type SchoolDirectory, type SchoolQuestion } from '../school/schoolQuestions'
import {
  andList, answerSchoolQuestion, classesEn, classesTa, classTa, count, join, percent, questionsTa, spokenMinutes, studyTime, tamilList,
  type LessonFact, type LostFact, type SchoolFacts, type StudentFact,
} from '../school/schoolAnswers'
import { demoTitle, partName } from '../student/tamilDemo'
import type { SpeechPart } from '../student/useLessonVoice'

// What a teacher asks about their own classes, spoken or typed, in English or Tamil, and the answers. The principal's
// question parser decides the kind of question; the answers are worked out from the teacher's class report, the
// students in their classes and the questions waiting for them, so no AI service is needed. A teacher's report covers
// only their own subjects, so the answers speak of "your lessons".

/** Where the panel can take the teacher: a lesson, or the students' questions waiting for an answer. */
export type ClassTarget = { kind: 'lesson'; id: string } | { kind: 'questions' }

export interface ClassAnswer {
  /** The words shown, and spoken unless `parts` gives them. */
  text: string
  /** The words to speak when some are in another language, such as a student's question. */
  parts?: SpeechPart[]
  more?: { target: ClassTarget; label: string }
  /** The question asked to go there, so the page goes at once. */
  go?: boolean
  /** The question asked for the class briefing, which the page plays. */
  briefing?: boolean
}

export type ClassQuestion =
  | Exclude<SchoolQuestion, { kind: 'best' | 'behind' }>
  /** The students doing best or needing the most help, or the teacher's classes compared. */
  | { kind: 'best' | 'behind'; classes?: boolean }
  /** Go to the page where the teacher answers students' questions. */
  | { kind: 'openQuestions' }

export interface TeacherClass {
  id: string
  grade: number
  students: number
  /** Students who opened the teacher's lessons in the last 7 days. */
  active: number
  progress: number
  /** The teacher's lessons its students can see. */
  lessons: number
  /** Students who have not opened the teacher's lessons in the last 7 days. */
  inactive: string[]
  classTeacher?: string
  /** The teacher is its class teacher. */
  yours: boolean
}

export interface TeacherStudent extends StudentFact {
  /** The student's questions waiting for the teacher's answer. */
  waiting: number
}

/** A question waiting for the teacher's answer, with how many students asked it. */
export interface WaitingQuestion {
  student: string
  students: number
  lesson: string
  grade: number
  question: string
  language: Language
  followUp: boolean
  /** When it was asked, such as "2 days ago". */
  asked: string
}

export interface TeacherColleague {
  id: string
  name: string
  subjectIds: SubjectId[]
  subjects: string[]
  grades: number[]
  classTeacherOf?: number
}

/** The teacher's classes, students, lessons and waiting questions, with names and titles in the workspace language. */
export interface TeacherFacts {
  hour: number
  id: string
  /** The teacher's first name. */
  name: string
  classes: TeacherClass[]
  students: TeacherStudent[]
  /** The lessons in the teacher's subjects and classes, and the teacher's own. */
  lessons: LessonFact[]
  /** The busiest part of each lesson with questions, the busiest first, with the question asked most there. */
  lost: (LostFact & { asked?: { text: string; count: number } })[]
  /** The oldest first. */
  waiting: WaitingQuestion[]
  saved?: TimeSaved
  /** Every teacher in the school, the teacher included. */
  teachers: TeacherColleague[]
}

/** The names a teacher's question can mention: the school's teachers, the teacher's students and lessons, in both languages. */
export function teacherDirectory(account: Teacher, report: SchoolReport, people: Account[]): SchoolDirectory {
  return {
    teachers: people.filter(isTeacher).map((person) => ({ id: person.id, names: [person.name, person.nameTa] })),
    students: people.filter(isStudent).filter((person) => account.classIds.includes(person.classId))
      .map((person) => ({ id: person.id, names: [person.name, person.nameTa] })),
    lessons: report.lessons.map((lesson) => ({ id: lesson.id, names: [lesson.title, demoTitle(lesson, true)] })),
  }
}

/** Everything the answers need, worked out from the teacher's class report, the school list and their questions. */
export function teacherFacts({ account, report, people, doubts, tamil, hour }: {
  account: Teacher
  report: SchoolReport
  people: Account[]
  doubts: DoubtView[]
  tamil: boolean
  hour: number
}): TeacherFacts {
  const now = Date.parse(report.generatedAt)
  const nameOf = (person: { name: string; nameTa: string }) => (tamil ? person.nameTa : person.name)
  const titleOf = (lesson: { id: string; title: string }) => demoTitle(lesson, tamil) || (tamil ? 'தலைப்பில்லை' : 'Untitled')
  const students = people.filter(isStudent).filter((person) => account.classIds.includes(person.classId))
  const teachers = people.filter(isTeacher)
  // Students see published lessons that are filed under a subject and their class.
  const live = report.lessons.filter((lesson) => lesson.published && lesson.subjectId && lesson.grade !== undefined && (lesson.kind === 'board' || lesson.status === 'ready'))
  const records = new Map<string, LessonActivity>(report.activity.map((record) => [record.studentId + ' ' + record.lessonId, record]))
  const recordOf = (studentId: string, lessonId: string) => records.get(studentId + ' ' + lessonId)
  const forGrade = (grade: number | undefined) => live.filter((lesson) => lesson.grade === grade)
  const open = doubts.filter((doubt) => doubt.status === 'open')

  const studentFacts = students.map((person): TeacherStudent => {
    const available = forGrade(studentGrade(person))
    const own = available.map((lesson) => recordOf(person.id, lesson.id)).filter((record): record is LessonActivity => Boolean(record))
    const lastAt = latest(own)
    return {
      id: person.id, name: nameOf(person), grade: studentGrade(person), opened: own.length, available: available.length,
      progress: mean(available.map((lesson) => completion(recordOf(person.id, lesson.id), lesson.durationMs))),
      timeMs: sum(own.map((record) => record.timeMs)), questions: sum(own.map((record) => record.questions)),
      lastActive: lastAt ? ago(lastAt, now, tamil) : undefined,
      activeThisWeek: own.some((record) => now - Date.parse(record.lastAt) < 7 * day),
      waiting: open.filter((doubt) => doubt.studentId === person.id).length,
    }
  })
  const factOf = new Map(studentFacts.map((item) => [item.id, item]))

  const classes = account.classIds.flatMap((id): TeacherClass[] => {
    const item = classById(id)
    if (!item) return []
    const members = students.filter((person) => person.classId === id).map((person) => factOf.get(person.id)!)
    const lessons = forGrade(item.grade).length
    const classTeacher = teachers.find((teacher) => teacher.classTeacherOf === id)
    return [{
      id, grade: item.grade, students: members.length, lessons,
      active: members.filter((person) => person.activeThisWeek).length,
      progress: mean(members.map((person) => person.progress)),
      inactive: lessons ? members.filter((person) => !person.activeThisWeek).map((person) => person.name) : [],
      classTeacher: classTeacher && nameOf(classTeacher), yours: account.classTeacherOf === id,
    }]
  }).sort((a, b) => a.grade - b.grade)

  const visible = new Set(live.map((lesson) => lesson.id))
  const lessons = report.lessons.map((item): LessonFact => {
    const shown = visible.has(item.id)
    const classmates = shown ? students.filter((person) => studentGrade(person) === item.grade) : []
    const viewers = classmates.flatMap((person) => recordOf(person.id, item.id) ?? [])
    const teacher = item.teacherId && item.teacherId !== account.id ? teachers.find((person) => person.id === item.teacherId) : undefined
    return {
      id: item.id, title: titleOf(item), grade: item.grade, subject: item.subjectId && subjectName(item.subjectId, tamil),
      teacher: teacher && nameOf(teacher), visible: shown, published: item.published,
      students: classmates.length, viewers: viewers.length,
      progress: mean(classmates.map((person) => completion(recordOf(person.id, item.id), item.durationMs))),
      questions: sum(viewers.map((record) => record.questions)),
      notStarted: classmates.filter((person) => !recordOf(person.id, item.id)).map(nameOf),
    }
  })

  const lost = (report.maps ?? []).flatMap((map) => {
    const item = live.find((lesson) => lesson.id === map.lessonId)
    const part = map.parts[map.busiest]
    return item && part && part.questions > 0
      ? [{ lessonId: item.id, title: titleOf(item), grade: item.grade, where: partName(part, map.busiest, item, tamil), questions: part.questions, students: part.students, asked: part.top[0] }]
      : []
  }).sort((a, b) => b.questions - a.questions || b.students - a.students)

  // The same question from several students is answered once, as on the students' questions page.
  const groups = new Map<string, DoubtView[]>()
  for (const doubt of open) groups.set(doubtGroupKey(doubt), [...(groups.get(doubtGroupKey(doubt)) ?? []), doubt])
  const waiting = [...groups.values()]
    .map((items) => [...items].sort((a, b) => a.askedAt.localeCompare(b.askedAt)))
    .sort((a, b) => a[0].askedAt.localeCompare(b[0].askedAt))
    .map((items): WaitingQuestion => {
      const first = items[0]
      return {
        student: tamil ? first.studentNameTa : first.studentName, students: new Set(items.map((doubt) => doubt.studentId)).size,
        lesson: titleOf({ id: first.lessonId, title: first.lessonTitle }), grade: first.grade,
        question: first.question, language: first.language, followUp: Boolean(first.followUpOf), asked: ago(first.askedAt, now, tamil),
      }
    })

  return {
    hour, id: account.id, name: nameOf(account).split(' ')[0], classes, students: studentFacts, lessons, lost, waiting, saved: report.saved,
    teachers: teachers.map((person) => ({
      id: person.id, name: nameOf(person), subjectIds: person.subjects, subjects: person.subjects.map((id) => subjectName(id, tamil)),
      grades: person.classIds.map((id) => classById(id)?.grade).filter((grade): grade is number => grade !== undefined).sort((a, b) => a - b),
      classTeacherOf: person.classTeacherOf ? classById(person.classTeacherOf)?.grade : undefined,
    })),
  }
}

// "Open student questions", "show the questions".
const openSaid = /^(?:(?:please|ok|okay|can you|could you|now|just) )*(?:show|open|go to|take me to|bring up)(?= |$)|காட்டு|காண்பி|திற(?:ங்க|க்கவும்)?(?: |$)/u
const questionsSaid = /(?:^| )(?:questions?|doubts?)(?= |$)|கேள்வி/u
// "Read my questions", "what did students ask?"
const readSaid = /(?:^| )(?:read|list|tell me)(?= |$)|(?:^| )what (?:did|have) (?:my |the )?students? (?:ask|asked)(?= |$)|படி|வாசி|சொல்லு/u
// "Where did students ask the most?"
const mostAskedSaid = /(?:^| )(?:asked|ask) (?:the )?most(?= |$)|(?:^| )most asked(?= |$)|அதிகம் கேட்ட|அதிகமாகக் கேட்ட/u
const whichClassSaid = /(?:^| )(?:which|what) class(?:es)?(?= |$)|எந்த வகுப்பு/u

/** What a spoken or typed question asks about the teacher's classes. */
export function parseClassQuestion(text: string, directory: SchoolDirectory): ClassQuestion {
  const said = normalize(text)
  if (openSaid.test(said) && questionsSaid.test(said)) return { kind: 'openQuestions' }
  const question = parseSchoolQuestion(text, directory)
  if (mostAskedSaid.test(said)) {
    return { kind: 'lost', lessonId: question.kind === 'lesson' ? question.id : 'lessonId' in question ? question.lessonId : undefined }
  }
  if ((question.kind === 'unknown' || question.kind === 'count') && readSaid.test(said) && (questionsSaid.test(said) || /(?:^| )ask/u.test(said))) return { kind: 'waiting' }
  if ((question.kind === 'best' || question.kind === 'behind') && whichClassSaid.test(said)) return { kind: question.kind, classes: true }
  return question
}

/** Questions to try, with a real class, lesson and student of the teacher's. */
export function classExamples(facts: TeacherFacts, tamil: boolean): string[] {
  const grade = facts.classes.find((item) => item.students)?.grade ?? facts.classes[0]?.grade
  // In Tamil, only lessons and students with Tamil names, so that the examples stay in one language.
  const inLanguage = (name: string) => !tamil || /[\u{0B80}-\u{0BFF}]/u.test(name)
  const lessons = facts.lessons.filter((item) => item.visible && inLanguage(item.title))
  const lesson = lessons.find((item) => item.notStarted.length) ?? lessons[0]
  const student = facts.students.find((item) => inLanguage(item.name))?.name.split(' ')[0]
  return tamil ? [
    'என் வகுப்பு எங்கே தடுமாறியது?',
    'காத்திருக்கும் கேள்விகளைப் படி',
    ...(lesson ? [`“${lesson.title}” பாடத்தை யார் திறக்கவில்லை?`] : []),
    ...(grade !== undefined ? [`${classTa(grade)} எப்படி இருக்கிறது?`] : []),
    ...(student ? [`${student} எப்படிப் படிக்கிறார்?`] : []),
    'குரல்விழி எனக்கு எவ்வளவு நேரம் மிச்சப்படுத்தியது?',
  ] : [
    'Where did my class get lost?',
    'Read the waiting questions',
    ...(lesson ? [`Who hasn’t opened “${lesson.title}”?`] : []),
    ...(grade !== undefined ? [`How is Class ${grade} doing?`] : []),
    ...(student ? [`How is ${student} doing?`] : []),
    'How much time did KuralVizhi save me?',
  ]
}

/** The teacher's facts in the shape the principal's answers use, for the answers that read the same for both. */
function asSchoolFacts(facts: TeacherFacts): SchoolFacts {
  const live = facts.lessons.filter((item) => item.visible)
  return {
    hour: facts.hour, principal: facts.name, school: '',
    totals: {
      students: facts.students.length, teachers: facts.teachers.length, subjects: 0, live: live.length, drafts: facts.lessons.length - live.length,
      active: facts.students.filter((item) => item.activeThisWeek).length, questions: sum(live.map((item) => item.questions)),
    },
    progress: mean(facts.students.map((item) => item.progress)),
    attention: [],
    waiting: { total: facts.waiting.length, unassigned: 0, byTeacher: [] },
    saved: facts.saved,
    classes: facts.classes.map((item) => ({
      id: item.id, grade: item.grade, students: item.students, active: item.active, progress: item.progress, lessons: item.lessons,
      classTeacher: item.classTeacher, inactive: item.inactive, subjects: [],
    })),
    teachers: facts.teachers.map((item) => ({ ...item, published: 0, drafts: 0, reached: 0, questions: 0, waiting: 0 })),
    students: facts.students,
    lessons: facts.lessons,
    lost: facts.lost,
  }
}

/** The answer to one question about the teacher's classes. */
export function answerClassQuestion(question: ClassQuestion, facts: TeacherFacts, tamil: boolean): ClassAnswer {
  const say = (en: string, ta: string) => (tamil ? ta : en)
  const language: Language = tamil ? 'ta' : 'en'
  const lessonMore = (lesson: { id: string; title: string }) => ({ target: { kind: 'lesson' as const, id: lesson.id }, label: say(`Open “${lesson.title}”`, `“${lesson.title}” பாடத்தைத் திற`) })
  const questionsMore = { target: { kind: 'questions' as const }, label: say('Open student questions', 'மாணவர் கேள்விகளைத் திற') }
  /** An answer that quotes a student's question in its own language. */
  const spoken = (parts: SpeechPart[], extra: Omit<ClassAnswer, 'text' | 'parts'> = {}): ClassAnswer => ({ text: parts.map((part) => part.text).join(' '), parts, ...extra })
  const has = (n: number) => (n === 1 ? 'has' : 'have')
  const grades = facts.classes.map((item) => item.grade)
  const classOf = (grade: number) => facts.classes.find((item) => item.grade === grade)
  const live = facts.lessons.filter((item) => item.visible)
  // Students with lessons to open, and those who have not opened any this week.
  const taught = facts.students.filter((item) => item.available > 0)
  const away = taught.filter((item) => !item.activeThisWeek)
  const named = (item: TeacherStudent) => (facts.classes.length > 1 && item.grade !== undefined ? say(`${item.name} (Class ${item.grade})`, `${item.name} (${classTa(item.grade)})`) : item.name)
  const examples = classExamples(facts, tamil)
  const sentence = (text: string) => (/[?.!]$/u.test(text) ? text : text + '.')
  const noStudents = say('Your classes have no students yet.', 'உங்கள் வகுப்புகளில் இன்னும் மாணவர்கள் இல்லை.')
  const noLessons = say('You have no published lessons for your classes yet.', 'உங்கள் வகுப்புகளுக்கு இன்னும் வெளியிட்ட பாடங்கள் இல்லை.')
  const noLessonsFor = (grade: number) => say(`You have no published lessons for Class ${grade} yet.`, `${classTa(grade, 'to')} நீங்கள் இன்னும் பாடங்களை வெளியிடவில்லை.`)
  const notYours = (grade: number): ClassAnswer => ({ text: grades.length
    ? say(`You teach ${classesEn(grades)}, not Class ${grade}.`, `நீங்கள் ${classesTa(grades, 'in')} கற்பிக்கிறீர்கள்; ${classTa(grade, 'in')} இல்லை.`)
    : say('You have no classes yet. The principal adds your classes.', 'உங்களுக்கு இன்னும் வகுப்புகள் இல்லை. தலைமை ஆசிரியர் உங்கள் வகுப்புகளைச் சேர்ப்பார்.') })
  const waitingText = (n: number) => say(`${count(n, 'question is', 'questions are')} waiting for your answer.`,
    n === 1 ? '1 கேள்வி உங்கள் பதிலுக்காகக் காத்திருக்கிறது.' : `${n} கேள்விகள் உங்கள் பதிலுக்காகக் காத்திருக்கின்றன.`)
  const notOpened = (lesson: LessonFact) => say(
    `${lesson.notStarted.length} of ${lesson.students} students in Class ${lesson.grade ?? 0} ${has(lesson.notStarted.length)} not opened “${lesson.title}”: ${andList(lesson.notStarted)}.`,
    `${classTa(lesson.grade ?? 0)} மாணவர்கள் ${lesson.students} பேரில் ${lesson.notStarted.length} பேர் “${lesson.title}” பாடத்தை இன்னும் திறக்கவில்லை: ${tamilList(lesson.notStarted)}.`)
  const hidden = (lesson: LessonFact) => say(
    `Students cannot see “${lesson.title}” yet. ${lesson.published ? 'Choose a class and a subject for it.' : 'It is still a draft.'}`,
    `மாணவர்களுக்கு “${lesson.title}” பாடம் இன்னும் தெரியாது. ${lesson.published ? 'அதற்கு வகுப்பையும் பாடப்பிரிவையும் தேர்ந்தெடுங்கள்.' : 'இது இன்னும் வரைவாகவே உள்ளது.'}`)

  /** Where the class got lost, with the question asked most there in its own language. */
  function lostParts(first: TeacherFacts['lost'][number], second?: TeacherFacts['lost'][number], inLesson = false): SpeechPart[] {
    const parts: SpeechPart[] = []
    let words = inLesson
      ? say(`In “${first.title}”, your students got lost most at “${first.where}”: ${count(first.questions, 'question', 'questions')} from ${count(first.students, 'student', 'students')}. Re-teach this part.`,
        `“${first.title}” பாடத்தின் “${first.where}” பகுதியில் உங்கள் மாணவர்கள் அதிகம் தடுமாறினர்: ${first.students} பேர், ${questionsTa(first.questions)}. இந்தப் பகுதியை மீண்டும் கற்பியுங்கள்.`)
      : say(`${first.grade !== undefined ? `In Class ${first.grade}, your` : 'Your'} students got lost most at “${first.where}” in “${first.title}”: ${count(first.questions, 'question', 'questions')} from ${count(first.students, 'student', 'students')}. Re-teach this part.`,
        `${first.grade !== undefined ? `${classTa(first.grade, 'in')}, ` : ''}“${first.title}” பாடத்தின் “${first.where}” பகுதியில் உங்கள் மாணவர்கள் அதிகம் தடுமாறினர்: ${first.students} பேர், ${questionsTa(first.questions)}. இந்தப் பகுதியை மீண்டும் கற்பியுங்கள்.`)
    if (first.asked) {
      parts.push({ text: join(words, say(`Most asked there, ${count(first.asked.count, 'time', 'times')}:`, `அங்கே அதிகம் கேட்டது, ${first.asked.count} முறை:`)), language })
      parts.push({ text: `“${first.asked.text}”`, language: textLanguage(first.asked.text) })
      words = ''
    }
    const rest = join(words, second ? say(`Next is “${second.where}” in “${second.title}”, with ${count(second.questions, 'question', 'questions')}.`,
      `அடுத்து, “${second.title}” பாடத்தின் “${second.where}” பகுதியில் ${questionsTa(second.questions)}.`) : '')
    if (rest) parts.push({ text: rest, language })
    return parts
  }

  switch (question.kind) {
    case 'briefing':
      return { text: say('Here is your class briefing.', 'இதோ உங்கள் வகுப்புச் சுருக்கம்.'), briefing: true }

    case 'attention': {
      const waiting = facts.waiting.length
      const [first] = facts.lost
      const gap = live.filter((item) => item.notStarted.length && item.students)
        .sort((a, b) => b.notStarted.length / b.students - a.notStarted.length / a.students)[0]
      const notes = [
        waiting ? waitingText(waiting) : '',
        first ? say(`${first.grade !== undefined ? `In Class ${first.grade}, students` : 'Students'} got lost most at “${first.where}” in “${first.title}”, with ${count(first.questions, 'question', 'questions')}.`,
          `${first.grade !== undefined ? `${classTa(first.grade, 'in')}, ` : ''}“${first.title}” பாடத்தின் “${first.where}” பகுதியில் மாணவர்கள் அதிகம் தடுமாறினர்: ${questionsTa(first.questions)}.`) : '',
        away.length ? say(`${away.length} of ${taught.length} students ${has(away.length)} not opened your lessons in the last 7 days: ${andList(away.map(named))}.`,
          `${taught.length} மாணவர்களில் ${away.length} பேர் கடந்த 7 நாட்களில் உங்கள் பாடங்களைத் திறக்கவில்லை: ${tamilList(away.map(named))}.`) : '',
        gap ? say(`${gap.notStarted.length} of ${gap.students} students in Class ${gap.grade} ${has(gap.notStarted.length)} not opened “${gap.title}”.`,
          `${classTa(gap.grade ?? 0)} மாணவர்கள் ${gap.students} பேரில் ${gap.notStarted.length} பேர் “${gap.title}” பாடத்தை இன்னும் திறக்கவில்லை.`) : '',
        !live.length && facts.students.length ? noLessons : '',
      ].filter(Boolean)
      if (!notes.length) {
        return { text: say('Nothing needs your attention right now: no questions are waiting, and every student opened your lessons this week.',
          'இப்போது கவனிக்க வேண்டியது எதுவும் இல்லை: எந்தக் கேள்வியும் காத்திருக்கவில்லை; இந்த வாரம் எல்லா மாணவர்களும் உங்கள் பாடங்களைத் திறந்தனர்.') }
      }
      return { text: join(...notes), more: waiting ? questionsMore : first ? lessonMore({ id: first.lessonId, title: first.title }) : gap ? lessonMore(gap) : undefined }
    }

    case 'waiting': {
      const items = facts.waiting
      if (!items.length) {
        return { text: say('No questions are waiting for your answer. You have answered every question sent to you.',
          'உங்கள் பதிலுக்காக எந்தக் கேள்வியும் காத்திருக்கவில்லை. உங்களுக்கு அனுப்பிய எல்லாக் கேள்விகளுக்கும் பதில் சொல்லிவிட்டீர்கள்.') }
      }
      const parts: SpeechPart[] = []
      let words = join(waitingText(items.length), items.length > 3 ? say('Here are the oldest 3.', 'அவற்றில் பழைய 3:') : '')
      items.slice(0, 3).forEach((item, index) => {
        const who = item.students > 1 ? say(`${item.student} and ${count(item.students - 1, 'other student', 'other students')}`, `${item.student} உட்பட ${item.students} பேர்`) : item.student
        const when = tamil ? item.asked : item.asked.charAt(0).toLowerCase() + item.asked.slice(1)
        parts.push({ text: join(words, say(`${index ? 'Next, ' : ''}${who} asked${item.followUp ? ' a follow-up' : ''} in “${item.lesson}”, ${when}:`,
          `${index ? 'அடுத்து, ' : ''}“${item.lesson}” பாடத்தில் ${when} ${who} கேட்ட ${item.followUp ? 'தொடர் கேள்வி' : 'கேள்வி'}:`)), language })
        words = ''
        parts.push({ text: `“${item.question}”`, language: item.language })
      })
      parts.push({ text: say('To answer, open Student questions. You can speak your answer there.',
        'பதில் சொல்ல, மாணவர் கேள்விகள் பக்கத்தைத் திறங்கள்; அங்கே உங்கள் பதிலைப் பேசியும் சொல்லலாம்.'), language })
      return spoken(parts, { more: questionsMore })
    }

    case 'saved': {
      const saved = facts.saved
      if (!saved?.asked) {
        return { text: say('Your students have not asked KuralVizhi anything in the last 7 days, so no time was saved yet.',
          'கடந்த 7 நாட்களில் உங்கள் மாணவர்கள் குரல்விழியிடம் எதுவும் கேட்கவில்லை; அதனால் இன்னும் நேரம் மிச்சமாகவில்லை.') }
      }
      return { text: tamil
        ? join(saved.minutes ? `இந்த வாரம் குரல்விழி உங்களுக்குச் சுமார் ${spokenMinutes(saved.minutes, true)} மிச்சப்படுத்தியது.` : '',
          `கடந்த 7 நாட்களில் உங்கள் மாணவர்கள் ${questionsTa(saved.asked)} கேட்டனர்: ${saved.sent
            ? `குரல்விழி ${saved.answered === 1 ? '1 கேள்விக்குப்' : `${saved.answered} கேள்விகளுக்குப்`} பதில் சொன்னது; ${saved.sent === 1 ? '1 கேள்வி உங்களுக்கு வந்தது' : `${saved.sent} கேள்விகள் உங்களுக்கு வந்தன`}`
            : saved.asked === 1 ? 'அதற்குக் குரல்விழியே பதில் சொன்னது' : 'எல்லாவற்றுக்கும் குரல்விழியே பதில் சொன்னது'}.`,
          `ஒவ்வொரு பதிலும் உங்கள் ${minutesPerQuestion} நிமிட நேரமாகக் கணக்கிடப்படுகிறது.`)
        : join(saved.minutes ? `KuralVizhi saved you about ${spokenMinutes(saved.minutes, false)} this week.` : '',
          `In the last 7 days, your students asked ${count(saved.asked, 'question', 'questions')}: ${saved.sent
            ? `KuralVizhi answered ${saved.answered} and sent ${saved.sent} to you` : saved.asked === 1 ? 'KuralVizhi answered it itself' : 'KuralVizhi answered all of them itself'}.`,
          `Each answer counts as ${minutesPerQuestion} minutes, the time you would take to answer one student.`) }
    }

    case 'progress': {
      if (!facts.students.length) return { text: noStudents }
      if (!taught.length) return { text: noLessons }
      const ranked = facts.classes.filter((item) => item.students && item.lessons)
      const active = taught.filter((item) => item.activeThisWeek).length
      const average = percent(mean(taught.map((item) => item.progress)))
      return { text: tamil
        ? join(`உங்கள் பாடங்களில் மாணவர்கள் சராசரியாக ${average} வரை முன்னேறியுள்ளனர்.`,
          ranked.length > 1 ? `${ranked.map((item) => `${classTa(item.grade)}: ${percent(item.progress)}`).join(', ')}.` : '',
          `கடந்த 7 நாட்களில் ${taught.length} மாணவர்களில் ${active} பேர் உங்கள் பாடங்களைத் திறந்தனர்.`)
        : join(`On average, your students have reached ${average} of your lessons.`,
          ranked.length > 1 ? `${ranked.map((item) => `Class ${item.grade}: ${percent(item.progress)}`).join(', ')}.` : '',
          `${active} of ${taught.length} students opened your lessons in the last 7 days.`) }
    }

    case 'best':
    case 'behind': {
      const best = question.kind === 'best'
      const ranked = facts.classes.filter((item) => item.students && item.lessons).sort((a, b) => b.progress - a.progress || a.grade - b.grade)
      if (question.classes && ranked.length > 1) {
        const item = best ? ranked[0] : ranked[ranked.length - 1]
        const others = ranked.filter((entry) => entry !== item)
        const rest = say(`${others.map((entry) => `Class ${entry.grade} is at ${percent(entry.progress)}`).join('; ')}.`, `${others.map((entry) => `${classTa(entry.grade)}: ${percent(entry.progress)}`).join('; ')}.`)
        return { text: join(best
          ? say(`Class ${item.grade} is doing best in your lessons, with average progress of ${percent(item.progress)}.`, `உங்கள் பாடங்களில் ${classTa(item.grade)} முன்னணியில் உள்ளது: சராசரி முன்னேற்றம் ${percent(item.progress)}.`)
          : say(`Class ${item.grade} needs the most help in your lessons, with average progress of ${percent(item.progress)}.`, `உங்கள் பாடங்களில் ${classTa(item.grade, 'to')} அதிக உதவி தேவை: சராசரி முன்னேற்றம் ${percent(item.progress)}.`), rest) }
      }
      if (!facts.students.length) return { text: noStudents }
      if (!taught.length) return { text: noLessons }
      const order = [...taught].sort((a, b) => b.progress - a.progress || b.timeMs - a.timeMs)
      const chosen = (best ? order : order.reverse()).slice(0, 3)
      const names = chosen.map((item) => `${named(item)} · ${percent(item.progress)}`)
      if (best) return { text: say(`Doing best in your lessons: ${andList(names)}.`, `உங்கள் பாடங்களில் முன்னணியில் இருப்பவர்கள்: ${tamilList(names)}.`) }
      const unopened = chosen.filter((item) => !item.opened).length
      return { text: join(say(`These students need the most help in your lessons: ${andList(names)}.`, `உங்கள் பாடங்களில் அதிக உதவி தேவைப்படுபவர்கள்: ${tamilList(names)}.`),
        !unopened ? '' : unopened === chosen.length
          ? say(chosen.length === 1 ? 'They have not opened any of your lessons yet.' : 'None of them has opened your lessons yet.', 'இவர்கள் உங்கள் பாடங்கள் எதையும் இன்னும் திறக்கவில்லை.')
          : say(`${unopened} of them ${has(unopened)} not opened any of your lessons yet.`, `இவர்களில் ${unopened} பேர் உங்கள் பாடங்கள் எதையும் இன்னும் திறக்கவில்லை.`)) }
    }

    case 'lost': {
      const lesson = question.lessonId ? facts.lessons.find((item) => item.id === question.lessonId) : undefined
      if (lesson) {
        const part = facts.lost.find((item) => item.lessonId === lesson.id)
        if (!part) {
          return { text: say(`Students have not asked about any part of “${lesson.title}” yet.`, `“${lesson.title}” பாடத்தின் எந்தப் பகுதியைப் பற்றியும் மாணவர்கள் இன்னும் கேட்கவில்லை.`), more: lessonMore(lesson) }
        }
        return spoken(lostParts(part, undefined, true), { more: lessonMore(lesson) })
      }
      const [first, second] = facts.lost
      if (!first) {
        return { text: say('Your students have not asked enough questions yet to show where they got lost.',
          'உங்கள் மாணவர்கள் எங்கே தடுமாறினார்கள் என்பதைக் காட்டும் அளவுக்கு இன்னும் கேள்விகள் இல்லை.') }
      }
      return spoken(lostParts(first, second), { more: lessonMore({ id: first.lessonId, title: first.title }) })
    }

    case 'inactive': {
      const { grade } = question
      if (grade !== undefined) {
        const item = classOf(grade)
        if (!item) return notYours(grade)
        if (!item.students) return { text: say(`Class ${grade} has no students yet.`, `${classTa(grade, 'in')} இன்னும் மாணவர்கள் இல்லை.`) }
        if (!item.lessons) return { text: noLessonsFor(grade) }
        const names = item.inactive
        if (!names.length) {
          return { text: say(`Every student in Class ${grade} opened your lessons in the last 7 days.`, `${classTa(grade, 'in')} எல்லா மாணவர்களும் கடந்த 7 நாட்களில் உங்கள் பாடங்களைத் திறந்தனர்.`) }
        }
        if (item.students === 1) {
          return { text: say(`The only student in Class ${grade}, ${names[0]}, has not opened your lessons in the last 7 days.`,
            `${classTa(grade, 'in')} உள்ள ஒரே மாணவரான ${names[0]} கடந்த 7 நாட்களில் உங்கள் பாடங்களைத் திறக்கவில்லை.`) }
        }
        return { text: say(`${names.length} of ${item.students} students in Class ${grade} ${has(names.length)} not opened your lessons in the last 7 days: ${andList(names)}.`,
          `${classTa(grade, 'in')} ${item.students} மாணவர்களில் ${names.length} பேர் கடந்த 7 நாட்களில் உங்கள் பாடங்களைத் திறக்கவில்லை: ${tamilList(names)}.`) }
      }
      if (!facts.students.length) return { text: noStudents }
      if (!taught.length) return { text: noLessons }
      if (!away.length) return { text: say('Every student opened your lessons in the last 7 days.', 'எல்லா மாணவர்களும் கடந்த 7 நாட்களில் உங்கள் பாடங்களைத் திறந்தனர்.') }
      return { text: say(`${away.length} of ${taught.length} students ${has(away.length)} not opened your lessons in the last 7 days: ${andList(away.map(named))}.`,
        `${taught.length} மாணவர்களில் ${away.length} பேர் கடந்த 7 நாட்களில் உங்கள் பாடங்களைத் திறக்கவில்லை: ${tamilList(away.map(named))}.`) }
    }

    case 'notStarted': {
      const lesson = question.lessonId ? facts.lessons.find((item) => item.id === question.lessonId) : undefined
      if (lesson) {
        if (!lesson.visible) return { text: hidden(lesson), more: lessonMore(lesson) }
        if (!lesson.students) {
          return { text: say(`“${lesson.title}” is for Class ${lesson.grade}, and you have no students there.`, `“${lesson.title}” ${classTa(lesson.grade ?? 0, 'to')} உரியது; அங்கே உங்களுக்கு மாணவர்கள் இல்லை.`), more: lessonMore(lesson) }
        }
        if (!lesson.notStarted.length) {
          return { text: say(`Every student in Class ${lesson.grade} has opened “${lesson.title}”.`, `${classTa(lesson.grade ?? 0)} மாணவர்கள் அனைவரும் “${lesson.title}” பாடத்தைத் திறந்துவிட்டனர்.`), more: lessonMore(lesson) }
        }
        return { text: notOpened(lesson), more: lessonMore(lesson) }
      }
      if (question.grade !== undefined) {
        const item = classOf(question.grade)
        if (!item) return notYours(question.grade)
        if (!item.lessons) return { text: noLessonsFor(question.grade) }
      }
      if (!live.length) return { text: noLessons }
      // The lessons that the largest share of their class has not opened.
      const gaps = live.filter((item) => item.notStarted.length && (question.grade === undefined || item.grade === question.grade))
        .sort((a, b) => b.notStarted.length / b.students - a.notStarted.length / a.students || b.notStarted.length - a.notStarted.length)
      if (!gaps.length) {
        return { text: question.grade !== undefined
          ? say(`Every student in Class ${question.grade} has opened all of your lessons.`, `${classTa(question.grade, 'in')} எல்லா மாணவர்களும் உங்கள் பாடங்கள் அனைத்தையும் திறந்துவிட்டனர்.`)
          : say('Every student has opened all of your lessons.', 'எல்லா மாணவர்களும் உங்கள் பாடங்கள் அனைத்தையும் திறந்துவிட்டனர்.') }
      }
      const rest = gaps.length - 2
      return {
        text: join(...gaps.slice(0, 2).map(notOpened), rest > 0 ? say(`${count(rest, 'more lesson has', 'more lessons have')} students who have not opened ${rest === 1 ? 'it' : 'them'}.`,
          rest === 1 ? 'மேலும் 1 பாடத்தைச் சில மாணவர்கள் இன்னும் திறக்கவில்லை.' : `மேலும் ${rest} பாடங்களைச் சில மாணவர்கள் இன்னும் திறக்கவில்லை.`) : ''),
        more: lessonMore(gaps[0]),
      }
    }

    case 'class': {
      const item = classOf(question.grade)
      if (!item) return notYours(question.grade)
      if (!item.students) return { text: say(`Class ${item.grade} has no students yet.`, `${classTa(item.grade, 'in')} இன்னும் மாணவர்கள் இல்லை.`) }
      const waiting = facts.waiting.filter((entry) => entry.grade === item.grade).length
      const lost = facts.lost.find((entry) => entry.grade === item.grade)
      return {
        text: tamil
          ? join(item.students === 1 ? `${classTa(item.grade, 'in')} 1 மாணவர் உள்ளார்.` : `${classTa(item.grade, 'in')} ${item.students} மாணவர்கள் உள்ளனர்.`,
            item.lessons ? `கடந்த 7 நாட்களில் அவர்களில் ${item.active} பேர் உங்கள் பாடங்களைத் திறந்தனர்; உங்கள் ${item.lessons} பாடங்களில் சராசரி முன்னேற்றம் ${percent(item.progress)}.`
              : 'இந்த வகுப்புக்கு நீங்கள் இன்னும் பாடங்களை வெளியிடவில்லை.',
            lost ? `“${lost.title}” பாடத்தின் “${lost.where}” பகுதியில் அவர்கள் அதிகம் தடுமாறினர்.` : '',
            waiting ? (waiting === 1 ? 'இந்த வகுப்பிலிருந்து 1 கேள்வி உங்கள் பதிலுக்காகக் காத்திருக்கிறது.' : `இந்த வகுப்பிலிருந்து ${waiting} கேள்விகள் உங்கள் பதிலுக்காகக் காத்திருக்கின்றன.`) : '',
            item.yours ? 'இதன் வகுப்பாசிரியர் நீங்களே.' : item.classTeacher ? `வகுப்பாசிரியர்: ${item.classTeacher}.` : '')
          : join(`Class ${item.grade} has ${count(item.students, 'student', 'students')}.`,
            item.lessons ? `${item.active} of them opened your lessons in the last 7 days, and average progress in your ${count(item.lessons, 'lesson', 'lessons')} is ${percent(item.progress)}.`
              : 'You have no published lessons for this class yet.',
            lost ? `They got lost most at “${lost.where}” in “${lost.title}”.` : '',
            waiting ? `${count(waiting, 'question', 'questions')} from this class ${waiting === 1 ? 'is' : 'are'} waiting for your answer.` : '',
            item.yours ? 'You are its class teacher.' : item.classTeacher ? `The class teacher is ${item.classTeacher}.` : ''),
        more: waiting ? questionsMore : lost ? lessonMore({ id: lost.lessonId, title: lost.title }) : undefined,
      }
    }

    case 'student': {
      const item = facts.students.find((entry) => entry.id === question.id)
      if (!item) break
      if (!item.available) {
        return { text: say(`You have no published lessons for ${item.name}’s class yet.`, `${item.name} அவர்களின் வகுப்புக்கு நீங்கள் இன்னும் பாடங்களை வெளியிடவில்லை.`) }
      }
      const { available, opened } = item
      const openedEn = available === 1 ? (opened ? 'has opened your lesson' : 'has not opened your lesson yet')
        : !opened ? `has not opened any of your ${available} lessons yet`
          : opened === available ? (available === 2 ? 'has opened both of your lessons' : `has opened all ${available} of your lessons`)
            : `has opened ${opened} of your ${available} lessons`
      const openedTa = available === 1 ? (opened ? 'உங்கள் பாடத்தைத் திறந்துள்ளார்' : 'உங்கள் பாடத்தை இன்னும் திறக்கவில்லை')
        : !opened ? `உங்கள் ${available} பாடங்களில் எதையும் இன்னும் திறக்கவில்லை`
          : opened === available ? `உங்கள் ${available} பாடங்களையும் திறந்துள்ளார்`
            : `உங்கள் ${available} பாடங்களில் ${opened === 1 ? '1 பாடத்தைத்' : `${opened} பாடங்களைத்`} திறந்துள்ளார்`
      return {
        text: tamil
          ? join(`${item.grade !== undefined ? classTa(item.grade) + ' மாணவர் ' : ''}${item.name} ${openedTa}; சராசரி முன்னேற்றம் ${percent(item.progress)}.`,
            item.lastActive ? `இதுவரை படித்த நேரம் ${studyTime(item.timeMs, true)}; குரல்விழியிடம் கேட்ட கேள்விகள் ${item.questions}. கடைசிப் பயன்பாடு: ${item.lastActive}.`
              : 'உங்கள் பாடங்களில் இன்னும் படிக்கத் தொடங்கவில்லை.',
            item.lastActive && !item.activeThisWeek ? 'கடந்த 7 நாட்களில் உங்கள் பாடங்களைத் திறக்கவில்லை.' : '',
            item.waiting ? (item.waiting === 1 ? 'அவர் கேட்ட 1 கேள்வி உங்கள் பதிலுக்காகக் காத்திருக்கிறது.' : `அவர் கேட்ட ${item.waiting} கேள்விகள் உங்கள் பதிலுக்காகக் காத்திருக்கின்றன.`) : '')
          : join(`${item.name}${item.grade !== undefined ? `, in Class ${item.grade},` : ''} ${openedEn}, and average progress is ${percent(item.progress)}.`,
            item.lastActive ? `${item.questions ? `${count(item.questions, 'question', 'questions')} asked` : 'No questions asked'} and ${studyTime(item.timeMs, false)} of study so far. Last active: ${item.lastActive}.`
              : 'No study in your lessons yet.',
            item.lastActive && !item.activeThisWeek ? 'Not active in your lessons in the last 7 days.' : '',
            item.waiting ? `${count(item.waiting, 'of their questions is', 'of their questions are')} waiting for your answer.` : ''),
        more: item.waiting ? questionsMore : undefined,
      }
    }

    case 'teacher': {
      const item = facts.teachers.find((entry) => entry.id === question.id)
      if (!item) break
      const where = item.grades.length ? say(` in ${classesEn(item.grades)}`, classesTa(item.grades, 'in') + ' ') : ''
      if (item.id === facts.id) {
        return { text: say(`You teach ${andList(item.subjects)}${where}${item.classTeacherOf ? `, and you are the class teacher of Class ${item.classTeacherOf}` : ''}.`,
          `நீங்கள் ${where}${item.subjects.join(', ')} கற்பிக்கிறீர்கள்${item.classTeacherOf ? `; ${classTa(item.classTeacherOf, 'of')} வகுப்பாசிரியரும் நீங்களே` : ''}.`) }
      }
      return { text: say(`${item.name} teaches ${andList(item.subjects)}${where}${item.classTeacherOf ? `, and is the class teacher of Class ${item.classTeacherOf}` : ''}.`,
        `${item.name} ${where}${item.subjects.join(', ')} கற்பிக்கிறார்${item.classTeacherOf ? `; ${classTa(item.classTeacherOf, 'of')} வகுப்பாசிரியர்` : ''}.`) }
    }

    case 'teaches': {
      const { grade, subjectId } = question
      const who = (item: TeacherColleague) => (item.id === facts.id ? say('you', 'நீங்கள்') : item.name)
      const list = (items: TeacherColleague[]) => (tamil ? items.map(who).join(', ') : andList(items.map(who)))
      if (grade !== undefined) {
        const subjectsHere = subjectIds.filter((id) => !subjectId || id === subjectId).flatMap((id) => {
          const teachers = facts.teachers.filter((item) => item.subjectIds.includes(id) && item.grades.includes(grade))
          return teachers.length ? [{ name: subjectName(id, tamil), teachers }] : []
        })
        if (subjectId) {
          const subject = subjectName(subjectId, tamil)
          if (!subjectsHere.length) return { text: say(`Nobody teaches ${subject} in Class ${grade} yet.`, `${classTa(grade, 'in')} ${subject} பாடத்தை இன்னும் யாரும் கற்பிக்கவில்லை.`) }
          return { text: say(`${subject} in Class ${grade} is taught by ${list(subjectsHere[0].teachers)}.`, `${classTa(grade, 'in')} ${subject}: ${list(subjectsHere[0].teachers)}.`) }
        }
        if (!subjectsHere.length) return { text: say(`Nobody teaches Class ${grade} yet.`, `${classTa(grade, 'in')} இன்னும் யாரும் கற்பிக்கவில்லை.`) }
        const byName = subjectsHere.map((entry) => `${entry.name}, ${list(entry.teachers)}`).join('; ')
        return { text: say(`In Class ${grade}: ${byName}.`, `${classTa(grade, 'in')}: ${byName}.`) }
      }
      if (subjectId) {
        const subject = subjectName(subjectId, tamil)
        const teachers = facts.teachers.filter((item) => item.subjectIds.includes(subjectId))
        if (!teachers.length) return { text: say(`Nobody teaches ${subject} yet.`, `${subject} பாடத்தை இன்னும் யாரும் கற்பிக்கவில்லை.`) }
        return { text: say(`${subject} is taught by ${andList(teachers.map((item) => (item.grades.length ? `${who(item)}, in ${classesEn(item.grades)}` : who(item))))}.`,
          `${subject}: ${teachers.map((item) => (item.grades.length ? `${who(item)} (${classesTa(item.grades)})` : who(item))).join('; ')}.`) }
      }
      return answerClassQuestion({ kind: 'teacher', id: facts.id }, facts, tamil)
    }

    case 'count': {
      switch (question.what) {
        case 'students': {
          if (!facts.students.length) return { text: noStudents }
          const total = facts.students.length
          const active = taught.filter((item) => item.activeThisWeek).length
          return { text: say(`You teach ${count(total, 'student', 'students')} in ${classesEn(grades)}.${taught.length ? ` ${active} of them opened your lessons in the last 7 days.` : ''}`,
            `நீங்கள் ${classesTa(grades, 'in')} ${total === 1 ? '1 மாணவருக்கு' : `${total} மாணவர்களுக்கு`}க் கற்பிக்கிறீர்கள்.${taught.length ? ` கடந்த 7 நாட்களில் அவர்களில் ${active} பேர் உங்கள் பாடங்களைத் திறந்தனர்.` : ''}`) }
        }
        case 'lessons': {
          const drafts = facts.lessons.length - live.length
          return { text: say(`Your students can see ${count(live.length, 'lesson', 'lessons')} in your subjects.${drafts ? ` ${count(drafts, 'more is', 'more are')} not published yet.` : ''}`,
            `உங்கள் பாடப்பிரிவுகளில் மாணவர்கள் ${live.length === 1 ? '1 பாடத்தைப்' : `${live.length} பாடங்களைப்`} பார்க்கலாம்.${drafts ? ` மேலும் ${drafts === 1 ? '1 பாடம் இன்னும் வெளியிடப்படவில்லை' : `${drafts} பாடங்கள் இன்னும் வெளியிடப்படவில்லை`}.` : ''}`) }
        }
        case 'questions': {
          const asked = sum(live.map((item) => item.questions))
          const waiting = facts.waiting.length
          return {
            text: say(`Your students asked KuralVizhi ${count(asked, 'question', 'questions')} in your lessons${waiting ? `, and ${waiting} ${waiting === 1 ? 'is' : 'are'} waiting for your answer` : ''}.`,
              `உங்கள் பாடங்களில் மாணவர்கள் குரல்விழியிடம் ${questionsTa(asked)} கேட்டுள்ளனர்${waiting ? `; ${waiting === 1 ? '1 கேள்வி உங்கள் பதிலுக்காகக் காத்திருக்கிறது' : `${waiting} கேள்விகள் உங்கள் பதிலுக்காகக் காத்திருக்கின்றன`}` : ''}.`),
            more: waiting ? questionsMore : undefined,
          }
        }
        case 'classes':
          if (!grades.length) return { text: say('You have no classes yet.', 'உங்களுக்கு இன்னும் வகுப்புகள் இல்லை.') }
          return { text: say(`You teach ${classesEn(grades)}.`, `நீங்கள் ${classesTa(grades, 'in')} கற்பிக்கிறீர்கள்.`) }
        case 'teachers': {
          const names = facts.teachers.map((item) => item.name)
          return { text: say(`Your school has ${count(names.length, 'teacher', 'teachers')}: ${andList(names)}.`, `உங்கள் பள்ளியில் ${names.length} ஆசிரியர்கள் உள்ளனர்: ${tamilList(names)}.`) }
        }
      }
      break
    }

    case 'show': {
      const { tab, grade } = question
      if (grade !== undefined && !classOf(grade)) return notYours(grade)
      if (tab === 'lessons') {
        const shown = live.filter((item) => grade === undefined || item.grade === grade)
        if (!shown.length) return { text: grade !== undefined ? noLessonsFor(grade) : noLessons }
        const titles = shown.map((item) => `“${item.title}”`)
        return {
          text: grade !== undefined
            ? say(`Your lessons for Class ${grade}: ${andList(titles, 8)}.`, `${grade}ஆம் வகுப்புக்கான உங்கள் பாடங்கள்: ${titles.slice(0, 8).join(', ')}.`)
            : say(`Your students can see ${andList(titles, 8)}.`, `மாணவர்கள் பார்க்கக்கூடிய உங்கள் பாடங்கள்: ${titles.slice(0, 8).join(', ')}.`),
          more: shown.length === 1 ? lessonMore(shown[0]) : undefined,
        }
      }
      if (tab === 'teachers' || tab === 'classes') return answerClassQuestion({ kind: 'count', what: tab }, facts, tamil)
      return answerClassQuestion(grade !== undefined ? { kind: 'class', grade } : { kind: 'count', what: 'students' }, facts, tamil)
    }

    case 'open': {
      if (question.target !== 'lesson') return answerClassQuestion({ kind: question.target, id: question.id }, facts, tamil)
      const lesson = facts.lessons.find((item) => item.id === question.id)
      if (!lesson) break
      return { text: say(`Opening “${lesson.title}”.`, `“${lesson.title}” பாடத்தைத் திறக்கிறேன்.`), more: lessonMore(lesson), go: true }
    }

    case 'openQuestions':
      return { text: say('Opening Student questions.', 'மாணவர் கேள்விகளைத் திறக்கிறேன்.'), more: questionsMore, go: true }

    case 'lesson': {
      const lesson = facts.lessons.find((item) => item.id === question.id)
      if (!lesson) break
      if (!lesson.visible) return { text: hidden(lesson), more: lessonMore(lesson) }
      return { text: answerSchoolQuestion(question, asSchoolFacts(facts), tamil).text, more: lessonMore(lesson) }
    }

    case 'ambiguous':
    case 'thanks':
    case 'repeat':
    case 'stop':
      return { text: answerSchoolQuestion(question, asSchoolFacts(facts), tamil).text }

    case 'help':
      return { text: join(say(`You can ask about your classes, for example: ${examples.map(sentence).join(' ')}`, `உங்கள் வகுப்புகளைப் பற்றி இப்படிக் கேட்கலாம்: ${examples.map(sentence).join(' ')}`),
        say('You can also say: open student questions, or hear my briefing.', 'இப்படியும் சொல்லலாம்: மாணவர் கேள்விகளைத் திற, அல்லது என் வகுப்புச் சுருக்கம்.')) }

    case 'greeting':
      return { text: say(`Hello, ${facts.name}. Ask me about your classes, for example: ${examples[0]}`, `வணக்கம், ${facts.name}. உங்கள் வகுப்புகளைப் பற்றிக் கேளுங்கள்; எடுத்துக்காட்டாக: ${examples[0]}`) }

    case 'unknown':
      break
  }
  return { text: say(`Sorry, I can’t answer that yet. Try asking: ${examples.slice(0, 3).map(sentence).join(' ')}`,
    `மன்னிக்கவும், அதற்கு இன்னும் என்னால் பதில் சொல்ல முடியாது. இப்படிக் கேட்டுப் பாருங்கள்: ${examples.slice(0, 3).map(sentence).join(' ')}`) }
}
