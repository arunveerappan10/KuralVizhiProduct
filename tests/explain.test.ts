import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test, { type TestContext } from 'node:test'
import { createApp } from '../server/app'
import { boardTutorLesson } from '../server/boardTutor'
import { material, notesFormat, questionText, toNotes, type Tutor, type TutorLesson } from '../server/video/prompts'
import { VideoStore } from '../server/video/store'
import {
  createDemoLessons, parseVoiceCommand, skippedStep,
  type DoubtView, type TutorReply, type TutorRequest, type VideoLesson,
} from '../src/core'
import { demoSignIn } from './demo-sign-in'

// Explaining what the teacher skipped: the skipped steps in a class video's notes, and AI explanations for
// board lessons when the teacher's saved explanations do not answer a question.

const linear = createDemoLessons().find((lesson) => lesson.id === 'demo-linear')!

test('skipped steps keep their Tamil wording and their moment in the class, and older notes still load', async (t) => {
  const lesson = { durationMs: 60_000 } as VideoLesson
  const raw = notesFormat.parse({
    title: 'T', subject: 'S', summary: '', summaryTa: '', sections: [], concepts: [], questions: { en: [], ta: [] },
    gaps: [
      { text: 'Why x is alone on one side', textTa: 'x ஏன் ஒரு பக்கம் தனியாக உள்ளது', startSeconds: 41.6 },
      { text: 'What an equation is', textTa: '', startSeconds: -1 },
      { text: 'Checking the answer', textTa: 'விடையைச் சரிபார்த்தல்', startSeconds: 9999 },
      { text: '  ', textTa: '', startSeconds: 3 },
    ],
  })
  assert.deepEqual(toNotes(raw, lesson, []).gaps, [
    { text: 'Why x is alone on one side', textTa: 'x ஏன் ஒரு பக்கம் தனியாக உள்ளது', at: 41_600 },
    { text: 'Checking the answer', textTa: 'விடையைச் சரிபார்த்தல்', at: 60_000 },
    { text: 'What an equation is', textTa: '', at: null },
  ], 'In class order, inside the video, and empty steps dropped')
  assert.deepEqual(skippedStep(' Old step '), { text: 'Old step', textTa: '', at: null })
  assert.deepEqual(skippedStep({ text: 'Step', textTa: 'படி', at: 1234.4 }), { text: 'Step', textTa: 'படி', at: 1234 })
  assert.equal(skippedStep(''), null)
  assert.equal(skippedStep({ textTa: 'படி' }), null)

  // A class video saved before skipped steps had times lists them as sentences.
  const folder = await mkdtemp(path.join(os.tmpdir(), 'kuralvizhi-gaps-'))
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }))
  const id = 'v-abcdef123456'
  await mkdir(path.join(folder, id))
  await writeFile(path.join(folder, id, 'lesson.json'), JSON.stringify({
    id, title: 'Old class', subject: 'Mathematics', language: 'en', createdAt: new Date().toISOString(), published: true, status: 'ready',
    progress: 1, durationMs: 10_000, bytes: 1, mime: 'video/mp4', frames: [], transcript: [],
    notes: { title: 'Old class', subject: 'Mathematics', summary: '', summaryTa: '', sections: [], concepts: [], gaps: ['Why both sides change', ''], questions: { en: [], ta: [] } },
  }))
  const store = await VideoStore.open(folder, { transcriber: async () => [], tutor: null })
  assert.deepEqual(store.get(id).notes!.gaps, [{ text: 'Why both sides change', textTa: '', at: null }])
})

test('a board lesson reaches the tutor as its board states and the teacher’s recorded words', () => {
  const lesson = boardTutorLesson(linear)
  assert.equal(lesson.kind, 'board')
  assert.equal(lesson.notes!.sections.length, linear.snapshots.length)
  const first = lesson.notes!.sections[0]
  assert.equal(first.title, 'Original equation')
  assert.match(first.board, /3x/)
  assert.match(first.teacherSaid, /Move this number to the other side/, 'An explanation belongs to the board its binding names')
  assert.equal(lesson.notes!.sections.at(-1)!.board, 'The board is empty.', 'The erased board is described')
  assert.deepEqual(lesson.transcript.map((line) => line.text), [...linear.segments].sort((a, b) => a.start - b.start).map((segment) => segment.text))
  assert.ok(lesson.notes!.sections.every((section, index, all) => section.end >= section.start && (index === 0 || section.start >= all[index - 1].start)))
  const text = material(lesson)
  assert.match(text, /^Board lesson: "Linear Equations" \(Mathematics\)/)
  assert.match(text, /taught it on a digital whiteboard/)
  assert.match(text, /<transcript>\n\[00:/)
  const request: TutorRequest = { question: 'Why subtract?', language: 'ta', history: [], atMs: 12_000 }
  assert.equal(questionText(request, false, 'board'), 'The student is looking at the board from 00:12 in the lesson. Answer in Tamil.\n\nStudent: Why subtract?')
  assert.equal(questionText(request, true), 'The student is at 00:12 in the video. The board on their screen is attached. Answer in Tamil.\n\nStudent: Why subtract?')
})

async function service(t: TestContext, tutor: Tutor | null) {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'kuralvizhi-explain-'))
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }))
  const server: Server = createServer(await createApp(folder, undefined, { videos: false, sampleActivity: false, tutor }))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    if (!server.listening) return
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  })
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api'
  const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return async (accountId: string) => {
    const response = await fetch(url + '/session', json(demoSignIn(accountId)))
    const cookie = response.headers.get('set-cookie')!.split(';')[0]
    return (route: string, body?: unknown) => fetch(url + route, body === undefined ? { headers: { cookie } } : { ...json(body), headers: { cookie, 'content-type': 'application/json' } })
  }
}

test('the AI tutor explains what a board lesson does not, to students who can see the lesson', async (t) => {
  const asked: { lesson: TutorLesson; request: TutorRequest }[] = []
  const reply: TutorReply = { speech: 'We check by putting 5 back in.', display: 'Put x = 5 back: 3 × 5 + 7 = 22.', source: 'tutor', momentMs: 31_000 }
  const tutor: Tutor = {
    provider: 'Stand-in', model: () => 'scripted',
    understand: async () => { throw new Error('Not used') },
    answer: async (lesson, request) => {
      asked.push({ lesson, request })
      if (request.question === 'fail') throw new Error('offline')
      return reply
    },
  }
  const as = await service(t, tutor)
  const karthik = await as('student-karthik')
  const question = { question: 'How do we check the answer?', language: 'en', history: [{ role: 'student', text: 'Hi' }], atMs: 12_000 }
  const answered = await karthik('/lessons/demo-linear/ask', question)
  assert.equal(answered.status, 200)
  assert.deepEqual(await answered.json(), reply)
  assert.equal(asked[0].lesson.kind, 'board')
  assert.equal(asked[0].lesson.title, 'Linear Equations')
  assert.deepEqual(asked[0].request, question)

  const priya = await as('student-priya')
  assert.equal((await priya('/lessons/demo-linear/ask', question)).status, 404, 'A Class 5 student cannot ask about a Class 9 lesson')
  assert.equal((await karthik('/lessons/demo-nothing/ask', question)).status, 404)
  assert.equal((await karthik('/lessons/demo-linear/ask', { question: '   ', language: 'en' })).status, 400)
  const failed = await karthik('/lessons/demo-linear/ask', { question: 'fail', language: 'en' })
  assert.equal(failed.status, 502)
  assert.match((await failed.json()).error, /could not answer just now/)
  assert.equal((await (await as('teacher-kavitha'))('/lessons/demo-linear/ask', question)).status, 200, 'A teacher can preview the answers')
  assert.equal(asked.length, 3)

  const off = await service(t, null)
  const response = await (await off('student-karthik'))('/lessons/demo-linear/ask', question)
  assert.equal(response.status, 503, 'Without an AI tutor the student is told the lesson has no answer')
})

test('the teacher sees what KuralVizhi explained and can confirm it in one step', async (t) => {
  const as = await service(t, null)
  const karthik = await as('student-karthik')
  const sneha = await as('student-sneha')
  const kavitha = await as('teacher-kavitha')
  const ask = (who: typeof karthik, aiAnswer?: string) =>
    who('/doubts', { lessonId: 'demo-linear', question: 'How do we check the answer?', language: 'en', reason: 'unanswered', ...(aiAnswer ? { aiAnswer } : {}) })
  assert.equal((await ask(karthik, 'Put x = 5 back into 3x + 7.')).status, 201)
  assert.equal((await ask(sneha, 'Substitute 5 for x and see if you get 22.')).status, 201)
  assert.equal((await karthik('/doubts', { lessonId: 'demo-linear', question: 'Long one', language: 'en', reason: 'student', aiAnswer: 'x'.repeat(4001) })).status, 400)

  const waiting = await (await kavitha('/doubts')).json() as DoubtView[]
  assert.deepEqual(waiting.map((doubt) => doubt.aiAnswer).sort(), ['Put x = 5 back into 3x + 7.', 'Substitute 5 for x and see if you get 22.'])
  // The two students heard different explanations, so confirming the one the teacher read cannot cover both.
  const mixed = await kavitha('/doubts/answer', { ids: waiting.map((doubt) => doubt.id), answer: waiting[0].aiAnswer, confirm: true })
  assert.equal(mixed.status, 409)
  assert.match((await mixed.json()).error, /heard a different explanation/)
  assert.ok((await (await kavitha('/doubts')).json() as DoubtView[]).every((doubt) => doubt.status === 'open'), 'Nothing was confirmed')
  const confirmed: DoubtView[] = []
  for (const doubt of waiting) {
    confirmed.push(...await (await kavitha('/doubts/answer', { ids: [doubt.id], answer: doubt.aiAnswer, confirm: true })).json() as DoubtView[])
  }
  assert.ok(confirmed.length === 2 && confirmed.every((doubt) => doubt.status === 'answered' && doubt.confirmed && doubt.answer === doubt.aiAnswer),
    'Each student gets the explanation they heard, checked by the teacher')
  const mine = (await (await karthik('/doubts')).json() as DoubtView[])[0]
  assert.deepEqual([mine.answer, mine.confirmed, mine.teacherName], ['Put x = 5 back into 3x + 7.', true, 'Kavitha Raman'])

  // The teacher's own answer replaces the confirmation, and closing removes it.
  const changed = await (await kavitha('/doubts/answer', { ids: [mine.id], answer: 'Substitute and check both sides.' })).json() as DoubtView[]
  assert.deepEqual([changed[0].answer, changed[0].confirmed], ['Substitute and check both sides.', undefined])
  const closed = await (await kavitha('/doubts/close', { ids: [waiting.find((doubt) => doubt.studentName === 'Sneha J')!.id] })).json() as DoubtView[]
  assert.deepEqual([closed[0].status, closed[0].answer, closed[0].confirmed, closed[0].aiAnswer], ['closed', undefined, undefined, 'Substitute 5 for x and see if you get 22.'])
})

test('students ask what their teacher skipped by voice, in English and Tamil', () => {
  for (const spoken of ['What did my teacher skip?', 'what did the teacher miss', 'Which steps did my teacher skip?', 'Skipped steps', 'missing steps', 'What was skipped?',
    'விடுபட்ட படிகள்', 'ஆசிரியர் விட்டது என்ன', 'ஆசிரியர் விளக்காதது எவை']) {
    assert.equal(parseVoiceCommand(spoken)?.kind, 'gaps', spoken)
  }
  for (const question of ['Why did the teacher skip a step?', 'what is missing in the equation', 'Which step is missing here?']) {
    assert.equal(parseVoiceCommand(question), null, question)
  }
})
