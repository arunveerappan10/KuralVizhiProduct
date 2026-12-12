import { minutesPerQuestion, type SubjectId, type TimeSaved } from '../core'
import type { DashboardTab, SchoolQuestion } from './schoolQuestions'

// Answers to the principal's questions, in English or Tamil, written to be read aloud and shown on the page. Every
// number comes from the dashboard's own figures, which the voice panel gathers into SchoolFacts.

/** A place on the dashboard that shows more. */
export type DashboardTarget =
  | { kind: 'tab'; tab: DashboardTab }
  | { kind: 'class'; classId: string }
  | { kind: 'grade'; grade: number }
  | { kind: 'teacher'; id: string }
  | { kind: 'student'; id: string }
  | { kind: 'lesson'; id: string }

export interface SchoolAnswer {
  /** The words spoken and shown. */
  text: string
  /** Where the dashboard shows more, with the words for its button. */
  more?: { target: DashboardTarget; label: string }
  /** The question asked to go there, so the dashboard goes at once. */
  go?: boolean
}

export interface ClassFact {
  id: string
  grade: number
  students: number
  /** Students who used KuralVizhi in the last 7 days. */
  active: number
  progress: number
  /** Lessons its students can see. */
  lessons: number
  classTeacher?: string
  /** Students who have not used KuralVizhi in the last 7 days. */
  inactive: string[]
  /** Every subject, with its teachers in this class. */
  subjects: { id: SubjectId; name: string; teachers: string[] }[]
}

export interface TeacherFact {
  id: string
  name: string
  subjectIds: SubjectId[]
  /** The subjects' names. */
  subjects: string[]
  grades: number[]
  classTeacherOf?: number
  published: number
  drafts: number
  /** Students who opened any of the teacher's lessons. */
  reached: number
  questions: number
  waiting: number
  /** When the teacher last uploaded a lesson, such as "3 days ago". */
  lastUpload?: string
}

export interface StudentFact {
  id: string
  name: string
  grade?: number
  opened: number
  available: number
  progress: number
  timeMs: number
  questions: number
  /** When the student last studied, such as "yesterday". */
  lastActive?: string
  activeThisWeek: boolean
}

export interface LessonFact {
  id: string
  title: string
  grade?: number
  subject?: string
  teacher?: string
  /** Students can see it: it is published, ready, and filed under a class and a subject. */
  visible: boolean
  published: boolean
  students: number
  viewers: number
  progress: number
  questions: number
  notStarted: string[]
}

/** The part of a lesson where students asked the most. */
export interface LostFact {
  lessonId: string
  title: string
  grade?: number
  where: string
  questions: number
  students: number
}

/** The dashboard's figures, with names and titles in the workspace language. */
export interface SchoolFacts {
  /** The hour where the principal is, for the greeting. */
  hour: number
  principal: string
  school: string
  totals: { students: number; teachers: number; subjects: number; live: number; drafts: number; active: number; questions: number }
  progress: number
  /** The dashboard's "Needs attention" notes. */
  attention: { tone: 'warn' | 'good' | 'info'; text: string }[]
  waiting: { total: number; unassigned: number; byTeacher: { name: string; count: number }[] }
  saved?: TimeSaved
  classes: ClassFact[]
  teachers: TeacherFact[]
  students: StudentFact[]
  lessons: LessonFact[]
  /** The busiest part of each lesson with questions, the busiest first. */
  lost: LostFact[]
}

export const percent = (value: number) => Math.round(value * 100) + '%'
/** "1 student", "3 students". */
export const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`
export const join = (...parts: string[]) => parts.filter(Boolean).join(' ')
/** A count of questions in Tamil: "1 கேள்வி", "3 கேள்விகள்". */
export const questionsTa = (n: number) => (n === 1 ? '1 கேள்வி' : `${n} கேள்விகள்`)

/** "A", "A and B", "A, B and C", or the first few "and 3 more". */
export function andList(items: string[], limit = 6): string {
  const shown = items.length > limit ? [...items.slice(0, limit), `${items.length - limit} more`] : items
  return shown.length < 2 ? shown.join('') : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`
}

/** People's names in Tamil: "A, B, C", or the first few and how many more. */
export function tamilList(items: string[], limit = 6): string {
  return items.length > limit ? `${items.slice(0, limit).join(', ')}, மேலும் ${items.length - limit} பேர்` : items.join(', ')
}

export const classEn = (grade: number) => `Class ${grade}`
export const classesEn = (grades: number[]) => (grades.length === 1 ? classEn(grades[0]) : `Classes ${andList(grades.map(String), 12)}`)

type TamilCase = 'as is' | 'in' | 'to' | 'of'
/** A class in a Tamil sentence: 9ஆம் வகுப்பு, and with "in" (வகுப்பில்), "to" (வகுப்புக்கு) and "of" (வகுப்பின்). */
export function classTa(grade: number, form: TamilCase = 'as is'): string {
  return `${grade}ஆம் ${{ 'as is': 'வகுப்பு', in: 'வகுப்பில்', to: 'வகுப்புக்கு', of: 'வகுப்பின்' }[form]}`
}

/** Several classes in a Tamil sentence: "5, 9 ஆகிய வகுப்புகள்", or one class. */
export function classesTa(grades: number[], form: Exclude<TamilCase, 'of'> = 'as is'): string {
  if (grades.length === 1) return classTa(grades[0], form)
  return `${grades.join(', ')} ஆகிய ${{ 'as is': 'வகுப்புகள்', in: 'வகுப்புகளில்', to: 'வகுப்புகளுக்கு' }[form]}`
}

/** Study time, in words that read aloud well: "25 minutes", "1 hour 5 minutes". */
export function studyTime(ms: number, tamil: boolean): string {
  const minutes = Math.round(ms / 60000)
  if (minutes < 1) return tamil ? '1 நிமிடத்துக்கும் குறைவு' : 'under a minute'
  if (minutes < 60) return tamil ? `${minutes} நிமிடம்` : count(minutes, 'minute', 'minutes')
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (tamil) return rest ? `${hours} மணி ${rest} நிமிடம்` : `${hours} மணி நேரம்`
  return join(count(hours, 'hour', 'hours'), rest ? count(rest, 'minute', 'minutes') : '')
}

/** Teacher time saved: "45 minutes", "1 hour 18 minutes". Speech is split at full stops, so there are no decimals. */
export const spokenMinutes = (minutes: number, tamil: boolean) => studyTime(minutes * 60000, tamil)

/** The greeting for the hour where the listener is. */
export const greetingFor = (hour: number) => (hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening')

/** Questions to try, with a real class and teacher of the school. */
export function exampleQuestions(names: { grade?: number; teacher?: string }, tamil: boolean): string[] {
  const { grade, teacher } = names
  return tamil ? [
    'எதைக் கவனிக்க வேண்டும்?',
    ...(grade !== undefined ? [`${classTa(grade)} எப்படி இருக்கிறது?`] : []),
    'யார் இன்னும் பாடங்களைத் திறக்கவில்லை?',
    'எத்தனை கேள்விகள் காத்திருக்கின்றன?',
    ...(teacher ? [`${teacher} பற்றிச் சொல்லுங்கள்`] : []),
    'மாணவர்கள் எங்கே தடுமாறினார்கள்?',
  ] : [
    'What needs attention?',
    ...(grade !== undefined ? [`How is Class ${grade} doing?`] : []),
    'Who hasn’t opened their lessons?',
    'How many questions are waiting?',
    ...(teacher ? [`How is ${teacher} doing?`] : []),
    'Where did students get lost?',
  ]
}

/** The answer to one question, from the dashboard's figures. */
export function answerSchoolQuestion(question: SchoolQuestion, facts: SchoolFacts, tamil: boolean): SchoolAnswer {
  const say = (en: string, ta: string) => (tamil ? ta : en)
  const more = (target: DashboardTarget, label: string) => ({ target, label })
  const classMore = (item: ClassFact) => more({ kind: 'class', classId: item.id },
    say(`Show ${classEn(item.grade)} students`, `${classTa(item.grade)} மாணவர்களைக் காட்டு`))
  const lessonMore = (lesson: { id: string; title: string }) => more({ kind: 'lesson', id: lesson.id },
    say(`Open “${lesson.title}”`, `“${lesson.title}” பாடத்தைத் திற`))
  const tabMore = (tab: DashboardTab) => more({ kind: 'tab', tab }, say(
    { classes: 'Show classes', teachers: 'Show teachers', students: 'Show students', lessons: 'Show lessons' }[tab],
    { classes: 'வகுப்புகளைக் காட்டு', teachers: 'ஆசிரியர்களைக் காட்டு', students: 'மாணவர்களைக் காட்டு', lessons: 'பாடங்களைக் காட்டு' }[tab]))
  const classOf = (grade: number) => facts.classes.find((item) => item.grade === grade)
  const noClass = (grade: number): SchoolAnswer => ({ text: say(`The school has no Class ${grade} yet.`, `பள்ளியில் இன்னும் ${classTa(grade)} இல்லை.`) })
  // Classes with students and lessons, the most progress first.
  const ranked = facts.classes.filter((item) => item.students && item.lessons).sort((a, b) => b.progress - a.progress || a.grade - b.grade)
  const examples = exampleQuestions({ grade: facts.classes.find((item) => item.students)?.grade ?? facts.classes[0]?.grade, teacher: facts.teachers[0]?.name }, tamil)
  const sentence = (text: string) => (/[?.!]$/u.test(text) ? text : text + '.')
  const problems = facts.attention.filter((item) => item.tone !== 'good').map((item) => item.text)
  const good = facts.attention.filter((item) => item.tone === 'good').map((item) => item.text)
  const attention = () => (tamil
    ? join(problems.length ? `கவனிக்க வேண்டியவை ${problems.length}. ${problems.join(' ')}` : 'இப்போது கவனிக்க வேண்டியது எதுவும் இல்லை.',
      ...good.map((text) => `நல்ல செய்தி: ${text}`))
    : join(problems.length ? `${count(problems.length, 'thing needs', 'things need')} your attention. ${problems.join(' ')}` : 'Nothing needs your attention right now.',
      ...good.map((text) => `Good news: ${text}`)))
  const hiddenLesson = (lesson: LessonFact) => say(
    `Students cannot see “${lesson.title}” yet. ${lesson.published ? 'Its teacher needs to choose a class and a subject.' : 'It is still a draft.'}`,
    `மாணவர்களுக்கு “${lesson.title}” பாடம் இன்னும் தெரியாது. ${lesson.published ? 'அதன் ஆசிரியர் வகுப்பையும் பாடப்பிரிவையும் தேர்ந்தெடுக்க வேண்டும்.' : 'இது இன்னும் வரைவாகவே உள்ளது.'}`)
  const notOpened = (lesson: LessonFact) => say(
    `${lesson.notStarted.length} of ${lesson.students} students in ${classEn(lesson.grade ?? 0)} ${lesson.notStarted.length === 1 ? 'has' : 'have'} not opened “${lesson.title}”: ${andList(lesson.notStarted)}.`,
    `${classTa(lesson.grade ?? 0)} மாணவர்கள் ${lesson.students} பேரில் ${lesson.notStarted.length} பேர் “${lesson.title}” பாடத்தை இன்னும் திறக்கவில்லை: ${tamilList(lesson.notStarted)}.`)
  const nobodyTeaches = (names: string[], grade?: number) => say(
    `Nobody teaches ${andList(names)}${grade !== undefined ? ` in ${classEn(grade)}` : ' there'} yet.`,
    `${grade !== undefined ? classTa(grade, 'in') + ' ' : ''}${names.join(', ')} ${names.length === 1 ? 'பாடத்தை' : 'பாடங்களை'} இன்னும் யாரும் கற்பிக்கவில்லை.`)

  switch (question.kind) {
    case 'briefing': {
      const { totals, waiting } = facts
      const saved = facts.saved?.minutes ?? 0
      if (tamil) {
        return { text: join(
          `வணக்கம், ${facts.principal}. ${facts.school}: இன்றைய சுருக்கம்.`,
          `${totals.students} மாணவர்கள், ${totals.teachers} ஆசிரியர்கள்.`,
          `கடந்த 7 நாட்களில் ${totals.active} மாணவர்கள் குரல்விழியைப் பயன்படுத்தினர்; சராசரி முன்னேற்றம் ${percent(facts.progress)}.`,
          `மாணவர்கள் ${questionsTa(totals.questions)} கேட்டனர்${waiting.total ? `; அவற்றில் ${waiting.total} ஆசிரியரின் பதிலுக்காகக் ${waiting.total === 1 ? 'காத்திருக்கிறது' : 'காத்திருக்கின்றன'}` : ''}.`,
          attention(),
          saved ? `இந்த வாரம் குரல்விழி ஆசிரியர்களுக்குச் சுமார் ${spokenMinutes(saved, true)} மிச்சப்படுத்தியது.` : '',
        ) }
      }
      const greeting = greetingFor(facts.hour)
      return { text: join(
        `${greeting}, ${facts.principal}. Here is today’s briefing for ${facts.school}.`,
        `${count(totals.students, 'student', 'students')} and ${count(totals.teachers, 'teacher', 'teachers')}.`,
        `${count(totals.active, 'student', 'students')} used KuralVizhi in the last 7 days, and average progress is ${percent(facts.progress)}.`,
        `Students asked ${count(totals.questions, 'question', 'questions')}${waiting.total ? `, and ${waiting.total} ${waiting.total === 1 ? 'is' : 'are'} waiting for a teacher` : ''}.`,
        attention(),
        saved ? `KuralVizhi saved teachers about ${spokenMinutes(saved, false)} this week.` : '',
      ) }
    }

    case 'attention':
      return { text: attention() }

    case 'waiting': {
      const { total, unassigned, byTeacher } = facts.waiting
      if (!total) {
        return { text: say('No student questions are waiting. Teachers have answered every question sent to them.',
          'ஆசிரியரின் பதிலுக்காகக் காத்திருக்கும் மாணவர் கேள்விகள் எதுவும் இல்லை. அனுப்பிய எல்லாக் கேள்விகளுக்கும் ஆசிரியர்கள் பதில் சொல்லிவிட்டனர்.') }
      }
      const top = byTeacher.slice(0, 4)
      const nobody = unassigned ? say(
        `${count(unassigned, 'question has', 'questions have')} no teacher to answer, because nobody teaches that subject in the student’s class.`,
        `${unassigned === 1 ? '1 கேள்விக்குப்' : `${unassigned} கேள்விகளுக்குப்`} பதில் சொல்ல ஆசிரியர் இல்லை; மாணவரின் வகுப்பில் அந்தப் பாடப்பிரிவை யாரும் கற்பிக்கவில்லை.`) : ''
      const who = !top.length ? '' : tamil
        ? top.length === 1
          ? `${top[0].name} ${top[0].count === 1 ? '1 கேள்விக்குப்' : `${top[0].count} கேள்விகளுக்குப்`} பதில் சொல்லலாம்.`
          : `${top.map((item) => `${item.name} ${item.count === 1 ? '1 கேள்விக்கும்' : `${item.count} கேள்விகளுக்கும்`}`).join(', ')} பதில் சொல்லலாம்.`
        : `${andList(top.map((item) => `${item.name} can answer ${item.count}`))}.`
      return {
        text: join(say(`${count(total, 'student question is', 'student questions are')} waiting for a teacher’s answer.`,
          total === 1 ? '1 மாணவர் கேள்வி ஆசிரியரின் பதிலுக்காகக் காத்திருக்கிறது.' : `${total} மாணவர் கேள்விகள் ஆசிரியரின் பதிலுக்காகக் காத்திருக்கின்றன.`), who, nobody),
        more: tabMore('teachers'),
      }
    }

    case 'saved': {
      const saved = facts.saved
      if (!saved?.asked) {
        return { text: say('Students have not asked KuralVizhi any questions in the last 7 days, so no teacher time was saved yet.',
          'கடந்த 7 நாட்களில் மாணவர்கள் குரல்விழியிடம் கேள்வி எதுவும் கேட்கவில்லை; அதனால் இன்னும் ஆசிரியர் நேரம் மிச்சமாகவில்லை.') }
      }
      return { text: tamil
        ? join(saved.minutes ? `இந்த வாரம் குரல்விழி ஆசிரியர்களுக்குச் சுமார் ${spokenMinutes(saved.minutes, true)} மிச்சப்படுத்தியது.` : '',
          `கடந்த 7 நாட்களில் மாணவர்கள் ${questionsTa(saved.asked)} கேட்டனர்: குரல்விழி ${saved.answered === 1 ? '1 கேள்விக்குப்' : `${saved.answered} கேள்விகளுக்குப்`} பதில் சொன்னது; ${saved.sent === 1 ? '1 கேள்வி ஆசிரியர்களுக்குச் சென்றது' : `${saved.sent} கேள்விகள் ஆசிரியர்களுக்குச் சென்றன`}.`,
          `ஒவ்வொரு பதிலும் ஆசிரியரின் ${minutesPerQuestion} நிமிட நேரமாகக் கணக்கிடப்படுகிறது.`)
        : join(saved.minutes ? `KuralVizhi saved teachers about ${spokenMinutes(saved.minutes, false)} this week.` : '',
          `In the last 7 days, students asked ${count(saved.asked, 'question', 'questions')}: KuralVizhi answered ${saved.answered} and sent ${saved.sent} to teachers.`,
          `Each answer counts as ${minutesPerQuestion} minutes, the time a teacher takes to answer one student.`) }
    }

    case 'progress': {
      const best = ranked[0]
      const low = ranked[ranked.length - 1]
      return { text: tamil
        ? join(`பள்ளி முழுவதும் சராசரி முன்னேற்றம் ${percent(facts.progress)}.`,
          ranked.length > 1 ? `அதிகபட்சம் ${classTa(best.grade)}: ${percent(best.progress)}; குறைந்தபட்சம் ${classTa(low.grade)}: ${percent(low.progress)}.` : '',
          'முன்னேற்றம் என்பது ஒவ்வொரு வகுப்பின் பாடங்களில் மாணவர்கள் எட்டிய பங்கு.')
        : join(`Average progress across the school is ${percent(facts.progress)}.`,
          ranked.length > 1 ? `${classEn(best.grade)} is highest at ${percent(best.progress)}, and ${classEn(low.grade)} is lowest at ${percent(low.progress)}.` : '',
          'Progress is the share of each class’s lessons that students have reached.') }
    }

    case 'best':
    case 'behind': {
      const empty = facts.classes.filter((item) => item.students && !item.lessons).map((item) => item.grade)
      const emptyText = empty.length ? say(`${classesEn(empty)} ${empty.length === 1 ? 'has' : 'have'} no published lessons yet.`,
        `${classesTa(empty, 'to')} இன்னும் வெளியிட்ட பாடங்கள் இல்லை.`) : ''
      if (!ranked.length) {
        return { text: join(say('No class has students and published lessons yet, so there is no progress to compare.',
          'மாணவர்களும் வெளியிட்ட பாடங்களும் உள்ள வகுப்பு இன்னும் இல்லை; அதனால் ஒப்பிட முன்னேற்றம் இல்லை.'), emptyText) }
      }
      if (ranked.length === 1) {
        const only = ranked[0]
        return {
          text: join(say(`Only ${classEn(only.grade)} has published lessons to compare, with average progress of ${percent(only.progress)}.`,
            `ஒப்பிடக்கூடிய வெளியிட்ட பாடங்கள் ${classTa(only.grade, 'in')} மட்டுமே உள்ளன; சராசரி முன்னேற்றம் ${percent(only.progress)}.`),
          question.kind === 'behind' ? emptyText : ''),
          more: classMore(only),
        }
      }
      const item = question.kind === 'best' ? ranked[0] : ranked[ranked.length - 1]
      const used = say(`${item.active} of ${item.students} students used KuralVizhi in the last 7 days.`,
        `கடந்த 7 நாட்களில் ${item.students} பேரில் ${item.active} பேர் குரல்விழியைப் பயன்படுத்தினர்.`)
      return question.kind === 'best'
        ? { text: join(say(`${classEn(item.grade)} is doing best, with average progress of ${percent(item.progress)}.`,
          `${classTa(item.grade)} முன்னணியில் உள்ளது: சராசரி முன்னேற்றம் ${percent(item.progress)}.`), used), more: classMore(item) }
        : { text: join(say(`${classEn(item.grade)} needs the most help, with average progress of ${percent(item.progress)}.`,
          `${classTa(item.grade, 'to')} அதிக உதவி தேவை: சராசரி முன்னேற்றம் ${percent(item.progress)}.`), used, emptyText), more: classMore(item) }
    }

    case 'lost': {
      if (question.lessonId) {
        const lesson = facts.lessons.find((item) => item.id === question.lessonId)
        if (!lesson) break
        const part = facts.lost.find((item) => item.lessonId === lesson.id)
        if (!part) {
          return { text: say(`Students have not asked about any part of “${lesson.title}” yet.`,
            `“${lesson.title}” பாடத்தின் எந்தப் பகுதியைப் பற்றியும் மாணவர்கள் இன்னும் கேட்கவில்லை.`), more: lessonMore(lesson) }
        }
        return { text: say(`In “${lesson.title}”, students asked the most at “${part.where}”: ${count(part.questions, 'question', 'questions')} from ${count(part.students, 'student', 'students')}. It may need re-teaching.`,
          `“${lesson.title}” பாடத்தில் “${part.where}” பகுதியில் மாணவர்கள் மிக அதிகமாகக் கேள்வி கேட்டனர்: ${part.students} பேர், ${questionsTa(part.questions)}. அதை மீண்டும் கற்பிக்கலாம்.`), more: lessonMore(lesson) }
      }
      const [first, second] = facts.lost
      if (!first) {
        return { text: say('Students have not asked enough questions yet to show where they got lost.',
          'மாணவர்கள் எங்கே தடுமாறினார்கள் என்பதைக் காட்டும் அளவுக்கு இன்னும் கேள்விகள் இல்லை.') }
      }
      return {
        text: join(say(
          `${first.grade !== undefined ? `Students in ${classEn(first.grade)}` : 'Students'} asked the most at “${first.where}” in “${first.title}”: ${count(first.questions, 'question', 'questions')} from ${count(first.students, 'student', 'students')}. It may need re-teaching.`,
          `${first.grade !== undefined ? classTa(first.grade) + ' ' : ''}மாணவர்கள் “${first.title}” பாடத்தின் “${first.where}” பகுதியில் மிக அதிகமாகக் கேள்வி கேட்டனர்: ${first.students} பேர், ${questionsTa(first.questions)}. அதை மீண்டும் கற்பிக்கலாம்.`),
        second ? say(`Next is “${second.where}” in “${second.title}”, with ${count(second.questions, 'question', 'questions')}.`,
          `அடுத்து, “${second.title}” பாடத்தின் “${second.where}” பகுதியில் ${questionsTa(second.questions)}.`) : ''),
        more: lessonMore({ id: first.lessonId, title: first.title }),
      }
    }

    case 'inactive': {
      if (question.grade !== undefined) {
        const item = classOf(question.grade)
        if (!item) return noClass(question.grade)
        if (!item.students) return { text: say(`${classEn(item.grade)} has no students yet.`, `${classTa(item.grade, 'in')} இன்னும் மாணவர்கள் இல்லை.`) }
        const names = item.inactive
        if (!names.length) {
          return { text: say(`Every student in ${classEn(item.grade)} used KuralVizhi in the last 7 days.`,
            `${classTa(item.grade, 'in')} எல்லா மாணவர்களும் கடந்த 7 நாட்களில் குரல்விழியைப் பயன்படுத்தினர்.`), more: classMore(item) }
        }
        if (item.students === 1) {
          return { text: say(`The only student in ${classEn(item.grade)}, ${names[0]}, has not used KuralVizhi in the last 7 days.`,
            `${classTa(item.grade, 'in')} உள்ள ஒரே மாணவரான ${names[0]} கடந்த 7 நாட்களில் குரல்விழியைப் பயன்படுத்தவில்லை.`), more: classMore(item) }
        }
        return { text: say(`${names.length} of ${item.students} students in ${classEn(item.grade)} ${names.length === 1 ? 'has' : 'have'} not used KuralVizhi in the last 7 days: ${andList(names)}.`,
          `${classTa(item.grade, 'in')} ${item.students} மாணவர்களில் ${names.length} பேர் கடந்த 7 நாட்களில் குரல்விழியைப் பயன்படுத்தவில்லை: ${tamilList(names)}.`), more: classMore(item) }
      }
      const away = facts.students.filter((item) => !item.activeThisWeek)
      if (!away.length) return { text: say('Every student used KuralVizhi in the last 7 days.', 'எல்லா மாணவர்களும் கடந்த 7 நாட்களில் குரல்விழியைப் பயன்படுத்தினர்.') }
      const grades = [...new Set(away.map((item) => item.grade))].sort((a, b) => (a ?? 99) - (b ?? 99))
      const byClass = grades.slice(0, 4).map((grade) => {
        const names = away.filter((item) => item.grade === grade).map((item) => item.name)
        return grade === undefined ? say(`Without a class: ${andList(names)}.`, `வகுப்பு இல்லாதவர்கள்: ${tamilList(names)}.`)
          : say(`${classEn(grade)}: ${andList(names)}.`, `${classTa(grade)}: ${tamilList(names)}.`)
      })
      const rest = grades.length - byClass.length
      return {
        text: join(say(`${away.length} of ${facts.totals.students} students ${away.length === 1 ? 'has' : 'have'} not used KuralVizhi in the last 7 days.`,
          `${facts.totals.students} மாணவர்களில் ${away.length} பேர் கடந்த 7 நாட்களில் குரல்விழியைப் பயன்படுத்தவில்லை.`), ...byClass,
        rest > 0 ? say(`There are more in ${count(rest, 'other class', 'other classes')}.`, rest === 1 ? 'மேலும் 1 வகுப்பிலும் உள்ளனர்.' : `மேலும் ${rest} வகுப்புகளிலும் உள்ளனர்.`) : ''),
        more: tabMore('students'),
      }
    }

    case 'notStarted': {
      if (question.lessonId) {
        const lesson = facts.lessons.find((item) => item.id === question.lessonId)
        if (!lesson) break
        if (!lesson.visible) return { text: hiddenLesson(lesson), more: lessonMore(lesson) }
        if (!lesson.notStarted.length) {
          return { text: say(`Every student in ${classEn(lesson.grade ?? 0)} has opened “${lesson.title}”.`,
            `${classTa(lesson.grade ?? 0)} மாணவர்கள் அனைவரும் “${lesson.title}” பாடத்தைத் திறந்துவிட்டனர்.`), more: lessonMore(lesson) }
        }
        return { text: notOpened(lesson), more: lessonMore(lesson) }
      }
      if (question.grade !== undefined) {
        const item = classOf(question.grade)
        if (!item) return noClass(question.grade)
        if (!item.lessons) return { text: say(`${classEn(item.grade)} has no published lessons yet.`, `${classTa(item.grade, 'to')} இன்னும் வெளியிட்ட பாடங்கள் இல்லை.`) }
      }
      // The lessons that the largest share of their class has not opened.
      const gaps = facts.lessons.filter((lesson) => lesson.visible && lesson.notStarted.length && (question.grade === undefined || lesson.grade === question.grade))
        .sort((a, b) => b.notStarted.length / b.students - a.notStarted.length / a.students || b.notStarted.length - a.notStarted.length)
      if (!gaps.length) {
        return { text: question.grade !== undefined
          ? say(`Every student in ${classEn(question.grade)} has opened all of their lessons.`, `${classTa(question.grade, 'in')} எல்லா மாணவர்களும் தங்கள் பாடங்கள் அனைத்தையும் திறந்துவிட்டனர்.`)
          : say('Every student has opened all of their lessons.', 'எல்லா மாணவர்களும் தங்கள் பாடங்கள் அனைத்தையும் திறந்துவிட்டனர்.') }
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
      if (!item) return noClass(question.grade)
      const missing = item.subjects.filter((subject) => !subject.teachers.length).map((subject) => subject.name)
      if (!item.students) {
        return { text: join(say(`${classEn(item.grade)} has no students yet.`, `${classTa(item.grade, 'in')} இன்னும் மாணவர்கள் இல்லை.`),
          item.classTeacher ? say(`The class teacher is ${item.classTeacher}.`, `வகுப்பாசிரியர்: ${item.classTeacher}.`) : '') }
      }
      return {
        text: tamil
          ? join(item.students === 1 ? `${classTa(item.grade, 'in')} 1 மாணவர் உள்ளார்.` : `${classTa(item.grade, 'in')} ${item.students} மாணவர்கள் உள்ளனர்.`,
            `கடந்த 7 நாட்களில் அவர்களில் ${item.active} பேர் குரல்விழியைப் பயன்படுத்தினர்; சராசரி முன்னேற்றம் ${percent(item.progress)}.`,
            item.lessons ? `அவர்கள் பார்க்கக்கூடிய பாடங்கள்: ${item.lessons}.` : 'இன்னும் வெளியிட்ட பாடங்கள் இல்லை.',
            item.classTeacher ? `வகுப்பாசிரியர்: ${item.classTeacher}.` : 'வகுப்பாசிரியர் இல்லை.',
            missing.length ? nobodyTeaches(missing) : '')
          : join(`${classEn(item.grade)} has ${count(item.students, 'student', 'students')}.`,
            `${item.active} of them used KuralVizhi in the last 7 days, and average progress is ${percent(item.progress)}.`,
            item.lessons ? `They can see ${count(item.lessons, 'lesson', 'lessons')}.` : 'It has no published lessons yet.',
            item.classTeacher ? `The class teacher is ${item.classTeacher}.` : 'It has no class teacher.',
            missing.length ? nobodyTeaches(missing) : ''),
        more: classMore(item),
      }
    }

    case 'teaches': {
      const { grade, subjectId } = question
      if (grade !== undefined) {
        const item = classOf(grade)
        if (!item) return noClass(grade)
        if (subjectId) {
          const subject = item.subjects.find((entry) => entry.id === subjectId)
          if (!subject?.teachers.length) return { text: nobodyTeaches([subject?.name ?? ''], grade), more: tabMore('teachers') }
          return { text: say(`${subject.name} in ${classEn(grade)} is taught by ${andList(subject.teachers)}.`,
            `${classTa(grade, 'in')} ${subject.name} ${subject.teachers.length === 1 ? 'ஆசிரியர்' : 'ஆசிரியர்கள்'}: ${subject.teachers.join(', ')}.`), more: tabMore('teachers') }
        }
        const taught = item.subjects.filter((entry) => entry.teachers.length)
        const missing = item.subjects.filter((entry) => !entry.teachers.length).map((entry) => entry.name)
        return {
          text: join(taught.length ? say(`In ${classEn(grade)}: ${taught.map((entry) => `${entry.name}, ${andList(entry.teachers)}`).join('; ')}.`,
            `${classTa(grade, 'in')}: ${taught.map((entry) => `${entry.name}, ${entry.teachers.join(', ')}`).join('; ')}.`) : '',
          missing.length ? nobodyTeaches(missing, grade) : '',
          item.classTeacher ? say(`The class teacher is ${item.classTeacher}.`, `வகுப்பாசிரியர்: ${item.classTeacher}.`) : ''),
          more: tabMore('teachers'),
        }
      }
      if (subjectId) {
        const teachers = facts.teachers.filter((teacher) => teacher.subjectIds.includes(subjectId))
        const name = facts.classes[0]?.subjects.find((entry) => entry.id === subjectId)?.name
          ?? teachers[0]?.subjects[teachers[0].subjectIds.indexOf(subjectId)] ?? ''
        if (!teachers.length) return { text: say(`Nobody teaches ${name} yet.`, `${name} பாடத்தை இன்னும் யாரும் கற்பிக்கவில்லை.`), more: tabMore('teachers') }
        return {
          text: say(`${name} is taught by ${andList(teachers.map((teacher) => teacher.grades.length ? `${teacher.name}, in ${classesEn(teacher.grades)}` : teacher.name))}.`,
            `${name} ${teachers.length === 1 ? 'ஆசிரியர்' : 'ஆசிரியர்கள்'}: ${teachers.map((teacher) => teacher.grades.length ? `${teacher.name} (${classesTa(teacher.grades)})` : teacher.name).join('; ')}.`),
          more: tabMore('teachers'),
        }
      }
      return answerSchoolQuestion({ kind: 'count', what: 'teachers' }, facts, tamil)
    }

    case 'teacher': {
      const teacher = facts.teachers.find((item) => item.id === question.id)
      if (!teacher) break
      return {
        text: tamil
          ? join(teacher.grades.length
            ? `${teacher.name} ${classesTa(teacher.grades, 'in')} ${teacher.subjects.join(', ')} கற்பிக்கிறார்${teacher.classTeacherOf ? `; ${classTa(teacher.classTeacherOf, 'of')} வகுப்பாசிரியர்` : ''}.`
            : `${teacher.name} ${teacher.subjects.join(', ')} கற்பிக்கிறார்; இன்னும் வகுப்புகள் இல்லை.`,
          `வெளியிட்ட பாடங்கள் ${teacher.published}${teacher.drafts ? `, வரைவுகள் ${teacher.drafts}` : ''}; ${teacher.reached} மாணவர்கள் பார்த்துள்ளனர்.`,
          `இந்தப் பாடங்களில் மாணவர்கள் ${questionsTa(teacher.questions)} கேட்டனர்${teacher.waiting ? `; ${teacher.waiting === 1 ? '1 கேள்வி பதிலுக்காகக் காத்திருக்கிறது' : `${teacher.waiting} கேள்விகள் பதிலுக்காகக் காத்திருக்கின்றன`}` : ''}.`,
          teacher.lastUpload ? `கடைசிப் பதிவேற்றம்: ${teacher.lastUpload}.` : 'இன்னும் சொந்தப் பதிவேற்றம் இல்லை; மாதிரிப் பாடங்கள் மட்டும்.')
          : join(teacher.grades.length
            ? `${teacher.name} teaches ${andList(teacher.subjects)} in ${classesEn(teacher.grades)}${teacher.classTeacherOf ? `, and is the class teacher of ${classEn(teacher.classTeacherOf)}` : ''}.`
            : `${teacher.name} teaches ${andList(teacher.subjects)}, with no classes yet.`,
          `${count(teacher.published, 'published lesson', 'published lessons')}${teacher.drafts ? ` and ${count(teacher.drafts, 'draft', 'drafts')}` : ''}, watched by ${count(teacher.reached, 'student', 'students')}.`,
          `Students asked ${count(teacher.questions, 'question', 'questions')} in these lessons${teacher.waiting ? `, and ${teacher.waiting} ${teacher.waiting === 1 ? 'is' : 'are'} waiting for an answer` : ''}.`,
          teacher.lastUpload ? `Last upload: ${teacher.lastUpload}.` : 'No uploads yet, only sample lessons.'),
        more: more({ kind: 'teacher', id: teacher.id }, say(`Show ${teacher.name}`, `${teacher.name}: விவரங்கள்`)),
      }
    }

    case 'student': {
      const student = facts.students.find((item) => item.id === question.id)
      if (!student) break
      return {
        text: tamil
          ? join(`${student.grade !== undefined ? classTa(student.grade) + ' மாணவர் ' : ''}${student.name} ${student.available} பாடங்களில் ${student.opened} பாடங்களைத் திறந்துள்ளார்; சராசரி முன்னேற்றம் ${percent(student.progress)}.`,
            student.lastActive ? `இதுவரை படித்த நேரம் ${studyTime(student.timeMs, true)}; கேட்ட கேள்விகள் ${student.questions}. கடைசிப் பயன்பாடு: ${student.lastActive}.` : 'இன்னும் படிக்கத் தொடங்கவில்லை.',
            student.lastActive && !student.activeThisWeek ? 'கடந்த 7 நாட்களில் பயன்படுத்தவில்லை.' : '')
          : join(`${student.name}${student.grade !== undefined ? `, in ${classEn(student.grade)},` : ''} has opened ${student.opened} of ${count(student.available, 'lesson', 'lessons')}, and average progress is ${percent(student.progress)}.`,
            student.lastActive ? `${count(student.questions, 'question', 'questions')} asked and ${studyTime(student.timeMs, false)} of study so far. Last active: ${student.lastActive}.` : 'No study yet.',
            student.lastActive && !student.activeThisWeek ? 'Not active in the last 7 days.' : ''),
        more: more({ kind: 'student', id: student.id }, say(`Show ${student.name}`, `${student.name}: விவரங்கள்`)),
      }
    }

    case 'lesson': {
      const lesson = facts.lessons.find((item) => item.id === question.id)
      if (!lesson) break
      if (!lesson.visible) return { text: hiddenLesson(lesson), more: lessonMore(lesson) }
      const about = [lesson.subject, tamil ? classTa(lesson.grade ?? 0) : classEn(lesson.grade ?? 0), lesson.teacher].filter(Boolean).join(', ')
      if (!lesson.students) {
        return { text: say(`“${lesson.title}” (${about}) is for a class with no students yet.`, `“${lesson.title}” (${about}): அந்த வகுப்பில் இன்னும் மாணவர்கள் இல்லை.`), more: lessonMore(lesson) }
      }
      return {
        text: tamil
          ? join(`“${lesson.title}” (${about}): ${lesson.students} மாணவர்களில் ${lesson.viewers} பேர் பார்த்துள்ளனர்; சராசரி முன்னேற்றம் ${percent(lesson.progress)}; ${questionsTa(lesson.questions)}.`,
            lesson.notStarted.length ? `இன்னும் தொடங்காதவர்கள்: ${tamilList(lesson.notStarted)}.` : 'அனைவரும் தொடங்கிவிட்டனர்.')
          : join(`“${lesson.title}” (${about}): ${lesson.viewers} of ${lesson.students} students have watched it, average progress is ${percent(lesson.progress)}, and they asked ${count(lesson.questions, 'question', 'questions')}.`,
            lesson.notStarted.length ? `Not started yet: ${andList(lesson.notStarted)}.` : 'Every student has started it.'),
        more: lessonMore(lesson),
      }
    }

    case 'count': {
      const { totals } = facts
      const grades = facts.classes.map((item) => item.grade)
      switch (question.what) {
        case 'students':
          return { text: say(`There ${totals.students === 1 ? 'is' : 'are'} ${count(totals.students, 'student', 'students')} in ${count(grades.length, 'class', 'classes')}. ${totals.active} used KuralVizhi in the last 7 days, and average progress is ${percent(facts.progress)}.`,
            `${grades.length} வகுப்புகளில் ${totals.students} மாணவர்கள் உள்ளனர். கடந்த 7 நாட்களில் ${totals.active} பேர் குரல்விழியைப் பயன்படுத்தினர்; சராசரி முன்னேற்றம் ${percent(facts.progress)}.`), more: tabMore('students') }
        case 'teachers': {
          const published = facts.teachers.reduce((total, teacher) => total + teacher.published, 0)
          return { text: say(`There ${totals.teachers === 1 ? 'is' : 'are'} ${count(totals.teachers, 'teacher', 'teachers')}, teaching ${count(totals.subjects, 'subject', 'subjects')}, with ${count(published, 'published lesson', 'published lessons')}.`,
            `${totals.teachers} ஆசிரியர்கள் உள்ளனர்; ${totals.subjects} பாடப்பிரிவுகளைக் கற்பிக்கின்றனர். அவர்கள் வெளியிட்ட பாடங்கள்: ${published}.`), more: tabMore('teachers') }
        }
        case 'classes':
          if (!grades.length) return { text: say('There are no classes yet.', 'இன்னும் வகுப்புகள் இல்லை.') }
          return { text: say(`There ${grades.length === 1 ? 'is' : 'are'} ${count(grades.length, 'class', 'classes')}: ${andList(grades.map(classEn), 12)}.`,
            grades.length === 1 ? `1 வகுப்பு உள்ளது: ${classTa(grades[0])}.` : `${grades.length} வகுப்புகள் உள்ளன: ${classesTa(grades)}.`), more: tabMore('classes') }
        case 'lessons':
          return { text: join(say(`Students can see ${count(totals.live, 'lesson', 'lessons')}.`, totals.live === 1 ? 'மாணவர்கள் 1 பாடத்தைப் பார்க்கலாம்.' : `மாணவர்கள் ${totals.live} பாடங்களைப் பார்க்கலாம்.`),
            totals.drafts ? say(`${totals.drafts} more ${totals.drafts === 1 ? 'is a draft or is' : 'are drafts or are'} not yet filed under a class and a subject.`,
              totals.drafts === 1 ? 'மேலும் 1 பாடம் வரைவாகவோ வகுப்பு, பாடப்பிரிவு இல்லாமலோ உள்ளது.' : `மேலும் ${totals.drafts} பாடங்கள் வரைவுகளாகவோ வகுப்பு, பாடப்பிரிவு இல்லாமலோ உள்ளன.`) : ''), more: tabMore('lessons') }
        case 'questions':
          return { text: say(`Students have asked ${count(totals.questions, 'question', 'questions')}${facts.waiting.total ? `, and ${facts.waiting.total} ${facts.waiting.total === 1 ? 'is' : 'are'} waiting for a teacher’s answer` : ''}.`,
            `மாணவர்கள் ${questionsTa(totals.questions)} கேட்டுள்ளனர்${facts.waiting.total ? `; ${facts.waiting.total === 1 ? '1 கேள்வி ஆசிரியரின் பதிலுக்காகக் காத்திருக்கிறது' : `${facts.waiting.total} கேள்விகள் ஆசிரியரின் பதிலுக்காகக் காத்திருக்கின்றன`}` : ''}.`) }
      }
      break
    }

    case 'show': {
      const { tab, grade } = question
      if (grade !== undefined) {
        if (tab === 'lessons') {
          return { text: say(`Showing the lessons for ${classEn(grade)}.`, `${grade}ஆம் வகுப்புப் பாடங்களைக் காட்டுகிறேன்.`),
            more: more({ kind: 'grade', grade }, say(`Show ${classEn(grade)} lessons`, `${grade}ஆம் வகுப்புப் பாடங்களைக் காட்டு`)), go: true }
        }
        const item = classOf(grade)
        if (!item) return noClass(grade)
        return { text: say(`Showing the students in ${classEn(grade)}.`, `${classTa(grade)} மாணவர்களைக் காட்டுகிறேன்.`), more: classMore(item), go: true }
      }
      return {
        text: say({ classes: 'Showing the classes.', teachers: 'Showing the teachers.', students: 'Showing all the students.', lessons: 'Showing all the lessons.' }[tab],
          { classes: 'வகுப்புகளைக் காட்டுகிறேன்.', teachers: 'ஆசிரியர்களைக் காட்டுகிறேன்.', students: 'எல்லா மாணவர்களையும் காட்டுகிறேன்.', lessons: 'எல்லாப் பாடங்களையும் காட்டுகிறேன்.' }[tab]),
        more: tabMore(tab),
        go: true,
      }
    }

    case 'open': {
      if (question.target === 'lesson') {
        const lesson = facts.lessons.find((item) => item.id === question.id)
        if (!lesson) break
        return { text: say(`Opening “${lesson.title}”.`, `“${lesson.title}” பாடத்தைத் திறக்கிறேன்.`), more: lessonMore(lesson), go: true }
      }
      const person = question.target === 'teacher' ? facts.teachers.find((item) => item.id === question.id) : facts.students.find((item) => item.id === question.id)
      if (!person) break
      return { text: say(`Opening ${person.name}.`, `${person.name}: விவரங்களைத் திறக்கிறேன்.`),
        more: more({ kind: question.target, id: person.id }, say(`Show ${person.name}`, `${person.name}: விவரங்கள்`)), go: true }
    }

    case 'ambiguous': {
      const names = question.ids.flatMap((id) => {
        const teacher = facts.teachers.find((item) => item.id === id)
        if (teacher) return [say(`${teacher.name}, teacher`, `${teacher.name} (ஆசிரியர்)`)]
        const student = facts.students.find((item) => item.id === id)
        if (!student) return []
        const where = student.grade !== undefined ? say(classEn(student.grade), classTa(student.grade)) : say('student', 'மாணவர்')
        return [say(`${student.name}, ${where}`, `${student.name} (${where})`)]
      })
      return { text: say(`More than one person has that name: ${names.join('; ')}. Say the full name.`,
        `அந்தப் பெயரில் ஒன்றுக்கு மேற்பட்டவர்கள் உள்ளனர்: ${names.join('; ')}. முழுப் பெயரைச் சொல்லுங்கள்.`) }
    }

    case 'help': {
      const grade = facts.classes.find((item) => item.students)?.grade
      return { text: join(say(`You can ask about your school, for example: ${examples.map(sentence).join(' ')}`,
        `உங்கள் பள்ளியைப் பற்றி இப்படிக் கேட்கலாம்: ${examples.map(sentence).join(' ')}`),
      say(`You can also say: ${grade !== undefined ? `show ${classEn(grade)} students, or ` : ''}show the teachers.`,
        `இப்படியும் சொல்லலாம்: ${grade !== undefined ? `${classTa(grade)} மாணவர்களைக் காட்டு, அல்லது ` : ''}ஆசிரியர்களைக் காட்டு.`)) }
    }

    case 'greeting':
      return { text: say(`Hello, ${facts.principal}. Ask me about your school, for example: ${examples[0]}`,
        `வணக்கம், ${facts.principal}. உங்கள் பள்ளியைப் பற்றிக் கேளுங்கள்; எடுத்துக்காட்டாக: ${examples[0]}`) }

    case 'thanks':
      return { text: say('You’re welcome.', 'மகிழ்ச்சி.') }

    case 'repeat':
      return { text: say('Ask a question first, then say repeat to hear the answer again.',
        'முதலில் ஒரு கேள்வி கேளுங்கள்; பிறகு ‘மீண்டும்’ என்று சொன்னால் பதிலை மீண்டும் கேட்கலாம்.') }

    case 'stop':
      return { text: say('Okay, I have stopped.', 'சரி, நிறுத்திவிட்டேன்.') }

    case 'unknown':
      break
  }
  return { text: say(`Sorry, I can’t answer that yet. Try asking: ${examples.slice(0, 3).map(sentence).join(' ')}`,
    `மன்னிக்கவும், அதற்கு இன்னும் என்னால் பதில் சொல்ல முடியாது. இப்படிக் கேட்டுப் பாருங்கள்: ${examples.slice(0, 3).map(sentence).join(' ')}`) }
}
