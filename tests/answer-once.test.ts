import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test, { type TestContext } from 'node:test'
import { createApp } from '../server/app'
import { material, wholeLessonChars, type Tutor, type TutorLesson } from '../server/video/prompts'
import {
  groupDoubts, groupLikeness, questionLikeness, reuseLikeness, sameQuestion, teacherAnswerFor,
  type Doubt, type DoubtView, type LessonSection, type TranscriptLine, type TutorReply,
} from '../src/core'
import { demoSignIn } from './demo-sign-in'

// A question is answered once: alike questions reach the teacher as one, a teacher's answer is reused for alike
// questions without asking the AI, and a long class sends the AI only the parts a question is about.

test('questions in other words count as alike, and different questions do not', () => {
  const alike: [string, string][] = [
    ['What is LCM?', 'LCM means what?'],
    ['Why do we subtract 7 from both sides?', 'why are we subtracting seven from both the sides'],
    ['How to find area of circle', 'area of circle formula'],
    ['What is a prime number?', 'what are prime numbers'],
    ['முக்கோணத்தின் பரப்பு என்ன?', 'முக்கோணம் பரப்பளவு எப்படி?'],
  ]
  for (const [a, b] of alike) assert.ok(questionLikeness(a, b) >= reuseLikeness, `${a} / ${b}`)
  const different: [string, string][] = [
    ['What is the area of a triangle?', 'What is the perimeter of a triangle?'],
    ['What is photosynthesis?', 'What is a photograph?'],
    ['What is x?', 'What is y?'],
    ['Why is the answer 5?', 'Why is the answer 6?'],
    ['What is this?', 'Explain this'],
  ]
  for (const [a, b] of different) assert.ok(questionLikeness(a, b) < groupLikeness, `${a} / ${b}`)
  assert.equal(questionLikeness('What is this?', 'what is THIS'), 1, 'Questions with no meaningful words match only word for word')
})

const doubt = (id: string, question: string, extra: Partial<Doubt> = {}): Doubt => ({
  id, studentId: 'student-' + id, classId: '9', lessonId: 'lesson-a', lessonKind: 'video', lessonTitle: 'Lesson A',
  subjectId: 'mathematics', grade: 9, question, language: 'en', reason: 'student', askedAt: '2026-12-13T09:00:0' + id + 'Z', status: 'open', ...extra,
})

test('alike questions about a lesson are grouped for the teacher, and follow-ups and other lessons are not', () => {
  const groups = groupDoubts([
    doubt('1', 'What is LCM?'),
    doubt('2', 'LCM means what?'),
    doubt('3', 'what is lcm'),
    doubt('4', 'What is HCF?'),
    doubt('5', 'What is LCM?', { lessonId: 'lesson-b' }),
    doubt('6', 'What is LCM?', { followUpOf: 'x' }),
  ])
  assert.deepEqual(groups.map((group) => group.doubts.map((item) => item.id)), [['1', '2', '3'], ['4'], ['5'], ['6']])
  assert.equal(groups[0].key, 'lesson-a what is lcm', 'A group keeps the key of its first question')
  assert.ok(sameQuestion(doubt('1', 'What is LCM?'), doubt('2', 'LCM means what?')))
  assert.ok(!sameQuestion(doubt('1', 'What is LCM?'), doubt('2', 'What is LCM?', { lessonId: 'lesson-b' })))

  // Each group is compared with its first question, so questions do not drift together one word at a time: "circle
  // formula" is alike "area of circle formula" but not "area of circle", which started the group.
  const drift = groupDoubts([doubt('1', 'area of circle'), doubt('2', 'area of circle formula'), doubt('3', 'circle formula')])
  assert.deepEqual(drift.map((group) => group.doubts.map((item) => item.id)), [['1', '2'], ['3']])
})

test('a teacher’s answer is reused only for an alike first question in the student’s language', () => {
  const answered = (id: string, question: string, answer: string, extra: Partial<Doubt> = {}) =>
    doubt(id, question, { status: 'answered', answer, answeredAt: '2026-12-13T10:00:0' + id + 'Z', ...extra })
  const all = [
    answered('1', 'What is LCM?', 'LCM is the least common multiple.'),
    answered('2', 'What is LCM?', 'LCM is the smallest number both divide into.'),
    answered('3', 'What is HCF?', 'HCF என்பது மீப்பெரு பொது வகுத்தி.'),
    answered('4', 'Why subtract 7?', 'Only for you.', { followUpOf: '1' }),
    doubt('5', 'What is GCD?'),
  ]
  assert.equal(teacherAnswerFor(all, 'lesson-a', 'LCM means what?', 'en')?.id, '2', 'The latest of the most alike answers')
  assert.equal(teacherAnswerFor(all, 'lesson-b', 'What is LCM?', 'en'), undefined, 'Only answers about the same lesson')
  assert.equal(teacherAnswerFor(all, 'lesson-a', 'What is HCF?', 'en'), undefined, 'A Tamil answer is not read to an English question')
  assert.equal(teacherAnswerFor(all, 'lesson-a', 'What is HCF?', 'ta')?.id, '3')
  assert.equal(teacherAnswerFor(all, 'lesson-a', 'Why subtract 7?', 'en'), undefined, 'A reply in another student’s conversation is not reused')
  assert.equal(teacherAnswerFor(all, 'lesson-a', 'What is GCD?', 'en'), undefined, 'A question still waiting has no answer to reuse')
  assert.equal(teacherAnswerFor(all, 'lesson-a', 'What is the LCM of 4 and 6?', 'en'), undefined, 'A more specific question is not alike enough')
  assert.equal(teacherAnswerFor([answered('6', 'what is this', 'A triangle.')], 'lesson-a', 'what is this', 'en'), undefined,
    'A question that does not say what it is about depends on the moment, so it is not reused')
})

/** A server whose AI tutor counts the questions it is asked. */
async function school(t: TestContext) {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'kuralvizhi-once-'))
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }))
  const asked: string[] = []
  const tutor: Tutor = {
    provider: 'Test',
    understand: () => Promise.reject(new Error('Not used')),
    answer: async (_lesson, request) => {
      asked.push(request.question)
      return { speech: 'The AI explains it.', display: 'The AI explains it.', source: 'tutor', momentMs: null }
    },
  }
  const app = await createApp(folder, undefined, { videos: false, sampleActivity: false, tutor })
  const server = createServer(app)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await app.flush()
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  })
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api'
  const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  async function as(accountId: string) {
    const signedIn = await fetch(url + '/session', json(demoSignIn(accountId)))
    assert.equal(signedIn.status, 200)
    const cookie = signedIn.headers.get('set-cookie')!.split(';')[0]
    const post = (route: string, body: unknown) => fetch(url + route, { ...json(body), headers: { 'content-type': 'application/json', cookie } })
    return {
      post,
      ask: async (question: string, language = 'en') => {
        const response = await post('/lessons/demo-linear/ask', { question, language, history: [] })
        assert.equal(response.status, 200)
        return await response.json() as TutorReply
      },
      doubts: async () => await (await fetch(url + '/doubts', { headers: { cookie } })).json() as DoubtView[],
    }
  }
  return { as, asked }
}

test('after a teacher answers, a classmate asking in other words hears the teacher’s answer, and the AI is not asked', async (t) => {
  const { as, asked } = await school(t)
  const karthik = await as('student-karthik')
  const sneha = await as('student-sneha')
  const fathima = await as('student-fathima')
  const kavitha = await as('teacher-kavitha')

  assert.equal((await karthik.ask('Why can we not divide by 3 first?')).source, 'tutor', 'Before the teacher answers, the AI explains')
  assert.deepEqual(asked, ['Why can we not divide by 3 first?'])
  const sent = await karthik.post('/doubts', { lessonId: 'demo-linear', question: 'Why can we not divide by 3 first?', language: 'en', reason: 'student', aiAnswer: 'The AI explains it.' })
  assert.equal(sent.status, 201)
  const first = await sent.json() as DoubtView
  assert.equal((await kavitha.post('/doubts/answer', { ids: [first.id], answer: 'You can! Subtracting first keeps whole numbers.' })).status, 200)

  const reused = await sneha.ask('why cant we divide by three first')
  assert.deepEqual(reused, {
    speech: 'Your teacher has already answered this question. You can! Subtracting first keeps whole numbers.',
    display: 'You can! Subtracting first keeps whole numbers.', source: 'teacher', momentMs: null, fromTeacher: 'answered',
  })
  assert.equal(asked.length, 1, 'The AI was not asked again')
  assert.equal((await sneha.doubts()).length, 0, 'Nothing new reached the teacher')

  assert.equal((await sneha.ask('Why do we subtract 7?')).source, 'tutor', 'A different question still goes to the AI')
  assert.equal((await sneha.ask('ஏன் 3 ஆல் முதலில் வகுக்கக் கூடாது?', 'ta')).source, 'tutor', 'An English answer is not read to a Tamil question')

  // A teacher who confirms KuralVizhi's explanation makes it the checked answer.
  const second = await (await fathima.post('/doubts', { lessonId: 'demo-linear', question: 'What is a variable?', language: 'en', reason: 'student', aiAnswer: 'A letter that stands for a number.' })).json() as DoubtView
  assert.equal((await kavitha.post('/doubts/answer', { ids: [second.id], answer: 'A letter that stands for a number.', confirm: true })).status, 200)
  const checked = await karthik.ask('variable means what?')
  assert.equal(checked.fromTeacher, 'confirmed')
  assert.equal(checked.speech, 'Here is an explanation your teacher checked. A letter that stands for a number.')
})

test('with the AI off, a question the teacher has answered is still answered', async (t) => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'kuralvizhi-once-off-'))
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }))
  const app = await createApp(folder, undefined, { videos: false, sampleActivity: false, tutor: null })
  const server = createServer(app)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await app.flush()
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  })
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api'
  const session = async (accountId: string) => {
    const response = await fetch(url + '/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(demoSignIn(accountId)) })
    const cookie = response.headers.get('set-cookie')!.split(';')[0]
    return (route: string, body: unknown) => fetch(url + route, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) })
  }
  const karthik = await session('student-karthik')
  const sneha = await session('student-sneha')
  const kavitha = await session('teacher-kavitha')
  const ask = { question: 'What does balancing an equation mean?', language: 'en', history: [] }
  assert.equal((await sneha('/lessons/demo-linear/ask', ask)).status, 503, 'Without the AI and without an answer, the lesson cannot explain it')
  const sent = await (await karthik('/doubts', { lessonId: 'demo-linear', question: 'What is balancing an equation?', language: 'en', reason: 'unanswered' })).json() as DoubtView
  await kavitha('/doubts/answer', { ids: [sent.id], answer: 'Doing the same thing to both sides.' })
  const reply = await sneha('/lessons/demo-linear/ask', ask)
  assert.equal(reply.status, 200)
  assert.equal((await reply.json() as TutorReply).display, 'Doing the same thing to both sides.')
})

/** A 40-minute class in eight parts, each about its own topic, with a line of the teacher's words every ten seconds. */
function longClass(): TutorLesson {
  const topics = ['fractions', 'decimals', 'percentages', 'ratios', 'proportion', 'averages', 'probability', 'graphs']
  const part = 5 * 60_000
  const sections: LessonSection[] = topics.map((topic, index) => ({
    start: index * part, end: (index + 1) * part, title: 'All about ' + topic, titleTa: '', teacherSaid: `The teacher explains ${topic} with examples.`,
    board: `${topic} examples`, frameId: '', explanation: `A detailed explanation of ${topic} for a student.`,
  }))
  const transcript: TranscriptLine[] = Array.from({ length: 240 }, (_, index) => ({
    start: index * 10_000, end: index * 10_000 + 9_000,
    text: `Now look carefully at this example about ${topics[Math.floor((index * 10_000) / part)]}, and write the working in your notebook step by step.`,
  }))
  return {
    kind: 'video', title: 'Number sense', subject: 'Mathematics', language: 'en', durationMs: 40 * 60_000, transcript,
    notes: {
      title: 'Number sense', subject: 'Mathematics', summary: 'Eight topics in number sense.', summaryTa: '', sections,
      concepts: [{ term: 'ratio', termTa: 'விகிதம்', meaning: 'A comparison of two quantities.' }],
      gaps: [{ text: 'Why a percentage is out of 100', textTa: '', at: 600_000 }], questions: { en: [], ta: [] },
    },
  }
}

test('a long class sends the AI an outline and only the parts the question is about', () => {
  const lesson = longClass()
  const whole = material(lesson)
  assert.ok(whole.length > wholeLessonChars, 'The class is long')

  const about = material(lesson, { question: 'How do I work out the probability?', history: [] })
  assert.ok(about.length < whole.length / 4, `${about.length} characters instead of ${whole.length}`)
  assert.match(about, /\[30:00–35:00\] All about probability \(given below\)/u)
  assert.match(about, /<part from="30:00" to="35:00">/u)
  assert.doesNotMatch(about, /example about fractions/u, 'Other parts’ words are left out')
  assert.match(about, /All about fractions/u, 'The outline still names every part')
  assert.match(about, /ratio \(விகிதம்\): A comparison of two quantities\./u)
  assert.match(about, /\[10:00\] Why a percentage is out of 100/u)

  // The part the student is watching comes too, and "why?" finds the part of the question before it.
  const watching = material(lesson, { question: 'Why?', atMs: 7 * 60_000, history: [{ role: 'student', text: 'What is a ratio?' }, { role: 'tutor', text: 'A comparison.' }] })
  assert.match(watching, /<part from="05:00" to="10:00">/u)
  assert.match(watching, /<part from="15:00" to="20:00">/u)
  assert.doesNotMatch(watching, /example about graphs/u)

  const unmatched = material(lesson, { question: 'Can you help me?', history: [] })
  assert.doesNotMatch(unmatched, /<part /u)
  assert.match(unmatched, /no part matched the question/u)

  // A short lesson, such as a 4-minute video, is still sent whole.
  const short: TutorLesson = { ...lesson, durationMs: 4 * 60_000, transcript: lesson.transcript.slice(0, 24), notes: { ...lesson.notes!, sections: lesson.notes!.sections.slice(0, 1) } }
  assert.equal(material(short, { question: 'What is a fraction?', history: [] }), material(short))
  assert.match(material(short), /<notes>/u)
})
