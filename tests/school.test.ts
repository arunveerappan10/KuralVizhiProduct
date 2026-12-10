import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test, { type TestContext } from 'node:test'
import { createApp } from '../server/app'
import { sampleActivity } from '../server/activity'
import { canEdit, canFile, canView } from '../src/auth/access'
import { demoAccounts as accounts, isStudent, isTeacher, schoolClasses, studentGrade, type Account } from '../src/auth/accounts'
import {
  addSegment, appendSnapshot, applyActivity, completion, createDemoLessons, createLesson, sessionTime, subjectFromText,
  type Lesson, type LessonActivity, type SchoolReport,
} from '../src/core'

const teachers = accounts.filter(isTeacher)
const studentList = accounts.filter(isStudent)

const account = (id: string): Account => {
  const found = accounts.find((item) => item.id === id)
  assert.ok(found, id)
  return found
}

test('subjects are recognised in English and Tamil, and Social Science is not read as Science', () => {
  assert.equal(subjectFromText('maths'), 'mathematics')
  assert.equal(subjectFromText('Geometry'), 'mathematics')
  assert.equal(subjectFromText('Social Science'), 'social')
  assert.equal(subjectFromText('Physics'), 'science')
  assert.equal(subjectFromText('show me science lessons'), 'science')
  assert.equal(subjectFromText('அறிவியல் பாடங்கள்'), 'science')
  assert.equal(subjectFromText('கணிதத்தில் உள்ள பாடம்'), 'mathematics', 'Tamil case endings still match')
  assert.equal(subjectFromText('Class video'), undefined)
})

test('the demonstration school is consistent', () => {
  assert.equal(new Set(accounts.map((item) => item.id)).size, accounts.length)
  assert.equal(new Set(accounts.map((item) => item.phone)).size, accounts.length)
  assert.ok(accounts.every((item) => /^\d{10}$/.test(item.phone)))
  for (const role of ['admin', 'teacher', 'student'] as const) assert.ok(accounts.some((item) => item.role === role && item.featured), role)
  assert.ok(studentList.every((student) => studentGrade(student) !== undefined), 'Every student is in a class')
  assert.ok(teachers.every((teacher) => teacher.classIds.every((id) => schoolClasses.some((item) => item.id === id))))
  assert.ok(schoolClasses.every((item) => teachers.some((teacher) => teacher.classTeacherOf === item.id)), 'Every class has a class teacher')
  for (const lesson of createDemoLessons()) {
    assert.ok(lesson.subjectId && lesson.grade && lesson.teacherId, lesson.id + ' is filed')
    const teacher = account(lesson.teacherId!)
    assert.ok(teacher.role === 'teacher' && canFile(teacher, lesson.subjectId, lesson.grade), lesson.id + ' belongs to a teacher of its subject and class')
  }
})

test('teachers see their own subjects, students their own class, and the principal everything', () => {
  const kavitha = account('teacher-kavitha')
  const senthil = account('teacher-senthil')
  const ramesh = account('teacher-ramesh')
  const priya = account('student-priya')
  const karthik = account('student-karthik')
  const principal = account('admin-revathi')
  const fractions = { subject: 'Mathematics', subjectId: 'mathematics' as const, grade: 5, published: true }
  const matter = { subject: 'Science', subjectId: 'science' as const, grade: 5, published: true }
  assert.ok(canView(kavitha, fractions) && !canView(kavitha, matter), 'A mathematics teacher does not see science')
  assert.ok(canView(senthil, matter) && !canView(senthil, fractions), 'A science teacher does not see mathematics')
  assert.ok(canView(priya, fractions) && canView(priya, matter), 'A Class 5 student sees Class 5 lessons')
  assert.ok(!canView(karthik, fractions), 'A Class 9 student does not see Class 5 lessons')
  assert.ok(!canView(priya, { ...fractions, published: false }), 'Students do not see drafts')
  assert.ok(!canView(priya, { subject: 'Class video', grade: 5, published: true }), 'Students see only lessons with a subject')
  assert.ok(canView(senthil, { subject: 'Class video', published: true }), 'Any teacher can file a lesson that has no subject')
  assert.ok(canEdit(kavitha, { subject: 'maths', published: true }), 'An older lesson with subject text belongs to that subject')
  assert.ok(canView(principal, matter) && canView(principal, { ...fractions, published: false }))
  assert.ok(!canEdit(principal, matter) && !canEdit(priya, fractions), 'Only teachers change lessons')
  assert.ok(canFile(kavitha, 'mathematics', 9) && canFile(kavitha, 'mathematics', undefined))
  assert.ok(!canFile(kavitha, 'science', 9), 'Teachers file lessons only under their own subjects')
  assert.ok(!canFile(ramesh, 'social', 5), 'and only for classes they teach')
})

test('study records add time, keep the furthest point and the latest five questions, and replace sample history', () => {
  const at = new Date('2026-12-10T10:00:00Z')
  let record = applyActivity(undefined, 'student-priya', { kind: 'open', lessonId: 'demo-fractions' }, 20000, at)
  record = applyActivity(record, 'student-priya', { kind: 'progress', lessonId: 'demo-fractions', timeMs: 15000, positionMs: 12000 }, 20000, at)
  record = applyActivity(record, 'student-priya', { kind: 'progress', lessonId: 'demo-fractions', timeMs: 999999, positionMs: 5000 }, 20000, at)
  assert.equal(record.timeMs, 15000 + 60000, 'One report adds at most a minute')
  assert.equal(record.furthestMs, 12000)
  record = applyActivity(record, 'student-priya', { kind: 'progress', lessonId: 'demo-fractions', timeMs: 0, positionMs: 50000 }, 20000, at)
  assert.equal(completion(record, 20000), 1, 'Progress stops at the end of the lesson')
  for (let index = 1; index <= 6; index++) {
    record = applyActivity(record, 'student-priya', { kind: 'ask', lessonId: 'demo-fractions', question: ' Question ' + index + ' ' }, 20000, at)
  }
  assert.equal(record.questions, 6)
  assert.deepEqual(record.recent.map((entry) => entry.text), ['Question 6', 'Question 5', 'Question 4', 'Question 3', 'Question 2'])

  const samples = sampleActivity(at)
  const lessons = new Map(createDemoLessons().map((lesson) => [lesson.id, lesson]))
  assert.ok(samples.length > 10 && samples.every((sample) => sample.sample))
  assert.ok(samples.every((sample) => studentGrade(account(sample.studentId) as never) === lessons.get(sample.lessonId)!.grade),
    'Sample history is only for lessons of the student’s own class')
  assert.ok(samples.every((sample) => sample.furthestMs <= sessionTime(lessons.get(sample.lessonId)!)))
  const classFive = studentList.filter((student) => studentGrade(student) === 5).length
  assert.ok(samples.filter((sample) => sample.lessonId === 'demo-fractions').length < classFive, 'Some students have not started yet')
  const replaced = applyActivity(samples[0], samples[0].studentId, { kind: 'open', lessonId: samples[0].lessonId }, 1000, at)
  assert.equal(replaced.sample, undefined)
  assert.equal(replaced.opens, 1, 'Real use starts a fresh record')
})

async function school(t: TestContext, directory?: string) {
  const folder = directory ?? await mkdtemp(path.join(os.tmpdir(), 'kuralvizhi-school-'))
  if (!directory) t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }))
  const server: Server = createServer(await createApp(folder, undefined, { videos: false, sampleActivity: false }))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const stop = async () => {
    if (!server.listening) return
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  }
  t.after(stop)
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api'
  const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  /** Requests with one demonstration account's session. */
  async function as(accountId: string) {
    const response = await fetch(url + '/session', json({ accountId }))
    assert.equal(response.status, 200)
    const cookie = response.headers.get('set-cookie')!.split(';')[0]
    const call = (route: string, init: RequestInit = {}) =>
      fetch(url + route, { ...init, headers: { cookie, ...(init.headers as Record<string, string> | undefined) } })
    return {
      call,
      lessons: async () => (await (await call('/lessons')).json() as Lesson[]).map((lesson) => lesson.id),
      put: (lesson: Lesson & { revision?: number }) => call('/lessons/' + lesson.id, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(lesson) }),
      report: (event: unknown) => call('/activity', json(event)),
    }
  }
  return { url, folder, json, as, stop }
}

function draft(title: string, subject: string, filing: Partial<Lesson> = {}): Lesson {
  const lesson = appendSnapshot(createLesson(title, subject), [{ id: 'n', type: 'number', label: '4', x: 70, y: 110, width: 45, height: 42 }], 1000, 'Write a number')
  return { ...addSegment(lesson, { id: 'say', start: 1200, end: 1800, text: 'This is four.', language: 'en' }), ...filing }
}

test('sign-in checks the code, issues an HTTP-only cookie, and refuses forged sessions', async (t) => {
  const { url, json } = await school(t)
  assert.equal((await fetch(url + '/session', json({ role: 'teacher', phone: '9000000101', code: '000000' }))).status, 401)
  assert.equal((await fetch(url + '/session', json({ role: 'student', phone: '9000000101', code: '123456' }))).status, 404, 'The number belongs to a teacher')
  assert.equal((await fetch(url + '/session', { ...json({ accountId: 'teacher-kavitha' }), headers: { 'content-type': 'application/json', origin: 'https://elsewhere.example' } })).status, 403)
  const signedIn = await fetch(url + '/session', json({ role: 'teacher', phone: '9000000101', code: '123456' }))
  assert.equal(signedIn.status, 200)
  assert.equal((await signedIn.json()).account.id, 'teacher-kavitha')
  const setCookie = signedIn.headers.get('set-cookie')!
  assert.match(setCookie, /HttpOnly/i)
  assert.match(setCookie, /SameSite=Lax/i)
  const cookie = setCookie.split(';')[0]
  assert.equal((await (await fetch(url + '/session', { headers: { cookie } })).json()).account.id, 'teacher-kavitha')

  // Changing the account in the cookie breaks its signature.
  const forged = cookie.replace('teacher-kavitha', 'admin-revathi')
  assert.deepEqual(await (await fetch(url + '/session', { headers: { cookie: forged } })).json(), { account: null })
  assert.equal((await fetch(url + '/school/report', { headers: { cookie: forged } })).status, 401)
  assert.equal((await fetch(url + '/lessons')).status, 401, 'Lessons need an account')

  const signedOut = await fetch(url + '/session', { method: 'DELETE', headers: { cookie } })
  assert.equal(signedOut.status, 204)
  assert.match(signedOut.headers.get('set-cookie') ?? '', /kuralvizhi_session=;/)
})

test('the server lists and changes lessons by subject and class', async (t) => {
  const { as } = await school(t)
  const kavitha = await as('teacher-kavitha')
  const senthil = await as('teacher-senthil')
  const priya = await as('student-priya')
  const karthik = await as('student-karthik')
  const principal = await as('admin-revathi')
  assert.deepEqual(await kavitha.lessons(), ['demo-linear', 'demo-geometry', 'demo-fractions'])
  assert.deepEqual(await senthil.lessons(), ['demo-matter'])
  assert.deepEqual(await priya.lessons(), ['demo-fractions', 'demo-matter'])
  assert.deepEqual(await karthik.lessons(), ['demo-linear', 'demo-geometry'])
  assert.deepEqual(await principal.lessons(), ['demo-linear', 'demo-geometry', 'demo-fractions', 'demo-matter'])

  const lesson = draft('Square numbers', 'Mathematics', { subjectId: 'mathematics', grade: 9, teacherId: 'teacher-senthil' })
  const created = await kavitha.put(lesson)
  assert.equal(created.status, 201)
  const saved = await created.json()
  assert.equal(saved.teacherId, 'teacher-kavitha', 'The server decides who created a lesson')
  assert.equal((await senthil.put({ ...saved, title: 'Changed' })).status, 403, 'A science teacher cannot change it')
  assert.equal((await senthil.call('/lessons/' + saved.id, { method: 'DELETE' })).status, 403)
  assert.ok(!(await senthil.lessons()).includes(saved.id))
  assert.ok(!(await karthik.lessons()).includes(saved.id), 'Students do not see drafts')
  assert.equal((await kavitha.put({ ...saved, published: true })).status, 200)
  assert.ok((await karthik.lessons()).includes(saved.id), 'A Class 9 student sees it once published')
  assert.ok(!(await priya.lessons()).includes(saved.id), 'A Class 5 student does not')

  assert.equal((await kavitha.put(draft('Plants', 'Science', { subjectId: 'science', grade: 9 }))).status, 403, 'Not her subject')
  assert.equal((await kavitha.put(draft('Fractions', 'Mathematics', { subjectId: 'mathematics', grade: 7 }))).status, 403, 'Not her class')
  assert.equal((await karthik.put(draft('Mine', 'Mathematics', { subjectId: 'mathematics', grade: 9 }))).status, 403, 'Students cannot save lessons')
  assert.equal((await principal.put(draft('Notice', 'Mathematics', { subjectId: 'mathematics', grade: 9 }))).status, 403, 'The principal only views')
})

test('students report study activity, and teachers and the principal see it in their reports', async (t) => {
  const { as, folder, stop } = await school(t)
  const priya = await as('student-priya')
  const fractions = createDemoLessons().find((lesson) => lesson.id === 'demo-fractions')!
  assert.equal((await priya.report({ kind: 'open', lessonId: 'demo-fractions' })).status, 204)
  assert.equal((await priya.report({ kind: 'progress', lessonId: 'demo-fractions', timeMs: 15000, positionMs: 9_999_999 })).status, 204)
  assert.equal((await priya.report({ kind: 'ask', lessonId: 'demo-fractions', question: 'பகுதி என்றால் என்ன?' })).status, 204)
  assert.equal((await priya.report({ kind: 'open', lessonId: 'demo-linear' })).status, 404, 'Not a lesson for her class')
  assert.equal((await priya.report({ kind: 'progress', lessonId: 'demo-fractions', timeMs: -1, positionMs: 0 })).status, 400)
  assert.equal((await priya.report({ kind: 'watch', lessonId: 'demo-fractions' })).status, 400)
  assert.equal((await priya.call('/school/report')).status, 403, 'Reports are for staff')
  const kavitha = await as('teacher-kavitha')
  assert.equal((await kavitha.report({ kind: 'open', lessonId: 'demo-fractions' })).status, 204, 'Teacher previews are accepted but not counted')

  const expected = (record: LessonActivity | undefined) => {
    assert.ok(record)
    assert.deepEqual([record.opens, record.timeMs, record.furthestMs, record.questions, record.recent[0].text],
      [1, 15000, sessionTime(fractions), 1, 'பகுதி என்றால் என்ன?'])
  }
  const principalReport = await (await (await as('admin-revathi')).call('/school/report')).json() as SchoolReport
  assert.equal(principalReport.lessons.length, 4)
  assert.equal(principalReport.activity.length, 1)
  expected(principalReport.activity.find((record) => record.studentId === 'student-priya'))
  const teacherReport = await (await kavitha.call('/school/report')).json() as SchoolReport
  assert.deepEqual(teacherReport.lessons.map((lesson) => lesson.subjectId), ['mathematics', 'mathematics', 'mathematics'])
  expected(teacherReport.activity.find((record) => record.lessonId === 'demo-fractions'))
  const scienceReport = await (await (await as('teacher-senthil')).call('/school/report')).json() as SchoolReport
  assert.deepEqual(scienceReport.activity, [], 'A science teacher does not see mathematics activity')

  // History is written to disk within a second and survives a restart.
  await new Promise((resolve) => setTimeout(resolve, 1300))
  await stop()
  const again = await school(t, folder)
  const restored = await (await (await again.as('admin-revathi')).call('/school/report')).json() as SchoolReport
  expected(restored.activity.find((record) => record.studentId === 'student-priya'))
})
