import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test, { type TestContext } from 'node:test'
import { createApp } from '../server/app'
import type { IssuedPin } from '../server/people'
import { SignInLimits, guessablePin, lockMs, newPin } from '../server/pins'
import { demoPin, type Account, type Student, type Teacher } from '../src/auth/accounts'
import { conversations, doubtGroupKey, earlierInConversation, textLanguage, worthSending, type DoubtView, type Lesson, type SchoolReport } from '../src/core'
import { demoSignIn } from './demo-sign-in'

/** A server on a temporary data folder, and requests made with one account's session. */
async function school(t: TestContext, directory?: string) {
  const folder = directory ?? await mkdtemp(path.join(os.tmpdir(), 'kuralvizhi-people-'))
  if (!directory) t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }))
  const app = await createApp(folder, undefined, { videos: false, sampleActivity: false })
  const server: Server = createServer(app)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const stop = async () => {
    if (!server.listening) return
    // As on Ctrl+C, viewing history waiting to be saved is written before the server stops.
    await app.flush()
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
  return {
    url, folder, stop, json,
    /** Signs in as one of the demo school's people. */
    as: (accountId: string) => signIn(demoSignIn(accountId)),
    withPin: (phone: string, pin: string) => signIn({ phone, pin }),
  }
}

test('the principal adds teachers and students, who can then sign in with their mobile number and PIN', async (t) => {
  const { url, as, withPin, folder, stop } = await school(t)
  const principal = await as('admin-revathi')
  const before = await principal.people()
  assert.equal(before.filter((person) => person.role === 'teacher').length, 5)
  assert.equal(before.filter((person) => person.role === 'student').length, 17)

  const added = await principal.post('/school/people', { role: 'student', name: '  Lakshmi   Priya ', phone: '+91 98765 43210', language: 'ta', classId: '9' })
  assert.equal(added.status, 201)
  const { person: lakshmi, pin: lakshmiPin } = await added.json() as IssuedPin
  assert.match(lakshmi.id, /^student-[a-f0-9]{10}$/)
  assert.match(lakshmiPin, /^\d{6}$/)
  assert.deepEqual([lakshmi.name, lakshmi.nameTa, lakshmi.phone, lakshmi.role === 'student' && lakshmi.classId], ['Lakshmi Priya', 'Lakshmi Priya', '9876543210', '9'])
  assert.match(lakshmi.color, /^#[0-9a-f]{6}$/)
  assert.ok(!lakshmi.featured, 'People the principal adds are not offered as sample accounts')

  // The sign-in page offers only the sample accounts. A new student signs in with their number and their own PIN.
  const samples = await (await fetch(url + '/session/accounts')).json() as { accounts: Account[] }
  assert.deepEqual(samples.accounts.map((person) => person.id).sort(), ['admin-revathi', 'student-divya', 'student-karthik', 'student-priya',
    'teacher-kavitha', 'teacher-meena', 'teacher-senthil'])
  const student = await withPin('9876543210', lakshmiPin)
  const lessons = await (await student.call('/lessons')).json() as Lesson[]
  assert.deepEqual(lessons.map((lesson) => lesson.id).sort(), ['demo-geometry', 'demo-linear'], 'A new Class 9 student sees the Class 9 lessons')

  const problems: [unknown, number, RegExp][] = [
    // A teacher's number is theirs alone, and a student's number can be shared only with brothers and sisters.
    [{ role: 'teacher', name: 'Copy', phone: '9876543210', language: 'en', subjects: ['tamil'], classIds: ['5'] }, 409, /already belongs to Lakshmi Priya/],
    [{ role: 'student', name: 'Demo copy', phone: '9000000101', language: 'en', classId: '5' }, 409, /Kavitha Raman/],
    [{ role: 'student', name: 'Ravi', phone: '12345', language: 'en', classId: '5' }, 400, /10-digit mobile number/],
    [{ role: 'student', name: 'Ravi', phone: '5876543210', language: 'en', classId: '5' }, 400, /starts with 6, 7, 8 or 9/],
    [{ role: 'student', name: 'R', phone: '9876543211', language: 'en', classId: '5' }, 400, /at least two letters/],
    [{ role: 'student', name: 'Ravi', phone: '9876543211', language: 'en', classId: '11' }, 400, /Choose a class from 1 to 10/],
    [{ role: 'teacher', name: 'Ravi', phone: '9876543211', language: 'en', subjects: [], classIds: ['5'] }, 400, /at least one subject/],
    [{ role: 'teacher', name: 'Ravi', phone: '9876543211', language: 'en', subjects: ['english'], classIds: [] }, 400, /at least one class/],
    [{ role: 'teacher', name: 'Ravi', phone: '9876543211', language: 'en', subjects: ['english'], classIds: ['5'], classTeacherOf: '9' }, 400, /must also teach that class/],
    [{ role: 'admin', name: 'Second principal', phone: '9876543211', language: 'en' }, 400, /teacher or a student/],
    [{ role: 'student', name: 'Ravi', phone: '9876543211', language: 'en', classId: '5', featured: true }, 400, /./],
  ]
  for (const [body, status, message] of problems) {
    const response = await principal.post('/school/people', body)
    assert.equal(response.status, status, JSON.stringify(body))
    assert.match((await response.json()).error, message)
  }

  // A new class teacher takes over the class from the previous one.
  const teacherResponse = await principal.post('/school/people', {
    role: 'teacher', name: 'Arul Selvan', nameTa: 'அருள் செல்வன்', phone: '8765432109', language: 'ta',
    subjects: ['science', 'mathematics', 'science'], classIds: ['9', '5'], classTeacherOf: '9',
  })
  assert.equal(teacherResponse.status, 201)
  const { person, pin: arulPin } = await teacherResponse.json() as IssuedPin
  const arul = person as Teacher
  assert.deepEqual([arul.subjects, arul.classIds, arul.classTeacherOf, arul.nameTa], [['mathematics', 'science'], ['5', '9'], '9', 'அருள் செல்வன்'])
  const after = await principal.people()
  const kavitha = after.find((person) => person.id === 'teacher-kavitha') as Teacher
  assert.equal(kavitha.classTeacherOf, undefined, 'Kavitha is no longer the class teacher of Class 9')
  assert.equal(after.filter((person) => person.role === 'teacher' && person.classTeacherOf === '9').length, 1)

  // Only the principal changes the school list. Teachers see their colleagues and their own students without phone numbers.
  const ramesh = await as('teacher-ramesh')
  assert.equal((await ramesh.post('/school/people', { role: 'student', name: 'Ravi', phone: '9876543211', language: 'en', classId: '9' })).status, 403)
  assert.equal((await ramesh.call('/school/people/student-karthik', { method: 'DELETE' })).status, 403)
  const seenByRamesh = await ramesh.people()
  assert.ok(seenByRamesh.every((person) => person.phone === '' && person.role !== 'admin'))
  assert.ok(seenByRamesh.some((person) => person.id === lakshmi.id), 'Ramesh teaches Class 9')
  assert.ok(!seenByRamesh.some((person) => person.id === 'student-priya'), 'Ramesh does not teach Class 5')
  assert.equal((await student.call('/school/people')).status, 403)

  // The list survives a restart.
  await stop()
  const again = await school(t, folder)
  const restored = await (await again.as('admin-revathi')).people()
  assert.ok(restored.some((person) => person.id === lakshmi.id) && restored.some((person) => person.id === arul.id))
  const saved = JSON.parse(await readFile(path.join(folder, 'people.json'), 'utf8'))
  assert.equal(saved.version, 1)
  assert.equal(saved.people.length, 23 + 2, 'The demonstration school and the two people added')
  assert.deepEqual(Object.keys(saved.pins).sort(), [lakshmi.id, arul.id].sort(), 'Only the two people added have their own PIN')
  await again.withPin('8765432109', arulPin)
})

test('the principal can put people in any class from 1 to 10, one class for each standard', async (t) => {
  const { as, withPin } = await school(t)
  const principal = await as('admin-revathi')
  for (const classId of ['11', '0', '05', '9-A', '7 ', 'A', '']) {
    const response = await principal.post('/school/people', { role: 'student', name: 'Ravi', phone: '9876543211', language: 'en', classId })
    assert.equal(response.status, 400, classId)
    assert.match((await response.json()).error, /Choose a class from 1 to 10/)
  }

  // No one is in Class 7 yet. Its student has no lessons until a Class 7 lesson is published.
  const student = await principal.post('/school/people', { role: 'student', name: 'Ravi Kumar', phone: '9876543211', language: 'en', classId: '7' })
  assert.equal(student.status, 201)
  const { person: ravi, pin: raviPin } = await student.json() as IssuedPin
  assert.deepEqual(await (await (await withPin('9876543211', raviPin)).call('/lessons')).json(), [])

  // A teacher's classes are kept in order, and a new class teacher takes over the class.
  const teacher = await principal.post('/school/people', {
    role: 'teacher', name: 'Nandhini Ram', phone: '8765432100', language: 'en', subjects: ['science'], classIds: ['10', '7', '9', '7'], classTeacherOf: '10',
  })
  assert.equal(teacher.status, 201)
  const { person: added, pin: nandhiniPin } = await teacher.json() as IssuedPin
  const nandhini = added as Teacher
  assert.deepEqual([nandhini.classIds, nandhini.classTeacherOf], [['7', '9', '10'], '10'])
  const senthil = (await principal.people()).find((person) => person.id === 'teacher-senthil') as Teacher
  assert.equal(senthil.classTeacherOf, undefined, 'Senthil is no longer the class teacher of Class 10')
  const seen = await (await withPin('8765432100', nandhiniPin)).people()
  assert.ok(seen.some((person) => person.id === ravi.id), 'She sees the students of Class 7')
  assert.ok(!seen.some((person) => person.id === 'student-priya'), 'She does not teach Class 5')
})

test('the principal changes a teacher’s classes and a student’s class, and people who are signed in see it at once', async (t) => {
  const { url, json, as, withPin, folder, stop } = await school(t)
  const principal = await as('admin-revathi')
  const kavitha = await as('teacher-kavitha')
  const { person, pin } = await (await principal.post('/school/people', { role: 'student', name: 'Ravi Kumar', phone: '9876543211', language: 'en', classId: '7' })).json() as IssuedPin
  const ravi = person as Student
  assert.ok(!(await kavitha.people()).some((person) => person.id === ravi.id), 'Kavitha does not teach Class 7 yet')

  const put = (id: string, body: unknown, who = principal) => who.call('/school/people/' + id, json(body, 'PUT'))
  const kavithaDetails = {
    role: 'teacher', name: 'Kavitha Raman', nameTa: 'கவிதா ராமன்', phone: '9000000101', language: 'ta',
    subjects: ['mathematics'], classIds: ['5', '7', '9', '10'], classTeacherOf: '7',
  }
  const changed = await put('teacher-kavitha', kavithaDetails)
  assert.equal(changed.status, 200)
  const teacher = await changed.json() as Teacher
  assert.deepEqual([teacher.id, teacher.color, teacher.featured, teacher.language, teacher.classIds, teacher.classTeacherOf],
    ['teacher-kavitha', '#126c54', true, 'ta', ['5', '7', '9', '10'], '7'], 'She keeps her id, colour and sample sign-in')
  assert.ok((await kavitha.people()).some((person) => person.id === ravi.id), 'Her next request already sees Class 7')
  assert.ok(!(await principal.people()).some((person) => person.role === 'teacher' && person.classTeacherOf === '9'), 'Class 9 has no class teacher now')

  // The student moves to Class 9 with a new number and keeps their PIN. The old number no longer signs in.
  const moved = await put(ravi.id, { role: 'student', name: 'Ravi Kumar', phone: '98765 43299', language: 'ta', classId: '9' })
  assert.equal(moved.status, 200)
  const student = await moved.json() as Student
  assert.deepEqual([student.id, student.classId, student.phone, student.language], [ravi.id, '9', '9876543299', 'ta'])
  assert.equal((await fetch(url + '/session', json({ phone: '9876543211', pin }))).status, 401)
  const lessons = await (await (await withPin('9876543299', pin)).call('/lessons')).json() as Lesson[]
  assert.deepEqual(lessons.map((lesson) => lesson.id).sort(), ['demo-geometry', 'demo-linear'], 'In Class 9 he sees the Class 9 lessons')

  const problems: [string, unknown, number, RegExp][] = [
    [ravi.id, { role: 'student', name: 'Ravi Kumar', phone: '9000000102', language: 'en', classId: '9' }, 409, /already belongs to Senthil Kumar/],
    [ravi.id, { ...kavithaDetails, phone: '9876543299' }, 400, /A student cannot become a teacher/],
    ['admin-revathi', { role: 'student', name: 'Revathi', phone: '9000000001', language: 'en', classId: '9' }, 403, /cannot be changed/],
    ['student-nobody', { role: 'student', name: 'Nobody', phone: '9876500000', language: 'en', classId: '9' }, 404, /not on the school list/],
    ['teacher-kavitha', { ...kavithaDetails, classIds: [] }, 400, /at least one class/],
    ['teacher-kavitha', { ...kavithaDetails, classIds: ['5'] }, 400, /must also teach that class/],
    ['teacher-kavitha', { ...kavithaDetails, classIds: ['5', '11'] }, 400, /Choose a class from 1 to 10/],
  ]
  for (const [id, body, status, message] of problems) {
    const response = await put(id, body)
    assert.equal(response.status, status, id + ' ' + JSON.stringify(body))
    assert.match((await response.json()).error, message)
  }
  assert.equal((await put('teacher-kavitha', kavithaDetails, kavitha)).status, 403, 'Only the principal changes the school list')

  await stop()
  const restored = await (await (await school(t, folder)).as('admin-revathi')).people()
  assert.deepEqual((restored.find((person) => person.id === 'teacher-kavitha') as Teacher).classIds, ['5', '7', '9', '10'])
  assert.equal((restored.find((person) => person.id === ravi.id) as Student).classId, '9')
})

test('each person signs in with their own PIN, which only the principal sees, once, and can reset', async (t) => {
  const { url, json, as, withPin, folder, stop } = await school(t)
  const principal = await as('admin-revathi')
  const signIn = (body: unknown) => fetch(url + '/session', json(body))
  const { person: ravi, pin } = await (await principal.post('/school/people', { role: 'student', name: 'Ravi Kumar', phone: '9876543211', language: 'en', classId: '9' })).json() as IssuedPin
  assert.ok(/^\d{6}$/.test(pin) && !guessablePin(pin))
  const wrongPin = pin === '482913' ? '482914' : '482913'

  // Only their own PIN signs them in. A number nobody has gets the same answer as a wrong PIN.
  assert.equal((await signIn({ phone: '9876543211', pin: demoPin })).status, 401, 'The demo PIN is not theirs')
  const wrong = await signIn({ phone: '9876543211', pin: wrongPin })
  const unknown = await signIn({ phone: '9876500000', pin })
  assert.deepEqual([wrong.status, unknown.status], [401, 401])
  assert.deepEqual(await wrong.json(), await unknown.json())
  assert.equal((await signIn({ accountId: ravi.id })).status, 404, 'Only the sample accounts open with one click')
  for (const body of [{ phone: '9876543211', pin: '12345' }, { phone: '9876543211', pin: 'abcdef' }, { phone: '98765', pin }, { role: 'student', phone: '9876543211', code: pin }]) {
    assert.equal((await signIn(body)).status, 400, JSON.stringify(body))
  }
  const signedIn = await withPin('9876543211', pin)
  assert.equal((await (await signedIn.call('/session')).json()).account.id, ravi.id)

  // The principal's list says who has their own PIN. No answer includes a PIN or its hash after this, and the file keeps only the hash.
  const listed = await principal.people()
  assert.ok(listed.find((person) => person.id === ravi.id)?.pinIssuedAt)
  assert.equal(listed.find((person) => person.id === 'student-karthik')?.pinIssuedAt, undefined)
  assert.ok(!/hash|salt/u.test(JSON.stringify(listed)))
  const file = await readFile(path.join(folder, 'people.json'), 'utf8')
  const savedPins = JSON.parse(file).pins
  assert.ok(!file.includes(`"${pin}"`) && !JSON.stringify(savedPins).includes(pin) && savedPins[ravi.id].hash)

  // After five wrong PINs, the number waits, even with the right PIN. Numbers nobody has wait too.
  for (let index = 0; index < 5; index++) assert.equal((await signIn({ phone: '9876543211', pin: wrongPin })).status, 401)
  const locked = await signIn({ phone: '9876543211', pin })
  assert.equal(locked.status, 429)
  assert.match((await locked.json()).error, /Try again in 15 minutes, or ask the principal for a new PIN/)
  assert.ok(Number(locked.headers.get('retry-after')) > 890)
  for (let index = 0; index < 4; index++) await signIn({ phone: '9876500000', pin: wrongPin })
  assert.equal((await signIn({ phone: '9876500000', pin })).status, 429)

  // Only the principal makes a new PIN, for teachers and students. It ends their sessions and the wait.
  const kavitha = await as('teacher-kavitha')
  assert.equal((await kavitha.post('/school/people/' + ravi.id + '/pin', {})).status, 403)
  assert.equal((await principal.post('/school/people/student-nobody/pin', {})).status, 404)
  const reset = await principal.post('/school/people/' + ravi.id + '/pin', {})
  assert.equal(reset.status, 200)
  const { person: again, pin: freshPin } = await reset.json() as IssuedPin
  assert.ok(again.id === ravi.id && again.pinIssuedAt && freshPin !== pin)
  assert.equal((await signedIn.call('/lessons')).status, 401, 'Ravi is signed out everywhere')
  assert.equal((await signIn({ phone: '9876543211', pin })).status, 401, 'The old PIN no longer works')
  await withPin('9876543211', freshPin)

  // A sample account given its own PIN is no longer offered with one click, and its sessions end.
  const karthik = await as('student-karthik')
  const { pin: karthikPin } = await (await principal.post('/school/people/student-karthik/pin', {})).json() as IssuedPin
  assert.equal((await karthik.call('/lessons')).status, 401)
  assert.equal((await signIn({ accountId: 'student-karthik' })).status, 404)
  const samples = await (await fetch(url + '/session/accounts')).json() as { accounts: Account[] }
  assert.ok(!samples.accounts.some((person) => person.id === 'student-karthik') && samples.accounts.some((person) => person.id === 'student-priya'))
  assert.equal((await signIn({ phone: '9000000202', pin: demoPin })).status, 401)
  await withPin('9000000202', karthikPin)
  await withPin('9000000209', demoPin)

  // PINs survive a restart. Removing a person removes their PIN.
  await stop()
  const restarted = await school(t, folder)
  await restarted.withPin('9876543211', freshPin)
  await restarted.withPin('9000000202', karthikPin)
  const principalAgain = await restarted.as('admin-revathi')
  assert.equal((await principalAgain.call('/school/people/' + ravi.id, { method: 'DELETE' })).status, 204)
  assert.equal(JSON.parse(await readFile(path.join(folder, 'people.json'), 'utf8')).pins[ravi.id], undefined)
  assert.equal((await fetch(restarted.url + '/session', json({ phone: '9876543211', pin: freshPin }))).status, 401)
})

test('a number waits 15 minutes after five tries without signing in, and new PINs are never easy to guess', () => {
  let now = 0
  const limits = new SignInLimits(() => now)
  for (let index = 0; index < 5; index++) assert.equal(limits.attempt('9876543210'), 0, 'Five tries are allowed')
  assert.equal(limits.attempt('9876543210'), lockMs, 'The sixth waits, even when sent at the same time')
  now += lockMs - 1000
  assert.equal(limits.attempt('9876543210'), 1000)
  now += 1000
  assert.equal(limits.attempt('9876543210'), 0, 'The wait is over, and the count starts again')
  for (let index = 0; index < 4; index++) assert.equal(limits.attempt('9876543210'), 0)
  assert.ok(limits.attempt('9876543210') > 0)

  for (let index = 0; index < 4; index++) limits.attempt('9000000101')
  now += lockMs
  for (let index = 0; index < 5; index++) assert.equal(limits.attempt('9000000101'), 0, 'Tries older than 15 minutes are forgotten')
  limits.clear('9000000101')
  assert.equal(limits.attempt('9000000101'), 0, 'Signing in, or a new PIN from the principal, ends the wait')

  for (const pin of ['000000', '999999', '123456', '654321', '135791', '890123']) assert.ok(guessablePin(pin), pin)
  for (const pin of ['482913', '112233', '123457', '121212']) assert.ok(!guessablePin(pin), pin)
  for (let index = 0; index < 2000; index++) {
    const pin = newPin()
    assert.ok(/^\d{6}$/.test(pin) && !guessablePin(pin), pin)
  }
})

test('people and questions saved when classes had sections move to the class for their standard', async (t) => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'kuralvizhi-people-'))
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }))
  const person = { nameTa: '', language: 'en', color: '#126c54' }
  await writeFile(path.join(folder, 'people.json'), JSON.stringify({
    version: 1,
    people: [
      { ...person, id: 'admin-revathi', role: 'admin', name: 'Revathi Sundaram', phone: '9000000001', featured: true },
      { ...person, id: 'teacher-kavitha', role: 'teacher', name: 'Kavitha Raman', phone: '9000000101', featured: true, subjects: ['mathematics'], classIds: ['5-A', '9-A', '10-B', '11-D'], classTeacherOf: '11-D' },
      { ...person, id: 'student-karthik', role: 'student', name: 'Karthik M', phone: '9000000202', classId: '9-A' },
      { ...person, id: 'student-old', role: 'student', name: 'Old Student', phone: '9876543210', classId: '11-C' },
    ],
  }))
  await writeFile(path.join(folder, 'doubts.json'), JSON.stringify([{
    id: 'q-legacy', studentId: 'student-karthik', classId: '9-A', lessonId: 'demo-linear', lessonKind: 'board', lessonTitle: 'Linear Equations',
    subjectId: 'mathematics', grade: 9, question: 'Why do we subtract seven?', language: 'en', reason: 'student', askedAt: new Date().toISOString(), status: 'open',
  }]))
  const { as, withPin } = await school(t, folder)
  const people = await (await as('admin-revathi')).people()
  const kavitha = people.find((item) => item.id === 'teacher-kavitha') as Teacher
  assert.deepEqual([kavitha.classIds, kavitha.classTeacherOf], [['5', '9', '10'], undefined], 'Class 11 is no longer offered')
  assert.equal((people.find((item) => item.id === 'student-karthik') as Student).classId, '9')
  assert.equal((people.find((item) => item.id === 'student-old') as Student).classId, '11', 'Kept, for the principal to move to a class')
  await withPin('9876543210', demoPin) // People added before PINs existed sign in with the demo PIN until they get their own.
  const [question] = await (await as('teacher-kavitha')).doubts()
  assert.deepEqual([question.id, question.classId, question.teachers.map((item) => item.name)], ['q-legacy', '9', ['Kavitha Raman']])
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
    ['open', '9', 'mathematics', 9, 'Linear Equations', 'Karthik M', 6000, 'unanswered'])
  assert.deepEqual(doubt.teachers.map((teacher) => teacher.name), ['Kavitha Raman'], 'It goes to the mathematics teacher of Class 9')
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

test('after a teacher replies, the student asks a follow-up in the same conversation, and the teacher answers it on its own', async (t) => {
  const { as } = await school(t)
  const karthik = await as('student-karthik')
  const sneha = await as('student-sneha')
  const kavitha = await as('teacher-kavitha')
  const ask = (who: typeof karthik, question: string, extra: Record<string, unknown> = {}) =>
    who.post('/doubts', { lessonId: 'demo-linear', question, language: 'en', reason: 'student', ...extra })

  const first = await (await ask(karthik, 'Why do we subtract 7 first?')).json() as DoubtView
  assert.equal((await ask(karthik, 'Can you explain it again?', { followUpOf: first.id })).status, 409, 'A follow-up waits for the teacher’s reply')
  await kavitha.post('/doubts/answer', { ids: [first.id], answer: 'Subtracting 7 leaves 3x on its own.' })

  const followUp = await ask(karthik, 'Why not divide by 3 first?', { followUpOf: first.id })
  assert.equal(followUp.status, 201)
  const second = await followUp.json() as DoubtView
  assert.deepEqual([second.status, second.followUpOf, second.lessonId, second.teachers.map((teacher) => teacher.name)],
    ['open', first.id, 'demo-linear', ['Kavitha Raman']])
  const again = await ask(karthik, 'why not divide by 3 first', { followUpOf: first.id })
  assert.equal(again.status, 200, 'The same follow-up is not sent twice')
  assert.equal((await again.json() as DoubtView).id, second.id)
  assert.equal((await ask(karthik, 'And what about 22?', { followUpOf: first.id })).status, 409, 'A follow-up continues the latest question')
  assert.equal((await ask(sneha, 'Why not divide by 3 first?', { followUpOf: first.id })).status, 404, 'Only the student who asked can follow up')
  assert.equal((await karthik.post('/doubts', { lessonId: 'demo-geometry', question: 'Why not divide?', language: 'en', reason: 'student', followUpOf: first.id })).status, 404,
    'A follow-up is about the same lesson')

  // A classmate's question with the same words is answered on its own, because the follow-up has its own conversation.
  await ask(sneha, 'Why not divide by 3 first?')
  const forKavitha = await kavitha.doubts()
  assert.equal(new Set(forKavitha.filter((item) => item.status === 'open').map(doubtGroupKey)).size, 2)
  assert.deepEqual(earlierInConversation(forKavitha.find((item) => item.id === second.id)!, forKavitha).map((item) => item.answer),
    ['Subtracting 7 leaves 3x on its own.'], 'The teacher sees the earlier question and reply')
  await kavitha.post('/doubts/answer', { ids: [second.id], answer: 'You can, but then you get fractions.' })

  // A follow-up can be withdrawn while it waits, and the conversation goes on from the latest reply.
  const third = await (await ask(karthik, 'Which way is faster?', { followUpOf: second.id })).json() as DoubtView
  assert.equal((await karthik.call('/doubts/' + third.id, { method: 'DELETE' })).status, 204)
  assert.equal((await ask(karthik, 'Is fractions harder?', { followUpOf: second.id })).status, 201)
  const threads = conversations(await karthik.doubts())
  assert.deepEqual(threads.map((thread) => thread.map((item) => item.question)),
    [['Why do we subtract 7 first?', 'Why not divide by 3 first?', 'Is fractions harder?']])
})

test('only questions with a few words are sent without asking, and answers are read in their own language', () => {
  assert.ok(worthSending('Why seven?') && worthSending('ஏழு ஏன்?'))
  assert.ok(!worthSending('um') && !worthSending('  ') && !worthSending('photosynthesis'))
  assert.equal(textLanguage('Subtract seven from both sides.'), 'en')
  assert.equal(textLanguage('இரு பக்கங்களிலும் 7 கழிக்கவும்.'), 'ta')
})
