import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test, { type TestContext } from 'node:test'
import { createApp } from '../server/app'
import { demoAccounts, demoPin, type Account } from '../src/auth/accounts'
import { classFrom, languageFrom, peopleFromTable, readTable, templateCsv } from '../src/school/csv'

const t = (en: string) => en

test('a class list is read from a CSV file in any column order, with English or Tamil headings', () => {
  const file = '﻿Mobile No.,Student Name,Std,Medium,Parent Mobile\r\n'
    + '+91 97000 11101,"Kavya, R",IX-A,தமிழ்,97000 22201\r\n'
    + '9700011102,"Rahul ""Raj"" S",Class 7,English,\r\n'
  const rows = peopleFromTable(readTable(file), 'student', t)
  assert.deepEqual(rows.map((row) => [row.line, row.person]), [
    [2, { role: 'student', name: 'Kavya, R', phone: '+91 97000 11101', language: 'ta', classId: '9', parentPhone: '97000 22201' }],
    [3, { role: 'student', name: 'Rahul "Raj" S', phone: '9700011102', language: 'en', classId: '7' }],
  ], 'Quoted cells keep their commas and quotes, and the server tidies the numbers')

  // Rows pasted from a spreadsheet are separated by tabs. Tamil headings work too.
  const pasted = peopleFromTable(readTable('பெயர்\tகைபேசி\tவகுப்பு\nநிலா\t9700011103\t5ஆம் வகுப்பு\n'), 'student', t)
  assert.deepEqual(pasted[0].person, { role: 'student', name: 'நிலா', phone: '9700011103', language: 'en', classId: '5' })
  // Semicolons, a cell over two lines, and a file without headings, read in the template's order.
  const plain = peopleFromTable(readTable('"Meera\nK";;9700011104;VII;Tamil\n'), 'student', t)
  assert.deepEqual(plain.map((row) => [row.line, row.person?.name, row.person?.role === 'student' && row.person.classId]), [[1, 'Meera\nK', '7']])
  assert.equal(readTable('a,b\n\n , \nc,d').length, 2, 'Empty rows are skipped')
  assert.equal(templateCsv('student'), 'Name,Name in Tamil,Mobile,Class,Language,Parent mobile\r\n')
  assert.equal(templateCsv('teacher', true), 'பெயர்,தமிழில் பெயர்,கைபேசி,மொழி,பாடப்பிரிவுகள்,வகுப்புகள்,வகுப்பாசிரியர்\r\n')
  // A row under either template's headings, in either language, is read into the right fields.
  for (const tamil of [false, true]) {
    const [student] = peopleFromTable(readTable(templateCsv('student', tamil) + 'Nila V,நிலா வி,9700011401,5,Tamil,9700011402\r\n'), 'student', t)
    assert.deepEqual(student.person, { role: 'student', name: 'Nila V', nameTa: 'நிலா வி', phone: '9700011401', language: 'ta', classId: '5', parentPhone: '9700011402' })
    const [teacher] = peopleFromTable(readTable(templateCsv('teacher', tamil) + 'Lakshmi N,,9700011403,தமிழ்,தமிழ்,"6, 7",7\r\n'), 'teacher', t)
    assert.deepEqual(teacher.person, { role: 'teacher', name: 'Lakshmi N', phone: '9700011403', language: 'ta', subjects: ['tamil'], classIds: ['6', '7'], classTeacherOf: '7' })
  }
})

test('a teacher’s subjects, classes and class are read from lists', () => {
  const rows = peopleFromTable(readTable(
    'Name,Mobile,Language,Subjects,Classes,Class teacher of\n'
    + 'Arun P,9700011201,English,"Maths; Science",6 7 and 8,Std VIII\n'
    + 'Latha,9700011202,Tamil,கணிதம் / அறிவியல்,"5, 9",\n'
    + 'Gopi,9700011203,English,Computer,6,\n'
    + 'Uma,9700011204,English,,6,\n'
    + 'Siva,9700011205,English,Tamil,Six,\n'), 'teacher', t)
  assert.deepEqual(rows[0].person, { role: 'teacher', name: 'Arun P', phone: '9700011201', language: 'en', subjects: ['mathematics', 'science'], classIds: ['6', '7', '8'], classTeacherOf: '8' })
  assert.deepEqual(rows[1].person, { role: 'teacher', name: 'Latha', phone: '9700011202', language: 'ta', subjects: ['mathematics', 'science'], classIds: ['5', '9'] })
  assert.deepEqual(rows.slice(2).map((row) => row.problem), [
    '“Computer” is not one of the school’s subjects.', 'There are no subjects.', '“Six” is not a class from 1 to 10.',
  ])
})

test('rows without a name, number, class or a known language say why', () => {
  const rows = peopleFromTable(readTable('Name,Mobile,Class,Language\n,9700011301,5,\nAsha,,5,\nBala,9700011302,,\nChitra,9700011303,Five,\nDev,9700011304,5,Hindi\n'), 'student', t)
  assert.deepEqual(rows.map((row) => row.problem), [
    'There is no name.', 'There is no mobile number.', 'There is no class.', '“Five” is not a class from 1 to 10.', 'The language “Hindi” is not English or Tamil.',
  ])
  assert.ok(rows.every((row) => !row.person))
  assert.deepEqual(['9', 'Class 10', 'Std IX', '9th', '9-A', 'X-B', '9ஆம் வகுப்பு', 'vi a', 'nine'].map(classFrom), ['9', '10', '9', '9', '9', '10', '9', '6', undefined])
  assert.deepEqual(['Tamil', 'தமிழ்', 'English', 'ஆங்கிலம்', 'Tamil · தமிழ்', '', 'Hindi'].map(languageFrom), ['ta', 'ta', 'en', 'en', 'ta', undefined, null])
})

async function school(t: TestContext) {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'kuralvizhi-bulk-'))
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
  const post = (body: unknown, cookie = ''): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) })
  /** Signs in with a number and PIN, and returns the session cookie, or the refusal's status. */
  async function signIn(phone: string, pin: string): Promise<string | number> {
    const response = await fetch(url + '/session', post({ phone, pin }))
    return response.ok ? response.headers.get('set-cookie')!.split(';')[0] : response.status
  }
  async function as(accountId: string) {
    const cookie = await signIn(demoAccounts.find((item) => item.id === accountId)!.phone, demoPin)
    assert.equal(typeof cookie, 'string')
    const call = (route: string, init: RequestInit = {}) => fetch(url + route, { ...init, headers: { cookie: cookie as string, ...(init.headers as Record<string, string> | undefined) } })
    return { call, post: (route: string, body: unknown) => fetch(url + route, post(body, cookie as string)) }
  }
  return { as, signIn, url }
}

test('the principal checks a file, then adds everyone it can, each with a PIN of their own', async (t) => {
  const { as, signIn, url } = await school(t)
  const principal = await as('admin-revathi')
  const people = async () => await (await principal.call('/school/people')).json() as Account[]
  const before = (await people()).length
  const rows = [
    { role: 'student', name: 'Kavya R', nameTa: 'காவ்யா ரா', phone: '+91 97000 11101', language: 'ta', classId: '7', parentPhone: '97000 22201' },
    { role: 'student', name: 'Rahul S', phone: '9700011102', language: 'en', classId: '9', parentPhone: '9700022202' },
    { role: 'student', name: 'Meera K', phone: '9700011101', language: 'en', classId: '7' },
    { role: 'teacher', name: 'Anu P', phone: '9000000201', language: 'en', subjects: ['english'], classIds: ['7'] },
    { role: 'student', name: 'Ravi T', phone: '9700011103', language: 'en', classId: '13' },
    { role: 'student', name: 'Siva M', phone: '9700011104', language: 'en', classId: '7', parentPhone: '12345' },
    { role: 'teacher', name: 'Lakshmi N', phone: '9700011105', language: 'ta', subjects: ['tamil'], classIds: ['6', '7'], classTeacherOf: '7' },
    { role: 'teacher', name: 'Arun P', phone: '9700011106', language: 'en', subjects: ['mathematics'], classIds: ['7'], classTeacherOf: '7' },
    { role: 'teacher', name: 'Mani R', phone: '9700011102', language: 'en', subjects: ['science'], classIds: ['9'] },
  ]
  // Kavya and Meera are sisters on one family phone. A teacher's number cannot be a student's too.
  const problems = [
    { row: 3, message: 'This mobile number already belongs to Priya S.' },
    { row: 4, message: 'Choose a class from 1 to 10.' },
    { row: 5, message: 'Enter the parent’s 10-digit mobile number, or leave it empty.' },
    { row: 7, message: 'Another row makes someone class teacher of the same class.' },
    { row: 8, message: 'Another row has the same mobile number.' },
  ]

  const checked = await principal.post('/school/people/import', { people: rows, check: true })
  assert.equal(checked.status, 200)
  assert.deepEqual(await checked.json(), { added: [], problems })
  assert.equal((await people()).length, before, 'Checking adds no one')

  const response = await principal.post('/school/people/import', { people: rows })
  assert.equal(response.status, 201)
  const result = await response.json() as { added: { person: Account; pin: string }[]; problems: unknown[] }
  assert.deepEqual(result.problems, problems)
  assert.deepEqual(result.added.map(({ person }) => person.name), ['Kavya R', 'Rahul S', 'Meera K', 'Lakshmi N'])
  assert.equal((await people()).length, before + 4)
  for (const { person, pin } of result.added) {
    assert.match(pin, /^\d{6}$/)
    assert.ok(person.pinIssuedAt, 'The principal’s list says who has their own PIN')
    assert.equal(typeof await signIn(person.phone, pin), 'string', person.name + ' signs in with their PIN')
    assert.equal(await signIn(person.phone, demoPin), 401, 'and not with the demo PIN')
  }
  // On the shared number, each sister's PIN signs in as her.
  const [kavyaPin, meeraPin] = ['Kavya R', 'Meera K'].map((name) => result.added.find(({ person }) => person.name === name)!.pin)
  assert.notEqual(kavyaPin, meeraPin)
  for (const [pin, name] of [[kavyaPin, 'Kavya R'], [meeraPin, 'Meera K']]) {
    const cookie = await signIn('9700011101', pin)
    const session = await (await fetch(url + '/session', { headers: { cookie: String(cookie) } })).json() as { account: Account }
    assert.equal(session.account.name, name)
  }
  const kavya = (await people()).find((person) => person.name === 'Kavya R')
  assert.deepEqual(kavya && { phone: kavya.phone, parentPhone: kavya.role === 'student' && kavya.parentPhone }, { phone: '9700011101', parentPhone: '9700022201' })
  const lead = (await people()).find((person) => person.name === 'Lakshmi N')
  assert.equal(lead?.role === 'teacher' && lead.classTeacherOf, '7')
  // A teacher sees the students in their classes without any phone numbers.
  const seen = await (await (await as('teacher-kavitha')).call('/school/people')).json() as Account[]
  const rahul = seen.find((person) => person.name === 'Rahul S')
  assert.ok(rahul && rahul.phone === '' && !('parentPhone' in rahul), 'Rahul’s parent’s number is not shown to teachers')

  assert.equal((await (await as('teacher-kavitha')).post('/school/people/import', { people: rows.slice(0, 1) })).status, 403)
  assert.equal((await principal.post('/school/people/import', { people: [] })).status, 400)
  const many = Array.from({ length: 501 }, (_, index) => ({ ...rows[0], phone: String(9100000000 + index) }))
  const tooMany = await principal.post('/school/people/import', { people: many })
  assert.equal(tooMany.status, 400)
  assert.equal((await tooMany.json()).error, 'Add up to 500 people at a time.')
})

test('new PINs for a class replace every student’s PIN there and sign them out', async (t) => {
  const { as, signIn, url } = await school(t)
  const principal = await as('admin-revathi')
  const arjun = await signIn('9000000204', demoPin)
  assert.equal(typeof arjun, 'string')

  const response = await principal.post('/school/classes/5/pins', {})
  assert.equal(response.status, 200)
  const { issued } = await response.json() as { issued: { person: Account; pin: string }[] }
  assert.equal(issued.length, 6, 'Every Class 5 student')
  assert.ok(issued.every(({ person }) => person.role === 'student' && person.classId === '5'))
  for (const { person, pin } of issued) assert.equal(typeof await signIn(person.phone, pin), 'string', person.name)
  assert.equal(await signIn('9000000204', demoPin), 401, 'The demo PIN no longer works for Class 5')
  assert.deepEqual(await (await fetch(url + '/session', { headers: { cookie: arjun as string } })).json(), { account: null }, 'Arjun was signed out')
  assert.equal(typeof await signIn('9000000202', demoPin), 'string', 'Class 9 still uses the demo PIN')

  assert.equal((await principal.post('/school/classes/7/pins', {})).status, 404, 'Class 7 has no students')
  assert.equal((await principal.post('/school/classes/42/pins', {})).status, 404)
  assert.equal((await (await as('teacher-meena')).post('/school/classes/5/pins', {})).status, 403)
})
