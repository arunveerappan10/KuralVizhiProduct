// The demonstration sign-in: protected pages ask for an account, the one-time code is checked,
// students cannot open teaching tools, and each role lands on its own starting page.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const base = new URL(process.env.TEST_BASE_URL || 'http://localhost:3000')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use a local test server')
const browser = await chromium.launch()
const errors = []

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => errors.push(error.message))
  const button = (name, exact = true) => page.getByRole('button', { name, exact })

  await page.goto(new URL('/#/library', base).href)
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor()
  assert.equal(await page.getByRole('radio', { name: 'Student' }).getAttribute('aria-checked'), 'true', 'The library asks a student to sign in')
  const phone = page.getByLabel('Mobile number')
  await phone.fill('12345')
  await button('Send code').click()
  await page.getByRole('alert').filter({ hasText: 'Enter a 10-digit mobile number.' }).waitFor()
  await phone.fill('9000000101')
  await button('Send code').click()
  await page.getByRole('alert').filter({ hasText: 'No student demo account uses this number.' }).waitFor()
  await phone.fill('90000 00202')
  await button('Send code').click()
  await page.getByText('Enter the 6-digit code sent to +91 90000 00202.').waitFor()
  await page.getByLabel('One-time code').fill('000000')
  await button('Verify and sign in').click()
  await page.getByRole('alert').filter({ hasText: 'That code is not right.' }).waitFor()
  await page.getByLabel('One-time code').fill('123456')
  await button('Verify and sign in').click()
  await page.getByRole('heading', { name: 'Lesson library', exact: true }).waitFor()
  await page.getByText('Hello, Karthik').waitFor()
  console.log('PASS · a student signs in with a mobile number and one-time code and stays on the requested library page')

  assert.equal(await page.getByRole('link', { name: 'Upload class video' }).count(), 0, 'Students do not see teaching tools')
  await page.goto(new URL('/#/upload', base).href)
  await page.getByRole('heading', { name: 'This page is for teachers' }).waitFor()
  await button('Sign in as a teacher').click()
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor()
  assert.equal(await page.getByRole('radio', { name: 'Teacher' }).getAttribute('aria-checked'), 'true')
  await button('Continue as Kavitha Raman').click()
  await page.getByRole('heading', { name: 'Upload a class video', exact: true }).waitFor()
  console.log('PASS · a student is kept out of teaching tools, and a demo teacher lands on class-video upload')

  await page.getByRole('button', { name: /^Your account, Kavitha Raman/ }).click()
  await page.getByRole('dialog').getByText('Mathematics · Classes 9 A and 10 B').waitFor()
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click()
  await button('Sign in').waitFor()
  await page.getByRole('heading', { name: /Hear the Knowledge/ }).waitFor()
  await button('Sign in').click()
  await button('Continue as Priya S').click()
  await page.getByRole('heading', { name: 'பாட நூலகம்', exact: true }).waitFor()
  await page.getByText('வணக்கம், பிரியா').waitFor()
  console.log('PASS · signing out returns to the overview, and a Tamil-speaking student gets the Tamil interface')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(new URL('/#/login/teacher', base).href)
  await page.getByRole('radio', { name: 'ஆசிரியர்' }).waitFor()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert.ok(overflow <= 1, 'The sign-in page fits a phone screen')
  console.log('PASS · the sign-in page fits a phone screen')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
