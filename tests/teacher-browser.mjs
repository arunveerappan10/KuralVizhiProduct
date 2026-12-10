import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir } from 'node:fs/promises'
import { setTimeout as pause } from 'node:timers/promises'
import { signIn } from './session.mjs'

// Opt-in browser check against a running local installation. Use a synthetic
// microphone so the smoke test never opens a real teacher's microphone.
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const base = new URL(process.env.TEST_BASE_URL || 'http://localhost:3000')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use a local test server')
const title = 'Fictional algebra workshop ' + Date.now()
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ['microphone'] })
await signIn(context, 'teacher-kavitha')
await context.addInitScript(() => {
  for (const name of ['SpeechRecognition', 'webkitSpeechRecognition'])
    Object.defineProperty(window, name, { configurable: true, value: undefined })
})
const page = await context.newPage()
page.setDefaultTimeout(10000)
const errors = []
page.on('pageerror', error => errors.push(error.message))
const dialog = page.getByRole('dialog')
const button = (name, exact = true) => page.getByRole('button', { name, exact })
const board = page.locator('.ts-board-area')
const boardObject = label => board.getByRole('button', { name: label, exact: true })
const quote = page.getByLabel('Explanation transcript', { exact: false })
const records = page.locator('.ts-records')
let savedId

async function enterStudio() {
  await page.goto(new URL('/#/upload', base).href)
  await page.getByRole('link', { name: 'Teacher Studio', exact: true }).click()
  await page.getByRole('heading', { name: 'Teacher Studio', exact: true }).waitFor()
}

async function addObject(type, label) {
  await button('Add ' + type).click()
  await dialog.getByLabel('Board label').fill(label)
  await dialog.getByRole('button', { name: 'Add to board' }).click()
  await boardObject(label).waitFor()
}

async function saved() {
  await page.locator('.ts-save-state').filter({ hasText: 'Saved locally' }).waitFor()
}

try {
  await enterStudio()
  await button('New lesson').click()
  await dialog.getByLabel('Lesson title').fill(title)
  await dialog.getByLabel('Class').selectOption('9')
  assert.equal(await dialog.getByLabel('Subject').inputValue(), 'mathematics', 'A teacher of one subject has it chosen already')
  await dialog.getByRole('button', { name: 'Create lesson', exact: true }).click()
  await page.getByRole('heading', { name: title, exact: true }).waitFor()
  await saved()
  const list = await (await context.request.get(new URL('/api/lessons', base).href)).json()
  savedId = (Array.isArray(list) ? list : list.lessons).find(lesson => lesson.title === title)?.id
  assert.ok(savedId, 'Lesson persisted with a stable identifier')
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Studio fits a narrow viewport')
  await page.setViewportSize({ width: 1440, height: 1000 })

  await addObject('number', '7')
  await addObject('equation', '3x + 7 = 22')
  await quote.fill('Move this number to the other side.')
  await boardObject('7').focus()
  await page.keyboard.press('Enter')
  await button('Add explanation').click()
  await records.getByText('Bound', { exact: true }).waitFor()
  assert.equal(await records.getByRole('button', { name: '7', exact: true }).count(), 1)
  console.log('PASS · created lesson, authored board objects, and bound a pointed reference')

  await button('Start capture').click()
  await dialog.getByRole('button', { name: 'Allow and start', exact: true }).click()
  await button('Stop capture').waitFor()
  await boardObject('3x + 7 = 22').click()
  await pause(900)
  await button('Stop capture').click()
  await page.getByLabel('Preview recorded explanation').waitFor()
  await quote.fill('This equation keeps both sides in balance.')
  await button('Add explanation').click()
  const audio = records.getByLabel('Original teacher recording')
  await audio.waitFor()
  assert.match(await audio.getAttribute('src'), /^data:audio\/(webm|ogg|mp4);base64,/)
  assert.ok(await audio.evaluate(async element => {
    await element.play()
    const playing = !element.paused
    element.pause()
    return playing
  }), 'Saved microphone recording plays')
  console.log('PASS · recorded a synthetic microphone clip and saved it with a typed transcript')

  // This browser has no speech recognition, so a recording from the board waits for a typed transcript.
  await button('Record voice on the board').click()
  await page.locator('.ts-voice-strip').getByText(/^Recording/).waitFor()
  await pause(700)
  await button('Stop voice recording').click()
  await page.locator('.ts-studio-foot').getByText(/cannot turn speech into text/).waitFor()
  await page.getByLabel('Preview recorded explanation').waitFor()
  await button('Discard unsaved explanation').click()
  await dialog.getByRole('button', { name: 'Discard' }).click()
  console.log('PASS · without speech recognition, a recording from the board waits for a typed transcript')

  await quote.fill('Consider this item.')
  await boardObject('7').click()
  await boardObject('3x + 7 = 22').click()
  await button('Add explanation').click()
  const uncertain = records.locator('li').filter({ hasText: 'Consider this item.' })
  await uncertain.getByText('Needs review', { exact: true }).waitFor()
  await uncertain.getByRole('button', { name: 'Review binding' }).click()
  const numberId = await dialog.getByRole('option', { name: /^7 · number/ }).getAttribute('value')
  await dialog.getByLabel('Referenced object').selectOption(numberId)
  await dialog.getByRole('button', { name: 'Confirm binding' }).click()
  await uncertain.getByText('Confirmed by the teacher.').waitFor()
  console.log('PASS · competing gestures produced an unresolved reference, then teacher confirmation')

  await boardObject('7').click()
  await button('Edit selected object').click()
  await dialog.getByLabel('Board label').fill('9')
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await boardObject('9').waitFor()
  await button('Move selected object').click()
  await board.locator('svg.lesson-board').click({ position: { x: 60, y: 110 } })
  await addObject('shape', 'Right triangle ABC')
  await addObject('text', 'Solve for x')
  await saved()
  const authored = await (await context.request.get(new URL('/api/lessons', base).href)).json()
  const updated = (Array.isArray(authored) ? authored : authored.lessons).find(item => item.id === savedId)
  const firstNumber = updated.snapshots.find(snapshot => snapshot.objects.some(obj => obj.label === '7')).objects.find(obj => obj.label === '7')
  const lastNumber = updated.snapshots.at(-1).objects.find(obj => obj.label === '9')
  assert.equal(firstNumber.id, lastNumber.id)
  assert.notDeepEqual([firstNumber.x, firstNumber.y], [lastNumber.x, lastNumber.y])
  console.log('PASS · edited and moved an object with stable identity, then authored a shape and text')

  await button('Clear board').click()
  await dialog.getByRole('button', { name: 'Clear board' }).click()
  assert.equal(await boardObject('9').count(), 0)
  await button('Previous board state').click()
  await boardObject('9').waitFor()
  await button('Return to live board').click()
  await button('Publish lesson').click()
  await saved()
  await page.reload()
  await button('My lessons').click()
  await dialog.getByRole('button').filter({ hasText: title }).click()
  await records.getByLabel('Original teacher recording').waitFor()
  await button('Student view').click()
  await page.getByRole('heading', { name: title, exact: true }).waitFor()
  await page.locator('.sw-question-form textarea, .sw-question-form input, .sw-reader textarea').first().fill('Which number was moved?')
  await button('Submit question').click()
  await page.getByRole('heading', { name: 'Answer evidence', exact: true }).waitFor()
  await page.locator('.sw-evidence blockquote').filter({ hasText: 'Move this number to the other side.' }).waitFor()
  await page.locator('.sw-object').filter({ hasText: '7' }).waitFor()
  console.log('PASS · restored historical board, published, reloaded, and retrieved student evidence')

  await enterStudio()
  // My lessons lists each lesson with buttons to change its details and to delete it.
  await button('My lessons').click()
  await dialog.getByRole('button', { name: 'Edit details of ' + title, exact: true }).click()
  const renamed = title + ' (revised)'
  await dialog.getByLabel('Lesson title').fill(renamed)
  await dialog.getByRole('button', { name: 'Save details', exact: true }).click()
  await page.getByRole('heading', { name: renamed, exact: true }).waitFor()
  await page.locator('.ts-save-state').filter({ hasText: 'Saved locally' }).waitFor()
  const stored = await (await context.request.get(new URL('/api/lessons', base).href)).json()
  assert.equal(stored.find(lesson => lesson.id === savedId)?.title, renamed, 'The new title is saved')
  await button('My lessons').click()
  await dialog.getByRole('button', { name: 'Delete ' + renamed, exact: true }).click()
  await dialog.getByText(`This permanently deletes “${renamed}”`, { exact: false }).waitFor()
  await dialog.getByRole('button', { name: 'Delete lesson', exact: true }).click()
  await page.getByText(`Deleted “${renamed}”.`, { exact: true }).waitFor()
  const remaining = await (await context.request.get(new URL('/api/lessons', base).href)).json()
  assert.ok(!(Array.isArray(remaining) ? remaining : remaining.lessons).some(lesson => lesson.id === savedId))
  savedId = undefined
  assert.deepEqual(errors, [], 'Unexpected browser errors')
  console.log('PASS · renamed the lesson and deleted it from My lessons, and confirmed both in storage')
} catch (error) {
  await mkdir('.qa', { recursive: true })
  await page.screenshot({ path: '.qa/teacher-browser-failure.png', fullPage: true }).catch(() => {})
  throw error
} finally {
  if (savedId) await context.request.delete(new URL('/api/lessons/' + encodeURIComponent(savedId), base).href).catch(() => {})
  await browser.close()
}
