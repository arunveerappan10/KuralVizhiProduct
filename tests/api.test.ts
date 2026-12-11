import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, readdir, rename, rmdir, unlink, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createApp } from '../server/app'
import { replaceLessonFile } from '../server/store'
import { addSegment, appendSnapshot, askQuestion, createDemoLessons, createLesson, sessionTime, type ClassroomFrame } from '../src/core'

async function temporaryDirectory(t: TestContext) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'kuralvizhi-test-'))
  t.after(async () => {
    if (path.dirname(directory) === path.resolve(os.tmpdir()) && path.basename(directory).startsWith('kuralvizhi-test-')) {
      for (const entry of await readdir(directory)) await unlink(path.join(directory, entry))
      await rmdir(directory)
    }
  })
  return directory
}

async function listen(server: Server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return (server.address() as AddressInfo).port
}

async function stopServer(server: Server) {
  if (server.listening) {
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  }
}

/** A server with a signed-in session. Lessons need an account, and saving them needs a teacher of their subject. */
async function service(t: TestContext, directory: string, accountId = 'teacher-kavitha') {
  const server = createServer(await createApp(directory, undefined, { videos: false, sampleActivity: false }))
  const url = 'http://127.0.0.1:' + await listen(server) + '/api'
  t.after(() => stopServer(server))
  const signedIn = await fetch(url + '/session', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId }),
  })
  assert.equal(signedIn.status, 200)
  const cookie = signedIn.headers.get('set-cookie')!.split(';')[0]
  const call = (path: string, init: RequestInit = {}) =>
    fetch(url + path, { ...init, headers: { cookie, ...(init.headers as Record<string, string> | undefined) } })
  return {
    url, call, stop: () => stopServer(server),
    put: <T extends { id: string }>(body: T, extra: Record<string, string> = {}) => call('/lessons/' + body.id, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body),
    }),
  }
}

function activity() {
  const lesson = appendSnapshot(createLesson('Classroom equations', 'Maths'), [
    { id: 'five', type: 'number', label: '5', x: 70, y: 110, width: 45, height: 42 },
  ], 1200, 'Write a number')
  return addSegment(lesson, { id: 'step', start: 1400, end: 1900, text: 'Divide by five.', language: 'en' })
}

test('Windows file locks retry atomic replacement while the last committed file stays readable', async t => {
  const directory = await temporaryDirectory(t)
  const destination = path.join(directory, 'lesson.json')
  const temporary = path.join(directory, 'pending')
  await writeFile(destination, 'previous')
  await writeFile(temporary, 'next')
  const failures = ['EPERM', 'EBUSY', 'EACCES']
  let attempts = 0
  await replaceLessonFile(temporary, destination, 'win32', async (source, target) => {
    assert.equal(await readFile(target, 'utf8'), 'previous')
    assert.equal(await readFile(source, 'utf8'), 'next')
    const code = failures[attempts++]
    if (code) throw Object.assign(new Error('Temporary sharing conflict'), { code })
    await rename(source, target)
  })
  assert.equal(attempts, 4)
  assert.equal(await readFile(destination, 'utf8'), 'next')
})

test('replacement retries are bounded and unrelated errors fail on the first attempt', async () => {
  for (const [platform, code, expectedAttempts] of [
    ['win32', 'EPERM', 6], ['win32', 'ENOENT', 1], ['linux', 'EPERM', 1],
  ] as const) {
    const failure = Object.assign(new Error('Replacement failed'), { code })
    let attempts = 0
    await assert.rejects(replaceLessonFile('pending', 'lesson.json', platform, async () => {
      attempts++
      throw failure
    }), error => error === failure)
    assert.equal(attempts, expectedAttempts)
  }
})

test('publish a lesson, restart the server, restore its historical evidence and delete it', async t => {
  const directory = await temporaryDirectory(t)
  const first = await service(t, directory)
  const fixture = activity()
  const created = await first.put(fixture)
  assert.equal(created.status, 201)
  const draft = await created.json()
  assert.equal(draft.revision, 1)
  assert.equal(draft.published, false)
  const published = await first.put({ ...draft, published: true })
  assert.equal(published.status, 200)
  const saved = await published.json()
  assert.equal(saved.revision, 2)
  const rewritten = structuredClone(saved)
  rewritten.snapshots[1].objects[0].label = '99'
  assert.equal((await first.put(rewritten)).status, 409)
  await first.stop()
  const next = await service(t, directory)
  const lessons = await (await next.call('/lessons')).json()
  // A mathematics teacher sees the three mathematics samples, and not the science one.
  assert.deepEqual(lessons.filter((l: { isDemo: boolean }) => l.isDemo).map((l: { id: string }) => l.id), ['demo-linear', 'demo-geometry', 'demo-fractions'])
  assert.deepEqual(lessons.find((l: { id: string }) => l.id === saved.id), saved)
  assert.equal(saved.bindings[0].objectId, 'five')
  assert.equal(saved.teacherId, 'teacher-kavitha', 'The server records who created the lesson')
  assert.equal(saved.snapshots[1].objects[0].label, '5')
  assert.equal((await next.call('/lessons/' + saved.id, { method: 'DELETE' })).status, 204)
  assert.equal((await next.put(saved)).status, 409)
  // Only the session secret remains.
  assert.deepEqual(await readdir(directory), ['session-secret'])
})

test('concurrent edits to one revision produce one winner and an explicit conflict', async t => {
  const api = await service(t, await temporaryDirectory(t))
  const saved = await (await api.put(activity())).json()
  const responses = await Promise.all([api.put({ ...saved, title: 'One' }), api.put({ ...saved, title: 'Two' })])
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409])
  assert.equal((await api.put({ ...saved, revision: undefined })).status, 409)
})

test('reject malformed graph references, invalid identifiers, invalid files and cross-origin edits', async t => {
  const api = await service(t, await temporaryDirectory(t))
  const lesson = activity()
  assert.equal((await api.put(lesson, { origin: 'https://unrelated.example' })).status, 403)
  assert.equal((await api.put(lesson, { 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.equal((await api.put({ ...lesson, id: 'bad.id' })).status, 400)
  const badBinding = { ...lesson, bindings: [{ ...lesson.bindings[0], objectId: 'not-on-this-board' }] }
  assert.equal((await api.put(badBinding)).status, 400)
  const badTiming = { ...lesson, segments: [{ ...lesson.segments[0], end: 1 }] }
  assert.equal((await api.put(badTiming)).status, 400)
  for (const audioUrl of ['https://unrelated.example/clip.mp3', 'data:audio/ogg;base64,QUFBQUFBQUFBQUFB']) {
    const invalidAudio = { ...lesson, segments: [{ ...lesson.segments[0], audioUrl }] }
    assert.equal((await api.put(invalidAudio)).status, 400)
  }
  const invalidPoint = { ...lesson, pointerEvents: [{ id: 'missing', kind: 'select', at: 0, x: 0, y: 0, objectId: 'five' }] }
  assert.equal((await api.put(invalidPoint)).status, 400)
  assert.equal((await api.put(lesson)).status, 201)
})

test('accept local audio with a supported container and enforce the per-clip limit', async t => {
  const api = await service(t, await temporaryDirectory(t))
  const lesson = activity()
  const withAudio = (bytes: Buffer) => ({
    ...lesson, segments: [{ ...lesson.segments[0], audioUrl: 'data:audio/ogg;base64,' + bytes.toString('base64') }],
  })
  const overLimit = Buffer.alloc(1024 * 1024 + 1)
  overLimit.write('OggS')
  assert.equal((await api.put(withAudio(overLimit))).status, 400)
  const headers = Buffer.from([0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0, 0, 0])
  const saved = await api.put(withAudio(headers))
  assert.equal(saved.status, 201)
  assert.equal((await saved.json()).segments[0].audioUrl, withAudio(headers).segments[0].audioUrl)
})

// Real two-pixel grayscale JPEGs produced with a baseline and a progressive encoder.
const baselineJpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAIBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AP//Z'
const progressiveJpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wgALCAABAAIBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oACAEBAAAAEH//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/EH//2Q=='
const frame: ClassroomFrame = {
  id: 'camera-frame', source: 'camera', at: 3000, width: 2, height: 1, imageUrl: 'data:image/jpeg;base64,' + baselineJpeg,
}

test('older lessons can add timestamped baseline and progressive board photographs and reopen them', async t => {
  const directory = await temporaryDirectory(t)
  const first = await service(t, directory)
  const initial = activity()
  const old = await (await first.put(initial)).json()
  assert.equal(old.mediaFrames, undefined)
  const mediaFrames: ClassroomFrame[] = [frame, {
    ...frame, id: 'video-frame', source: 'video', at: 4000, sourceTimeMs: 17500,
    imageUrl: 'data:image/jpeg;base64,' + progressiveJpeg,
  }]
  const updated = await first.put({ ...old, mediaFrames })
  assert.equal(updated.status, 200)
  await first.stop()
  const next = await service(t, directory)
  const library = await (await next.call('/lessons')).json()
  const lesson = library.find((entry: { id: string }) => entry.id === old.id)
  assert.deepEqual(lesson.mediaFrames, mediaFrames)
  assert.equal(sessionTime(lesson), 4000)
  assert.deepEqual(lesson.snapshots, old.snapshots)
  assert.deepEqual(lesson.bindings, old.bindings)
  assert.equal(askQuestion(lesson, { language: 'en', text: 'What was in the camera photograph?' }), null)
})

test('reject mismatched JPEG headers, unsafe sizes, invalid formats and invalid frame histories', async t => {
  const api = await service(t, await temporaryDirectory(t))
  const initial = createLesson('Board photos', 'Maths')
  const encoded = (bytes: Buffer) => 'data:image/jpeg;base64,' + bytes.toString('base64')
  const malformedHeader = Buffer.from(baselineJpeg, 'base64')
  malformedHeader.writeUInt16BE(65535, 4)
  const largeImage = Buffer.from(baselineJpeg, 'base64')
  largeImage.writeUInt16BE(4096, largeImage.indexOf(Buffer.from([0xff, 0xc0])) + 7)
  const invalid = [
    [{ ...frame, width: 1280 }], [{ ...frame, width: 3 }], [{ ...frame, imageUrl: encoded(largeImage) }],
    [{ ...frame, imageUrl: frame.imageUrl.replace('image/jpeg', 'image/png') }],
    [{ ...frame, imageUrl: frame.imageUrl + ' ' }], [{ ...frame, imageUrl: encoded(malformedHeader) }],
    [{ ...frame, imageUrl: encoded(Buffer.from(baselineJpeg, 'base64').subarray(0, -2)) }],
    [{ ...frame, imageUrl: encoded(Buffer.alloc(160 * 1024 + 1)) }],
    [frame, frame], [frame, { ...frame, id: 'out-of-order', at: 1000 }],
    Array.from({ length: 9 }, (_, i) => ({ ...frame, id: 'frame-' + i })),
  ]
  for (const mediaFrames of invalid) assert.equal((await api.put({ ...initial, mediaFrames })).status, 400)
})

test('demonstration fixtures are read-only and API misses return JSON', async t => {
  const api = await service(t, await temporaryDirectory(t))
  const [demo] = createDemoLessons()
  assert.equal((await api.put(demo)).status, 403)
  assert.equal((await api.put({ ...demo, isDemo: false })).status, 403)
  assert.equal((await api.call('/lessons/' + demo.id, { method: 'DELETE' })).status, 403)
  const missing = await api.call('/missing')
  assert.equal(missing.status, 404)
  assert.ok((await missing.json()).error)
})

test('the server entry point boots from an empty directory with no .env or API credentials', { timeout: 20000 }, async t => {
  const directory = await temporaryDirectory(t)
  const portProbe = createServer()
  const port = await listen(portProbe)
  await stopServer(portProbe)
  const env: NodeJS.ProcessEnv = { PORT: String(port), DATA_DIR: directory }
  // Retain only operating-system settings required to run the TypeScript loader.
  for (const key of ['PATH', 'SystemRoot', 'ComSpec', 'TEMP', 'TMP', 'TMPDIR'])
    if (process.env[key]) env[key] = process.env[key]
  const entry = fileURLToPath(new URL('../server/start.ts', import.meta.url))
  const child = spawn(process.execPath, ['--import', import.meta.resolve('tsx'), entry], { cwd: directory, env, windowsHide: true })
  const ended = once(child, 'exit')
  let output = ''
  child.stderr.on('data', chunk => { output += chunk })
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Server startup timed out: ' + output)), 12000)
      child.stdout.on('data', chunk => {
        output += chunk
        if (output.includes('listening on http://127.0.0.1:' + port)) { clearTimeout(timer); resolve() }
      })
      child.once('exit', () => { clearTimeout(timer); reject(new Error('Server exited: ' + output)) })
      child.once('error', reject)
    })
    const response = await fetch('http://127.0.0.1:' + port + '/api/health')
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { status: 'ok' })
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill()
    await ended
  }
})
