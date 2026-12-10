import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { setTimeout as pause } from 'node:timers/promises'
import { signIn } from './session.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const base = new URL(process.env.TEST_BASE_URL || 'http://localhost:3000')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use a local test server')
// Chromium's synthetic devices supply every sample. No live service processes speech.
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
const errors = []
const context = await browser.newContext({ permissions: ['microphone'] })
await signIn(context, 'teacher-kavitha')
await context.addInitScript(() => {
  const openDevice = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  window.voiceTest = { attempts: 0, tracks: [], mode: 'normal' }
  const test = window.voiceTest
  navigator.mediaDevices.getUserMedia = async options => {
    test.attempts++
    if (test.mode === 'denied') throw new DOMException('Denied by test device', 'NotAllowedError')
    const stream = await openDevice(options)
    test.tracks.push(...stream.getTracks())
    if (test.mode === 'pending') await new Promise(resolve => { test.grant = resolve })
    return stream
  }
  class Recognizer {
    constructor() {
      if (test.mode === 'service-unavailable') throw new Error('Recognition service unavailable')
      test.recognizer = this
    }
    start() {}
    stop() { queueMicrotask(() => this.onend?.()) }
    abort() {}
  }
  Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: Recognizer })
  Object.defineProperty(window, 'webkitSpeechRecognition', { configurable: true, value: undefined })
  window.speechSynthesis.getVoices = () => test.voices || []
  window.speechSynthesis.speak = speech => { test.utterance = speech }
  window.speechSynthesis.cancel = () => {}
})
const page = await context.newPage()
page.on('pageerror', e => errors.push(e.message))
page.setDefaultTimeout(6000)
const button = name => page.getByRole('button', { name, exact: true })
const question = page.locator('.sw-question-form textarea')
const teacherText = page.getByLabel('Explanation transcript', { exact: false })
const agreement = page.getByRole('dialog', { name: 'Record your voice for this lesson?' })
const mode = name => page.evaluate(value => { window.voiceTest.mode = value }, name)
const go = route => page.goto(new URL('/#/' + route, base).href)
const group = name => console.log('PASS · ' + name)
const endSpeech = () => page.evaluate(() => window.voiceTest.utterance?.onend?.())
const clearRecognizer = () => page.evaluate(() => { window.voiceTest.recognizer = null })
const nextRecognizer = () => page.waitForFunction(() => window.voiceTest.recognizer)

try {
  await go('student/demo-linear')
  await mode('service-unavailable')
  await button('Start talking').click()
  await endSpeech()
  await page.getByText(/microphone could not start/i).waitFor()
  await button('Start talking').waitFor()
  await question.fill('Which number was moved?')
  await button('Submit question').click()
  await page.locator('.sw-evidence blockquote').filter({ hasText: 'Move this number to the other side.' }).waitFor()
  group('an unavailable recognition constructor ends hands-free mode and leaves typed questions usable')

  await mode('normal')
  for (const error of ['not-allowed', 'network']) {
    await clearRecognizer()
    await button('Start talking').click()
    await nextRecognizer()
    await page.evaluate(error => { window.voiceTest.recognizer.onerror({ error }) }, error)
    await page.getByText(error === 'network' ? /speech input could not finish/i : /microphone access was denied/i).waitFor()
    await button('Start talking').waitFor()
  }
  await clearRecognizer()
  await button('Start talking').click()
  await nextRecognizer()
  await page.evaluate(() => {
    const test = window.voiceTest
    test.lateResult = test.recognizer.onresult
    test.lateEnd = test.recognizer.onend
  })
  await button('Stop talking').click()
  await clearRecognizer()
  await button('Start talking').click()
  await nextRecognizer()
  await page.evaluate(() => {
    const test = window.voiceTest
    test.lateResult({ results: [[{ transcript: 'old service callback' }]] })
    test.lateEnd()
  })
  assert.notEqual(await question.inputValue(), 'old service callback')
  await button('Stop talking').waitFor()
  await page.evaluate(() => {
    const test = window.voiceTest
    const active = test.recognizer
    test.recognizer = null
    active.onresult({ results: [[{ transcript: 'Why did the teacher subtract seven?' }]] })
    active.onend()
  })
  await page.locator('.sw-evidence blockquote').filter({ hasText: /Subtract seven from both sides/ }).waitFor()
  await page.waitForFunction(() => window.voiceTest.utterance?.text === 'The referenced board object is 7.')
  assert.equal(await page.evaluate(() => window.voiceTest.recognizer), null, 'The microphone stays closed while the answer is spoken')
  await endSpeech()
  await nextRecognizer()
  await button('Stop talking').click()
  group('denied permission, network failure, stale callbacks, and a spoken question answered aloud before listening resumes')

  await button('Read aloud').click()
  await page.evaluate(() => { window.voiceTest.lateSpeechEnd = window.voiceTest.utterance.onend })
  await button('Stop reading').click()
  await button('Read again').click()
  await page.evaluate(() => window.voiceTest.lateSpeechEnd())
  await button('Stop reading').waitFor()
  await page.evaluate(() => window.voiceTest.utterance.onerror({ error: 'audio-busy' }))
  await page.getByText(/speech playback is unavailable/i).waitFor()
  await page.getByRole('button', { name: 'தமிழ்', exact: true }).last().click()
  await page.evaluate(() => { window.voiceTest.voices = [{ lang: 'en-US' }] })
  await button('உரக்க வாசி').click()
  await page.getByText(/தமிழ்க் குரல் கிடைக்கவில்லை/).waitFor()
  // The language choice persists, so restore English for the remaining English assertions.
  await page.getByRole('button', { name: 'English', exact: true }).last().click()
  group('read-aloud interruption, late synthesis events, playback errors and missing Tamil device voice')

  await go('teacher')
  await page.getByRole('heading', { name: 'Teacher Studio', exact: true }).waitFor()
  // Recording asks for the teacher's agreement first, and nothing records if they cancel.
  await button('Start capture').click()
  await agreement.getByRole('button', { name: 'Cancel', exact: true }).click()
  assert.equal(await page.evaluate(() => window.voiceTest.attempts), 0)
  await mode('denied')
  await button('Start capture').click()
  await agreement.getByRole('button', { name: 'Allow and start', exact: true }).click()
  await page.getByText(/microphone access was declined/i).waitFor()
  await teacherText.fill('Typed explanation after permission denial.')
  assert.ok(await button('Add explanation').isEnabled())
  await button('Discard unsaved explanation').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Discard', exact: true }).click()
  await mode('pending')
  await button('Start capture').click()
  await page.waitForFunction(() => typeof window.voiceTest.grant === 'function')
  await button('Cancel microphone request').click()
  await page.evaluate(() => window.voiceTest.grant())
  await page.waitForFunction(() => window.voiceTest.tracks.every(track => track.readyState === 'ended'))
  group('teacher consent gating, denied access, typed draft disposal and delayed permission cleanup')

  await mode('service-unavailable')
  await button('Start capture').click()
  await button('Stop capture').waitFor()
  await pause(650)
  await button('Stop capture').click()
  await page.getByLabel('Preview recorded explanation').waitFor()
  await teacherText.fill('Synthetic recording with typed fallback.')
  assert.ok(await button('Add explanation').isEnabled())
  await button('Discard unsaved explanation').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Discard', exact: true }).click()
  group('a failed speech service constructor preserves the teacher audio recorder and editable transcript')

  await mode('normal')
  await button('Start capture').click()
  await button('Stop capture').waitFor()
  await page.evaluate(() => {
    const r = window.voiceTest.recognizer
    r.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'Point to this angle.' } }] })
    r.onerror({ error: 'network' })
  })
  await page.getByText(/live transcription is unavailable/i).waitFor()
  await pause(600)
  await button('Stop capture').click()
  await page.getByLabel('Preview recorded explanation').waitFor()
  assert.equal(await teacherText.inputValue(), 'Point to this angle.')
  await page.waitForFunction(() => window.voiceTest.tracks.every(track => track.readyState === 'ended'))
  group('service interruption retains final teacher words and recorded audio and releases microphone tracks')

  await context.addInitScript(() => {
    for (const name of ['MediaRecorder', 'SpeechRecognition', 'webkitSpeechRecognition']) {
      Object.defineProperty(window, name, { configurable: true, value: undefined })
    }
  })
  await page.reload()
  await page.getByText(/voice capture is unavailable in this browser/i).waitFor()
  await teacherText.fill('Offline typed explanation.')
  assert.ok(await button('Add explanation').isEnabled())
  await go('student/demo-linear')
  await page.getByText('Voice input unavailable').waitFor()
  await context.setOffline(true)
  await question.fill('Which number was moved?')
  await button('Submit question').click()
  await page.locator('.sw-evidence blockquote').filter({ hasText: 'Move this number to the other side.' }).waitFor()
  group('unsupported recording and recognition APIs, teacher text fallback, loaded-lesson offline retrieval')
  assert.deepEqual(errors, [], 'No uncaught browser exceptions')
} finally {
  await context.close()
  await browser.close()
}
