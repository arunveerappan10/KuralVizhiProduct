// Teacher Studio with "Write maths on the board as I speak": scripted speech writes equations and text,
// "undo" removes the last writing, and the saved explanation links to what was written.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { signIn } from './session.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const base = new URL(process.env.TEST_BASE_URL || 'http://localhost:3000')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use a local test server')
const title = 'Fictional dictation lesson ' + Date.now()
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ['microphone'] })
await signIn(context, 'teacher-kavitha')
// Continuous recognition that delivers each queued phrase as a final result while capture runs.
await context.addInitScript(() => {
  window.speechTest = { phrases: [] }
  class Recognizer {
    start() {
      const phrases = window.speechTest.phrases.splice(0)
      const results = []
      const next = () => {
        if (this.stopped || !phrases.length) return
        results.push(Object.assign([{ transcript: phrases.shift() }], { isFinal: true }))
        this.onresult?.({ resultIndex: results.length - 1, results })
        setTimeout(next, 150)
      }
      setTimeout(next, 200)
    }
    stop() {
      this.stopped = true
      setTimeout(() => this.onend?.(), 20)
    }
    abort() { this.stopped = true }
  }
  Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: Recognizer })
})
const page = await context.newPage()
page.setDefaultTimeout(10000)
const errors = []
page.on('pageerror', error => errors.push(error.message))
const dialog = page.getByRole('dialog')
const button = (name, exact = true) => page.getByRole('button', { name, exact })
const boardObject = label => page.locator('.ts-board-area').getByRole('button', { name: label, exact: true })

try {
  await page.goto(new URL('/#/teacher', base).href)
  await page.getByRole('heading', { name: 'Teacher Studio', exact: true }).waitFor()
  await button('New lesson').click()
  await dialog.getByLabel('Lesson title').fill(title)
  await dialog.getByLabel('Subject').fill('Mathematics')
  await dialog.getByRole('button', { name: 'Create lesson', exact: true }).click()
  await page.getByRole('heading', { name: title, exact: true }).waitFor()

  const option = page.getByLabel(/Write maths on the board as I speak/)
  assert.equal(await option.isChecked(), false, 'Writing by voice is off until the teacher turns it on')
  await option.check()
  await page.getByLabel(/I consent to microphone capture/).check()
  await page.evaluate(() => window.speechTest.phrases.push(
    'Today we solve one plus two equals three', 'write Pythagoras theorem', 'undo', 'and then x is 5'))
  await button('Start capture').click()
  await boardObject('1 + 2 = 3').waitFor()
  await boardObject('x = 5').waitFor()
  await page.locator('.ts-studio-foot').getByText('Wrote x = 5 on the board.').waitFor()
  assert.equal(await boardObject('Pythagoras theorem').count(), 0, '“Undo” removed the written text')
  await button('Stop capture').click()
  const transcript = page.getByLabel('Explanation transcript', { exact: false })
  await page.waitForFunction(() => document.querySelector('#ts-transcript')?.value.includes('x is 5'))
  assert.equal(await transcript.inputValue(), 'Today we solve one plus two equals three and then x is 5',
    'Board instructions stay out of the explanation')
  console.log('PASS · spoken maths is written on the board, “write” adds text, “undo” removes it, and instructions stay out of the transcript')

  await button('Add explanation').click()
  await page.locator('.ts-save-state').filter({ hasText: 'Saved locally' }).waitFor()
  const lessons = await (await context.request.get(new URL('/api/lessons', base).href)).json()
  const lesson = lessons.find(item => item.title === title)
  const written = lesson.snapshots[lesson.snapshots.length - 1].objects
  assert.deepEqual(written.map(object => [object.type, object.label]), [['equation', '1 + 2 = 3'], ['equation', 'x = 5']])
  const binding = lesson.bindings[0]
  assert.equal(binding.status, 'confirmed')
  assert.equal(binding.objectId, written.find(object => object.label === 'x = 5').id, 'The explanation links to the last writing')
  console.log('PASS · the saved explanation is linked to the equation the teacher wrote by voice')

  await option.uncheck()
  await page.evaluate(() => window.speechTest.phrases.push('two plus two equals four'))
  await button('Start capture').click()
  await page.waitForFunction(() => document.querySelector('#ts-transcript')?.value.includes('two plus two'))
  assert.equal(await boardObject('2 + 2 = 4').count(), 0, 'With the option off, speech is only transcribed')
  await button('Stop capture').click()
  await page.getByLabel('Preview recorded explanation').waitFor()
  await button('Discard unsaved explanation').click()
  await dialog.getByRole('button', { name: 'Discard' }).click()
  console.log('PASS · with the option off, speech is transcribed but nothing is written')

  await button('Delete lesson').click()
  await dialog.getByRole('button', { name: 'Delete lesson' }).click()
  await page.locator('.ts-studio-foot').getByText('Lesson deleted.').waitFor()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
