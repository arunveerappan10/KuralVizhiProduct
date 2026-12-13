// Teacher Studio by voice. With "Write maths on the board as I speak", scripted speech writes equations and text,
// "undo" removes the last writing, and the saved explanation links to what was written. The Voice button on the board
// does the same, shows the words under the board, saves what was said when the teacher stops, and carries on past
// the 30-second clip limit. "Write" writes a whole sentence, "draw" draws a labelled shape, and "write the area" writes
// its formula and works it out.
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
// Time flows normally, and the test can jump past the clip limit.
await context.clock.install()
// Continuous recognition that delivers the phrases queued before it starts, each as a final result.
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
const footer = page.locator('.ts-studio-foot')
const strip = page.locator('.ts-voice-strip')
const say = (...phrases) => page.evaluate(items => window.speechTest.phrases.push(...items), phrases)
const savedLesson = async () => {
  await page.locator('.ts-save-state').filter({ hasText: 'Saved locally' }).waitFor()
  const lessons = await (await context.request.get(new URL('/api/lessons', base).href)).json()
  return lessons.find(item => item.title === title)
}

try {
  await page.goto(new URL('/#/teacher', base).href)
  await page.getByRole('heading', { name: 'Teacher Studio', exact: true }).waitFor()
  assert.equal(await page.locator('.ts-clock').count(), 0, 'No clock runs until a recording starts')
  assert.ok(await button('Start capture').isEnabled(), 'Start capture works without ticking a box first')
  await button('New lesson').click()
  await dialog.getByText('Only the classes you teach are listed: 5, 9 and 10.').waitFor()
  await dialog.getByLabel('Lesson title').fill(title)
  await dialog.getByLabel('Class').selectOption('5')
  await dialog.getByRole('button', { name: 'Create lesson', exact: true }).click()
  await page.getByRole('heading', { name: title, exact: true }).waitFor()
  console.log('PASS · the studio shows no running clock, Start capture is ready, and the class list names the teacher’s classes')

  const option = page.getByLabel(/Write maths on the board as I speak/)
  assert.equal(await option.isChecked(), false, 'Writing by voice from the panel is off until the teacher turns it on')
  await option.check()
  await say('Today we solve one plus two equals three', 'write Pythagoras theorem', 'undo', 'and then x is 5')
  await button('Start capture').click()
  // Recording starts only after the teacher agrees, once for the lesson.
  await dialog.getByRole('heading', { name: 'Record your voice for this lesson?' }).waitFor()
  await dialog.getByRole('button', { name: 'Allow and start', exact: true }).click()
  await boardObject('1 + 2 = 3').waitFor()
  await page.locator('.ts-clock').getByText(/^00:0\d \/ 00:30$/).waitFor()
  await boardObject('x = 5').waitFor()
  await footer.getByText('Wrote x = 5 on the board.').waitFor()
  assert.equal(await boardObject('Pythagoras theorem').count(), 0, '“Undo” removed the written text')
  await button('Stop capture').click()
  const transcript = page.getByLabel('Explanation transcript', { exact: false })
  await page.waitForFunction(() => document.querySelector('#ts-transcript')?.value.includes('x is 5'))
  assert.equal(await transcript.inputValue(), 'Today we solve one plus two equals three and then x is 5',
    'Board instructions stay out of the explanation')
  console.log('PASS · after the teacher agrees, spoken maths is written on the board, “write” adds text, “undo” removes it, and instructions stay out of the transcript')

  await button('Add explanation').click()
  let lesson = await savedLesson()
  const written = lesson.snapshots[lesson.snapshots.length - 1].objects
  assert.deepEqual(written.map(object => [object.type, object.label]), [['equation', '1 + 2 = 3'], ['equation', 'x = 5']])
  const binding = lesson.bindings[0]
  assert.equal(binding.status, 'confirmed')
  assert.equal(binding.objectId, written.find(object => object.label === 'x = 5').id, 'The explanation links to the last writing')
  console.log('PASS · the saved explanation is linked to the equation the teacher wrote by voice')

  await option.uncheck()
  await say('two plus two equals four')
  await button('Start capture').click()
  await page.waitForFunction(() => document.querySelector('#ts-transcript')?.value.includes('two plus two'))
  assert.equal(await dialog.count(), 0, 'The teacher agrees once for each lesson')
  assert.equal(await boardObject('2 + 2 = 4').count(), 0, 'With the option off, speech in the panel is only transcribed')
  await button('Stop capture').click()
  await page.getByLabel('Preview recorded explanation').waitFor()
  assert.ok(await button('Record voice on the board').isDisabled(), 'A recording waiting to be added blocks a new one')
  await button('Discard unsaved explanation').click()
  await dialog.getByRole('button', { name: 'Discard' }).click()
  console.log('PASS · with the option off, speech in the panel is transcribed but nothing is written')

  // The Voice button on the board always writes on the board, shows the words, and saves them on Stop.
  await say('three x plus seven equals twenty two', 'we keep both sides balanced')
  await button('Record voice on the board').click()
  await boardObject('3x + 7 = 22').waitFor()
  await strip.getByText('we keep both sides balanced', { exact: false }).waitFor()
  await strip.getByText(/^Recording 00:0\d$/).waitFor()
  await button('Stop voice recording').click()
  await footer.getByText('Saved what you said to the lesson. Its board reference is below.').waitFor()
  await strip.waitFor({ state: 'detached' })
  assert.equal(await transcript.inputValue(), '', 'Nothing is left to add by hand')
  lesson = await savedLesson()
  const spoken = lesson.segments.find(segment => segment.text.includes('both sides balanced'))
  assert.ok(spoken, 'The board recording became an explanation')
  assert.match(spoken.audioUrl ?? '', /^data:audio\/(webm|ogg|mp4);base64,/, 'with its audio')
  const equation = lesson.snapshots[lesson.snapshots.length - 1].objects.find(object => object.label === '3x + 7 = 22')
  assert.equal(lesson.bindings.find(item => item.segmentId === spoken.id).objectId, equation.id, 'and linked to what was written')
  console.log('PASS · the Voice button on the board writes maths, shows the words under the board and saves the explanation on Stop')

  // "Write" writes the whole sentence over two lines, "draw" draws a labelled triangle, "write the area" works out its area
  // from the sides said, and "undo" removes a whole drawing.
  // Recognisers often hear "write" as "right", so the sentence is said that way.
  await say('Now right the sun rises in the east and sets in the west every single day', 'draw a triangle ABC with sides 3 cm, 4 cm and 5 cm',
    'write the area of the triangle', 'draw a circle with radius 5 cm', 'undo', 'this is how we label a triangle')
  await button('Record voice on the board').click()
  await boardObject('The sun rises in the east and sets in the').waitFor()
  await boardObject('west every single day').waitFor()
  await boardObject('Triangle ABC').waitFor()
  await boardObject('Area of triangle = ½ × b × h').waitFor()
  await boardObject('= ½ × 4 × 3 = 6 cm²').waitFor()
  await strip.getByText('this is how we label a triangle', { exact: false }).waitFor()
  assert.equal(await boardObject('Circle').count(), 0, '“Undo” removed the circle')
  assert.equal(await boardObject('r = 5 cm').count(), 0, 'and its label')
  for (const label of ['A', 'B', 'C', '3 cm', '4 cm', '5 cm']) assert.equal(await boardObject(label).count(), 1, 'The triangle is labelled ' + label)
  await button('Stop voice recording').click()
  await footer.getByText('Saved what you said to the lesson. Its board reference is below.').waitFor()
  lesson = await savedLesson()
  const labelling = lesson.segments.find(segment => segment.text.includes('label a triangle'))
  assert.equal(labelling.text, 'this is how we label a triangle', 'Requests to write and draw stay out of the explanation')
  const board = lesson.snapshots[lesson.snapshots.length - 1].objects
  const drawn = board.find(object => object.type === 'triangle')
  assert.equal(drawn.label, 'Triangle ABC')
  const area = board.find(object => object.label === 'Area of triangle = ½ × b × h')
  assert.equal(lesson.bindings.find(item => item.segmentId === labelling.id).objectId, area.id, 'The explanation links to the last writing, the area')
  assert.ok(!board.some(object => object.type === 'ellipse'), 'The circle was not saved')
  console.log('PASS · by voice, “write” writes the whole sentence, “draw” draws a labelled triangle, “write the area” works out its area, and “undo” removes the whole drawing')

  await say('first part of the class')
  await button('Record voice on the board').click()
  await strip.getByText('first part of the class').waitFor()
  await say('second part of the class')
  await page.clock.fastForward('00:31')
  await footer.getByText('Saved what you said to the lesson. Still recording.').waitFor()
  await strip.getByText('second part of the class').waitFor()
  await button('Stop voice recording').click()
  await footer.getByText('Saved what you said to the lesson. Its board reference is below.').waitFor()
  lesson = await savedLesson()
  const parts = lesson.segments.map(segment => segment.text)
  assert.ok(parts.includes('first part of the class') && parts.includes('second part of the class'), 'Each part is its own explanation')
  console.log('PASS · at the 30-second limit, a board recording saves the first part and carries on recording')

  await button('Record voice on the board').click()
  await strip.getByText('Speak now. Maths you say is written on the board.').waitFor()
  await button('Stop voice recording').click()
  await footer.getByText('Nothing was heard, so nothing was added.').waitFor()
  console.log('PASS · a board recording with no speech adds nothing')

  await button('Delete lesson').click()
  await dialog.getByRole('button', { name: 'Delete lesson' }).click()
  await footer.getByText(/^Deleted “.+”\.$/).waitFor()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
