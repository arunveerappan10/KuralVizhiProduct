// Adding a class at a time: the principal reads a class list from a CSV file, sees which rows are ready and what is
// wrong with the rest, adds the ready ones, and gets a sheet of PINs to print or send on WhatsApp. A student signs in
// with a PIN from the sheet. New PINs for the whole class replace the old ones. Teachers can be pasted from a spreadsheet.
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
// Numbers no one else has, different on every run. Class 8 has no one in the demonstration school.
const stem = '95' + String(Date.now()).slice(-7)
const number = index => stem + index
const fitsScreen = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  await signIn(context, 'admin-revathi')
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => errors.push(error.message))
  const people = async () => (await context.request.get(api('school/people'))).json()
  const removeTestPeople = async () => {
    for (const person of await people()) {
      if (person.phone.startsWith(stem)) await context.request.delete(api('school/people/' + person.id), { headers: { origin: base.origin } })
    }
  }

  try {
    await page.goto(url('school'))
    await page.getByRole('tab', { name: /^Students/ }).click()
    await page.getByRole('button', { name: 'Add from a file', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Add students from a file' })
    await dialog.getByRole('link', { name: 'Download the template', exact: true }).waitFor()
    const file = '﻿Name,Name in Tamil,Mobile,Class,Language,Parent mobile\r\n'
      + `"Kavya, R",காவ்யா ரா,+91 ${number(1).slice(0, 5)} ${number(1).slice(5)},VIII,Tamil,${number(9)}\r\n`
      + `Rahul S,,${number(2)},Class 8,English,\r\n`
      + `,,${number(3)},8,,\r\n`
      + `Meera K,,${number(1)},8,,\r\n`
      + 'Anu P,,9000000101,8,,\r\n'
      + `Ravi T,,${number(4)},13,,\r\n`
    await dialog.locator('input[type=file]').setInputFiles({ name: 'class8.csv', mimeType: 'text/csv', buffer: Buffer.from(file) })
    // Meera is Kavya's sister and shares the family phone. Anu's number is a teacher's.
    await dialog.getByText('3 ready to add, 3 with a problem.', { exact: false }).waitFor()
    const status = async name => (await dialog.locator('tbody tr').filter({ hasText: name }).locator('.sd-import-status').innerText()).trim()
    assert.equal(await status('Kavya, R'), 'Ready')
    assert.equal(await status(number(3)), 'There is no name.')
    assert.equal(await status('Meera K'), 'Ready')
    assert.equal(await status('Anu P'), 'This mobile number already belongs to Kavitha Raman.')
    assert.equal(await status('Ravi T'), 'Choose a class from 1 to 10.')
    assert.ok(!(await people()).some(person => person.phone.startsWith(stem)), 'Checking the rows adds no one')
    console.log('PASS · a class list from a CSV file is checked row by row, and nobody is added before the principal confirms')

    await dialog.getByRole('button', { name: 'Add 3 students', exact: true }).click()
    const sheet = page.getByRole('dialog', { name: '3 students added' })
    await sheet.getByText('3 rows were not added.', { exact: true }).waitFor()
    const pins = await sheet.locator('.sd-pin-cell').allInnerTexts()
    assert.equal(pins.length, 3)
    assert.notEqual(pins[0], pins[2], 'The sisters on one number have different PINs')
    // The test server runs at 127.0.0.1, which phones cannot open, so the sheet says so before anything is printed or sent.
    await sheet.getByRole('note').filter({ hasText: `Phones cannot open ${base.origin}` }).waitFor()
    assert.ok(pins.every(pin => /^\d{6}$/.test(pin) && pin !== '123456'), pins.join())
    const kavya = sheet.locator('tbody tr').filter({ hasText: 'Kavya, R' })
    const whatsApp = new URL(await kavya.getByRole('link', { name: 'Send Kavya, R their PIN on WhatsApp' }).getAttribute('href'))
    assert.equal(whatsApp.origin + whatsApp.pathname, `https://wa.me/91${number(1)}`)
    const message = whatsApp.searchParams.get('text')
    assert.ok(message.includes(`PIN ${pins[0]}`) && message.includes('குரல்விழியில் உள்நுழைய'), 'Kavya’s message is in Tamil, her language: ' + message)
    assert.ok(message.includes(base.origin + '/#/login/student'), message)
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base.origin })
    await sheet.locator('tbody tr').filter({ hasText: 'Rahul S' }).getByRole('button', { name: 'Copy Rahul S’s message' }).click()
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    assert.ok(copied.includes(`the PIN ${pins[1]}`) && copied.includes('Rahul S (Class 8)'), copied)
    // On paper only the slips print, each in its person's language.
    await page.emulateMedia({ media: 'print' })
    const slips = page.locator('.print-sheet .sd-slip')
    assert.equal(await slips.count(), 3)
    assert.ok(await slips.first().isVisible(), 'The slips print')
    assert.deepEqual(await page.locator('.print-sheet .sd-slip .sd-pin').allInnerTexts(), pins)
    assert.ok(await page.locator('.print-sheet .sd-slip').first().getByText('கைபேசி எண்').isVisible(), 'Kavya’s slip is in Tamil')
    assert.ok(!(await page.locator('.sd-head h1').isVisible()), 'The dashboard does not print')
    assert.ok(!(await page.locator('.sd-pins').isVisible()), 'Nor does the sheet on screen')
    await page.emulateMedia({ media: 'screen' })
    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await page.getByRole('status').filter({ hasText: 'Added 3 students from the file.' }).waitFor()
    assert.equal(await page.locator('.print-sheet').count(), 0, 'The printed slips go when the sheet closes')

    const student = await browser.newContext()
    assert.equal((await signInWithPin(student, number(1), pins[0])).name, 'Kavya, R')
    await student.close()
    const sister = await browser.newContext()
    assert.equal((await signInWithPin(sister, number(1), pins[2])).name, 'Meera K', 'On the shared number, Meera’s PIN signs her in')
    await sister.close()
    const saved = (await people()).find(person => person.name === 'Kavya, R')
    assert.deepEqual([saved.classId, saved.language, saved.nameTa, saved.parentPhone], ['8', 'ta', 'காவ்யா ரா', number(9)])
    console.log('PASS · the ready rows are added, and each PIN prints on a slip, opens in WhatsApp in the person’s language, and signs them in')

    // New PINs for the class: the old ones stop working.
    await page.locator('.sd-chips').getByRole('button', { name: 'Class 8', exact: true }).click()
    await page.getByRole('button', { name: 'New PINs for Class 8', exact: true }).click()
    const confirm = page.getByRole('dialog', { name: 'New PINs for Class 8?' })
    await confirm.getByText('Every student in Class 8 gets a new PIN', { exact: false }).waitFor()
    await confirm.getByRole('button', { name: 'Make new PINs', exact: true }).click()
    const renewed = page.getByRole('dialog', { name: 'New PINs for Class 8' })
    await renewed.getByText('The old PINs no longer work.', { exact: true }).waitFor()
    assert.equal(await renewed.locator('.sd-pin-cell').count(), 3)
    const fresh = await renewed.locator('tbody tr').filter({ hasText: 'Kavya, R' }).locator('.sd-pin-cell').innerText()
    await renewed.getByRole('button', { name: 'Done', exact: true }).click()
    const old = await context.request.post(api('session'), { data: { phone: number(1), pin: pins[0] }, headers: { origin: base.origin } })
    assert.equal(old.status(), 401, 'The old PIN is refused')
    const again = await browser.newContext()
    await signInWithPin(again, number(1), fresh)
    await again.close()
    console.log('PASS · new PINs for a class replace the old ones')

    // Teachers pasted from a spreadsheet, separated by tabs.
    await page.getByRole('tab', { name: /^Teachers/ }).click()
    await page.getByRole('button', { name: 'Add from a file', exact: true }).click()
    const teachers = page.getByRole('dialog', { name: 'Add teachers from a file' })
    await teachers.getByText('Or paste rows copied from a spreadsheet', { exact: true }).click()
    await teachers.getByLabel('Rows to add').fill(`Name\tMobile\tLanguage\tSubjects\tClasses\tClass teacher of\nLakshmi N\t${number(5)}\tTamil\tTamil; English\t8\t8\nGopi R\t${number(6)}\tEnglish\tComputer\t8\t\n`)
    await teachers.getByRole('button', { name: 'Check the rows', exact: true }).click()
    await teachers.getByText('1 ready to add, 1 with a problem.', { exact: false }).waitFor()
    await teachers.getByText('“Computer” is not one of the school’s subjects.', { exact: true }).waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    assert.ok(await fitsScreen(page), 'The preview fits a phone screen')
    await page.setViewportSize({ width: 1280, height: 900 })
    await teachers.getByRole('button', { name: 'Add 1 teacher', exact: true }).click()
    await page.getByRole('dialog', { name: '1 teacher added' }).getByRole('button', { name: 'Done', exact: true }).click()
    const lakshmi = (await people()).find(person => person.phone === number(5))
    assert.deepEqual([lakshmi.subjects, lakshmi.classIds, lakshmi.classTeacherOf], [['tamil', 'english'], ['8'], '8'])
    console.log('PASS · teachers pasted from a spreadsheet are checked and added with their subjects, classes and class')
  } finally {
    await removeTestPeople()
  }
  assert.ok(!(await people()).some(person => person.phone.startsWith(stem)), 'The test people are removed')
  await context.close()
  assert.deepEqual(errors, [], 'Unexpected browser errors')
} finally {
  await browser.close()
}
