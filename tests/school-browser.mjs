// Access by subject and class in the interface: a Class 5 student chooses subjects by touch and by voice,
// a science teacher sees only science, and the principal sees the student's real study in the dashboard.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { signIn } from './session.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const base = new URL(process.env.TEST_BASE_URL || 'http://localhost:3000')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use a local test server')
const browser = await chromium.launch()
const errors = []
const url = route => new URL('/#/' + route, base).href

async function open(accountId, { voice = false, viewport = { width: 1360, height: 950 } } = {}) {
  const context = await browser.newContext({ viewport })
  await signIn(context, accountId)
  if (voice) {
    // Scripted recognition and synthesis drive the real conversation without a microphone.
    await context.addInitScript(() => {
      const test = window.voiceTest = { heard: [], spoken: [] }
      class Recognizer {
        start() {
          if (!test.heard.length) return
          const words = test.heard.shift()
          setTimeout(() => {
            if (words) this.onresult?.({ results: [[{ transcript: words }]] })
            this.onend?.()
          }, 30)
        }
        abort() {}
      }
      Object.defineProperty(window, 'SpeechRecognition', { value: Recognizer, configurable: true })
      window.speechSynthesis.getVoices = () => []
      window.speechSynthesis.speak = utterance => {
        test.spoken.push(utterance.text)
        setTimeout(() => utterance.onend?.(), 10)
      }
      window.speechSynthesis.cancel = () => {}
    })
  }
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => errors.push(error.message))
  return { context, page }
}

try {
  {
    const { context, page } = await open('student-priya', { voice: true })
    const say = (...words) => page.evaluate(items => { window.voiceTest.heard.push(...items) }, words)
    const hasSpoken = text => page.waitForFunction(value => window.voiceTest.spoken.join(' ').includes(value), text)
    const titles = () => page.locator('.sw-lesson-card h3').allInnerTexts()
    await page.goto(url('library'))
    await page.getByRole('heading', { name: 'My lessons', exact: true }).waitFor()
    await page.getByText('Hello, Priya · Class 5 A').waitFor()
    assert.deepEqual((await titles()).sort(), ['Adding Fractions', 'States of Matter'], 'Only Class 5 lessons')
    const subjects = page.getByRole('group', { name: 'Subjects' })
    assert.equal(await subjects.getByRole('button').count(), 3, 'All subjects, Mathematics and Science')
    await subjects.getByRole('button', { name: /^Science/ }).click()
    assert.deepEqual(await titles(), ['States of Matter'])
    await subjects.getByRole('button', { name: /^All subjects/ }).click()
    console.log('PASS · a Class 5 student sees only Class 5 lessons and narrows them by subject')

    await say('maths', 'adding fractions', 'what does one quarter mean', 'stop')
    await page.getByRole('button', { name: 'Open a lesson by voice' }).click()
    await hasSpoken('You have lessons in Mathematics and Science.')
    await hasSpoken('Mathematics: 1 lesson. You can say Adding Fractions.')
    await hasSpoken('Opened Adding Fractions.')
    await hasSpoken('This is one quarter')
    await hasSpoken('Okay, I have stopped listening.')
    await page.locator('.sw-evidence blockquote').filter({ hasText: 'This is one quarter' }).waitFor()
    console.log('PASS · she chooses Mathematics by voice, opens the lesson by name and asks a question aloud')

    await page.goto(url('student/demo-linear'))
    await page.getByRole('heading', { name: 'Lesson unavailable', exact: true }).waitFor()
    await context.close()
    console.log('PASS · a Class 9 lesson does not open for her, even from a link')
  }

  {
    const { context, page } = await open('teacher-senthil')
    await page.goto(url('library'))
    await page.getByRole('heading', { name: 'Lesson library', exact: true }).waitFor()
    assert.deepEqual(await page.locator('.sw-lesson-card h3').allInnerTexts(), ['States of Matter'])
    const lessons = await (await context.request.get(new URL('/api/lessons', base).href)).json()
    assert.ok(lessons.every(lesson => lesson.subjectId !== 'mathematics'), 'The server sends no mathematics lessons')
    await page.goto(url('upload'))
    await page.getByRole('heading', { name: 'Class videos in Science', exact: true }).waitFor()
    assert.deepEqual(await page.locator('.vu-form').getByLabel('Subject').locator('option:not([disabled])').allInnerTexts(), ['Science'])
    await page.getByRole('link', { name: 'Teacher Studio', exact: true }).click()
    await page.getByText('You see lessons in Science.', { exact: false }).waitFor()
    await context.close()
    console.log('PASS · a science teacher sees and files only science lessons')
  }

  {
    const { context, page } = await open('admin-revathi')
    await page.goto(url('school'))
    await page.getByRole('heading', { name: 'School dashboard', exact: true }).waitFor()
    await page.locator('.sd-tile').filter({ hasText: 'Students' }).getByText('17', { exact: true }).waitFor()
    await page.getByText('Class 10 B has no published lessons yet.').waitFor()
    await page.locator('.sd-class').filter({ hasText: 'Class 5 A' }).getByText('Class teacher: Meena Lakshmi').waitFor()
    await page.getByRole('tab', { name: /^Teachers/ }).click()
    assert.equal(await page.locator('.sd-teachers tbody tr').count(), 5)
    await page.locator('.sd-teachers tbody tr').filter({ hasText: 'Kavitha Raman' }).getByText('3 published').waitFor()
    await page.locator('.sd-teachers tbody tr').filter({ hasText: 'Meena Lakshmi' }).getByText('5 A · class teacher').waitFor()
    // Who teaches each class: no one teaches Social Science in Class 5, and Ramesh Babu teaches it in Classes 9 and 10.
    const grid = page.getByRole('table', { name: 'Teachers by class and subject' })
    const class5 = grid.getByRole('row', { name: /^Class 5 A/ })
    await class5.getByText('Class teacher: Meena Lakshmi').waitFor()
    await class5.getByRole('button', { name: 'Kavitha Raman', exact: true }).waitFor()
    assert.equal(await class5.getByText('Not assigned').count(), 1)
    await grid.getByRole('row', { name: /^Class 9 A/ }).getByRole('button', { name: 'Ramesh Babu', exact: true }).click()
    const ramesh = page.getByRole('dialog', { name: 'Ramesh Babu' })
    assert.deepEqual(await ramesh.locator('tbody th').allInnerTexts(), ['Class 9 A', 'Class 10 B'])
    await ramesh.getByRole('button', { name: 'Close' }).click()
    await page.getByRole('button', { name: 'Kavitha Raman, details' }).click()
    const kavitha = page.getByRole('dialog', { name: 'Kavitha Raman' })
    await kavitha.getByText('Class teacher of Class 9 A.').waitFor()
    const fifth = await kavitha.locator('tbody tr').filter({ hasText: 'Class 5 A' }).locator('td').allInnerTexts()
    assert.deepEqual(fifth.slice(0, 3), ['Mathematics', '6', '1'], 'Class 5 A: 6 students and her Adding Fractions lesson')
    assert.match(fifth[3], /^[1-6] of 6$/, 'Priya, at least, has watched it')
    await kavitha.getByRole('button', { name: 'Close' }).click()
    console.log('PASS · the principal sees who teaches each class, and each teacher’s classes, lessons and who watched them')

    await page.getByRole('tab', { name: /^Students/ }).click()
    await page.getByRole('group', { name: 'Class' }).getByRole('button', { name: 'Class 5 A' }).click()
    assert.equal(await page.locator('.sd-table tbody tr').count(), 6)
    await page.getByRole('button', { name: 'Priya S, details' }).click()
    const student = page.getByRole('dialog', { name: 'Priya S' })
    // A server used for earlier runs can hold the same question more than once.
    await student.getByText('“what does one quarter mean”').first().waitFor()
    await student.getByRole('button', { name: 'Close' }).click()

    await page.getByRole('tab', { name: /^Lessons/ }).click()
    await page.getByRole('button', { name: 'Adding Fractions, who watched' }).click()
    const lesson = page.getByRole('dialog', { name: 'Adding Fractions' })
    const priya = lesson.locator('tbody tr').filter({ hasText: 'Priya S' })
    assert.equal(await priya.getByText('Not started').count(), 0, 'Her real study shows')
    await lesson.locator('.sd-questions').getByText('“what does one quarter mean”').first().waitFor()
    await lesson.getByRole('button', { name: 'Open the lesson' }).click()
    await page.getByRole('heading', { name: 'Adding Fractions', exact: true }).waitFor()
    console.log('PASS · the principal sees classes, teachers, students, and who watched a lesson, including what was asked')

    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(url('school'))
    await page.getByRole('heading', { name: 'School dashboard', exact: true }).waitFor()
    await page.getByRole('tab', { name: /^Lessons/ }).click()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'The dashboard fits a phone screen')
    await context.close()
    console.log('PASS · the dashboard fits a phone screen')
  }
  assert.deepEqual(errors, [], 'Unexpected browser errors')
} finally {
  await browser.close()
}
