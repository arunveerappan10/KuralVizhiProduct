// Weekly reports for parents: the class teacher sees one report for each family in the class, in the family's
// language, and sends it on WhatsApp, copies it, prints it or plays it aloud. The principal sees any class's reports.
// A parent's number, when saved, is where the report goes.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { signIn, signInWithPin } from './session.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const base = new URL(process.env.TEST_BASE_URL || 'http://localhost:3000')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use a local test server')
const browser = await chromium.launch()
const errors = []
const url = route => new URL('/#/' + route, base).href
const api = route => new URL('/api/' + route, base).href
const fitsScreen = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)

/** A signed-in window. Accounts that are not offered with one click sign in with their number and the demo PIN. */
async function open(accountId, { phone, viewport = { width: 1280, height: 900 } } = {}) {
  const context = await browser.newContext({ viewport })
  if (phone) await signInWithPin(context, phone)
  else await signIn(context, accountId)
  // Speech and printing are recorded instead of played or printed.
  await context.addInitScript(() => {
    window.spoken = []
    window.speechSynthesis.getVoices = () => []
    window.speechSynthesis.speak = utterance => {
      window.spoken.push({ text: utterance.text, lang: utterance.lang })
      setTimeout(() => utterance.onend?.(), 10)
    }
    window.speechSynthesis.cancel = () => {}
    window.print = () => { window.printed = [...document.querySelectorAll('.print-sheet .pr-print')].map(element => element.textContent) }
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => errors.push(error.message))
  return { context, page }
}

try {
  // Karthik, in Class 9, studies Linear Equations and asks twice where seven is subtracted.
  const student = await browser.newContext()
  await signIn(student, 'student-karthik')
  const report = data => student.request.post(api('activity'), { data: { lessonId: 'demo-linear', ...data }, headers: { origin: base.origin } })
  assert.equal((await report({ kind: 'progress', timeMs: 60000, positionMs: 22000 })).status(), 204)
  for (const question of ['Why subtract seven?', 'Why do we subtract 7 from both sides?']) assert.equal((await report({ kind: 'ask', question, atMs: 12000 })).status(), 204)
  await student.close()

  const { context, page } = await open('teacher-kavitha')
  await page.goto(url('reports'))
  await page.getByRole('heading', { name: 'Weekly reports for parents', exact: true }).waitFor()
  const set = await (await context.request.get(api('school/parent-reports?classId=9'))).json()
  await page.locator('.pr-class').getByText('Class 9', { exact: true }).waitFor()
  assert.equal(await page.locator('.pr-card').count(), set.reports.length, 'One report for each Class 9 family')
  const karthik = page.locator('.pr-card').filter({ has: page.getByRole('heading', { name: 'Karthik M', exact: true }) })
  const text = karthik.locator('.pr-text')
  const english = await text.innerText()
  const mine = set.reports.find(item => item.student.id === 'student-karthik')
  assert.ok(mine.asked >= 2 && mine.timeMs >= 60000, 'This week’s study and questions are in the report')
  assert.ok(english.startsWith('Kalvi Demo Higher Secondary School · Class 9\nWeekly report for Karthik M, '), english)
  assert.ok(english.includes(`Asked KuralVizhi ${mine.asked} questions, such as “`), english)
  assert.ok(english.endsWith('— Kavitha Raman, Class teacher'), english)
  if (mine.hardest) assert.ok(english.includes('Found hardest: “'), english)
  await karthik.getByText(`To the student’s number: +91 ${mine.phone.slice(0, 5)} ${mine.phone.slice(5)}`, { exact: true }).waitFor()
  const link = async () => new URL(await karthik.getByRole('link', { name: 'Send Karthik M’s report on WhatsApp' }).getAttribute('href'))
  assert.equal((await link()).pathname, '/91' + mine.phone)
  assert.equal((await link()).searchParams.get('text'), english, 'WhatsApp opens with exactly the report shown')
  console.log('PASS · the class teacher sees a report for each family, ready to send on WhatsApp to the family’s number')

  // The report in Tamil, read aloud, copied and printed.
  await karthik.getByRole('group', { name: 'Language of Karthik M’s report' }).getByRole('button', { name: 'தமிழ்', exact: true }).click()
  await text.getByText('கல்வி மாதிரி மேல்நிலைப் பள்ளி · 9ஆம் வகுப்பு', { exact: false }).waitFor()
  const tamil = await text.innerText()
  assert.equal(await text.getAttribute('lang'), 'ta')
  // Karthik asked in English, so his question keeps its own language inside the Tamil report.
  assert.equal(await text.locator('span[lang="en"]').first().innerText(), mine.questions[0].text)
  assert.ok(tamil.endsWith('— கவிதா ராமன், வகுப்பாசிரியர்'), tamil)
  assert.equal((await link()).searchParams.get('text'), tamil)
  await karthik.getByRole('button', { name: 'Listen to Karthik M’s report', exact: true }).click()
  await page.waitForFunction(() => window.spoken.length > 3)
  const spoken = await page.evaluate(() => window.spoken)
  assert.ok(spoken.every(item => item.lang === 'ta-IN'), 'Read aloud with a Tamil voice')
  assert.ok(spoken[0].text.startsWith('கல்வி மாதிரி'), spoken[0].text)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base.origin })
  await karthik.getByRole('button', { name: 'Copy Karthik M’s report', exact: true }).click()
  // The Windows clipboard ends lines with CR LF.
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n'), tamil)
  await karthik.getByRole('button', { name: 'Print Karthik M’s report', exact: true }).click()
  await page.waitForFunction(() => window.printed)
  assert.deepEqual(await page.evaluate(() => window.printed), [tamil], 'Only Karthik’s report is printed')
  await page.emulateMedia({ media: 'print' })
  // Printing one report narrows the sheet to it, and the page puts every family's report back once printing returns.
  // The stand-in for printing returns at once, so wait for that before counting.
  await page.waitForFunction(count => document.querySelectorAll('.print-sheet .pr-print').length === count, set.reports.length).catch(() => undefined)
  assert.equal(await page.locator('.print-sheet .pr-print').count(), set.reports.length, 'Print all reports prints one page for each family')
  assert.ok(await page.locator('.print-sheet .pr-print').first().isVisible())
  assert.ok(!(await page.locator('.pr-page h1').isVisible()), 'The page itself does not print')
  await page.emulateMedia({ media: 'screen' })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await fitsScreen(page), 'The reports fit a phone screen')
  await context.close()
  console.log('PASS · a report switches to Tamil, is read aloud with a Tamil voice, copied and printed on its own')

  // Only class teachers have parent reports.
  const { context: other, page: anitha } = await open('teacher-anitha', { phone: '9000000104' })
  await anitha.goto(url('upload'))
  await anitha.getByRole('heading', { name: 'Upload a class video', exact: true }).waitFor()
  assert.equal(await anitha.getByRole('link', { name: 'Parent reports' }).count(), 0)
  await anitha.goto(url('reports'))
  await anitha.getByText('Class teachers send the weekly reports for their class.', { exact: false }).waitFor()
  assert.equal((await other.request.get(api('school/parent-reports?classId=9'))).status(), 403)
  await other.close()
  const { context: pupil, page: priya } = await open('student-priya')
  await priya.goto(url('reports'))
  await priya.getByText('This page is for teachers', { exact: false }).waitFor()
  await pupil.close()
  console.log('PASS · teachers who are not class teachers, and students, have no parent reports')

  // The principal chooses a class, and saves a parent's number for Karthik in his details.
  const { context: office, page: principal } = await open('admin-revathi')
  const restore = () => office.request.put(api('school/people/student-karthik'), {
    data: { role: 'student', name: 'Karthik M', nameTa: 'கார்த்திக் எம்', phone: '9000000202', language: 'en', classId: '9', parentPhone: '' }, headers: { origin: base.origin },
  })
  try {
    await principal.goto(url('school'))
    await principal.getByRole('tab', { name: /^Students/ }).click()
    await principal.getByRole('button', { name: 'Edit Karthik M', exact: true }).click()
    const form = principal.getByRole('dialog', { name: 'Edit Karthik M' })
    await form.getByLabel('Parent’s mobile (optional)').fill('97000 22202')
    await form.getByRole('button', { name: 'Save changes', exact: true }).click()
    await principal.getByRole('status').filter({ hasText: 'Saved the changes to Karthik M.' }).waitFor()
    await principal.getByRole('link', { name: 'Parent reports', exact: true }).click()
    await principal.getByRole('heading', { name: 'Weekly reports for parents', exact: true }).waitFor()
    await principal.locator('.sd-chips').getByRole('button', { name: 'Class 9', exact: true }).click()
    const card = principal.locator('.pr-card').filter({ has: principal.getByRole('heading', { name: 'Karthik M', exact: true }) })
    await card.getByText('To a parent: +91 97000 22202', { exact: true }).waitFor()
    assert.equal(new URL(await card.getByRole('link', { name: 'Send Karthik M’s report on WhatsApp' }).getAttribute('href')).pathname, '/919700022202')
    assert.ok((await card.locator('.pr-text').innerText()).endsWith('— Revathi Sundaram, Principal'))
    console.log('PASS · the principal saves a parent’s number, and sends any class’s reports to the parents')
  } finally {
    assert.ok((await restore()).ok(), 'Karthik’s details are restored')
  }
  await office.close()
  assert.deepEqual(errors, [], 'Unexpected browser errors')
} finally {
  await browser.close()
}
