import assert from 'node:assert/strict'
import test from 'node:test'
import Anthropic from '@anthropic-ai/sdk'
import { geminiTutor, geminiWaits } from '../server/video/gemini'
import { ollamaTutor } from '../server/video/ollama'
import { chooseTutor } from '../server/video/providers'
import { claudeTutor, TutorError } from '../server/video/tutor'
import type { VideoLesson } from '../src/core'

// The real SDK runs against a scripted network, so the requests and the parsing of replies are checked
// without an API key. The live model is not called.
interface Sent { url: string; beta: string; body: any }

function scripted(replyText: string, stopReason = 'end_turn') {
  const sent: Sent[] = []
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body))
    sent.push({ url: String(url), beta: new Headers(init?.headers).get('anthropic-beta') ?? '', body })
    const message = {
      id: 'msg_test', type: 'message', role: 'assistant', model: body.model, stop_sequence: null,
      content: [{ type: 'text', text: replyText }], stop_reason: stopReason, usage: { input_tokens: 10, output_tokens: 20 },
    }
    if (!body.stream) return new Response(JSON.stringify(message), { headers: { 'content-type': 'application/json' } })
    const events = [
      ['message_start', { type: 'message_start', message: { ...message, content: [], stop_reason: null } }],
      ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
      ...[replyText.slice(0, 40), replyText.slice(40)].map((text) => ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }]),
      ['content_block_stop', { type: 'content_block_stop', index: 0 }],
      ['message_delta', { type: 'message_delta', delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 20 } }],
      ['message_stop', { type: 'message_stop' }],
    ]
    const stream = events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('')
    return new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
  }
  return { sent, client: new Anthropic({ apiKey: 'test-key', fetch, maxRetries: 0 }) }
}

const lesson: VideoLesson = {
  id: 'v-abcdef123456', title: '', subject: '', language: 'en', createdAt: '2026-12-10T00:00:00.000Z', published: false,
  status: 'processing', progress: 0, durationMs: 60_000, bytes: 1, mime: 'video/mp4',
  frames: [{ id: 'f01', at: 2000, width: 320, height: 180 }, { id: 'f02', at: 40_000, width: 320, height: 180 }],
  transcript: [{ start: 1000, end: 5000, text: 'We subtract 7 from both sides.' }],
}
const photo = (id: string) => ({ frame: lesson.frames.find((frame) => frame.id === id)!, jpeg: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) })

test('lesson notes are requested with every board photo and the transcript, streamed, and parsed', async () => {
  const notes = {
    title: 'Linear equations', subject: 'Mathematics', summary: 's', summaryTa: 'ச',
    sections: [
      { startSeconds: 30, endSeconds: 90, title: 'Second', titleTa: 'இரண்டு', teacherSaid: '', board: 'x = 5', frameId: 'f02', explanation: '' },
      { startSeconds: 0, endSeconds: 30, title: 'First', titleTa: 'ஒன்று', teacherSaid: '', board: '3x + 7 = 22', frameId: 'f09', explanation: '' },
    ],
    concepts: [], gaps: [], questions: { en: [], ta: [] },
  }
  const { sent, client } = scripted(JSON.stringify(notes))
  const result = await claudeTutor(client).understand(lesson, [photo('f01'), photo('f02')])
  const { body, beta, url } = sent[0]
  assert.match(url, /\/v1\/messages/)
  assert.equal(body.model, 'claude-opus-5-5')
  assert.equal(body.stream, true)
  assert.equal(body.fallbacks, 'default')
  assert.match(beta, /server-side-fallback-2026-07-01/)
  assert.equal(body.output_config.effort, 'high')
  assert.equal(body.output_config.format.type, 'json_schema')
  assert.ok(body.output_config.format.schema.properties.sections)
  const content = body.messages[0].content
  assert.equal(content.filter((block: { type: string }) => block.type === 'image').length, 2)
  assert.ok(content.some((block: { text?: string }) => block.text === 'Frame f02 at 00:40'))
  assert.match(content[content.length - 1].text, /\[00:01–00:05\] We subtract 7 from both sides\./)
  assert.deepEqual(result.sections.map((section) => [section.title, section.start, section.end, section.frameId]),
    [['First', 0, 30_000, ''], ['Second', 30_000, 60_000, 'f02']], 'Parts are in time order, inside the video, with real frames')
})

test('a spoken question sends the cached class material, the history and the board on screen', async () => {
  const ready = { ...lesson, title: 'Algebra', status: 'ready' as const }
  const { sent, client } = scripted(JSON.stringify({ speech: 'இரு பக்கமும் 7 கழிக்கிறோம்.', display: '3x = 22 − 7', source: 'teacher', momentSeconds: 4.5 }))
  const reply = await claudeTutor(client).answer(ready, {
    question: 'ஏன் 7 கழிக்கிறோம்?', language: 'ta', atMs: 41_000,
    history: [{ role: 'tutor', text: 'Hello' }, { role: 'student', text: 'What is x?' }, { role: 'tutor', text: 'x is 5.' }],
  }, photo('f02'))
  assert.deepEqual(reply, { speech: 'இரு பக்கமும் 7 கழிக்கிறோம்.', display: '3x = 22 − 7', source: 'teacher', momentMs: 4500 })
  const { body } = sent[0]
  assert.equal(body.stream, undefined)
  assert.equal(body.output_config.effort, 'low')
  assert.deepEqual(Object.keys(body.output_config.format.schema.properties).sort(), ['display', 'momentSeconds', 'source', 'speech'])
  const [material, ...rest] = body.messages
  assert.equal(material.role, 'user')
  assert.deepEqual(material.content[0].cache_control, { type: 'ephemeral' })
  assert.match(material.content[0].text, /Class video: "Algebra"/)
  assert.deepEqual(rest.slice(0, 3).map((message: { role: string }) => message.role), ['assistant', 'user', 'assistant'])
  const question = rest[rest.length - 1]
  assert.equal(question.content[0].type, 'image')
  assert.match(question.content[1].text, /^The student is at 00:41 in the video\. The board on their screen is attached\. Answer in Tamil\.\n\nStudent: ஏன் 7 கழிக்கிறோம்\?$/)
  assert.match(body.system, /Never claim the teacher said something that is not in the transcript/)
})

test('answers without a moment, refusals and malformed replies are handled', async () => {
  const none = scripted(JSON.stringify({ speech: 'Let us try a quiz.', display: 'Quiz', source: 'tutor', momentSeconds: -1 }))
  assert.equal((await claudeTutor(none.client).answer(lesson, { question: 'quiz me', language: 'en', history: [] })).momentMs, null)
  // A refusal or an unreadable reply rejects, and the server then quotes the teacher instead.
  const refused = scripted('', 'refusal')
  await assert.rejects(claudeTutor(refused.client).answer(lesson, { question: 'x', language: 'en', history: [] }))
  const cut = scripted(JSON.stringify({ speech: 'Partial', display: '', source: 'tutor', momentSeconds: -1 }), 'max_tokens')
  await assert.rejects(claudeTutor(cut.client).answer(lesson, { question: 'x', language: 'en', history: [] }), TutorError)
  const broken = scripted('not json')
  await assert.rejects(claudeTutor(broken.client).answer(lesson, { question: 'x', language: 'en', history: [] }))
})

// Gemini (free tier) and Ollama (local) receive the same instructions and return the same reply format.
function scriptedHttp(replies: { status: number; body: unknown }[]) {
  const sent: { url: string; headers: Headers; body: any }[] = []
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) })
    const next = replies.shift() ?? { status: 500, body: { error: { message: 'No scripted reply' } } }
    return new Response(JSON.stringify(next.body), { status: next.status, headers: { 'content-type': 'application/json' } })
  }
  return { sent, fetch: fetch as typeof globalThis.fetch }
}
const geminiText = (value: unknown) => ({ status: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] }, finishReason: 'STOP' }] } })
const spokenReply = { speech: 'We subtract seven.', display: 'Subtract 7.', source: 'teacher', momentSeconds: 2 }

test('Gemini answers with the class material, alternating turns, the board photo and a JSON schema', async () => {
  const { sent, fetch } = scriptedHttp([geminiText(spokenReply)])
  const reply = await geminiTutor('free-key', fetch).answer(lesson, {
    question: 'Why seven?', language: 'en', atMs: 41_000,
    history: [{ role: 'student', text: 'Hi' }, { role: 'tutor', text: 'Hello' }, { role: 'student', text: 'What is x?' }],
  }, photo('f02'))
  assert.deepEqual(reply, { speech: 'We subtract seven.', display: 'Subtract 7.', source: 'teacher', momentMs: 2000 })
  const { url, headers, body } = sent[0]
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent')
  assert.equal(headers.get('x-goog-api-key'), 'free-key')
  assert.match(body.systemInstruction.parts[0].text, /Never claim the teacher said something/)
  assert.deepEqual(body.contents.map((content: { role: string }) => content.role), ['user', 'model', 'user'], 'Turns alternate')
  assert.match(body.contents[0].parts[0].text, /<transcript>/)
  const last = body.contents[2].parts
  assert.equal(last[last.length - 2].inline_data.mime_type, 'image/jpeg')
  assert.match(last[last.length - 1].text, /Student: Why seven\?$/)
  assert.equal(body.generationConfig.responseMimeType, 'application/json')
  assert.deepEqual(Object.keys(body.generationConfig.responseJsonSchema.properties).sort(), ['display', 'momentSeconds', 'source', 'speech'])
  assert.equal(body.generationConfig.responseJsonSchema.$schema, undefined)
})

test('Gemini moves to another free model when one is missing or out of quota, and remembers the one that worked', async () => {
  const { sent, fetch } = scriptedHttp([
    { status: 404, body: { error: { message: 'models/gemini-3.8-flash is not found' } } },
    { status: 429, body: { error: { message: 'Quota exceeded' } } },
    { status: 400, body: { error: { message: 'Invalid JSON payload: responseJsonSchema is not supported' } } },
    geminiText(spokenReply),
    geminiText({ ...spokenReply, momentSeconds: -1 }),
  ])
  const tutor = geminiTutor('free-key', fetch)
  await tutor.answer(lesson, { question: 'x', language: 'en', history: [] })
  assert.deepEqual(sent.map((item) => [item.url.split('/models/')[1], Boolean(item.body.generationConfig.responseJsonSchema)]), [
    ['gemini-3.8-flash:generateContent', true], ['gemini-4-hydrogen:generateContent', true],
    ['gemini-3.5-flash-lite:generateContent', true], ['gemini-3.5-flash-lite:generateContent', false],
  ])
  assert.equal(tutor.model?.(), 'gemini-3.5-flash-lite')
  assert.equal((await tutor.answer(lesson, { question: 'x', language: 'en', history: [] })).momentMs, null)
  assert.match(sent[4].url, /gemini-3\.5-flash-lite/, 'The working model is tried first next time')
  const rejected = scriptedHttp([{ status: 403, body: { error: { message: 'API key not valid' } } }])
  await assert.rejects(geminiTutor('bad', rejected.fetch).answer(lesson, { question: 'x', language: 'en', history: [] }), /rejected the API key/)
  assert.equal(rejected.sent.length, 1)
})

test('a Gemini model that does not reply in time gives way to the next one, so a student waits at most 15 seconds a model', async () => {
  assert.deepEqual(geminiWaits, { answerMs: 15_000, notesMs: 5 * 60_000 }, 'Study notes keep a longer wait')
  const tried: string[] = []
  // Each scripted model hangs until its wait ends, cannot be reached, starts a reply that never finishes, or answers.
  const models: ('hangs' | 'unreachable' | 'unfinished' | 'answers')[] = []
  const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    tried.push(String(url).split('/models/')[1].replace(':generateContent', ''))
    const signal = init!.signal!
    const model = models.shift() ?? 'hangs'
    if (model === 'unreachable') throw new TypeError('fetch failed')
    // The wait's own timer does not keep Node running; a real request's open connection does, so a timer stands in for it.
    const connection = () => {
      const open = setTimeout(() => undefined, 10_000)
      signal.addEventListener('abort', () => clearTimeout(open))
    }
    if (model === 'hangs') {
      connection()
      return new Promise<Response>((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
    }
    const headers = { 'content-type': 'application/json' }
    if (model === 'unfinished') {
      connection()
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"candidates": ['))
          signal.addEventListener('abort', () => controller.error(signal.reason))
        },
      }), { status: 200, headers })
    }
    return new Response(JSON.stringify(geminiText(spokenReply).body), { status: 200, headers })
  }) as typeof globalThis.fetch
  const waits = { answerMs: 40, notesMs: 40 }
  const ask = (tutor: ReturnType<typeof geminiTutor>) => tutor.answer(lesson, { question: 'x', language: 'en', history: [] })

  models.push('hangs', 'unreachable', 'answers')
  const tutor = geminiTutor('free-key', fetch, waits)
  assert.equal((await ask(tutor)).speech, 'We subtract seven.')
  assert.deepEqual(tried, ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'])
  assert.equal(tutor.model?.(), 'gemini-3.5-flash-lite', 'The model that answered is tried first next time')

  tried.length = 0
  models.push('unfinished', 'answers')
  assert.equal((await ask(geminiTutor('free-key', fetch, waits))).speech, 'We subtract seven.')
  assert.deepEqual(tried, ['gemini-3.8-flash', 'gemini-4-hydrogen'], 'A reply that never finishes counts as no reply')

  tried.length = 0
  await assert.rejects(ask(geminiTutor('free-key', fetch, waits)), /did not reply within/)
  assert.deepEqual(tried, ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'], 'Each model is tried once when none replies')
})

test('Gemini notes include every board photo, and Ollama sends a few photos and drops them for text-only models', async () => {
  const notes = { title: 'T', subject: 'S', summary: '', summaryTa: '', sections: [{ startSeconds: 0, endSeconds: 10, title: 'A', titleTa: 'அ', teacherSaid: '', board: '', frameId: 'f01', explanation: '' }], concepts: [], gaps: [], questions: { en: [], ta: [] } }
  const gemini = scriptedHttp([geminiText(notes)])
  const result = await geminiTutor('k', gemini.fetch).understand(lesson, [photo('f01'), photo('f02')])
  assert.equal(result.sections[0].frameId, 'f01')
  assert.equal(gemini.sent[0].body.contents[0].parts.filter((part: { inline_data?: unknown }) => part.inline_data).length, 2)

  const many = Array.from({ length: 10 }, (_, index) => ({ frame: { id: 'f' + index, at: index * 1000, width: 1, height: 1 }, jpeg: Buffer.from([1]) }))
  const local = scriptedHttp([{ status: 200, body: { message: { content: JSON.stringify(notes) } } }])
  await ollamaTutor('http://127.0.0.1:11434/', 'gemma3', local.fetch).understand(lesson, many)
  assert.equal(local.sent[0].url, 'http://127.0.0.1:11434/api/chat')
  assert.equal(local.sent[0].body.stream, false)
  assert.equal(local.sent[0].body.messages[1].images.length, 6, 'A local model gets six evenly spaced boards')
  assert.ok(local.sent[0].body.format.properties.sections)

  const textOnly = scriptedHttp([
    { status: 500, body: { error: 'this model does not support images' } },
    { status: 200, body: { message: { content: '```json\n' + JSON.stringify(spokenReply) + '\n```' } } },
  ])
  const reply = await ollamaTutor('http://localhost:11434', 'llama3.2', textOnly.fetch).answer(lesson, { question: 'x', language: 'ta', history: [{ role: 'tutor', text: 'வணக்கம்' }] }, photo('f01'))
  assert.equal(reply.speech, 'We subtract seven.')
  assert.deepEqual(textOnly.sent[0].body.messages.map((message: { role: string }) => message.role), ['system', 'user', 'assistant', 'user'])
  assert.equal(textOnly.sent[0].body.messages[3].images.length, 1)
  assert.equal(textOnly.sent[1].body.messages[3].images, undefined, 'The retry sends words only')
})

test('the environment chooses the AI provider', () => {
  const saved = process.env.ANTHROPIC_API_KEY
  try {
    delete process.env.ANTHROPIC_API_KEY
    assert.equal(chooseTutor({}), null)
    assert.equal(chooseTutor({ GEMINI_API_KEY: 'g' })?.provider, 'Gemini')
    assert.equal(chooseTutor({ OLLAMA_MODEL: 'gemma3' })?.model?.(), 'gemma3')
    process.env.ANTHROPIC_API_KEY = 'test-key'
    assert.equal(chooseTutor({ ANTHROPIC_API_KEY: 'a', GEMINI_API_KEY: 'g' })?.provider, 'Claude', 'Claude first when both keys exist')
    assert.equal(chooseTutor({ ANTHROPIC_API_KEY: 'a', GEMINI_API_KEY: 'g', AI_PROVIDER: 'gemini' })?.provider, 'Gemini')
    assert.equal(chooseTutor({ GEMINI_API_KEY: 'g', AI_PROVIDER: 'off' }), null)
  } finally {
    if (saved === undefined) delete process.env.ANTHROPIC_API_KEY
    else process.env.ANTHROPIC_API_KEY = saved
  }
})
