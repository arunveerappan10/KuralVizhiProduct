import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test, { type TestContext } from 'node:test'
import { createApp } from '../server/app'
import { lessonSummaries } from '../server/school'
import {
  applyActivity, boardOutline, createDemoLessons, parentReport, sessionTime, studyDay, weekStart, weekTime,
  type Doubt, type LessonActivity, type LessonSummary, type ParentReportSet,
} from '../src/core'
import { demoAccounts, demoPin } from '../src/auth/accounts'
import { callName, reportMessage } from '../src/school/reportText'

const day = 24 * 60 * 60 * 1000
const now = new Date('2026-12-11T06:30:00Z')
const ago = (days: number) => new Date(now.getTime() - days * day).toISOString()
const demo = createDemoLessons()
// The published lessons for Class 9, as the class report lists them.
const classNine: LessonSummary[] = demo.filter((lesson) => lesson.grade === 9).map((lesson) => ({
  id: lesson.id, kind: 'board', title: lesson.title, subject: lesson.subject, subjectId: lesson.subjectId, grade: lesson.grade,
  teacherId: lesson.teacherId, published: true, isDemo: true, createdAt: lesson.createdAt, durationMs: sessionTime(lesson),
}))
const outlines = new Map(demo.map((lesson) => [lesson.id, boardOutline(lesson)]))
const karthik = { id: 'student-karthik', name: 'Karthik M', nameTa: 'கார்த்திக் எம்', language: 'en' as const, phone: '9000000202' }
const teacherNames = (id: string | undefined) => (id === 'teacher-kavitha' ? { name: 'Kavitha Raman', nameTa: 'கவிதா ராமன்' } : { name: 'Former teacher', nameTa: 'முன்னாள் ஆசிரியர்' })

test('study time is kept for each day in India, for the last fourteen days', () => {
  assert.equal(studyDay(new Date('2026-12-10T18:29:59Z')), '2026-12-10', 'One second before midnight in India')
  assert.equal(studyDay(new Date('2026-12-10T18:30:00Z')), '2026-12-11', 'Midnight in India')
  const old: LessonActivity = {
    studentId: 'student-karthik', lessonId: 'demo-linear', firstAt: ago(20), lastAt: ago(2), opens: 3, timeMs: 1_000_000, furthestMs: 0,
    questions: 0, recent: [], daily: { '2026-11-20': 400_000, '2026-12-04': 300_000, '2026-12-09': 200_000 },
  }
  const next = applyActivity(old, 'student-karthik', { kind: 'progress', lessonId: 'demo-linear', timeMs: 15_000, positionMs: 1000 }, 43000, now)
  assert.deepEqual(next.daily, { '2026-12-04': 300_000, '2026-12-09': 200_000, '2026-12-11': 15_000 }, 'Days before the last fourteen are dropped')
  assert.equal(weekTime(next, now), 215_000, 'The week counts today and the six days before it, from 5 December')
  assert.equal(next.timeMs, 1_015_000, 'The total still counts every day')
})

test('a family’s report says what the student studied, asked and found hard this week', () => {
  const records: LessonActivity[] = [{
    studentId: 'student-karthik', lessonId: 'demo-linear', firstAt: ago(10), lastAt: ago(1), opens: 4, timeMs: 900_000,
    furthestMs: 22_000, questions: 4, daily: { [studyDay(now)]: 600_000, [studyDay(now.getTime() - 9 * day)]: 300_000 },
    recent: [
      { at: ago(1), text: 'Why subtract seven?', atMs: 12000 }, { at: ago(2), text: 'why subtract 7', atMs: 14000 },
      { at: ago(3), text: 'What is x?', atMs: 0 }, { at: ago(9), text: 'An old question', atMs: 22000 },
    ],
  }]
  const doubt = (changes: Partial<Doubt>): Doubt => ({
    id: 'q-' + Math.random(), studentId: 'student-karthik', classId: '9', lessonId: 'demo-linear', lessonKind: 'board', lessonTitle: 'Linear Equations',
    subjectId: 'mathematics', grade: 9, question: 'How do we check the answer?', language: 'en', reason: 'unanswered', askedAt: ago(2), status: 'open', ...changes,
  })
  const doubts = [
    doubt({ status: 'answered', answer: 'Put x = 5 back.', teacherId: 'teacher-kavitha', answeredAt: ago(1), confirmed: true }),
    doubt({ status: 'answered', answer: 'Earlier.', teacherId: 'teacher-kavitha', answeredAt: ago(10) }),
    doubt({}),
    doubt({ studentId: 'student-sneha' }),
  ]
  const report = parentReport({ student: { ...karthik, parentPhone: '9700022202' }, lessons: classNine, records, outlines, doubts, teacherNames, now })
  assert.deepEqual([report.phone, report.toParent, report.timeMs], ['9700022202', true, 600_000])
  assert.deepEqual(report.lessons, [{ id: 'demo-linear', progress: 22000 / 43000 }])
  assert.deepEqual(report.notStarted, ['demo-geometry'])
  assert.equal(report.asked, 3, 'Only this week’s questions')
  assert.deepEqual(report.questions.map((question) => question.text), ['Why subtract seven?', 'why subtract 7', 'What is x?'])
  assert.deepEqual([report.hardest?.lessonId, report.hardest?.part.boardId, report.hardest?.part.questions], ['demo-linear', 'linear-subtract', 2])
  assert.deepEqual(report.answered, [{ question: 'How do we check the answer?', lessonId: 'demo-linear', teacherName: 'Kavitha Raman', teacherNameTa: 'கவிதா ராமன்', confirmed: true }])
  assert.equal(report.waiting, 1, 'Another student’s question is not counted')

  // One question in a part is not enough to call it hard, and a student without a parent's number gets the report.
  const light = parentReport({ student: karthik, lessons: classNine, records: [{ ...records[0], recent: records[0].recent.slice(2) }], outlines, doubts: [], teacherNames, now })
  assert.deepEqual([light.hardest, light.phone, light.toParent], [undefined, '9000000202', false])
})

test('the report reads naturally in English and Tamil, with one thing to do at home', () => {
  const set: ParentReportSet = { generatedAt: now.toISOString(), since: new Date(weekStart(now)).toISOString(), classId: '9', lessons: classNine, reports: [] }
  const sender = { name: 'Kavitha Raman', nameTa: 'கவிதா ராமன்', role: 'teacher' as const }
  const records: LessonActivity[] = [{
    studentId: 'student-karthik', lessonId: 'demo-linear', firstAt: ago(3), lastAt: ago(1), opens: 2, timeMs: 1_500_000, furthestMs: 43000,
    questions: 2, daily: { [studyDay(now)]: 1_500_000 },
    recent: [{ at: ago(1), text: 'Why subtract seven?', atMs: 12000 }, { at: ago(1), text: 'Why subtract seven', atMs: 12000 }],
  }]
  const report = parentReport({ student: karthik, lessons: classNine, records, outlines, doubts: [], teacherNames, now })
  assert.equal(reportMessage(report, set, 'en', sender), [
    'Kalvi Demo Higher Secondary School · Class 9',
    'Weekly report for Karthik M, 5–11 Dec',
    '',
    'Karthik studied on KuralVizhi for 25 minutes this week.',
    'Lessons: Linear Equations (reached 100%).',
    'Asked KuralVizhi 2 questions, such as “Why subtract seven?”',
    'Found hardest: “Subtract from both sides” in Linear Equations, with 2 questions.',
    'Not started yet: Right-Angled Triangles.',
    '',
    'At home: ask Karthik to explain “Subtract from both sides” to you.',
    '— Kavitha Raman, Class teacher',
  ].join('\n'))
  const tamil = reportMessage(report, set, 'ta', sender)
  for (const line of ['கல்வி மாதிரி மேல்நிலைப் பள்ளி · 9ஆம் வகுப்பு', 'கார்த்திக் எம்: வார அறிக்கை', 'இந்த வாரம் குரல்விழியில் 25 நிமிடம் படித்தார்.',
    'பாடங்கள்: நேரியல் சமன்பாடுகள் (100% வரை).', 'கடினமாக இருந்த பகுதி: நேரியல் சமன்பாடுகள் பாடத்தில் “இரு பக்கங்களிலும் கழித்தல்” (2 கேள்விகள்).',
    'இன்னும் தொடங்காதவை: செங்கோண முக்கோணங்கள்.', 'வீட்டில்: “இரு பக்கங்களிலும் கழித்தல்” பற்றி கார்த்திக் உங்களுக்கு விளக்கட்டும்.', '— கவிதா ராமன், வகுப்பாசிரியர்']) {
    assert.ok(tamil.includes(line), line + '\n' + tamil)
  }
  // The student asked in English, and the report quotes the question as it was asked.
  assert.ok(tamil.includes('எடுத்துக்காட்டாக: “Why subtract seven?”'), tamil)
  assert.doesNotMatch(tamil.replace(/“[^”]*”/gu, ''), /[A-Za-z]{2,}/u, 'Apart from what the student asked, the Tamil report has no English words')

  // A week without study suggests a lesson to start.
  const quiet = parentReport({ student: karthik, lessons: classNine, records: [], outlines, doubts: [], teacherNames, now })
  const quietText = reportMessage(quiet, set, 'en', { ...sender, role: 'admin' })
  assert.ok(quietText.includes('Karthik did not study on KuralVizhi this week.'), quietText)
  assert.ok(quietText.includes('At home: ask Karthik to start “Linear Equations” on KuralVizhi this week.'), quietText)
  assert.ok(quietText.endsWith('— Kavitha Raman, Principal'), quietText)
})

test('a report calls the student by name, keeps long lists short, and names the school it is set up for', () => {
  assert.deepEqual(['S. Priya', 'Priya S', 'S.K. Priya', 'K Arun Kumar', 'செ. பிரியா', 'பிரியா எஸ்', 'Mohammed Irfan', 'R.'].map(callName),
    ['Priya', 'Priya', 'Priya', 'Arun', 'பிரியா', 'பிரியா', 'Mohammed', 'R.'])
  const lessons: LessonSummary[] = Array.from({ length: 7 }, (_, index) => ({ ...classNine[0], id: 'lesson-' + index, title: 'Lesson ' + (index + 1), isDemo: false }))
  const set: ParentReportSet = { generatedAt: now.toISOString(), since: new Date(weekStart(now)).toISOString(), classId: '9', lessons, reports: [] }
  const sender = { name: 'Kavitha Raman', nameTa: 'கவிதா ராமன்', role: 'teacher' as const }
  const school = { name: 'Government High School, Melur', nameTa: 'அரசு உயர்நிலைப் பள்ளி, மேலூர்' }
  const report = parentReport({ student: { ...karthik, name: 'S. Karthik', nameTa: 'செ. கார்த்திக்' }, lessons, records: [], outlines, doubts: [], teacherNames, now })
  const english = reportMessage(report, set, 'en', sender, school)
  assert.ok(english.startsWith('Government High School, Melur · Class 9\nWeekly report for S. Karthik, 5–11 Dec'), english)
  assert.ok(english.includes('Not started yet: Lesson 1, Lesson 2, Lesson 3 and 4 more.'), english)
  assert.ok(english.includes('At home: ask Karthik to start “Lesson 1” on KuralVizhi this week.'), english)
  const tamil = reportMessage(report, set, 'ta', sender, school)
  assert.ok(tamil.startsWith('அரசு உயர்நிலைப் பள்ளி, மேலூர் · 9ஆம் வகுப்பு'), tamil)
  assert.ok(tamil.includes('இன்னும் தொடங்காதவை: Lesson 1, Lesson 2, Lesson 3, மேலும் 4.'), tamil)
  assert.ok(tamil.includes('இந்த வாரம் கார்த்திக் குரல்விழியில் “Lesson 1” பாடத்தைத் தொடங்கட்டும்.'), tamil)
})

async function school(t: TestContext) {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'kuralvizhi-reports-'))
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }))
  const server: Server = createServer(await createApp(folder, undefined, { videos: false, sampleActivity: false }))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  })
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api'
  return async (accountId: string) => {
    const phone = demoAccounts.find((item) => item.id === accountId)!.phone
    const signedIn = await fetch(url + '/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone, pin: demoPin }) })
    const cookie = signedIn.headers.get('set-cookie')!.split(';')[0]
    const call = (route: string, init: RequestInit = {}) => fetch(url + route, { ...init, headers: { cookie, 'content-type': 'application/json', ...(init.headers as Record<string, string> | undefined) } })
    return { call, send: (route: string, method: string, body: unknown) => call(route, { method, body: JSON.stringify(body) }) }
  }
}

test('a class teacher gets their own class’s reports, and the principal gets any class’s', async (t) => {
  const as = await school(t)
  const student = await as('student-karthik')
  assert.equal((await student.send('/activity', 'POST', { kind: 'progress', lessonId: 'demo-linear', timeMs: 60_000, positionMs: 22000 })).status, 204)
  for (const question of ['Why subtract seven?', 'Why do we subtract 7 from both sides?']) {
    assert.equal((await student.send('/activity', 'POST', { kind: 'ask', lessonId: 'demo-linear', question, atMs: 12000 })).status, 204)
  }
  const reports = async (who: string, classId: string) => (await as(who)).call('/school/parent-reports?classId=' + classId)

  const kavitha = await reports('teacher-kavitha', '9')
  assert.equal(kavitha.status, 200)
  const set = await kavitha.json() as ParentReportSet
  assert.deepEqual(set.classTeacher, { name: 'Kavitha Raman', nameTa: 'கவிதா ராமன்' })
  assert.deepEqual(set.reports.map((report) => report.student.name), ['Fathima B', 'Karthik M', 'Keerthana L', 'Sneha J', 'Surya P', 'Vignesh T'])
  const report = set.reports.find((item) => item.student.id === 'student-karthik')!
  assert.deepEqual([report.timeMs, report.asked, report.hardest?.part.boardId, report.phone, report.toParent], [60_000, 2, 'linear-subtract', '9000000202', false])
  assert.deepEqual(set.lessons.map((lesson) => lesson.id).sort(), lessonSummaries({ lessons: { list: () => demo } as never, videos: null })
    .filter((lesson) => lesson.grade === 9).map((lesson) => lesson.id).sort())

  assert.equal((await reports('teacher-meena', '9')).status, 403, 'Only the class teacher of Class 9')
  assert.equal((await reports('teacher-anitha', '9')).status, 403, 'A teacher of the class who is not its class teacher')
  assert.equal((await reports('student-karthik', '9')).status, 403)
  assert.equal((await reports('admin-revathi', '5')).status, 200, 'The principal, for any class')
  assert.equal((await reports('admin-revathi', '42')).status, 404)

  // A parent's number saved by the principal is where the report goes.
  const principal = await as('admin-revathi')
  const saved = await principal.send('/school/people/student-karthik', 'PUT', { role: 'student', name: 'Karthik M', nameTa: 'கார்த்திக் எம்', phone: '9000000202', language: 'en', classId: '9', parentPhone: '97000 22202' })
  assert.equal(saved.status, 200)
  const again = await (await reports('teacher-kavitha', '9')).json() as ParentReportSet
  assert.deepEqual(again.reports.filter((item) => item.student.id === 'student-karthik').map((item) => [item.phone, item.toParent]), [['9700022202', true]])
})
