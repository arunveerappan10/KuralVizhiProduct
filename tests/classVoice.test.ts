import assert from 'node:assert/strict'
import test from 'node:test'
import { demoAccounts, type Teacher } from '../src/auth/accounts.ts'
import type { DoubtView, LessonActivity, LessonSummary, QuestionMap, SchoolReport } from '../src/core/index.ts'
import {
  answerClassQuestion, classExamples, parseClassQuestion, teacherDirectory, teacherFacts, type ClassQuestion,
} from '../src/teacher/classAnswers.ts'

// Kavitha Raman teaches mathematics in Classes 5, 9 and 10, and is the class teacher of Class 9.
const kavitha = demoAccounts.find((person) => person.id === 'teacher-kavitha') as Teacher
// What the server lists for a teacher: every teacher, and the students in the teacher's own classes.
const people = demoAccounts.filter((person) => person.role === 'teacher' || (person.role === 'student' && kavitha.classIds.includes(person.classId)))
const now = Date.parse('2026-12-12T06:00:00.000Z')
const hours = (count: number) => new Date(now - count * 60 * 60 * 1000).toISOString()

const lesson = (id: string, title: string, grade: number, extra: Partial<LessonSummary> = {}): LessonSummary => ({
  id, kind: 'video', title, subject: 'Mathematics', subjectId: 'mathematics', grade, teacherId: 'teacher-kavitha', published: true,
  isDemo: true, createdAt: hours(400), durationMs: 60000, status: 'ready', ...extra,
})
const record = (studentId: string, lessonId: string, furthestMs: number, lastAt: string, questions: number, timeMs: number): LessonActivity => ({
  studentId, lessonId, firstAt: hours(300), lastAt, opens: 1, timeMs, furthestMs, questions, recent: [],
})
const part = (label: string, labelTa: string, questions: number, students: number, top: { text: string; count: number }[] = []) =>
  ({ start: 0, end: 30000, label, labelTa, skipped: [], questions, students, top })
const map = (lessonId: string, parts: ReturnType<typeof part>[]): QuestionMap => ({ lessonId, placed: parts.reduce((total, item) => total + item.questions, 0), parts, busiest: 0 })

const report: SchoolReport = {
  generatedAt: new Date(now).toISOString(),
  lessons: [
    lesson('demo-linear', 'Linear Equations', 9),
    lesson('demo-geometry', 'Right-Angled Triangles', 9),
    lesson('demo-fractions', 'Adding Fractions', 5),
    lesson('lesson-quadratics', 'Quadratic Equations', 10, { published: false, isDemo: false }),
  ],
  activity: [
    record('student-karthik', 'demo-linear', 60000, hours(20), 2, 15 * 60000),
    record('student-karthik', 'demo-geometry', 30000, hours(26), 3, 10 * 60000),
    record('student-sneha', 'demo-linear', 6000, hours(240), 1, 4 * 60000),
    record('student-priya', 'demo-fractions', 45000, hours(3), 0, 8 * 60000),
  ],
  maps: [
    map('demo-geometry', [part('Identify the hypotenuse', 'கர்ணத்தை அடையாளம் காணுதல்', 12, 6, [{ text: 'Which side is the hypotenuse?', count: 4 }]),
      part('Use the theorem', 'தேற்றத்தைப் பயன்படுத்துதல்', 3, 2)]),
    map('demo-linear', [part('Subtract 7', '7-ஐக் கழித்தல்', 5, 3)]),
  ],
  saved: { since: hours(150), asked: 18, sent: 3, answered: 15, minutes: 45 },
}

const doubt = (id: string, studentId: string, studentName: string, studentNameTa: string, lessonId: string, lessonTitle: string, question: string,
  askedAt: string, extra: Partial<DoubtView> = {}): DoubtView => ({
  id, studentId, classId: '9', lessonId, lessonKind: 'video', lessonTitle, subjectId: 'mathematics', grade: 9, question, language: 'en',
  reason: 'student', askedAt, status: 'open', studentName, studentNameTa, teachers: [{ id: 'teacher-kavitha', name: 'Kavitha Raman', nameTa: 'கவிதா ராமன்' }], ...extra,
})
const doubts: DoubtView[] = [
  doubt('q-1', 'student-sneha', 'Sneha J', 'சினேகா ஜே', 'demo-linear', 'Linear Equations', 'Why do we subtract 7 first?', hours(30),
    { status: 'answered', answer: 'Subtracting 7 leaves 3x on its own.', teacherId: 'teacher-kavitha', answeredAt: hours(28) }),
  doubt('q-2', 'student-karthik', 'Karthik M', 'கார்த்திக் எம்', 'demo-geometry', 'Right-Angled Triangles', 'Which side is the hypotenuse?', hours(48)),
  doubt('q-3', 'student-sneha', 'Sneha J', 'சினேகா ஜே', 'demo-linear', 'Linear Equations', 'Why not divide by 3 first?', hours(1), { followUpOf: 'q-1' }),
]

const directory = teacherDirectory(kavitha, report, people)
const facts = (tamil: boolean) => teacherFacts({ account: kavitha, report, people, doubts, tamil, hour: 9 })
const parse = (text: string) => JSON.parse(JSON.stringify(parseClassQuestion(text, directory))) as ClassQuestion
const answer = (question: ClassQuestion, tamil = false) => answerClassQuestion(question, facts(tamil), tamil)

test('a teacher’s questions about their class are understood, in English and Tamil', () => {
  const cases: [string, ClassQuestion][] = [
    ['Where did my class get lost?', { kind: 'lost' }],
    ['Where did students ask the most?', { kind: 'lost' }],
    ['Read the waiting questions', { kind: 'waiting' }],
    ['read my questions', { kind: 'waiting' }],
    ['What did students ask?', { kind: 'waiting' }],
    ['Open student questions', { kind: 'openQuestions' }],
    ['Who hasn’t opened Right-Angled Triangles?', { kind: 'notStarted', lessonId: 'demo-geometry' }],
    ['Who hasn’t used KuralVizhi this week?', { kind: 'inactive' }],
    ['How is Karthik doing?', { kind: 'student', id: 'student-karthik' }],
    ['How is Class 9 doing?', { kind: 'class', grade: 9 }],
    ['Which class is doing best?', { kind: 'best', classes: true }],
    ['Who needs help?', { kind: 'behind' }],
    ['How much time did KuralVizhi save me?', { kind: 'saved' }],
    ['Hear my briefing', { kind: 'briefing' }],
    ['காத்திருக்கும் கேள்விகளைப் படி', { kind: 'waiting' }],
    ['மாணவர் கேள்விகளைத் திற', { kind: 'openQuestions' }],
    ['என் வகுப்பு எங்கே தடுமாறியது?', { kind: 'lost' }],
    ['கார்த்திக் எப்படிப் படிக்கிறார்?', { kind: 'student', id: 'student-karthik' }],
  ]
  for (const [text, expected] of cases) assert.deepEqual(parse(text), expected, text)
  // Every example on the panel is understood as the kind it shows.
  for (const tamil of [false, true]) {
    assert.deepEqual(classExamples(facts(tamil), tamil).map((text) => parse(text).kind), ['lost', 'waiting', 'notStarted', 'class', 'student', 'saved'])
  }
})

test('the answers come from the teacher’s own classes, lessons and waiting questions', () => {
  const waiting = answer({ kind: 'waiting' })
  assert.deepEqual(waiting.parts!.map((item) => item.text), [
    '2 questions are waiting for your answer. Karthik M asked in “Right-Angled Triangles”, 2 days ago:',
    '“Which side is the hypotenuse?”',
    'Next, Sneha J asked a follow-up in “Linear Equations”, 1 hour ago:',
    '“Why not divide by 3 first?”',
    'To answer, open Student questions. You can speak your answer there.',
  ])
  assert.deepEqual(waiting.more?.target, { kind: 'questions' })

  const lost = answer({ kind: 'lost' })
  assert.equal(lost.text, 'In Class 9, your students got lost most at “Identify the hypotenuse” in “Right-Angled Triangles”: 12 questions from 6 students. Re-teach this part. '
    + 'Most asked there, 4 times: “Which side is the hypotenuse?” Next is “Subtract 7” in “Linear Equations”, with 5 questions.')
  assert.deepEqual(lost.more?.target, { kind: 'lesson', id: 'demo-geometry' })

  assert.equal(answer({ kind: 'class', grade: 9 }).text, 'Class 9 has 6 students. 1 of them opened your lessons in the last 7 days, and average progress in your 2 lessons is 13%. '
    + 'They got lost most at “Identify the hypotenuse” in “Right-Angled Triangles”. 2 questions from this class are waiting for your answer. You are its class teacher.')
  assert.equal(answer({ kind: 'class', grade: 7 }).text, 'You teach Classes 5, 9 and 10, not Class 7.')
  assert.equal(answer({ kind: 'inactive', grade: 10 }).text, 'You have no published lessons for Class 10 yet.')
  assert.equal(answer({ kind: 'student', id: 'student-priya' }).text, 'Priya S, in Class 5, has opened your lesson, and average progress is 75%. '
    + 'No questions asked and 8 minutes of study so far. Last active: 3 hours ago.')
  assert.equal(answer({ kind: 'student', id: 'student-sneha' }, true).text, '9ஆம் வகுப்பு மாணவர் சினேகா ஜே உங்கள் 2 பாடங்களில் 1 பாடத்தைத் திறந்துள்ளார்; சராசரி முன்னேற்றம் 5%. '
    + 'இதுவரை படித்த நேரம் 4 நிமிடம்; குரல்விழியிடம் கேட்ட கேள்விகள் 1. கடைசிப் பயன்பாடு: 10 நாட்களுக்கு முன். கடந்த 7 நாட்களில் உங்கள் பாடங்களைத் திறக்கவில்லை. '
    + 'அவர் கேட்ட 1 கேள்வி உங்கள் பதிலுக்காகக் காத்திருக்கிறது.')
  assert.equal(answer({ kind: 'student', id: 'student-karthik' }).text, 'Karthik M, in Class 9, has opened both of your lessons, and average progress is 75%. '
    + '5 questions asked and 25 minutes of study so far. Last active: 20 hours ago. 1 of their questions is waiting for your answer.')
  assert.equal(answer({ kind: 'notStarted', lessonId: 'demo-geometry' }).text,
    '5 of 6 students in Class 9 have not opened “Right-Angled Triangles”: Sneha J, Vignesh T, Fathima B, Surya P and Keerthana L.')
  assert.equal(answer({ kind: 'inactive' }).text, '10 of 12 students have not opened your lessons in the last 7 days: Arjun K (Class 5), Nila V (Class 5), '
    + 'Mohammed Irfan (Class 5), Harini R (Class 5), Dinesh S (Class 5), Sneha J (Class 9) and 4 more.')
  assert.equal(answer({ kind: 'saved' }).text, 'KuralVizhi saved you about 45 minutes this week. In the last 7 days, your students asked 18 questions: KuralVizhi answered 15 and sent 3 to you. '
    + 'Each answer counts as 3 minutes, the time you would take to answer one student.')
  assert.match(answer({ kind: 'best' }).text, /^Doing best in your lessons: Karthik M \(Class 9\) · 75%, Priya S \(Class 5\) · 75% and /u)
  assert.equal(answer({ kind: 'teacher', id: 'teacher-kavitha' }).text, 'You teach Mathematics in Classes 5, 9 and 10, and you are the class teacher of Class 9.')
  assert.equal(answer({ kind: 'teaches', grade: 9, subjectId: 'science' }).text, 'Science in Class 9 is taught by Senthil Kumar.')
  assert.equal(answer({ kind: 'count', what: 'lessons' }).text, 'Your students can see 3 lessons in your subjects. 1 more is not published yet.')
  assert.deepEqual(answer({ kind: 'openQuestions' }), { text: 'Opening Student questions.', more: { target: { kind: 'questions' }, label: 'Open student questions' }, go: true })
  assert.equal(answer({ kind: 'briefing' }).briefing, true)
})

test('in Tamil every answer is Tamil, and a student’s question keeps its own language', () => {
  const waiting = answer({ kind: 'waiting' }, true)
  assert.deepEqual(waiting.parts!.map((item) => item.language), ['ta', 'en', 'ta', 'en', 'ta'])
  assert.equal(waiting.parts![0].text, '2 கேள்விகள் உங்கள் பதிலுக்காகக் காத்திருக்கின்றன. “செங்கோண முக்கோணங்கள்” பாடத்தில் நேற்று முன்தினம் கார்த்திக் எம் கேட்ட கேள்வி:')
  assert.equal(waiting.parts![2].text, 'அடுத்து, “நேரியல் சமன்பாடுகள்” பாடத்தில் 1 மணிநேரம் முன் சினேகா ஜே கேட்ட தொடர் கேள்வி:')
  assert.equal(answer({ kind: 'lost' }, true).parts![0].text, '9ஆம் வகுப்பில், “செங்கோண முக்கோணங்கள்” பாடத்தின் “கர்ணத்தை அடையாளம் காணுதல்” பகுதியில் உங்கள் மாணவர்கள் அதிகம் தடுமாறினர்: '
    + '6 பேர், 12 கேள்விகள். இந்தப் பகுதியை மீண்டும் கற்பியுங்கள். அங்கே அதிகம் கேட்டது, 4 முறை:')
  assert.equal(answer({ kind: 'class', grade: 7 }, true).text, 'நீங்கள் 5, 9, 10 ஆகிய வகுப்புகளில் கற்பிக்கிறீர்கள்; 7ஆம் வகுப்பில் இல்லை.')
  const questions: ClassQuestion[] = [
    { kind: 'attention' }, { kind: 'saved' }, { kind: 'progress' }, { kind: 'best' }, { kind: 'behind' }, { kind: 'best', classes: true }, { kind: 'inactive' },
    { kind: 'inactive', grade: 9 }, { kind: 'notStarted' }, { kind: 'notStarted', lessonId: 'demo-geometry' }, { kind: 'class', grade: 9 }, { kind: 'class', grade: 10 },
    { kind: 'student', id: 'student-karthik' }, { kind: 'student', id: 'student-divya' }, { kind: 'teacher', id: 'teacher-senthil' }, { kind: 'teacher', id: 'teacher-kavitha' },
    { kind: 'teaches', grade: 9 }, { kind: 'teaches', subjectId: 'science' }, { kind: 'count', what: 'students' }, { kind: 'count', what: 'lessons' },
    { kind: 'count', what: 'questions' }, { kind: 'count', what: 'classes' }, { kind: 'count', what: 'teachers' }, { kind: 'show', tab: 'lessons', grade: 9 },
    { kind: 'lesson', id: 'demo-geometry' }, { kind: 'openQuestions' }, { kind: 'help' }, { kind: 'greeting' }, { kind: 'unknown' },
  ]
  for (const question of questions) {
    const reply = answer(question, true)
    for (const item of reply.parts?.filter((entry) => entry.language === 'ta') ?? [{ text: reply.text }]) assert.ok(!/[A-Za-z]/u.test(item.text), JSON.stringify(question) + ': ' + item.text)
  }
})
