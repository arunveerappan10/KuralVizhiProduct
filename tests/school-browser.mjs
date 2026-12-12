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
    await page.getByText('Hello, Priya · Class 5').waitFor()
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
    await page.getByText('Class 10 has no published lessons yet.').waitFor()
    await page.locator('.sd-class').filter({ has: page.getByRole('heading', { name: 'Class 5', exact: true }) }).getByText('Class teacher: Meena Lakshmi').waitFor()
    await page.getByRole('tab', { name: /^Teachers/ }).click()
    assert.equal(await page.locator('.sd-teachers tbody tr').count(), 5)
    await page.locator('.sd-teachers tbody tr').filter({ hasText: 'Kavitha Raman' }).getByText('3 published').waitFor()
    await page.locator('.sd-teachers tbody tr').filter({ hasText: 'Meena Lakshmi' }).getByText('5 · class teacher', { exact: true }).waitFor()
    // Who teaches each class: no one teaches Social Science in Class 5, and Ramesh Babu teaches it in Classes 9 and 10.
    const grid = page.getByRole('table', { name: 'Teachers by class and subject' })
    const class5 = grid.getByRole('row', { name: /^Class 5 / })
    await class5.getByText('Class teacher: Meena Lakshmi').waitFor()
    await class5.getByRole('button', { name: 'Kavitha Raman', exact: true }).waitFor()
    assert.equal(await class5.getByText('Not assigned').count(), 1)
    await grid.getByRole('row', { name: /^Class 9 / }).getByRole('button', { name: 'Ramesh Babu', exact: true }).click()
    const ramesh = page.getByRole('dialog', { name: 'Ramesh Babu' })
    assert.deepEqual(await ramesh.locator('tbody th').allInnerTexts(), ['Class 9', 'Class 10'])
    await ramesh.getByRole('button', { name: 'Close' }).click()
    await page.getByRole('button', { name: 'Kavitha Raman, details' }).click()
    const kavitha = page.getByRole('dialog', { name: 'Kavitha Raman' })
    await kavitha.getByText('Class teacher of Class 9.').waitFor()
    const fifth = await kavitha.locator('tbody tr').filter({ has: page.getByRole('rowheader', { name: 'Class 5', exact: true }) }).locator('td').allInnerTexts()
    assert.deepEqual(fifth.slice(0, 3), ['Mathematics', '6', '1'], 'Class 5: 6 students and her Adding Fractions lesson')
    assert.match(fifth[3], /^[1-6] of 6$/, 'Priya, at least, has watched it')
    await kavitha.getByRole('button', { name: 'Close' }).click()
    console.log('PASS · the principal sees who teaches each class, and each teacher’s classes, lessons and who watched them')

    await page.getByRole('tab', { name: /^Students/ }).click()
    await page.getByRole('group', { name: 'Class' }).getByRole('button', { name: 'Class 5', exact: true }).click()
    assert.equal(await page.locator('.sd-table tbody tr').count(), 6)
    await page.getByRole('button', { name: 'Priya S, details' }).click()
    const student = page.getByRole('dialog', { name: 'Priya S' })
    // A server used for earlier runs can hold the same question more than once.
    await student.getByText('“what does one quarter mean”').first().waitFor()
    await student.getByText('Demo PIN 123456', { exact: true }).waitFor()
    await student.getByRole('button', { name: 'Close' }).click()

    await page.getByRole('tab', { name: /^Lessons/ }).click()
    await page.getByRole('button', { name: 'Adding Fractions, who watched' }).click()
    const lesson = page.getByRole('dialog', { name: 'Adding Fractions' })
    const priya = lesson.locator('tbody tr').filter({ hasText: 'Priya S' })
    assert.equal(await priya.getByText('Not started').count(), 0, 'Her real study shows')
    await lesson.locator('.sd-questions').getByText('“what does one quarter mean”').first().waitFor()
    await lesson.getByRole('button', { name: 'Open the lesson' }).click()
    // The lesson page's own heading, not the panel's title, which has the same name.
    await page.getByRole('heading', { name: 'Adding Fractions', exact: true, level: 1 }).waitFor()
    console.log('PASS · the principal sees classes, teachers, students, and who watched a lesson, including what was asked')

    // The principal adds a student to Class 7, where no one is yet, and gets their PIN. The student signs in with
    // their number and PIN. The principal moves them to Class 9, which their open page shows, gives them a new PIN,
    // and then removes them.
    const people = async () => (await context.request.get(new URL('/api/school/people', base).href)).json()
    const unique = String(Date.now()).slice(-8)
    const studentName = 'Test Student ' + unique
    const studentPhone = '97' + unique
    const teacherName = 'Test Teacher ' + unique
    const teacherPhone = '87' + unique
    const classCount = (count) => page.getByRole('tab', { name: /^Classes/ }).getByText(String(count), { exact: true }).waitFor()
    const classChip = (name) => page.getByRole('group', { name: 'Class' }).getByRole('button', { name, exact: true })
    try {
      await page.goto(url('school'))
      await classCount(3)
      await page.getByRole('tab', { name: /^Students/ }).click()
      await page.getByRole('button', { name: 'Add student', exact: true }).click()
      const form = page.getByRole('dialog', { name: 'Add a student' })
      await form.getByRole('button', { name: 'Add student', exact: true }).click()
      await form.getByRole('alert').filter({ hasText: 'Enter the full name.' }).waitFor()
      await form.getByLabel('Full name').fill(studentName)
      await form.getByLabel('Mobile number').fill('90000 00101')
      // Every class from 1 to 10 can be chosen, one for each standard.
      const classSelect = form.getByRole('combobox', { name: 'Class', exact: true })
      assert.deepEqual(await classSelect.locator('option:not([disabled])').allInnerTexts(), Array.from({ length: 10 }, (_, index) => `Class ${index + 1}`))
      await form.getByRole('button', { name: 'Add student', exact: true }).click()
      await form.getByRole('alert').filter({ hasText: 'Choose the student’s class.' }).waitFor()
      await classSelect.selectOption('7')
      await form.getByText('No teacher teaches Class 7 yet.', { exact: false }).waitFor()
      await form.getByRole('button', { name: 'Add student', exact: true }).click()
      // A student can share a brother's or sister's number, but not a teacher's.
      await form.getByRole('alert').filter({ hasText: 'This mobile number already belongs to Kavitha Raman.' }).waitFor()
      await form.getByText('When you add them, KuralVizhi makes their sign-in PIN and shows it to you once', { exact: false }).waitFor()
      await form.getByLabel('Mobile number').fill(studentPhone)
      await form.getByRole('button', { name: 'Add student', exact: true }).click()
      const shownPhone = `${studentPhone.slice(0, 5)} ${studentPhone.slice(5)}`
      const slip = page.getByRole('dialog', { name: `${studentName} can sign in now` })
      const studentPin = await slip.locator('.sd-pin').innerText()
      assert.match(studentPin, /^\d{6}$/)
      assert.notEqual(studentPin, '123456')
      await slip.getByText(`+91 ${shownPhone}`, { exact: true }).waitFor()
      await slip.getByText('This PIN is shown only now. Give it to ' + studentName + ' or a parent', { exact: false }).waitFor()
      // The message to send has the number and PIN. On paper, only the slip is printed.
      await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base.origin })
      await slip.getByRole('button', { name: 'Copy as a message', exact: true }).click()
      await slip.getByRole('button', { name: 'Message copied', exact: true }).waitFor()
      const message = await page.evaluate(() => navigator.clipboard.readText())
      assert.ok(message.includes(`${studentName} (Class 7)`) && message.includes(`mobile number ${shownPhone} and the PIN ${studentPin}`), message)
      assert.ok(message.includes(base.origin + '/#/login/student'), message)
      // Printing hides the rest of the page from the accessibility tree too, so these use the page's own classes.
      await page.emulateMedia({ media: 'print' })
      assert.ok(await page.locator('.sd-slip .sd-pin').isVisible(), 'The slip prints')
      assert.ok(!(await page.locator('.sd-head h1').isVisible()), 'The dashboard does not print')
      assert.ok(!(await page.locator('.sd-sheet .sd-form-actions button').first().isVisible()), 'Nor do the buttons')
      await page.emulateMedia({ media: 'screen' })
      await slip.getByRole('button', { name: 'Done', exact: true }).click()
      await page.getByRole('status').filter({ hasText: `Added ${studentName} to Class 7. They sign in with +91 ${shownPhone} and the PIN you were shown.` }).waitFor()
      await page.locator('.sd-tile').filter({ hasText: 'Students' }).getByText('18', { exact: true }).waitFor()
      await page.getByRole('button', { name: `${studentName}, details` }).waitFor()
      await classCount(4)
      await classChip('Class 7').click()
      assert.equal(await page.locator('.sd-students tbody tr').count(), 1, 'Only the new student is in Class 7')
      await page.getByText('Classes 7 and 10 have no published lessons yet.').waitFor()
      await page.getByText('Class 7 has no teachers yet, so its students’ questions cannot reach a teacher.').waitFor()

      const newcomer = await browser.newContext({ viewport: { width: 1280, height: 900 } })
      const studentPage = await newcomer.newPage()
      studentPage.setDefaultTimeout(10000)
      studentPage.on('pageerror', error => errors.push(error.message))
      const studentSignIn = async (pin) => {
        await studentPage.getByLabel('Mobile number').fill(studentPhone)
        await studentPage.getByLabel('PIN', { exact: true }).fill(pin)
        await studentPage.getByRole('button', { name: 'Sign in', exact: true }).click()
      }
      await studentPage.goto(url('login/student'))
      await studentSignIn('123456')
      await studentPage.getByRole('alert').filter({ hasText: 'The mobile number and PIN do not match.' }).waitFor()
      await studentSignIn(studentPin)
      await studentPage.getByText(`Hello, Test · Class 7`).waitFor()
      console.log('PASS · the principal adds a student to an empty class and gets their PIN once, and the student signs in with it')

      await page.getByRole('button', { name: `Edit ${studentName}`, exact: true }).click()
      const edit = page.getByRole('dialog', { name: `Edit ${studentName}` })
      assert.equal(await edit.getByLabel('Full name').inputValue(), studentName)
      assert.equal(await edit.getByRole('combobox', { name: 'Class', exact: true }).inputValue(), '7')
      await edit.getByRole('combobox', { name: 'Class', exact: true }).selectOption('9')
      await edit.getByRole('button', { name: 'Save changes', exact: true }).click()
      await page.getByRole('status').filter({ hasText: `Saved the changes to ${studentName}.` }).waitFor()
      // Class 7 has no one left, so it leaves the dashboard, and the list shows every class again.
      await classCount(3)
      await classChip('Class 7').waitFor({ state: 'detached' })
      assert.equal(await classChip('All classes').getAttribute('aria-pressed'), 'true')
      await page.locator('.sd-students tbody tr').filter({ hasText: studentName }).getByRole('cell', { name: 'Class 9', exact: true }).waitFor()
      // The student keeps their session, and their next page shows the Class 9 lessons.
      await studentPage.reload()
      await studentPage.getByText(`Hello, Test · Class 9`).waitFor()
      await studentPage.locator('.sw-lesson-card').nth(1).waitFor()
      assert.equal(await studentPage.locator('.sw-lesson-card').count(), 2, 'The two Class 9 lessons')

      // The student forgets their PIN. A new one signs them out until they use it, and the old one stops working.
      await page.getByRole('button', { name: `${studentName}, details` }).click()
      const studentSheet = page.getByRole('dialog', { name: studentName, exact: true })
      await studentSheet.getByText(/^Own PIN, given \d{1,2} [A-Z][a-z]{2} \d{4}$/).waitFor()
      await studentSheet.getByRole('button', { name: 'Reset PIN', exact: true }).click()
      const resetConfirm = page.getByRole('dialog', { name: `Reset ${studentName}’s PIN?` })
      await resetConfirm.getByText('The old PIN stops working.', { exact: false }).waitFor()
      await resetConfirm.getByRole('button', { name: 'Reset PIN', exact: true }).click()
      const newSlip = page.getByRole('dialog', { name: `New PIN for ${studentName}` })
      const newPin = await newSlip.locator('.sd-pin').innerText()
      assert.ok(/^\d{6}$/.test(newPin) && newPin !== studentPin)
      await newSlip.getByRole('button', { name: 'Done', exact: true }).click()
      await page.getByRole('status').filter({ hasText: `${studentName} has a new PIN. The old one no longer works.` }).waitFor()
      await studentSheet.getByRole('button', { name: 'Close', exact: true }).click()
      await studentPage.reload()
      await studentPage.getByRole('heading', { name: 'Sign in', exact: true }).waitFor()
      await studentSignIn(studentPin)
      await studentPage.getByRole('alert').filter({ hasText: 'The mobile number and PIN do not match.' }).waitFor()
      await studentSignIn(newPin)
      await studentPage.getByText(`Hello, Test · Class 9`).waitFor()

      await page.getByRole('button', { name: `Remove ${studentName}`, exact: true }).click()
      const confirm = page.getByRole('dialog', { name: `Remove ${studentName}?` })
      await confirm.getByText('Their study history and their questions to teachers are deleted.', { exact: false }).waitFor()
      await confirm.getByRole('button', { name: 'Remove student', exact: true }).click()
      await page.getByRole('status').filter({ hasText: `Removed ${studentName} from the school.` }).waitFor()
      await page.getByRole('button', { name: `${studentName}, details` }).waitFor({ state: 'detached' })
      await page.locator('.sd-tile').filter({ hasText: 'Students' }).getByText('17', { exact: true }).waitFor()
      // The removed student is signed out the next time their page talks to the server.
      await studentPage.reload()
      await studentPage.getByRole('heading', { name: 'Sign in', exact: true }).waitFor()
      await newcomer.close()
      console.log('PASS · the principal moves the student to another class, which their page shows, gives them a new PIN, then removes them and they are signed out')

      await page.getByRole('tab', { name: /^Teachers/ }).click()
      await page.getByRole('button', { name: 'Add teacher', exact: true }).click()
      const teacherForm = page.getByRole('dialog', { name: 'Add a teacher' })
      await teacherForm.getByLabel('Full name').fill(teacherName)
      await teacherForm.getByLabel('Mobile number').fill(teacherPhone)
      await teacherForm.getByRole('checkbox', { name: 'Social Science' }).check()
      // Every class from 1 to 10 is offered, including classes no one is in yet.
      assert.deepEqual(await teacherForm.getByRole('group', { name: 'Classes' }).getByRole('checkbox').evaluateAll((boxes) => boxes.map((box) => box.closest('label').textContent)),
        Array.from({ length: 10 }, (_, index) => `Class ${index + 1}`))
      await teacherForm.getByRole('checkbox', { name: 'Class 5', exact: true }).check()
      await teacherForm.getByRole('checkbox', { name: 'Class 7', exact: true }).check()
      await teacherForm.getByLabel('Class teacher of').selectOption('5')
      await teacherForm.getByText('Meena Lakshmi is the class teacher of Class 5 now. The new teacher takes over.').waitFor()
      await teacherForm.getByLabel('Class teacher of').selectOption('7')
      await teacherForm.getByRole('button', { name: 'Add teacher', exact: true }).click()
      const teacherSlip = page.getByRole('dialog', { name: `${teacherName} can sign in now` })
      await teacherSlip.getByText('Social Science · Classes 5 and 7', { exact: false }).first().waitFor()
      await teacherSlip.getByRole('button', { name: 'Done', exact: true }).click()
      await page.getByRole('status').filter({ hasText: `Added ${teacherName}.` }).waitFor()
      // Social Science in Class 5 now has a teacher, and Class 7 joins the school with its class teacher.
      const grid = page.getByRole('table', { name: 'Teachers by class and subject' })
      const class5Row = grid.getByRole('row', { name: /^Class 5 / })
      await class5Row.getByRole('button', { name: teacherName, exact: true }).waitFor()
      assert.equal(await class5Row.getByText('Not assigned').count(), 0)
      await grid.getByRole('row', { name: /^Class 7 / }).getByText(`Class teacher: ${teacherName}`).waitFor()
      await classCount(4)
      await page.locator('.sd-teachers tbody tr').filter({ hasText: teacherName }).getByText('7 · class teacher', { exact: true }).waitFor()
      console.log('PASS · the principal adds a teacher to a class and to an empty class, and sees them in the class grid')

      // From the teacher's details, the principal swaps Class 7 for Class 9.
      await page.getByRole('button', { name: `${teacherName}, details` }).click()
      const sheet = page.getByRole('dialog', { name: teacherName, exact: true })
      await sheet.getByRole('button', { name: 'Edit details', exact: true }).click()
      const teacherEdit = page.getByRole('dialog', { name: `Edit ${teacherName}` })
      assert.ok(await teacherEdit.getByRole('checkbox', { name: 'Social Science' }).isChecked())
      assert.equal(await teacherEdit.getByLabel('Class teacher of').inputValue(), '7')
      await teacherEdit.getByRole('checkbox', { name: 'Class 7', exact: true }).uncheck()
      assert.equal(await teacherEdit.getByLabel('Class teacher of').inputValue(), '', 'A class teacher must teach the class')
      await teacherEdit.getByRole('checkbox', { name: 'Class 9', exact: true }).check()
      await teacherEdit.getByLabel('Class teacher of').selectOption('9')
      await teacherEdit.getByText(`Kavitha Raman is the class teacher of Class 9 now. ${teacherName} takes over.`).waitFor()
      await teacherEdit.getByLabel('Class teacher of').selectOption('')
      await teacherEdit.getByRole('button', { name: 'Save changes', exact: true }).click()
      await page.getByRole('status').filter({ hasText: `Saved the changes to ${teacherName}.` }).waitFor()
      await classCount(3)
      await sheet.locator('tbody th').first().waitFor()
      assert.deepEqual(await sheet.locator('table').first().locator('tbody th').allInnerTexts(), ['Class 5', 'Class 9'], 'The open details show the new classes')
      await grid.getByRole('row', { name: /^Class 9 / }).getByRole('button', { name: teacherName, exact: true }).waitFor()
      await grid.getByRole('row', { name: /^Class 9 / }).getByText('Class teacher: Kavitha Raman').waitFor()
      await grid.getByRole('row', { name: /^Class 7 / }).waitFor({ state: 'detached' })

      await sheet.getByRole('button', { name: 'Remove from school', exact: true }).click()
      await page.getByRole('dialog', { name: `Remove ${teacherName}?` }).getByRole('button', { name: 'Remove teacher', exact: true }).click()
      await page.getByRole('status').filter({ hasText: `Removed ${teacherName} from the school.` }).waitFor()
      await page.locator('.sd-teachers tbody tr').filter({ hasText: teacherName }).waitFor({ state: 'detached' })
      assert.equal(await page.locator('.sd-teachers tbody tr').count(), 5)
      console.log('PASS · the principal changes the teacher’s classes from their details, then removes them')
    } finally {
      // Leave the school as it was, even after a failure.
      for (const person of await people()) {
        if (person.phone === studentPhone || person.phone === teacherPhone) {
          await context.request.delete(new URL('/api/school/people/' + person.id, base).href, { headers: { origin: base.origin } })
        }
      }
    }

    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(url('school'))
    await page.getByRole('heading', { name: 'School dashboard', exact: true }).waitFor()
    await page.getByRole('tab', { name: /^Lessons/ }).click()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'The dashboard fits a phone screen')
    await page.getByRole('tab', { name: /^Students/ }).click()
    await page.getByRole('button', { name: 'Add student', exact: true }).click()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'The add form fits a phone screen')
    await page.getByRole('dialog', { name: 'Add a student' }).getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.getByRole('tab', { name: /^Teachers/ }).click()
    await page.getByRole('button', { name: 'Add teacher', exact: true }).click()
    const phoneForm = page.getByRole('dialog', { name: 'Add a teacher' })
    await phoneForm.getByRole('checkbox', { name: 'Class 10', exact: true }).waitFor()
    assert.ok(await phoneForm.evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth + 1), 'The teacher form, with every class, fits a phone screen')
    await phoneForm.getByRole('button', { name: 'Cancel', exact: true }).click()
    await context.close()
    console.log('PASS · the dashboard and the add form fit a phone screen')
  }

  {
    // The principal asks about the school out loud and by typing, hears each answer, and moves around the dashboard by voice.
    const { context, page } = await open('admin-revathi', { voice: true })
    const say = (...words) => page.evaluate(items => { window.voiceTest.heard.push(...items) }, words)
    const hasSpoken = text => page.waitForFunction(value => window.voiceTest.spoken.join(' ').includes(value), text)
    await page.goto(url('school'))
    await page.getByRole('heading', { name: 'School dashboard', exact: true }).waitFor()
    const panel = page.getByRole('region', { name: 'Ask about your school' })
    const reply = panel.locator('.sv-reply')
    const askByVoice = () => panel.getByRole('button', { name: 'Ask by voice', exact: true }).click()
    const ask = async (question) => {
      await panel.getByLabel('Your question').fill(question)
      await panel.getByRole('button', { name: 'Ask', exact: true }).click()
    }
    await panel.getByRole('button', { name: 'Hear today’s briefing', exact: true }).click()
    await hasSpoken('Here is today’s briefing for Kalvi Demo Higher Secondary School.')
    await hasSpoken('17 students and 5 teachers.')
    await hasSpoken('Class 10 has no published lessons yet.')
    await reply.filter({ hasText: /^Good (?:morning|afternoon|evening), Revathi\./ }).waitFor()
    console.log('PASS · the principal hears today’s briefing, with what needs attention, without the microphone')

    await say('how is class 5 doing')
    await askByVoice()
    await hasSpoken('Class 5 has 6 students.')
    await panel.getByText('“how is class 5 doing”').waitFor()
    await panel.getByRole('button', { name: 'Show Class 5 students', exact: true }).click()
    await page.getByRole('tab', { name: /^Students/ }).and(page.locator('[aria-selected="true"]')).waitFor()
    assert.equal(await page.locator('.sd-students tbody tr').count(), 6, 'The six students of Class 5')
    await say('show the teachers')
    await askByVoice()
    await hasSpoken('Showing the teachers.')
    await page.getByRole('tab', { name: /^Teachers/ }).and(page.locator('[aria-selected="true"]')).waitFor()
    await say('open Meena Lakshmi')
    await askByVoice()
    const meena = page.getByRole('dialog', { name: 'Meena Lakshmi' })
    await meena.getByText('Class teacher of Class 5.').waitFor()
    await meena.getByRole('button', { name: 'Close' }).click()
    console.log('PASS · the principal asks about a class by voice, then opens its students, the teachers and a teacher’s details by voice')

    await ask('Who teaches social science in class 5?')
    await reply.filter({ hasText: 'Nobody teaches Social Science in Class 5 yet.' }).waitFor()
    await hasSpoken('Nobody teaches Social Science in Class 5 yet.')
    const examples = panel.getByRole('group', { name: 'Example questions' })
    await examples.getByRole('button', { name: 'How many questions are waiting?', exact: true }).click()
    await reply.filter({ hasText: /student questions? (?:is|are) waiting|No student questions are waiting/ }).waitFor()
    await examples.getByRole('button', { name: 'Where did students get lost?', exact: true }).click()
    await reply.filter({ hasText: /asked the most at|not asked enough questions/ }).waitFor()
    await ask('What is the weather like?')
    await reply.filter({ hasText: 'Sorry, I can’t answer that yet. Try asking: What needs attention?' }).waitFor()
    console.log('PASS · typed and example questions are answered aloud, and a question it cannot answer gets examples to try')

    await page.setViewportSize({ width: 390, height: 844 })
    await panel.getByRole('button', { name: 'Hear today’s briefing', exact: true }).click()
    await reply.filter({ hasText: 'Here is today’s briefing' }).waitFor()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'The panel and its answer fit a phone screen')
    await context.close()
    console.log('PASS · the voice panel and its answers fit a phone screen')
  }
  assert.deepEqual(errors, [], 'Unexpected browser errors')
} finally {
  await browser.close()
}
