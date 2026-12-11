import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { signIn } from './session.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const base = new URL(process.env.TEST_BASE_URL || 'http://localhost:3000')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use a local test server')
const browser = await chromium.launch()
const errors = []

function studentButton(page, name) {
  return page.locator('.sw-reader, .sw-library').getByRole('button', { name, exact: true })
}

function demoCard(page, title) {
  return page.locator('.sw-lesson-card').filter({ has: page.locator('.sw-demo-label') })
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) })
}

async function highlightedObject(page) {
  return page.locator('.sw-board-surface g[aria-pressed="true"]').getAttribute('aria-label')
}

async function checkMobileHome(page) {
  await page.goto(base.href)
  await page.getByRole('link', { name: 'KuralVizhi AI home', exact: true }).waitFor()
  await page.evaluate(() => document.fonts.ready)
  const bounds = await page.locator('.home-hero').evaluate(hero => {
    const illustration = hero.querySelector('.chalk-diagram')
    const quotation = Array.from(illustration.querySelectorAll('text')).find(el => el.textContent.includes('this angle'))
    const brand = document.querySelector('.home-logo')
    const edges = el => {
      const { top, right, bottom, left, width, height } = el.getBoundingClientRect()
      return { top, right, bottom, left, width, height }
    }
    return {
      hero: edges(hero), illustration: edges(illustration), callout: edges(quotation.parentElement),
      brand: edges(brand), viewport: { top: 0, left: 0, right: innerWidth, bottom: innerHeight },
    }
  })
  function inside(inner, outer, label) {
    assert.ok(inner.width > 0 && inner.height > 0, label + ' has visible dimensions')
    assert.ok(inner.top >= outer.top - 1 && inner.left >= outer.left - 1 &&
      inner.right <= outer.right + 1 && inner.bottom <= outer.bottom + 1, label + ' fits within its container')
  }
  inside(bounds.brand, bounds.viewport, 'Mobile product branding')
  inside(bounds.illustration, bounds.hero, 'Mobile hero illustration')
  inside(bounds.callout, bounds.hero, 'Spoken-reference callout')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'The home page fits a phone screen')
  // A signed-in student goes from the home page straight to their own lessons.
  await page.getByRole('button', { name: 'My workspace', exact: true }).click()
  await page.getByRole('heading', { name: 'My lessons', exact: true }).waitFor()
  console.log('PASS · mobile home displays the brand, complete lesson diagram and its spoken-reference callout, and leads to the student’s lessons')
}

async function checkLibraryAndAlgebra(page) {
  await page.getByRole('link', { name: 'My lessons', exact: true }).click()
  await page.getByRole('heading', { name: 'My lessons', exact: true }).waitFor()
  await page.getByText('Hello, Karthik · Class 9').waitFor()
  assert.equal(await page.locator('.sw-lesson-card').count(), 2, 'A Class 9 student sees the two Class 9 lessons')
  await page.getByRole('searchbox', { name: 'Search lessons' }).fill('Triangles')
  await demoCard(page, 'Right-Angled Triangles').waitFor()
  assert.equal(await demoCard(page, 'Linear Equations').count(), 0)
  await studentButton(page, 'Clear search').click()
  await demoCard(page, 'Linear Equations').getByRole('button', { name: 'Open lesson: Linear Equations' }).click()
  await page.getByText('Voice input unavailable', { exact: true }).waitFor()
  await studentButton(page, 'Which number was moved?').click()
  await page.locator('.sw-evidence blockquote').filter({ hasText: 'Move this number to the other side.' }).waitFor()
  assert.equal(await highlightedObject(page), '7')
  assert.match(await page.locator('.sw-evidence-meta').innerText(), /00:06/)
  await studentButton(page, 'Show on board · 7').click()
  assert.ok(await page.locator('.sw-board-panel').evaluate(el => document.activeElement === el))
  await studentButton(page, 'Why did the teacher subtract seven?').click()
  assert.match(await page.locator('.sw-evidence blockquote').innerText(), /Subtract seven from both sides/)
  assert.match(await page.locator('.sw-board-footer').innerText(), /Subtract from both sides/)
  await studentButton(page, 'What happened in the previous step?').click()
  assert.match(await page.locator('.sw-board-footer').innerText(), /Original equation/)
  await page.locator('.sw-step').filter({ hasText: 'Board erased' }).click()
  assert.equal(await page.locator('.sw-board-surface g.board-object').count(), 0)
  await studentButton(page, 'தமிழ்').click()
  await studentButton(page, 'அசல் சமன்பாட்டைக் காட்டு.').click()
  assert.match(await page.locator('.sw-evidence blockquote').innerText(), /தொடக்கச் சமன்பாடு/)
  assert.equal(await page.locator('.sw-board-surface g.board-object').count(), 5)
  await page.locator('.sw-original summary').click()
  assert.match(await page.locator('.sw-original p').innerText(), /starting equation/)
  await studentButton(page, 'English').click()
  const input = page.getByRole('textbox', { name: 'Your question', exact: true })
  await input.fill('Who wrote Hamlet?')
  await input.press('Enter')
  await page.getByText('No explanation for this question was found in the saved lesson evidence.').waitFor()
  assert.equal(await page.locator('.sw-board-surface g[aria-pressed="true"]').count(), 0)
  console.log('PASS · library filtering, target and timestamp, earlier board, bilingual evidence after erasure, unknown-question fallback')
}

async function checkGeometryAndAccessibility(page) {
  await studentButton(page, 'Lesson library').click()
  await demoCard(page, 'Right-Angled Triangles').getByRole('button', { name: 'Open lesson: Right-Angled Triangles' }).click()
  await studentButton(page, 'Where is the right angle?').click()
  assert.equal(await highlightedObject(page), 'Right angle at B')
  await studentButton(page, 'Which side is the hypotenuse?').click()
  assert.equal(await highlightedObject(page), 'Hypotenuse AC')
  await studentButton(page, 'தமிழ்').click()
  await studentButton(page, 'கர்ணம் எது?').click()
  assert.match(await page.locator('.sw-evidence blockquote').innerText(), /கர்ணம்/)
  assert.equal(await highlightedObject(page), 'கர்ணம் AC')
  assert.match(await page.locator('.sw-board-surface desc').textContent(), /ஐந்து அலகுகள்/)
  await page.setViewportSize({ width: 390, height: 844 })
  await studentButton(page, 'செங்கோணம் எங்கே உள்ளது?').click()
  assert.match(await page.locator('.sw-evidence blockquote').innerText(), /தொண்ணூறு/)
  assert.equal(await highlightedObject(page), 'B முனையில் செங்கோணம்')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Mobile reader fits screen width')
  // In Tamil, the menu, its panels and their buttons are named in Tamil too.
  await page.getByRole('button', { name: 'வழிசெலுத்தலைத் திற', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'அணுகல் வசதிகள்', exact: true }).click()
  await dialog.getByRole('checkbox').check()
  await dialog.getByRole('button', { name: 'மிகப் பெரியது', exact: true }).click()
  await dialog.getByRole('button', { name: 'மூடு', exact: true }).click()
  assert.equal(await page.locator('html').getAttribute('data-contrast'), 'high')
  assert.equal(await page.locator('html').evaluate(el => getComputedStyle(el).fontSize), '20px')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Enlarged mobile reader fits screen width')
  const step = page.locator('.sw-step').last()
  await step.focus()
  await page.keyboard.press('Enter')
  assert.equal(await step.getAttribute('aria-current'), 'step')
  console.log('PASS · right angle, hypotenuse, Tamil questions, mobile high contrast and enlarged text, keyboard timeline')
}

async function voicePage() {
  const context = await browser.newContext()
  await signIn(context, 'student-karthik')
  // Scripted recognition and synthesis drive the real conversation loop without a microphone or speech service.
  await context.addInitScript(() => {
    const test = window.voiceTest = { heard: [], spoken: [], listens: 0 }
    class Recognizer {
      start() {
        test.listens++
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
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(10000)
  const say = (...words) => page.evaluate(items => { window.voiceTest.heard.push(...items) }, words)
  const spoken = () => page.evaluate(() => window.voiceTest.spoken.join(' '))
  const hasSpoken = text => page.waitForFunction(value => window.voiceTest.spoken.join(' ').includes(value), text)
  return { context, page, say, spoken, hasSpoken }
}

async function checkVoiceControls() {
  const { context, page, say, spoken, hasSpoken } = await voicePage()
  await page.goto(new URL('/#/student/demo-linear', base).href)
  await say('Which number was moved?', 'next', 'describe the board', 'repeat', 'தமிழ்', 'ஆசிரியர் ஏன் ஏழைக் கழித்தார்?', 'நிறுத்து')
  await studentButton(page, 'Start talking').click()
  await hasSpoken('சரி, கேட்பதை நிறுத்திவிட்டேன்')
  const transcript = await spoken()
  const order = ['Ask your question about Linear Equations', 'Move this number to the other side.', 'The referenced board object is 7.',
    'Step 2 of 5.', 'Subtract from both sides.', 'Subtract from both sides. 3x. =. 22. −. 7', 'இனி தமிழில் பேசலாம்.',
    'இரு பக்கங்களிலிருந்தும் ஏழைக் கழிக்கிறோம்.', 'பலகையில் 7 சுட்டிக்காட்டப்பட்டுள்ளது.', 'சரி, கேட்பதை நிறுத்திவிட்டேன்']
  let position = -1
  for (const phrase of order) {
    const found = transcript.indexOf(phrase, position + 1)
    assert.ok(found > position, 'Spoken in order: ' + phrase)
    position = found
  }
  assert.equal(transcript.split('Subtract from both sides. 3x. =. 22. −. 7').length, 3, 'Repeat speaks the board description again')
  await studentButton(page, 'பேசத் தொடங்கு').waitFor()
  assert.equal(await highlightedObject(page), '7')
  assert.match(await page.locator('.sw-board-footer').innerText(), /இரு பக்கங்களிலும் கழித்தல்/)
  assert.match(await page.locator('.sw-evidence blockquote').innerText(), /ஏழைக் கழிக்கிறோம்/)
  const listens = await page.evaluate(() => window.voiceTest.listens)
  await page.waitForTimeout(200)
  assert.equal(await page.evaluate(() => window.voiceTest.listens), listens, 'The microphone stays closed after "stop"')
  console.log('PASS · hands-free question, step navigation, board description, repeat, spoken Tamil switch and answer, stop')

  await studentButton(page, 'English').click()
  await say('', '', '')
  await studentButton(page, 'Start talking').click()
  await hasSpoken('I did not hear anything, so I have stopped listening.')
  await studentButton(page, 'Start talking').waitFor()
  assert.equal(await page.evaluate(() => window.voiceTest.listens), listens + 3)
  console.log('PASS · hands-free mode stops after three silent turns and says so')
  await context.close()
}

async function checkVoiceLibrary() {
  const { context, page, say, hasSpoken } = await voicePage()
  await page.goto(new URL('/#/library', base).href)
  await say('history', 'open the triangles lesson', 'Where is the right angle?', 'library', 'stop')
  await studentButton(page, 'Open a lesson by voice').click()
  await hasSpoken('I could not find that lesson.')
  await hasSpoken('Opened Right-Angled Triangles.')
  await hasSpoken('The referenced board object is Right angle at B.')
  assert.equal(await highlightedObject(page), 'Right angle at B')
  await hasSpoken('Okay, I have stopped listening.')
  await page.getByRole('heading', { name: 'My lessons', exact: true }).waitFor()
  assert.match(page.url(), /#\/library$/)
  await studentButton(page, 'Open a lesson by voice').waitFor()
  console.log('PASS · a spoken lesson name opens the lesson, the conversation continues there and returns to the library')
  await context.close()
}

try {
  // Temporary contexts isolate all app preferences and leave the local lesson collection untouched.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  await signIn(context, 'student-karthik')
  await context.addInitScript(() => {
    for (const property of ['SpeechRecognition', 'webkitSpeechRecognition']) {
      Object.defineProperty(window, property, { configurable: true, value: undefined })
    }
  })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(10000)
  await checkMobileHome(page)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await checkLibraryAndAlgebra(page)
  await checkGeometryAndAccessibility(page)
  await context.close()
  await checkVoiceControls()
  await checkVoiceLibrary()
  assert.deepEqual(errors, [], 'Unexpected browser errors')
} finally {
  await browser.close()
}
