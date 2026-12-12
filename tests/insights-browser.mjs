// Where the class got lost: each question a student asks KuralVizhi is placed on the part of the lesson where it was
// asked. The teacher's Class insights page shows every lesson's busiest part with a re-teach note, and the principal
// sees the same map in a lesson's panel. Both see the teacher time KuralVizhi saved this week.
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
const api = route => new URL('/api/' + route, base).href
// A made-up word tells this run's question apart from earlier runs on the same server.
const tag = 'zq' + Date.now().toString(36)
const question = `Where did fifteen come from ${tag}?`

async function open(accountId, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport })
  await signIn(context, accountId)
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => errors.push(error.message))
  return { context, page }
}

/** The time the page shows, as in src/components/Insights.tsx: "45 min" or "1.5 hours". */
function savedTime(minutes) {
  if (minutes < 60) return `${minutes} min`
  const hours = Math.round(minutes / 6) / 10
  return `${Number.isInteger(hours) ? hours : hours.toFixed(1)} ${hours === 1 ? 'hour' : 'hours'}`
}
const report = async context => (await context.request.get(api('school/report'))).json()
const clock = ms => [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60].map(part => String(part).padStart(2, '0')).join(':')
const fitsScreen = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)

try {
  // Karthik, in Class 9, asks three times on the board step where 22 − 7 becomes 15, and once from no particular place.
  const student = await browser.newContext()
  await signIn(student, 'student-karthik')
  const ask = data => student.request.post(api('activity'), { data: { kind: 'ask', lessonId: 'demo-linear', ...data }, headers: { origin: base.origin } })
  for (let index = 0; index < 3; index++) assert.equal((await ask({ question, atMs: 22000 })).status(), 204)
  assert.equal((await ask({ question: 'Can you explain it again?' })).status(), 204)
  await student.close()

  const { context, page } = await open('teacher-kavitha')
  await page.goto(url('insights'))
  await page.getByRole('heading', { name: 'Where your class got lost', exact: true }).waitFor()
  const mine = await report(context)
  const band = page.locator('.qm-saved')
  await band.getByRole('heading', { name: 'Your time saved this week', exact: true }).waitFor()
  await band.getByText(savedTime(mine.saved.minutes), { exact: true }).waitFor()
  assert.deepEqual(await band.locator('dd').allInnerTexts(), [mine.saved.answered, mine.saved.sent].map(String))
  assert.ok(mine.saved.asked >= 4 && mine.saved.answered === mine.saved.asked - mine.saved.sent, 'This run’s questions count for the week')
  await band.getByText(`Students asked ${mine.saved.asked} questions in the last 7 days.`, { exact: false }).waitFor()
  console.log('PASS · the teacher sees the time KuralVizhi saved this week, with the questions behind it')

  const map = mine.maps.find(item => item.lessonId === 'demo-linear')
  const busiest = map.parts[map.busiest]
  const simplify = map.parts[2]
  assert.equal(simplify.label, 'Simplify the equation')
  assert.deepEqual(simplify.top.find(item => item.text === question), { text: question, count: 3 }, 'The three questions are one, asked three times')
  const card = page.locator('.ci-lesson').filter({ has: page.getByRole('heading', { name: 'Linear Equations', exact: true }) })
  const chart = card.getByRole('group', { name: 'Questions in each part of Linear Equations' })
  assert.equal(await chart.getByRole('button').count(), 5, 'One column for each board step')
  assert.equal(await card.locator('.qm-column[data-busiest]').count(), 1)
  // The busiest part is chosen first, with its re-teach note.
  await card.getByRole('heading', { name: busiest.label, exact: true, level: 4 }).waitFor()
  await card.getByText(`${busiest.questions} questions from ${busiest.students} ${busiest.students === 1 ? 'student' : 'students'}, the most in this lesson.`).waitFor()
  await card.getByText('Re-teach this part.', { exact: true }).waitFor()
  assert.equal(await chart.getByRole('button', { pressed: true }).getAttribute('aria-label'),
    `${busiest.label}, Step ${map.busiest + 1} of 5 · ${clock(busiest.start)}: ${busiest.questions} questions`)

  // Choosing the step where 15 appears shows this run's question, asked three times.
  await chart.getByRole('button', { name: /^Simplify the equation, Step 3 of 5 · 00:22: / }).click()
  await card.getByRole('heading', { name: 'Simplify the equation', exact: true, level: 4 }).waitFor()
  await card.locator('.qm-asked li').filter({ hasText: question }).getByText('×3', { exact: true }).waitFor()
  // What the teacher said on that step. The quotation marks come from the q element's style.
  await card.locator('.qm-said q').getByText('Twenty-two minus seven equals fifteen, so 3x = 15.', { exact: true }).waitFor()
  assert.equal(await card.getByText('Re-teach this part.').count(), map.busiest === 2 ? 1 : 0, 'Only the busiest part has the re-teach note')
  // Pointing at a column names it above the chart, and the keyboard chooses a column too.
  await chart.getByRole('button').first().hover()
  await card.locator('.qm-readout').getByText(/Original equation$/).waitFor()
  await chart.getByRole('button', { name: /^Solve for x, Step 4 of 5/ }).focus()
  await page.keyboard.press('Enter')
  await card.getByRole('heading', { name: 'Solve for x', exact: true, level: 4 }).waitFor()
  // Every value is also in a table.
  await card.getByText('Show every part as a table', { exact: true }).click()
  const rows = card.locator('.qm-table tbody tr')
  assert.equal(await rows.count(), 5)
  assert.deepEqual((await rows.nth(2).locator('th, td').allInnerTexts()).map(text => text.trim()),
    ['Simplify the equation', '00:22', String(simplify.questions), String(simplify.students)])
  console.log('PASS · the teacher sees where the class got lost in each lesson, what students asked there and what to re-teach')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await page.getByRole('heading', { name: 'Where your class got lost', exact: true }).waitFor()
  await page.locator('.ci-lesson').first().waitFor()
  assert.ok(await fitsScreen(page), 'Class insights fit a phone screen')
  await page.setViewportSize({ width: 1280, height: 900 })
  await card.getByRole('button', { name: 'Open the lesson', exact: true }).click()
  await page.getByRole('heading', { name: 'Linear Equations', exact: true, level: 1 }).waitFor()
  await context.close()
  console.log('PASS · Class insights fit a phone screen and open the lesson')

  // The class briefing is read aloud and shown: the week's time saved, the questions waiting, and the part to re-teach.
  {
    const { context: briefed, page: insights } = await open('teacher-kavitha')
    await briefed.addInitScript(() => {
      window.spoken = []
      window.speechSynthesis.getVoices = () => []
      window.speechSynthesis.speak = utterance => {
        window.spoken.push({ text: utterance.text, lang: utterance.lang })
        setTimeout(() => utterance.onend?.(), 10)
      }
      window.speechSynthesis.cancel = () => {}
    })
    await insights.goto(url('insights'))
    await insights.getByRole('heading', { name: 'Where your class got lost', exact: true }).waitFor()
    await insights.getByRole('button', { name: 'Hear my class briefing', exact: true }).click()
    await insights.waitForFunction(() => window.spoken.some(item => item.text.includes('Re-teach this part.')))
    const said = (await insights.evaluate(() => window.spoken)).map(item => item.text).join(' ')
    assert.match(said, /^Good (?:morning|afternoon|evening), Kavitha\. Here is your class briefing\./)
    assert.match(said, /KuralVizhi saved you about .+ this week\.|Your students asked KuralVizhi/)
    assert.match(said, /\d+ questions? (?:is|are) waiting for your answer\.|No questions are waiting for your answer\./)
    // Quotation marks are shown but not spoken.
    assert.match(said, /your students got lost most at [^“”]+ in [^“”]+: \d+ questions? from \d+ students?\. Re-teach this part\./)
    const brief = insights.getByRole('region', { name: 'Your class briefing' })
    await brief.getByText('Re-teach this part.', { exact: false }).waitFor()
    assert.ok(await fitsScreen(insights), 'The briefing fits the page')
    await briefed.close()
    console.log('PASS · the teacher hears a class briefing: the week’s time saved, the questions waiting and the part to re-teach')
  }

  // The teacher asks about the class out loud or by typing, and hears the answer.
  {
    const { context: asking, page: insights } = await open('teacher-kavitha')
    await asking.addInitScript(() => {
      const test = window.voiceTest = { heard: [], spoken: [] }
      class Recognizer {
        start() {
          const words = test.heard.shift()
          setTimeout(() => {
            if (words) this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: words }], { isFinal: true })] })
            this.onend?.()
          }, 30)
        }
        stop() {}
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
    await insights.goto(url('insights'))
    const panel = insights.getByRole('region', { name: 'Ask about your class' })
    const reply = panel.locator('.cv-reply')
    const asked = panel.locator('.cv-asked')
    const spoken = () => insights.evaluate(() => window.voiceTest.spoken.join(' '))
    await insights.evaluate(() => { window.voiceTest.heard.push('Where did my class get lost?') })
    await panel.getByRole('button', { name: 'Ask by voice', exact: true }).click()
    await insights.waitForFunction(() => window.voiceTest.spoken.join(' ').includes('Re-teach this part.'))
    assert.equal(await asked.innerText(), 'You asked: “Where did my class get lost?”')
    assert.match(await reply.innerText(), /your students got lost most at “.+” in “.+”: \d+ questions? from \d+ students?\. Re-teach this part\./)
    assert.ok(!/[“”]/u.test(await spoken()), 'Quotation marks are shown but not spoken')
    await panel.getByRole('button', { name: /^Open “.+”$/ }).waitFor()

    // Typed: the questions waiting for this teacher, with each student's words.
    await panel.getByRole('textbox', { name: 'Your question about your class' }).fill('Read the waiting questions')
    await panel.getByRole('button', { name: 'Ask', exact: true }).click()
    await reply.getByText(/\d+ questions? (?:is|are) waiting for your answer\.|No questions are waiting for your answer\./).first().waitFor()
    // An example: one of the teacher's classes.
    await panel.getByRole('group', { name: 'Questions to try' }).getByRole('button', { name: /^How is Class \d+ doing\?$/ }).click()
    await reply.getByText(/^Class \d+ has \d+ students?\./).waitFor()
    await insights.setViewportSize({ width: 390, height: 844 })
    assert.ok(await fitsScreen(insights), 'The voice panel fits a phone screen')
    await insights.setViewportSize({ width: 1280, height: 900 })
    // "Open student questions" goes to the page where the teacher answers them.
    await panel.getByRole('textbox', { name: 'Your question about your class' }).fill('Open student questions')
    await panel.getByRole('button', { name: 'Ask', exact: true }).click()
    await insights.getByRole('heading', { name: 'Student questions', exact: true }).waitFor()
    await asking.close()
    console.log('PASS · the teacher asks about the class by voice or by typing and hears the answer: where it got lost, the questions waiting, a class, and the questions page')
  }

  // The principal sees the school's time saved, the lesson part with the most questions, and the map in a lesson's panel.
  const { context: office, page: dashboard } = await open('admin-revathi')
  await dashboard.goto(url('school'))
  await dashboard.getByRole('heading', { name: 'School dashboard', exact: true }).waitFor()
  const school = await report(office)
  const schoolBand = dashboard.locator('.qm-saved')
  await schoolBand.getByRole('heading', { name: 'Teacher time saved this week', exact: true }).waitFor()
  await schoolBand.getByText(savedTime(school.saved.minutes), { exact: true }).waitFor()
  assert.ok(school.saved.asked >= mine.saved.asked, 'The school’s week includes every teacher’s')
  await dashboard.locator('.sd-insights li').filter({ hasText: /^Students in Class \d+ asked the most at “.+” in “.+”: \d+ questions from \d+ students\. It may need re-teaching\.$/ }).waitFor()
  await dashboard.getByRole('tab', { name: /^Lessons/ }).click()
  await dashboard.getByRole('button', { name: 'Linear Equations, who watched', exact: true }).click()
  const panel = dashboard.getByRole('dialog', { name: 'Linear Equations' })
  await panel.getByRole('heading', { name: 'Where the class got lost', exact: true }).waitFor()
  const schoolMap = school.maps.find(item => item.lessonId === 'demo-linear')
  await panel.getByRole('heading', { name: schoolMap.parts[schoolMap.busiest].label, exact: true, level: 4 }).waitFor()
  await panel.getByText('Suggest that the teacher re-teaches this part.', { exact: true }).waitFor()
  await office.close()
  assert.deepEqual(errors, [], 'Unexpected browser errors')
  console.log('PASS · the principal sees the teacher time saved, where a class got lost, and each lesson’s map')
} finally {
  await browser.close()
}
