import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test, { type TestContext } from 'node:test'
import { contentSecurityPolicy, createApp, publicUrl, syncedFolder, trustProxySetting, type AppOptions } from '../server/app'
import { StudyClock, studyAllowanceMs } from '../server/activity'
import { PeopleStore, backupName, maximumSharing, type IssuedPin } from '../server/people'
import { SignInLimits, addressKey, allowedAddressTries, allowedTries, lockMs } from '../server/pins'
import { LessonStore } from '../server/store'
import { canEdit, canView } from '../src/auth/access'
import { demoAccounts, demoPin, demoSchool, type Account, type Teacher } from '../src/auth/accounts'
import { weekStart, weekTime, type Site } from '../src/core'

/** A server on a temporary data folder, with plain requests and requests made with one session. */
async function school(t: TestContext, options: AppOptions = {}, staticDirectory?: string) {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'kuralvizhi-hardening-'))
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }))
  const server: Server = createServer(await createApp(folder, staticDirectory, { videos: false, sampleActivity: false, ...options }))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  })
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  const url = origin + '/api'
  const send = (route: string, body?: unknown, headers: Record<string, string> = {}, method = body === undefined ? 'GET' : 'POST') =>
    fetch(url + route, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const cookieOf = (response: Response) => response.headers.get('set-cookie')!.split(';')[0]
  async function signIn(body: unknown) {
    const response = await send('/session', body)
    assert.equal(response.status, 200, JSON.stringify(body))
    return cookieOf(response)
  }
  const as = (cookie: string) => ({
    get: (route: string) => send(route, undefined, { cookie }),
    post: (route: string, body: unknown = {}) => send(route, body, { cookie }),
    put: (route: string, body: unknown) => send(route, body, { cookie }, 'PUT'),
    remove: (route: string) => send(route, undefined, { cookie }, 'DELETE'),
  })
  return { folder, origin, url, send, signIn, as, cookieOf }
}

const accountOf = async (response: Response) => ((await response.json()) as { account: Account | null }).account

test('the principal can give themselves their own PIN, which ends one-click sign-in and the demo PIN for them', async (t) => {
  const { send, signIn, as, cookieOf } = await school(t)
  const before = await signIn({ accountId: 'admin-revathi' })
  const response = await as(before).post('/school/people/admin-revathi/pin')
  assert.equal(response.status, 200)
  const { person, pin } = await response.json() as IssuedPin
  assert.ok(person.id === 'admin-revathi' && person.pinIssuedAt && /^\d{6}$/.test(pin))
  // The principal stays signed in on this page with a new session; the old one has ended.
  const after = cookieOf(response)
  assert.equal((await accountOf(await as(after).get('/session')))?.id, 'admin-revathi')
  assert.equal(await accountOf(await as(before).get('/session')), null)
  // Nobody else can sign in as the principal with one click or the demo PIN any more.
  assert.equal((await send('/session', { accountId: 'admin-revathi' })).status, 404)
  assert.equal((await send('/session', { phone: '9000000001', pin: demoPin })).status, 401)
  const samples = await (await send('/session/accounts')).json() as { accounts: Account[] }
  assert.ok(!samples.accounts.some((account) => account.id === 'admin-revathi'))
  await signIn({ phone: '9000000001', pin })
})

test('signing out ends that person’s sessions everywhere, but not other people’s use of a shared sample account', async (t) => {
  const { signIn, as } = await school(t)
  const principal = as(await signIn({ accountId: 'admin-revathi' }))
  const { pin } = await (await principal.post('/school/people', { role: 'student', name: 'Ravi Kumar', phone: '9876543211', language: 'en', classId: '9' })).json() as IssuedPin
  const phone = as(await signIn({ phone: '9876543211', pin }))
  const laptop = as(await signIn({ phone: '9876543211', pin }))
  assert.equal((await laptop.remove('/session')).status, 204)
  assert.equal(await accountOf(await phone.get('/session')), null, 'A copy of a session cookie stops working after signing out')
  assert.equal((await phone.get('/lessons')).status, 401)
  const again = as(await signIn({ phone: '9876543211', pin }))
  assert.equal((await again.get('/lessons')).status, 200, 'Signing in again starts a new session')

  // Everyone trying the demo uses the same sample accounts, so signing out ends only that browser's session.
  const first = as(await signIn({ accountId: 'student-priya' }))
  const second = as(await signIn({ accountId: 'student-priya' }))
  assert.equal((await first.remove('/session')).status, 204)
  assert.equal((await accountOf(await second.get('/session')))?.id, 'student-priya')
})

test('the sign-in page’s sample accounts carry only what the page shows', async (t) => {
  const { send, signIn, as } = await school(t)
  const principal = as(await signIn({ accountId: 'admin-revathi' }))
  const priya = demoAccounts.find((account) => account.id === 'student-priya')!
  const saved = await principal.put('/school/people/student-priya',
    { role: 'student', name: priya.name, nameTa: priya.nameTa, phone: priya.phone, language: 'ta', classId: '5', parentPhone: '9811122233' })
  assert.equal(saved.status, 200)
  const text = await (await send('/session/accounts')).text()
  assert.ok(!text.includes('9811122233'), 'A parent’s number is never on the public list')
  const listed = (JSON.parse(text) as { accounts: Record<string, unknown>[] }).accounts.find((account) => account.id === 'student-priya')!
  assert.deepEqual(Object.keys(listed).sort(), ['classId', 'color', 'featured', 'id', 'language', 'name', 'nameTa', 'phone', 'role'])
})

test('with demo accounts off, nobody opens with one click and the demo PIN signs nobody in', async (t) => {
  const { send } = await school(t, { demoAccounts: false })
  assert.deepEqual(await (await send('/session/accounts')).json(), { accounts: [] })
  assert.equal((await send('/session', { accountId: 'admin-revathi' })).status, 404)
  assert.equal((await send('/session', { phone: '9000000001', pin: demoPin })).status, 401)
  assert.equal((await send('/session', { phone: '9000000209', pin: demoPin })).status, 401)
})

test('brothers and sisters can share a family phone, each with their own PIN; staff numbers stay their own', async (t) => {
  const { signIn, as } = await school(t)
  const principal = as(await signIn({ accountId: 'admin-revathi' }))
  const add = (name: string, extra: Record<string, unknown> = {}) =>
    principal.post('/school/people', { role: 'student', name, phone: '9811100000', language: 'en', classId: '5', ...extra })
  const pins: string[] = []
  for (const name of ['Anbu', 'Bala', 'Chitra', 'Devi'].slice(0, maximumSharing)) {
    const response = await add(name)
    assert.equal(response.status, 201, name)
    pins.push((await response.json() as IssuedPin).pin)
  }
  assert.equal(new Set(pins).size, pins.length, 'Everyone on one number has a different PIN')
  const fifth = await add('Elango')
  assert.equal(fifth.status, 409)
  assert.match((await fifth.json()).error, /4 students already share this mobile number/)
  for (const [index, name] of ['Anbu', 'Bala', 'Chitra', 'Devi'].entries()) {
    assert.equal((await accountOf(await as(await signIn({ phone: '9811100000', pin: pins[index] })).get('/session')))?.name, name)
  }
  const teacher = await principal.post('/school/people', { role: 'teacher', name: 'Father', phone: '9811100000', language: 'en', subjects: ['tamil'], classIds: ['5'] })
  assert.equal(teacher.status, 409)
  // Two people on one number who both use the demo PIN could not be told apart, so that change is refused.
  const nila = demoAccounts.find((account) => account.id === 'student-nila')!
  const moved = await principal.put('/school/people/student-harini', { role: 'student', name: 'Harini R', phone: nila.phone, language: 'ta', classId: '5' })
  assert.equal(moved.status, 409)
  assert.match((await moved.json()).error, /also signs in with the demo PIN/)
})

test('behind a proxy that ends HTTPS, changes and secure cookies work, and other sites are still refused', async (t) => {
  const proxied = { origin: 'https://school.example', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'school.example', 'x-forwarded-for': '203.0.113.9' }
  const { send } = await school(t)
  const response = await send('/session', { accountId: 'student-priya' }, proxied)
  assert.equal(response.status, 200)
  assert.match(response.headers.get('set-cookie') ?? '', /; Secure/i, 'The cookie is only sent over HTTPS')
  assert.equal((await send('/session', { accountId: 'student-priya' }, { ...proxied, origin: 'https://unrelated.example' })).status, 403)

  // With the proxy not trusted, its headers count for nothing.
  const untrusted = await school(t, { trustProxy: false })
  assert.equal((await untrusted.send('/session', { accountId: 'student-priya' }, proxied)).status, 403)

  // A proxy that does not pass the host name on still works when PUBLIC_URL names the address people open.
  const site: Site = { school: demoSchool, publicUrl: 'https://kuralvizhi.example' }
  const named = await school(t, { site, trustProxy: false })
  assert.equal((await named.send('/session', { accountId: 'student-priya' }, { origin: 'https://kuralvizhi.example' })).status, 200)
  assert.deepEqual(await (await named.send('/site')).json(), site)
})

test('settings from the environment are read carefully', () => {
  assert.equal(trustProxySetting(undefined), 'loopback, linklocal, uniquelocal')
  assert.equal(trustProxySetting('false'), false)
  assert.equal(trustProxySetting('2'), 2)
  assert.equal(trustProxySetting(' 10.0.0.0/8 '), '10.0.0.0/8')
  assert.equal(publicUrl(''), null)
  assert.equal(publicUrl('https://school.example.org/'), 'https://school.example.org')
  assert.throws(() => publicUrl('school.example.org'), /full address/)
  assert.throws(() => publicUrl('ftp://school.example.org'), /https/)
  assert.equal(syncedFolder('C:\\Users\\Asha\\OneDrive\\Projects\\KuralVizhi\\data'), 'OneDrive')
  assert.equal(syncedFolder('C:\\Users\\Asha\\OneDrive - Kalvi Trust\\data'), 'OneDrive - Kalvi Trust')
  assert.equal(syncedFolder('/home/asha/Dropbox/kuralvizhi/data'), 'Dropbox')
  assert.equal(syncedFolder('/srv/kuralvizhi/data'), undefined)
})

test('one device can try only so many PINs, and a flood of numbers cannot end a number’s wait', async (t) => {
  let now = 0
  const limits = new SignInLimits(() => now)
  for (let index = 0; index < allowedAddressTries; index++) assert.equal(limits.attemptFrom('198.51.100.7'), 0)
  assert.equal(limits.attemptFrom('198.51.100.7'), lockMs)
  assert.equal(limits.attemptFrom('198.51.100.8'), 0, 'Another device is not affected')
  limits.succeeded('198.51.100.8')
  assert.equal(addressKey('::ffff:192.0.2.1'), '192.0.2.1')
  assert.equal(addressKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), addressKey('2001:db8:1:2:1111:2222:3333:4444'), 'One IPv6 network is one device')

  for (let index = 0; index < allowedTries; index++) limits.attempt('9876543210')
  assert.ok(limits.attempt('9876543210') > 0)
  // Twenty thousand other numbers later, the number is still waiting.
  for (let index = 0; index < 20_000; index++) limits.attempt(String(9100000000 + index))
  now += 1000
  assert.ok(limits.attempt('9876543210') > 0, 'The wait is not forgotten early')

  // Over HTTP, the device's tries run out across many numbers.
  const { send } = await school(t)
  for (let index = 0; index < allowedAddressTries; index++) {
    assert.equal((await send('/session', { phone: String(9800000000 + index), pin: '482913' })).status, 401)
  }
  const blocked = await send('/session', { phone: '9800000999', pin: '482913' })
  assert.equal(blocked.status, 429)
  assert.match((await blocked.json()).error, /Too many sign-in tries from this device/)
})

test('study time is credited no faster than the clock runs, across all of a student’s lessons', () => {
  let now = 0
  const clock = new StudyClock(() => now)
  assert.equal(clock.credit('student-priya', 60_000), 60_000)
  assert.equal(clock.credit('student-priya', 60_000), studyAllowanceMs - 60_000, 'Only the allowance is left')
  now += 1000
  assert.equal(clock.credit('student-priya', 60_000), 1000, 'A browser sending reports quickly gets the time that passed')
  now += 15_000
  assert.equal(clock.credit('student-priya', 15_000), 15_000, 'Normal reports every 15 seconds count in full')
  now += 15_000
  assert.equal(clock.credit('student-priya', 15_000) + clock.credit('student-priya', 15_000), 15_000, 'Two tabs share the same 15 seconds')
  assert.equal(clock.credit('student-karthik', 15_000), 15_000, 'Each student has their own clock')
})

test('teachers see and change lessons only for the classes they teach, and drafts only their own', () => {
  const teacher = (id: string) => demoAccounts.find((account) => account.id === id) as Teacher
  const ramesh = teacher('teacher-ramesh')
  const kavitha = teacher('teacher-kavitha')
  const senthil = teacher('teacher-senthil')
  const lesson = (grade: number | undefined, extra: Record<string, unknown> = {}) =>
    ({ subject: 'Social Science', subjectId: 'social' as const, grade, published: true, teacherId: 'teacher-someone', ...extra })
  assert.ok(canView(ramesh, lesson(9)) && canEdit(ramesh, lesson(9)), 'Ramesh teaches Social Science in Class 9')
  assert.ok(!canView(ramesh, lesson(5)) && !canEdit(ramesh, lesson(5)), 'He does not teach Class 5')
  assert.ok(canEdit(ramesh, lesson(5, { teacherId: 'teacher-ramesh' })), 'His own lesson stays his')
  const draft = { subject: '', published: false, teacherId: 'teacher-kavitha' }
  assert.ok(canEdit(kavitha, draft) && !canView(senthil, draft) && !canEdit(senthil, draft), 'A draft is its teacher’s')
  const filedWithoutClass = { subject: 'Mathematics', subjectId: 'mathematics' as const, published: false, teacherId: 'teacher-kavitha' }
  assert.ok(!canView({ ...kavitha, id: 'teacher-other' }, filedWithoutClass), 'A lesson without a class is still a draft')
  const older = { subject: '', published: false }
  assert.ok(canEdit(senthil, older), 'A lesson saved before accounts existed can be filed by any teacher')
})

test('a weekly report covers today and the six days before it, by the date in India', () => {
  const now = new Date('2026-12-11T08:00:00Z')
  assert.equal(new Date(weekStart(now)).toISOString(), '2026-12-04T18:30:00.000Z', 'Midnight in India on 5 December')
  assert.equal(weekTime({ daily: { '2026-12-04': 60_000, '2026-12-05': 120_000, '2026-12-11': 30_000 } }, now), 150_000)
})

test('the server answers too-large requests plainly, and its built pages have a content security policy', async (t) => {
  const pages = await mkdtemp(path.join(os.tmpdir(), 'kuralvizhi-pages-'))
  t.after(() => rm(pages, { recursive: true, force: true }))
  await writeFile(path.join(pages, 'index.html'), '<!doctype html><title>KuralVizhi</title>')
  const { send, origin } = await school(t, {}, pages)
  const large = await send('/session', { accountId: 'x'.repeat(5000) })
  assert.equal(large.status, 413)
  assert.deepEqual(await large.json(), { error: 'This is too large to send. The limit is 4 KB.' })
  const page = await fetch(origin + '/')
  assert.equal(page.headers.get('content-security-policy'), contentSecurityPolicy)
  assert.ok((await readFile(new URL('../scripts/build-vercel.mjs', import.meta.url), 'utf8')).includes(`'Content-Security-Policy': "${contentSecurityPolicy}"`),
    'The Vercel build gives its pages the same policy')
  assert.deepEqual(await (await send('/site')).json(), { school: demoSchool, publicUrl: null })
})

test('one damaged lesson file is left out, and a damaged school list is restored from the copy before it', async (t) => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'kuralvizhi-damaged-'))
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }))
  await writeFile(path.join(folder, 'lesson-broken.json'), '{ not json')
  const lessons = await LessonStore.open(folder)
  assert.ok(lessons.list().every((lesson) => lesson.isDemo), 'The demonstration lessons are still there')

  const people = await PeopleStore.open(folder)
  const add = (name: string, phone: string) => people.add({ role: 'student', name, phone, language: 'en', classId: '5' })
  await add('Anbu Selvan', '9811100001')
  await add('Bala Murugan', '9811100002')
  assert.ok((await readFile(path.join(folder, backupName), 'utf8')).includes('Anbu Selvan'))
  await writeFile(path.join(folder, 'people.json'), '{ "version": 1, "people": [')
  const restored = await PeopleStore.open(folder)
  const names = restored.list().map((person) => person.name)
  assert.ok(names.includes('Anbu Selvan') && !names.includes('Bala Murugan'), 'The list from before the latest change')
  assert.ok((await readdir(folder)).some((file) => /^people\.damaged-\d+\.json$/.test(file)), 'The damaged file is kept')

  // Without a usable copy, the server does not start with an empty school.
  const bare = path.join(folder, 'bare')
  await mkdir(bare)
  await writeFile(path.join(bare, 'people.json'), 'garbage')
  await assert.rejects(PeopleStore.open(bare), /not valid/)
})
