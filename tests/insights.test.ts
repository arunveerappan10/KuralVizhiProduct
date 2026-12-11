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
import { demoAccounts, demoPin } from '../src/auth/accounts'
import {
  applyActivity, boardOutline, createDemoLessons, minutesPerQuestion, questionMap, timeSaved, videoOutline,
  type LessonActivity, type SchoolReport, type VideoLesson,
} from '../src/core'

const day = 24 * 60 * 60 * 1000
const linear = createDemoLessons().find((lesson) => lesson.id === 'demo-linear')!

function record(studentId: string, lessonId: string, asked: { text: string; atMs?: number; at?: string }[]): LessonActivity {
  const at = '2026-12-10T10:00:00.000Z'
  return {
    studentId, lessonId, firstAt: at, lastAt: at, opens: 1, timeMs: 0, furthestMs: 0, questions: asked.length,
    recent: asked.map((entry) => ({ at: entry.at ?? at, text: entry.text, ...(entry.atMs !== undefined ? { atMs: entry.atMs } : {}) })),
  }
}

function video(changes: Partial<VideoLesson> = {}): VideoLesson {
  return {
    id: 'v-abcdef', title: 'Photosynthesis', subject: 'Science', subjectId: 'science', grade: 9, language: 'en',
    createdAt: '2026-12-01T00:00:00.000Z', published: true, status: 'ready', progress: 1, durationMs: 150_000,
    bytes: 1000, mime: 'video/mp4', frames: [], transcript: [], ...changes,
  }
}

test('a question keeps where in the lesson it was asked, within the lesson', () => {
  const at = new Date('2026-12-10T10:00:00Z')
  let study = applyActivity(undefined, 'student-karthik', { kind: 'ask', lessonId: 'demo-linear', question: 'Why seven?', atMs: 12000.4 }, 43000, at)
  study = applyActivity(study, 'student-karthik', { kind: 'ask', lessonId: 'demo-linear', question: 'And this?', atMs: 99_000 }, 43000, at)
  study = applyActivity(study, 'student-karthik', { kind: 'ask', lessonId: 'demo-linear', question: 'Anything else?' }, 43000, at)
  assert.deepEqual(study.recent.map((entry) => entry.atMs), [undefined, 43000, 12000], 'Rounded, and never past the end of the lesson')
  assert.ok(!('atMs' in study.recent[0]), 'A question without a place has none')
})

test('a board lesson is mapped by its board steps, with what the teacher said on each', () => {
  const outline = boardOutline(linear)
  assert.deepEqual(outline.map((part) => [part.boardId, part.start, part.end]), [
    ['linear-original', 0, 12000], ['linear-subtract', 12000, 22000], ['linear-simplify', 22000, 31000],
    ['linear-solution', 31000, 43000], ['linear-cleared', 43000, 43000],
  ])
  const subtract = outline[1]
  assert.equal(subtract.label, 'Subtract from both sides')
  assert.match(subtract.said!, /^Subtract seven from both sides/)
  assert.match(subtract.saidTa!, /கழிக்கிறோம்/)
  assert.equal(outline[4].said, undefined, 'Nothing was said on the erased board')
})

test('a class video is mapped by the parts in its notes, or cut into stretches without them', () => {
  const notes = {
    title: 'Photosynthesis', subject: 'Science', summary: '', summaryTa: '', concepts: [], questions: { en: [], ta: [] },
    sections: [
      { start: 60_000, end: 140_000, title: 'Light reaction', titleTa: 'ஒளிவினை', teacherSaid: 'Light splits water.', board: '', frameId: '', explanation: '' },
      { start: 0, end: 60_000, title: 'Introduction', titleTa: 'அறிமுகம்', teacherSaid: 'Plants make food.', board: '', frameId: '', explanation: '' },
    ],
    gaps: [{ text: 'What chlorophyll is', textTa: 'பச்சையம் என்றால் என்ன', at: 90_000 }, { text: 'Why plants need light', textTa: '', at: null }],
  }
  const parts = videoOutline(video({ notes }))
  assert.deepEqual(parts.map((part) => [part.label, part.labelTa, part.start, part.end]), [
    ['Introduction', 'அறிமுகம்', 0, 60_000], ['Light reaction', 'ஒளிவினை', 60_000, 150_000],
  ], 'In time order, and the last part runs to the end of the video')
  assert.deepEqual(parts[1].skipped, [{ text: 'What chlorophyll is', textTa: 'பச்சையம் என்றால் என்ன' }])
  assert.deepEqual(parts[0].skipped, [], 'A step skipped across the whole class has no place')

  const transcript = [{ start: 1000, end: 4000, text: 'Good morning.' }, { start: 70_000, end: 75_000, text: 'Now the light reaction.' }]
  const stretches = videoOutline(video({ transcript }))
  assert.deepEqual(stretches.map((part) => [part.start, part.end, part.label]), [[0, 50_000, ''], [50_000, 100_000, ''], [100_000, 150_000, '']])
  assert.deepEqual(stretches.map((part) => part.said), ['Good morning.', 'Now the light reaction.', undefined])
  assert.equal(videoOutline(video({ durationMs: 45 * 60_000 })).length, 12, 'A long class is cut into at most twelve stretches')
})

test('the question map counts questions and students in each part, groups the same words, and finds the busiest part', () => {
  const outline = boardOutline(linear)
  assert.equal(questionMap('demo-linear', outline, [record('student-karthik', 'demo-linear', [{ text: 'No place' }])]), null)
  const map = questionMap('demo-linear', outline, [
    record('student-karthik', 'demo-linear', [
      { text: 'why subtract seven', atMs: 14000, at: '2026-12-10T10:05:00.000Z' }, { text: 'Why subtract 7?', atMs: 12000 }, { text: 'What is x', atMs: 0 },
    ]),
    record('student-sneha', 'demo-linear', [{ text: 'Why do we subtract on both sides?', atMs: 12000 }, { text: 'Not placed' }]),
    record('student-sneha', 'demo-geometry', [{ text: 'Another lesson', atMs: 12000 }]),
  ])!
  assert.equal(map.placed, 4)
  assert.deepEqual(map.parts.map((part) => part.questions), [1, 3, 0, 0, 0])
  assert.equal(map.busiest, 1)
  const subtract = map.parts[1]
  assert.equal(subtract.students, 2)
  assert.deepEqual(subtract.top, [{ text: 'why subtract seven', count: 2 }, { text: 'Why do we subtract on both sides?', count: 1 }],
    '“Why subtract 7?” and “why subtract seven” are the same question, shown in its latest words')

  // A tie goes to the part with more students, then to the earlier part.
  const tie = questionMap('demo-linear', outline, [
    record('student-karthik', 'demo-linear', [{ text: 'a', atMs: 0 }, { text: 'b', atMs: 0 }]),
    record('student-sneha', 'demo-linear', [{ text: 'c', atMs: 22000 }]),
    record('student-surya', 'demo-linear', [{ text: 'd', atMs: 22000 }]),
  ])!
  assert.equal(tie.busiest, 2)
})

test('time saved counts the week’s questions that KuralVizhi answered without a teacher', () => {
  const now = new Date('2026-12-11T10:00:00Z')
  const ago = (days: number) => new Date(now.getTime() - days * day).toISOString()
  const records = [
    record('student-karthik', 'demo-linear', [{ text: 'a', at: ago(1) }, { text: 'b', at: ago(6.9) }, { text: 'old', at: ago(8) }]),
    record('student-sneha', 'demo-geometry', [{ text: 'c', at: ago(2) }]),
  ]
  const saved = timeSaved(records, [{ askedAt: ago(1) }, { askedAt: ago(9) }], now)
  assert.deepEqual(saved, { since: ago(7), asked: 3, sent: 1, answered: 2, minutes: 2 * minutesPerQuestion })
  assert.deepEqual(timeSaved([], [{ askedAt: ago(1) }], now), { since: ago(7), asked: 1, sent: 1, answered: 0, minutes: 0 },
    'A question sent on was asked first')
})

test('sample questions are placed on board steps, and most are about each lesson’s hardest step', () => {
  const lessons = new Map(createDemoLessons().map((lesson) => [lesson.id, lesson]))
  const samples = sampleActivity(new Date('2026-12-10T10:00:00Z'))
  for (const sample of samples) {
    const steps = lessons.get(sample.lessonId)!.snapshots.map((step) => step.at)
    assert.ok(sample.recent.every((entry) => entry.atMs !== undefined && steps.includes(entry.atMs)), sample.lessonId)
  }
  const map = questionMap('demo-linear', boardOutline(linear), samples)!
  assert.equal(map.parts[map.busiest].boardId, 'linear-subtract', 'The demonstration school got lost where seven is subtracted')
})

async function school(t: TestContext) {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'kuralvizhi-insights-'))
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
  const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  // Every demonstration account signs in with its number and the demonstration PIN.
  return async (accountId: string) => {
    const phone = demoAccounts.find((item) => item.id === accountId)!.phone
    const response = await fetch(url + '/session', json({ phone, pin: demoPin }))
    assert.equal(response.status, 200)
    const cookie = response.headers.get('set-cookie')!.split(';')[0]
    const call = (route: string, init: RequestInit = {}) => fetch(url + route, { ...init, headers: { cookie, ...(init.headers as Record<string, string> | undefined) } })
    return {
      ask: async (lessonId: string, question: string, atMs?: number) =>
        assert.equal((await call('/activity', json({ kind: 'ask', lessonId, question, ...(atMs !== undefined ? { atMs } : {}) }))).status, 204),
      send: async (body: unknown) => assert.equal((await call('/doubts', json(body))).status, 201),
      report: async () => {
        const response = await call('/school/report')
        assert.equal(response.status, 200)
        return await response.json() as SchoolReport
      },
      call,
    }
  }
}

test('the class report maps each lesson’s questions and counts the time saved for each teacher', async (t) => {
  const as = await school(t)
  const karthik = await as('student-karthik')
  const sneha = await as('student-sneha')
  await karthik.ask('demo-linear', 'Why subtract seven?', 12000)
  await karthik.ask('demo-linear', 'why subtract seven', 14000)
  await karthik.ask('demo-linear', 'What is x?', 0)
  await sneha.ask('demo-linear', 'Why do we subtract 7?', 12000)
  await karthik.ask('demo-linear', 'Explain again')
  for (let index = 1; index <= 7; index++) await sneha.ask('demo-geometry', 'Which side is the hypotenuse?', 18000)
  // A place on the lesson clock must be a whole, positive number of milliseconds.
  assert.equal((await karthik.call('/activity', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'ask', lessonId: 'demo-linear', question: 'x', atMs: -5 }) })).status, 400)
  // KuralVizhi could not answer one question, so it went on to the teacher.
  await karthik.send({ lessonId: 'demo-linear', question: 'Why is it called linear?', language: 'en', reason: 'unanswered', atMs: 31000 })

  const kavitha = await (await as('teacher-kavitha')).report()
  const linearMap = kavitha.maps.find((map) => map.lessonId === 'demo-linear')!
  assert.equal(linearMap.placed, 4, 'Questions without a place are not on the map')
  const busiest = linearMap.parts[linearMap.busiest]
  assert.deepEqual([busiest.boardId, busiest.questions, busiest.students], ['linear-subtract', 3, 2])
  assert.deepEqual(busiest.top.map((question) => question.count), [2, 1])
  const geometry = kavitha.maps.find((map) => map.lessonId === 'demo-geometry')!
  assert.equal(geometry.parts[geometry.busiest].questions, 7, 'The map uses every kept question')
  const snehaGeometry = kavitha.activity.find((item) => item.studentId === 'student-sneha' && item.lessonId === 'demo-geometry')!
  assert.deepEqual([snehaGeometry.questions, snehaGeometry.recent.length], [7, 5], 'The report itself carries only the latest five')
  assert.deepEqual(kavitha.saved, { ...kavitha.saved, asked: 12, sent: 1, answered: 11, minutes: 11 * minutesPerQuestion })

  const principal = await (await as('admin-revathi')).report()
  assert.deepEqual([principal.saved.asked, principal.saved.sent], [12, 1], 'The principal sees the whole school')
  const science = await (await as('teacher-senthil')).report()
  assert.deepEqual([science.maps, science.saved.asked, science.saved.sent], [[], 0, 0], 'A science teacher’s report has no mathematics questions')
})
