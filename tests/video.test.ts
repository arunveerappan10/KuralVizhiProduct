import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import test, { type TestContext } from 'node:test'
import { promisify } from 'node:util'
import ffmpeg from 'ffmpeg-static'
import { createApp } from '../server/app'
import { noTutorNotice } from '../server/video/providers'
import { noAiNoticeText } from '../src/teacher/videoNotice'
import { distinctMoments, parseMediaInfo, sampleTimes, splitAtPauses } from '../server/video/media'
import { quoteTeacher } from '../server/video/store'
import { tidyTranscript } from '../server/video/transcribe'
import type { Tutor } from '../server/video/tutor'
import {
  clock, findInTranscript, frameAt, parseVoiceCommand, sectionAt, spokenClock,
  type LessonNotes, type TutorRequest, type VideoLesson,
} from '../src/core'

const run = promisify(execFile)

const transcript = [
  { start: 0, end: 4000, text: 'Today we solve 3x plus 7 equals 22.' },
  { start: 4000, end: 8000, text: 'We subtract 7 from both sides.' },
  { start: 8000, end: 12000, text: 'So x equals 5.' },
]

function notesFor(lesson: VideoLesson): LessonNotes {
  return {
    title: 'Solving a linear equation', subject: 'Mathematics', summary: 'Solving 3x + 7 = 22.', summaryTa: 'சமன்பாட்டைத் தீர்த்தல்.',
    sections: [{ start: 0, end: lesson.durationMs, title: 'Subtracting seven', titleTa: 'ஏழைக் கழித்தல்', teacherSaid: 'Subtract 7.', board: '3x + 7 = 22', frameId: lesson.frames[0]?.id ?? '', explanation: 'Keep both sides equal.' }],
    concepts: [], gaps: [{ text: 'Why both sides change', textTa: '', at: null }], questions: { en: ['Why subtract 7?'], ta: ['ஏன் 7 கழிக்கிறோம்?'] },
  }
}

function fakeTutor(calls: { request?: TutorRequest; photo?: string; frames?: number }[], fail = false): Tutor {
  return {
    async understand(lesson, photos) {
      calls.push({ frames: photos.length })
      assert.ok(photos.every((photo) => photo.jpeg[0] === 0xff && photo.jpeg[1] === 0xd8), 'Board photos are JPEGs')
      assert.equal(lesson.transcript.length, transcript.length)
      return notesFor(lesson)
    },
    async answer(_lesson, request, photo) {
      if (fail) throw new Error('offline')
      calls.push({ request, photo: photo?.frame.id })
      return { speech: 'We subtract seven to keep x alone.', display: 'Subtract 7 from both sides.', source: 'teacher_and_tutor', momentMs: 4000 }
    },
  }
}

async function makeVideo(directory: string): Promise<string> {
  const file = path.join(directory, 'class.webm')
  // Twelve seconds: the board turns from dark to light halfway, with a tone for audio.
  await run(ffmpeg!, ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=0x1f3b2d:s=320x180:r=10:d=6',
    '-f', 'lavfi', '-i', 'color=c=0xe8e8e0:s=320x180:r=10:d=6',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=12',
    '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]', '-map', '[v]', '-map', '2:a',
    '-c:v', 'libvpx', '-b:v', '200k', '-c:a', 'libopus', file])
  return file
}

async function server(t: TestContext, tutor: Tutor | null) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'kuralvizhi-video-'))
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 5 }))
  const app = await createApp(directory, undefined, {
    tutor,
    transcriber: async (samples, language, progress) => {
      assert.equal(language, 'en')
      assert.ok(samples.length > 16000 * 11, 'The whole soundtrack reaches the transcriber')
      progress(1)
      return transcript
    },
  })
  const listener = app.listen(0, '127.0.0.1')
  await once(listener, 'listening')
  t.after(() => { listener.close(); listener.closeAllConnections() })
  const base = `http://127.0.0.1:${(listener.address() as AddressInfo).port}/api`
  /** A fetch that carries the session of one demonstration account. */
  const as = async (accountId: string): Promise<Fetcher> => {
    const response = await fetch(base + '/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ accountId }) })
    assert.equal(response.status, 200)
    const cookie = response.headers.get('set-cookie')!.split(';')[0]
    return (url, init = {}) => fetch(url, { ...init, headers: { cookie, ...(init.headers as Record<string, string> | undefined) } })
  }
  return { directory, base, as, fetch: await as('teacher-kavitha'), video: await makeVideo(directory) }
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>

async function upload(fetcher: Fetcher, base: string, file: string, query = 'title=&language=en') {
  return fetcher(`${base}/videos?${query}`, { method: 'POST', headers: { 'content-type': 'video/webm' }, body: await readFile(file) })
}

async function ready(fetcher: Fetcher, base: string, id: string): Promise<VideoLesson> {
  for (let i = 0; i < 300; i++) {
    const lesson = await (await fetcher(`${base}/videos/${id}`)).json() as VideoLesson
    if (lesson.status !== 'processing') return lesson
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('Processing did not finish')
}

test('clock, spoken times and lookups by moment', () => {
  assert.equal(clock(65_400), '01:05')
  assert.equal(clock(3_725_000), '1:02:05')
  assert.equal(spokenClock(125_000, 'en'), '2 minutes 5 seconds')
  assert.equal(spokenClock(60_000, 'en'), '1 minute')
  assert.equal(spokenClock(4_000, 'ta'), '4 விநாடி')
  const frames = [{ at: 1000 }, { at: 5000 }, { at: 9000 }]
  assert.equal(frameAt(frames, 6000)?.at, 5000)
  assert.equal(frameAt(frames, 0)?.at, 1000, 'Before the first photo, the first board is shown')
  const sections = [{ start: 0, end: 4000 }, { start: 4000, end: 8000 }].map((part, index) => ({ ...part, title: 'p' + index, titleTa: '', teacherSaid: '', board: '', frameId: '', explanation: '' }))
  assert.equal(sectionAt(sections, 5000)?.title, 'p1')
  assert.equal(sectionAt(sections, 20_000)?.title, 'p1', 'After the last part ends, the last part is current')
})

test('the transcript search quotes the closest stretch of class', () => {
  assert.equal(findInTranscript(transcript, 'Why did we subtract seven? 7')?.start, 0)
  assert.match(findInTranscript(transcript, 'why subtract 7 from both sides')!.text, /subtract 7 from both sides/)
  assert.equal(findInTranscript(transcript, 'Who wrote Hamlet?'), null)
  const lesson = { transcript, durationMs: 12000 } as VideoLesson
  const english = quoteTeacher(lesson, 'what does x equal', 'en')
  assert.match(english.speech, /^At 4 seconds in the class, your teacher said: .*x equals 5/)
  assert.equal(english.momentMs, 4000)
  assert.match(quoteTeacher(lesson, 'what does x equal', 'ta', true).speech, /^இப்போது என் விளக்கச் சேவையை/)
  assert.equal(quoteTeacher(lesson, 'Hamlet', 'en').momentMs, null)
  // A question the class does not answer goes to the student's teacher.
  assert.equal(quoteTeacher(lesson, 'Hamlet', 'en').unanswered, true)
  assert.equal(english.unanswered, undefined)
})

test('board moments, speech pieces and ffmpeg descriptions', () => {
  assert.deepEqual(sampleTimes(10_000, 24, 4000), [2500, 7500])
  assert.equal(sampleTimes(3_600_000).length, 24)
  assert.deepEqual(sampleTimes(0), [])
  const dark = new Uint8Array(100).fill(20)
  const writing = dark.slice()
  writing.fill(220, 0, 3)
  // The first two boards match, so only the later copy is kept. New writing counts as a change.
  assert.deepEqual(distinctMoments([dark, dark.slice(), writing]), [1, 2])
  const samples = new Float32Array(16000 * 70).fill(0.2)
  samples.fill(0, 16000 * 25, 16000 * 25 + 1600)
  const pieces = splitAtPauses(samples)
  assert.equal(pieces[0].start, 0)
  assert.ok(Math.abs(pieces[0].end - 16000 * 25) < 1600, 'The first cut falls in the pause')
  assert.equal(pieces[pieces.length - 1].end, samples.length)
  assert.ok(pieces.every((piece) => piece.end - piece.start <= 16000 * 28))
  const info = parseMediaInfo('Duration: 00:01:02.50, start: 0\n  Stream #0:0: Video: h264, yuv420p, 1280x720 [SAR 1:1]\n  Stream #0:1: Audio: aac')
  assert.deepEqual(info, { durationMs: 62500, hasVideo: true, hasAudio: true, width: 1280, height: 720 })
  assert.deepEqual(tidyTranscript([{ start: 0, end: 1, text: ' Thank you. ' }, { start: 1, end: 2, text: 'thank you.' }, { start: 2, end: 3, text: ' ... ' }]),
    [{ start: 0, end: 2, text: 'Thank you.' }])
})

test('spoken commands for playing a moment of the class', () => {
  for (const phrase of ['play it', 'Play that part please', 'show me', 'காட்டு', 'வீடியோவைக் காட்டு', 'play the video']) {
    assert.equal(parseVoiceCommand(phrase)?.kind, 'recording', phrase)
  }
  assert.equal(parseVoiceCommand('show me the original equation'), null)
})

test('an uploaded class becomes a lesson with board photos, a transcript, AI notes and spoken answers', async (t) => {
  const calls: { request?: TutorRequest; photo?: string; frames?: number }[] = []
  const { base, directory, video, fetch, as } = await server(t, fakeTutor(calls))
  const response = await upload(fetch, base, video)
  assert.equal(response.status, 202)
  const created = await response.json() as VideoLesson
  assert.equal(created.status, 'processing')
  const early = await fetch(`${base}/videos/${created.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"published":true}' })
  if (early.status !== 200) assert.equal(early.status, 409, 'Publishing waits for processing')

  const lesson = await ready(fetch, base, created.id)
  assert.equal(lesson.status, 'ready', lesson.error)
  assert.equal(lesson.teacherId, 'teacher-kavitha')
  assert.equal(lesson.title, 'Solving a linear equation', 'An empty title comes from the AI notes')
  assert.ok(Math.abs(lesson.durationMs - 12000) < 200)
  assert.equal(lesson.frames.length, 2, 'One photo for each distinct board')
  assert.ok(lesson.frames[0].at < 6000 && lesson.frames[1].at > 6000)
  assert.deepEqual(lesson.transcript, transcript)
  assert.equal(calls[0].frames, 2)
  assert.equal(lesson.notes?.sections[0].frameId, lesson.frames[0].id)

  const photo = await fetch(`${base}/videos/${lesson.id}/frames/${lesson.frames[1].id}.jpg`)
  assert.equal(photo.headers.get('content-type'), 'image/jpeg')
  const part = await fetch(`${base}/videos/${lesson.id}/media`, { headers: { range: 'bytes=0-9' } })
  assert.equal(part.status, 206)
  assert.equal((await part.arrayBuffer()).byteLength, 10)

  const asked = await fetch(`${base}/videos/${lesson.id}/ask`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question: 'Why subtract seven?', language: 'ta', history: [{ role: 'tutor', text: 'Hello' }], atMs: 11000 }),
  })
  assert.deepEqual(await asked.json(), { speech: 'We subtract seven to keep x alone.', display: 'Subtract 7 from both sides.', source: 'teacher_and_tutor', momentMs: 4000 })
  assert.equal(calls[1].photo, lesson.frames[1].id, 'The tutor sees the board on the student’s screen')
  assert.equal(calls[1].request?.language, 'ta')

  const karthik = await as('student-karthik')
  const priya = await as('student-priya')
  const senthil = await as('teacher-senthil')
  assert.equal((await karthik(`${base}/videos/${lesson.id}`)).status, 404, 'Students do not see unpublished videos')
  assert.equal((await fetch(`${base}/videos/${lesson.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"grade":7}' })).status, 403,
    'A teacher files videos only under classes they teach')
  const published = await fetch(`${base}/videos/${lesson.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"published":true,"title":" Linear equations ","subjectId":"mathematics","grade":9}' })
  const filed = await published.json() as VideoLesson
  assert.equal(filed.title, 'Linear equations')
  assert.deepEqual([filed.subject, filed.subjectId, filed.grade], ['Mathematics', 'mathematics', 9])
  assert.deepEqual((await (await karthik(`${base}/videos`)).json() as VideoLesson[]).map((item) => item.id), [lesson.id], 'A Class 9 student sees it')
  assert.equal((await karthik(`${base}/videos/${lesson.id}/media`, { headers: { range: 'bytes=0-9' } })).status, 206)
  assert.equal((await priya(`${base}/videos/${lesson.id}`)).status, 404, 'A Class 5 student does not')
  assert.equal((await priya(`${base}/videos/${lesson.id}/frames/${lesson.frames[0].id}.jpg`)).status, 404)
  assert.deepEqual(await (await senthil(`${base}/videos`)).json(), [], 'A science teacher does not see a mathematics video')
  assert.equal((await senthil(`${base}/videos/${lesson.id}`, { method: 'DELETE' })).status, 404)
  assert.equal((await karthik(`${base}/videos/${lesson.id}`, { method: 'DELETE' })).status, 403, 'Students cannot change videos')
  assert.equal((await upload(karthik, base, video)).status, 403, 'Students cannot upload')
  assert.equal((await globalThis.fetch(`${base}/videos`)).status, 401, 'Signed-out requests are refused')
  const invalid = await fetch(`${base}/videos/${lesson.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"status":"ready"}' })
  assert.equal(invalid.status, 400)
  const foreign = await fetch(`${base}/videos/${lesson.id}`, { method: 'DELETE', headers: { origin: 'https://example.com' } })
  assert.equal(foreign.status, 403)
  assert.equal((await fetch(`${base}/videos/${lesson.id}/frames/../lesson.json`)).status, 404)

  const removed = await fetch(`${base}/videos/${lesson.id}`, { method: 'DELETE' })
  assert.equal(removed.status, 204)
  await assert.rejects(stat(path.join(directory, 'videos', lesson.id)))
  assert.equal((await fetch(`${base}/videos/${lesson.id}`)).status, 404)
})

test('a notice saved before an AI key was added tells the teacher to create AI notes once AI is on', () => {
  const old = 'AI explanations are off because the server has no ANTHROPIC_API_KEY. Students can still ask about what the teacher said.'
  for (const notice of [old, noTutorNotice]) {
    assert.equal(noAiNoticeText(notice, true, false), 'This video was processed before AI was switched on. Select Create AI notes to add its study notes.')
    assert.match(noAiNoticeText(notice, false, false) ?? '', /^AI explanations are off because the server has no AI provider\. Add a free GEMINI_API_KEY/)
    assert.equal(noAiNoticeText(notice, null, false), '', 'Nothing is said until the server says whether AI is on')
    // Tamil, apart from AI and the names of settings.
    for (const ai of [true, false]) assert.doesNotMatch(noAiNoticeText(notice, ai, true)!.replace(/\bAI\b|[A-Z]+(?:_[A-Z]+)+/g, ''), /[A-Za-z]/)
  }
  assert.equal(noAiNoticeText('The AI notes could not be created. Students can still ask about what the teacher said.', true, false), null)
})

test('without the AI tutor, or when it fails, answers quote the teacher', async (t) => {
  const { base, video, fetch } = await server(t, null)
  const status = await (await fetch(`${base}/tutor`)).json()
  assert.equal(status.ai, false)
  const lesson = await ready(fetch, base, (await (await upload(fetch, base, video, 'title=Algebra&subjectId=mathematics&grade=9&language=en')).json()).id)
  assert.equal(lesson.title, 'Algebra')
  assert.deepEqual([lesson.subject, lesson.grade], ['Mathematics', 9])
  assert.equal(lesson.notes, undefined)
  assert.match(lesson.notice ?? '', /ANTHROPIC_API_KEY/)
  const answer = await (await fetch(`${base}/videos/${lesson.id}/ask`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: 'what does x equal', language: 'en' }),
  })).json()
  assert.equal(answer.momentMs, 4000, 'The quotation starts one line before the best match')
  assert.equal(answer.source, 'teacher')

  const broken = await server(t, fakeTutor([], true))
  const second = await ready(broken.fetch, broken.base, (await (await upload(broken.fetch, broken.base, broken.video)).json()).id)
  const fallback = await (await broken.fetch(`${broken.base}/videos/${second.id}/ask`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: 'what does x equal', language: 'en' }),
  })).json()
  assert.match(fallback.speech, /^I cannot reach my explanation service right now\. At 4 seconds/)
})

test('uploads are checked before processing', async (t) => {
  const { base, directory, fetch } = await server(t, null)
  assert.equal((await fetch(`${base}/videos`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'hello' })).status, 415)
  assert.equal((await fetch(`${base}/videos`, { method: 'POST', headers: { 'content-type': 'video/mp4' } })).status, 400)
  const notVideo = await fetch(`${base}/videos`, { method: 'POST', headers: { 'content-type': 'video/mp4' }, body: 'not really a video' })
  const failed = await ready(fetch, base, (await notVideo.json()).id)
  assert.equal(failed.status, 'failed')
  assert.match(failed.error ?? '', /^Processing stopped while reading the video/)
  assert.equal((await fetch(`${base}/videos/${failed.id}/ask`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: 'hi', language: 'en' }),
  })).status, 409)
  assert.equal((await fetch(`${base}/videos/v-missing00`)).status, 404)
  assert.equal((await fetch(`${base}/videos/../../etc`)).status, 404)
  assert.ok(directory)
})
