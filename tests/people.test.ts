import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test, { type TestContext } from 'node:test'
import { createApp } from '../server/app'
import type { Account, Teacher } from '../src/auth/accounts'
import { doubtGroupKey, textLanguage, worthSending, type DoubtView, type Lesson, type SchoolReport } from '../src/core'

/** A server on a temporary data folder, and requests made with one account's session. */
async function school(t: TestContext, directory?: string) {
  const folder = directory ?? await mkdtemp(path.join(os.tmpdir(), 'kuralvizhi-people-'))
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
  const json = (body: unknown, method = 'POST'): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  function session(cookie: string) {
    const call = (route: string, init: RequestInit = {}) =>
      fetch(url + route, { ...init, headers: { cookie, ...(init.headers as Record<string, string> | undefined) } })
    return {
      call,
      post: (route: string, body: unknown) => call(route, json(body)),
      doubts: async () => await (await call('/doubts')).json() as DoubtView[],
      people: async () => await (await call('/school/people')).json() as Account[],
    }
  }
  async function signIn(body: unknown) {
    const response = await fetch(url + '/session', json(body))
    assert.equal(response.status, 200, JSON.stringify(body))
    return session(response.headers.get('set-cookie')!.split(';')[0])
  }
  return { url, folder, stop, json, as: (accountId: string) => signIn({ accountId }), byPhone: (role: string, phone: string) => signIn({ role, phone, code: '123456' }) }
}

test('the principal adds teachers and students, who can then sign in with their mobile number', async (t) => {
  const { url, json, as, byPhone, folder, stop } = await school(t)
  const principal = await as('admin-revathi')
  const before = await principal.people()
  assert.equal(before.filter((person) => person.role === 'teacher').length, 5)
  assert.equal(before.filter((person) => person.role === 'student').length, 17)

  const added = await principal.post('/school/people', { role: 'student', name: '  Lakshmi   Priya ', phone: '+91 98765 43210', language: 'ta', classId: '9-A' })
  assert.equal(added.status, 201)
  const lakshmi = await added.json() as Account
  assert.match(lakshmi.id, /^student-[a-f0-9]{10}$/)
  assert.deepEqual([lakshmi.name, lakshmi.nameTa, lakshmi.phone, lakshmi.role === 'student' && lakshmi.classId], ['Lakshmi Priya', 'Lakshmi Priya', '9876543210', '9-A'])
  assert.match(lakshmi.color, /^#[0-9a-f]{6}$/)
  assert.ok(!lakshmi.featured, 'People the principal adds are not offered as sample accounts')

  // The sign-in page checks the number before asking for the code.
  assert.equal((await fetch(url + '/session/code', json({ role: 'student', phone: '9876543210' }))).status, 204)
  assert.equal((await fetch(url + '/session/code', json({ role: 'teacher', phone: '9876543210' }))).status, 404, 'The number belongs to a student')
  const samples = await (await fetch(url + '/session/accounts')).json() as { accounts: Account[] }
  assert.deepEqual(samples.accounts.map((person) => person.id).sort(), ['admin-revathi', 'student-divya', 'student-karthik', 'student-priya',
    'teacher-kavitha', 'teacher-meena', 'teacher-senthil'])
  const student = await byPhone('student', '9876543210')
  const lessons = await (await student.call('/lessons')).json() as Lesson[]
  assert.deepEqual(lessons.map((lesson) => lesson.id).sort(), ['demo-geometry', 'demo-linear'], 'A new Class 9 student sees the Class 9 lessons')

  const problems: [unknown, number, RegExp][] = [
    [{ role: 'student', name: 'Copy', phone: '9876543210', language: 'en', classId: '5-A' }, 409, /already belongs to Lakshmi Priya/],
    [{ role: 'student', name: 'Demo copy', phone: '9000000202', language: 'en', classId: '5-A' }, 409, /Karthik M/],
    [{ role: 'student', name: 'Ravi', phone: '12345', language: 'en', classId: '5-A' }, 400, /10-digit mobile number/],
    [{ role: 'student', name: 'Ravi', phone: '5876543210', language: 'en', classId: '5-A' }, 400, /starts with 6, 7, 8 or 9/],
    [{ role: 'student', name: 'R', phone: '9876543211', language: 'en', classId: '5-A' }, 400, /at least two letters/],
    [{ role: 'student', name: 'Ravi', phone: '9876543211', language: 'en', classId: '13-A' }, 400, /from 1 to 12 and a section from A to H/],
    [{ role: 'teacher', name: 'Ravi', phone: '9876543211', language: 'en', subjects: [], classIds: ['5-A'] }, 400, /at least one subject/],
    [{ role: 'teacher', name: 'Ravi', phone: '9876543211', language: 'en', subjects: ['english'], classIds: [] }, 400, /at least one class/],
    [{ role: 'teacher', name: 'Ravi', phone: '9876543211', language: 'en', subjects: ['english'], classIds: ['5-A'], classTeacherOf: '9-A' }, 400, /must also teach that class/],
    [{ role: 'admin', name: 'Second principal', phone: '9876543211', language: 'en' }, 400, /teacher or a student/],
    [{ role: 'student', name: 'Ravi', phone: '9876543211', language: 'en', classId: '5-A', featured: true }, 400, /./],
  ]
  for (const [body, status, message] of problems) {
    const response = await principal.post('/school/people', body)
    assert.equal(response.status, status, JSON.stringify(body))
    assert.match((await response.json()).error, message)
  }

  // A new class teacher takes over the class from the previous one.
  const teacherResponse = await principal.post('/school/people', {
    role: 'teacher', name: 'Arul Selvan', nameTa: 'அருள் செல்வன்', phone: '8765432109', language: 'ta',
    subjects: ['science', 'mathematics', 'science'], classIds: ['9-A', '5-A'], classTeacherOf: '9-A',
  })
  assert.equal(teacherResponse.status, 201)
  const arul = await teacherResponse.json() as Teacher
  assert.deepEqual([arul.subjects, arul.classIds, arul.classTeacherOf, arul.nameTa], [['mathematics', 'science'], ['5-A', '9-A'], '9-A', 'அருள் செல்வன்'])
  const after = await principal.people()
  const kavitha = after.find((person) => person.id === 'teacher-kavitha') as Teacher
  assert.equal(kavitha.classTeacherOf, undefined, 'Kavitha is no longer the class teacher of 9 A')
  assert.equal(after.filter((person) => person.role === 'teacher' && person.classTeacherOf === '9-A').length, 1)

  // Only the principal changes the school list. Teachers see their colleagues and their own students without phone numbers.
  const ramesh = await as('teacher-ramesh')
  assert.equal((await ramesh.post('/school/people', { role: 'student', name: 'Ravi', phone: '9876543211', language: 'en', classId: '9-A' })).status, 403)
  assert.equal((await ramesh.call('/school/people/student-karthik', { method: 'DELETE' })).status, 403)
  const seenByRamesh = await ramesh.people()
  assert.ok(seenByRamesh.every((person) => person.phone === '' && person.role !== 'admin'))
  assert.ok(seenByRamesh.some((person) => person.id === lakshmi.id), 'Ramesh teaches Class 9 A')
  assert.ok(!seenByRamesh.some((person) => person.id === 'student-priya'), 'Ramesh does not teach Class 5 A')
  assert.equal((await student.call('/school/people')).status, 403)

  // The list survives a restart.
  await stop()
  const again = await school(t, folder)
  const restored = await (await again.as('admin-revathi')).people()
  assert.ok(restored.some((person) => person.id === lakshmi.id) && restored.some((person) => person.id === arul.id))
  const saved = JSON.parse(await readFile(path.join(folder, 'people.json'), 'utf8'))
  assert.equal(saved.version, 1)
  assert.equal(saved.people.length, 23 + 2, 'The demonstration school and the two people added')
  await again.byPhone('teacher', '8765432109')
})

test('the principal can add people to any class from 1 to 12, in sections A to H', async (t) => {
  const { as, byPhone } = await school(t)
  const principal = await as('admin-revathi')
  for (const classId of ['13-A', '0-B', '05-A', '7-Z', '7-a', '7 C', '']) {
    const response = await principal.post('/school/people', { role: 'student', name: 'Ravi', phone: '9876543211', language: 'en', classId })
    assert.equal(response.status, 400, classId)
    assert.match((await response.json()).error, /from 1 to 12 and a section from A to H/)
  }

  // Class 7 C is new to the school. Its student has no lessons until a Class 7 lesson is published.
  const student = await principal.post('/school/people', { role: 'student', name: 'Ravi Kumar', phone: '9876543211', language: 'en', classId: '7-C' })
  assert.equal(student.status, 201)
  const ravi = await student.json() as Account
  assert.deepEqual(await (await (await byPhone('student', '9876543211')).call('/lessons')).json(), [])

  // A teacher's classes are kept in school order, and a class teacher can lead a class of 11 or 12.
  const teacher = await principal.post('/school/people', {
    role: 'teacher', name: 'Nandhini Ram', phone: '8765432100', language: 'en', subjects: ['science'], classIds: ['11-C', '7-C', '9-A', '7-C'], classTeacherOf: '11-C',
  })
  assert.equal(teacher.status, 201)
  const nandhini = await teacher.json() as Teacher
  assert.deepEqual([nandhini.classIds, nandhini.classTeacherOf], [['7-C', '9-A', '11-C'], '11-C'])
  const seen = await (await byPhone('teacher', '8765432100')).people()
  assert.ok(seen.some((person) => person.id === ravi.id), 'She sees the students of Class 7 C')
  assert.ok(!seen.some((person) => person.id === 'student-priya'), 'She does not teach Class 5 A')
})

test('a removed person is signed out at once, and a removed student’s history and questions are deleted', async (t) => {
  const { as, folder, stop } = await school(t)
  const principal = await as('admin-revathi')
  const karthik = await as('student-karthik')
  assert.equal((await karthik.post('/activity', { kind: 'ask', lessonId: 'demo-linear', question: 'Why seven?' })).status, 204)
  assert.equal((await karthik.post('/doubts', { lessonId: 'demo-linear', question: 'Why do we subtract on both sides?', language: 'en', reason: 'student' })).status, 201)
  const report = async () => await (await principal.call('/school/report')).json() as SchoolReport
  assert.ok((await report()).activity.some((record) => record.studentId === 'student-karthik'))

  assert.equal((await principal.call('/school/people/admin-revathi', { method: 'DELETE' })).status, 403, 'The principal cannot be removed')
  assert.equal((await principal.call('/school/people/student-nobody', { method: 'DELETE' })).status, 404)
  assert.equal((await principal.call('/school/people/student-karthik', { method: 'DELETE' })).status, 204)
  assert.equal((await karthik.call('/lessons')).status, 401, 'Karthik is signed out')
  assert.equal((await karthik.call('/session').then((response) => response.json())).account, null)
  assert.ok(!(await principal.people()).some((person) => person.id === 'student-karthik'))
  assert.ok(!(await report()).activity.some((record) => record.studentId === 'student-karthik'), 'His study history is gone')
  assert.ok(!(await principal.doubts()).some((doubt) => doubt.studentId === 'student-karthik'), 'His questions are gone')

  // A removed teacher's lessons stay with the school.
  assert.equal((await principal.call('/school/people/teacher-kavitha', { method: 'DELETE' })).status, 204)
  assert.ok((await (await principal.call('/lessons')).json() as Lesson[]).some((lesson) => lesson.teacherId === 'teacher-kavitha'))

  await new Promise((resolve) => setTimeout(resolve, 1300))
  await stop()
  const again = await school(t, folder)
  const signIn = await fetch(again.url + '/session', again.json({ accountId: 'student-karthik' }))
  assert.equal(signIn.status, 404, 'Removed people stay removed after a restart')
  assert.ok(!(await (await (await again.as('admin-revathi')).call('/school/report')).json() as SchoolReport).activity
    .some((record) => record.studentId === 'student-karthik'))
})

test('questions a lesson cannot answer go to the teachers of that subject in the student’s class, who answer them', async (t) => {
  const { as, folder, stop } = await school(t)
  const karthik = await as('student-karthik')
  const sneha = await as('student-sneha')
  const priya = await as('student-priya')
  const kavitha = await as('teacher-kavitha')
  const senthil = await as('teacher-senthil')
  const ramesh = await as('teacher-ramesh')
  const principal = await as('admin-revathi')
  const ask = (who: typeof karthik, question: string, lessonId = 'demo-linear', reason = 'unanswered') =>
    who.post('/doubts', { lessonId, question, language: 'en', reason, atMs: 6000 })

  const first = await ask(karthik, 'Why can we not divide by 3 first?')
  assert.equal(first.status, 201)
  const doubt = await first.json() as DoubtView
  assert.deepEqual([doubt.status, doubt.classId, doubt.subjectId, doubt.grade, doubt.lessonTitle, doubt.studentName, doubt.atMs, doubt.reason],
    ['open', '9-A', 'mathematics', 9, 'Linear Equations', 'Karthik M', 6000, 'unanswered'])
  assert.deepEqual(doubt.teachers.map((teacher) => teacher.name), ['Kavitha Raman'], 'It goes to the mathematics teacher of 9 A')
  const again = await ask(karthik, 'why can we NOT divide by 3 first')
  assert.equal(again.status, 200, 'The same question is not sent twice')
  assert.equal((await again.json() as DoubtView).id, doubt.id)
  assert.equal((await ask(sneha, 'Why can we not divide by 3 first?')).status, 201, 'A classmate can ask the same question')

  assert.equal((await ask(priya, 'What is a linear equation?')).status, 404, 'A Class 5 student cannot ask about a Class 9 lesson')
  assert.equal((await ask(karthik, 'x')).status, 400)
  assert.equal((await ask(karthik, 'What is this lesson?', 'demo-nothing')).status, 404)
  assert.equal((await kavitha.post('/doubts', { lessonId: 'demo-linear', question: 'Teacher question', language: 'en', reason: 'student' })).status, 403)

  const forKavitha = await kavitha.doubts()
  assert.equal(forKavitha.length, 2)
  assert.equal(new Set(forKavitha.map(doubtGroupKey)).size, 1, 'The two students asked the same question')
  assert.deepEqual(await senthil.doubts(), [], 'A science teacher does not see mathematics questions')
  assert.deepEqual(await ramesh.doubts(), [], 'A social science teacher does not see them either')
  assert.deepEqual(await priya.doubts(), [], 'Students see only their own questions')
  assert.equal((await principal.doubts()).length, 2, 'The principal sees every question')

  const ids = forKavitha.map((item) => item.id)
  assert.equal((await senthil.post('/doubts/answer', { ids, answer: 'Not mine' })).status, 404, 'Only a teacher of the class and subject answers')
  assert.equal((await principal.post('/doubts/answer', { ids, answer: 'Principal' })).status, 403)
  assert.equal((await kavitha.post('/doubts/answer', { ids, answer: '   ' })).status, 400)
  const answered = await kavitha.post('/doubts/answer', { ids, answer: 'You can! Dividing by 3 first gives x + 7/3 = 22/3. Subtracting first keeps whole numbers.' })
  assert.equal(answered.status, 200)
  assert.deepEqual((await answered.json() as DoubtView[]).map((item) => [item.status, item.teacherName]), [['answered', 'Kavitha Raman'], ['answered', 'Kavitha Raman']])

  const [mine] = await karthik.doubts()
  assert.equal(mine.answer, 'You can! Dividing by 3 first gives x + 7/3 = 22/3. Subtracting first keeps whole numbers.')
  assert.equal(mine.seenAt, undefined)
  assert.equal((await karthik.post('/doubts/seen', { ids: [mine.id, forKavitha.find((item) => item.studentId === 'student-sneha')!.id] })).status, 204)
  assert.ok((await karthik.doubts())[0].seenAt, 'Karthik has seen the answer')
  assert.equal((await sneha.doubts())[0].seenAt, undefined, 'Karthik cannot mark Sneha’s question as seen')
  assert.equal((await karthik.call('/doubts/' + mine.id, { method: 'DELETE' })).status, 409, 'An answered question cannot be withdrawn')

  // A student can withdraw a waiting question, and a teacher can close one without an answer.
  const extra = await (await ask(karthik, 'Is this on the exam?', 'demo-linear', 'student')).json() as DoubtView
  assert.equal((await sneha.call('/doubts/' + extra.id, { method: 'DELETE' })).status, 404)
  assert.equal((await karthik.call('/doubts/' + extra.id, { method: 'DELETE' })).status, 204)
  const offTopic = await (await ask(karthik, 'Who wrote Hamlet?')).json() as DoubtView
  const closed = await (await kavitha.post('/doubts/close', { ids: [offTopic.id] })).json() as DoubtView[]
  assert.deepEqual([closed[0].status, closed[0].answer], ['closed', undefined])

  // Each student can have twenty questions waiting.
  const waiting = (await karthik.doubts()).filter((item) => item.status === 'open').length
  for (let index = waiting; index < 20; index++) assert.equal((await ask(karthik, `Practice question number ${index}`)).status, 201)
  const full = await ask(karthik, 'One question too many')
  assert.equal(full.status, 429)
  assert.match((await full.json()).error, /20 questions waiting/)

  // Questions and answers survive a restart.
  await stop()
  const restarted = await school(t, folder)
  const restored = await (await restarted.as('student-karthik')).doubts()
  assert.ok(restored.some((item) => item.id === mine.id && item.status === 'answered' && item.seenAt))
})

test('only questions with a few words are sent without asking, and answers are read in their own language', () => {
  assert.ok(worthSending('Why seven?') && worthSending('ஏழு ஏன்?'))
  assert.ok(!worthSending('um') && !worthSending('  ') && !worthSending('photosynthesis'))
  assert.equal(textLanguage('Subtract seven from both sides.'), 'en')
  assert.equal(textLanguage('இரு பக்கங்களிலும் 7 கழிக்கவும்.'), 'ta')
})
