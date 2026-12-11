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
    // The lesson page's own heading, not the panel's title, which has the same name.
    await page.getByRole('heading', { name: 'Adding Fractions', exact: true, level: 1 }).waitFor()
    console.log('PASS · the principal sees classes, teachers, students, and who watched a lesson, including what was asked')

    // The principal adds a student to a class the school does not have yet. The student signs in with their number,
    // and the class leaves the dashboard again when they are removed.
    const people = async () => (await context.request.get(new URL('/api/school/people', base).href)).json()
    const unique = String(Date.now()).slice(-8)
    const studentName = 'Test Student ' + unique
    const studentPhone = '97' + unique
    const teacherName = 'Test Teacher ' + unique
    const teacherPhone = '87' + unique
    const classCount = (count) => page.getByRole('tab', { name: /^Classes/ }).getByText(String(count), { exact: true }).waitFor()
    try {
      await page.goto(url('school'))
      await classCount(3)
      await page.getByRole('tab', { name: /^Students/ }).click()
      await page.getByRole('button', { name: 'Add student', exact: true }).click()
      const form = page.getByRole('dialog', { name: 'Add a student' })
      await form.getByRole('button', { name: 'Add student', exact: true }).click()
      await form.getByRole('alert').filter({ hasText: 'Enter the full name.' }).waitFor()
      await form.getByLabel('Full name').fill(studentName)
      await form.getByLabel('Mobile number').fill('90000 00202')
      // Every standard from 1 to 12 and every section from A to H can be chosen.
      const standardsOffered = await form.getByRole('combobox', { name: 'Class', exact: true }).locator('option:not([disabled])').allInnerTexts()
      assert.deepEqual(standardsOffered, Array.from({ length: 12 }, (_, index) => `Class ${index + 1}`))
      assert.deepEqual(await form.getByRole('combobox', { name: 'Section', exact: true }).locator('option').allInnerTexts(), ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'])
      await form.getByRole('button', { name: 'Add student', exact: true }).click()
      await form.getByRole('alert').filter({ hasText: 'Choose the student’s class.' }).waitFor()
      await form.getByRole('combobox', { name: 'Class', exact: true }).selectOption('7')
      await form.getByRole('combobox', { name: 'Section', exact: true }).selectOption('C')
      await form.getByText('Class 7 C is a new class for the school. Add its teachers too', { exact: false }).waitFor()
      await form.getByRole('button', { name: 'Add student', exact: true }).click()
      await form.getByRole('alert').filter({ hasText: 'This mobile number already belongs to Karthik M.' }).waitFor()
      await form.getByLabel('Mobile number').fill(studentPhone)
      await form.getByRole('button', { name: 'Add student', exact: true }).click()
      await page.getByRole('status').filter({ hasText: `Added ${studentName} to Class 7 C. They can sign in with +91 ${studentPhone.slice(0, 5)} ${studentPhone.slice(5)} and the code 123456.` }).waitFor()
      await page.locator('.sd-tile').filter({ hasText: 'Students' }).getByText('18', { exact: true }).waitFor()
      await page.getByRole('button', { name: `${studentName}, details` }).waitFor()
      await classCount(4)
      await page.getByRole('group', { name: 'Class' }).getByRole('button', { name: 'Class 7 C', exact: true }).click()
      assert.equal(await page.locator('.sd-students tbody tr').count(), 1, 'Only the new student is in Class 7 C')
      await page.getByText('Classes 7 C and 10 B have no published lessons yet.').waitFor()
      await page.getByText('Class 7 C has no teachers yet, so its students’ questions cannot reach a teacher.').waitFor()

      const newcomer = await browser.newContext({ viewport: { width: 1280, height: 900 } })
      const studentPage = await newcomer.newPage()
      studentPage.setDefaultTimeout(10000)
      studentPage.on('pageerror', error => errors.push(error.message))
      await studentPage.goto(url('login/student'))
      await studentPage.getByLabel('Mobile number').fill(studentPhone)
      await studentPage.getByRole('button', { name: 'Send code', exact: true }).click()
      await studentPage.getByLabel('One-time code').fill('123456')
      await studentPage.getByRole('button', { name: 'Verify and sign in', exact: true }).click()
      await studentPage.getByText(`Hello, Test · Class 7 C`).waitFor()

      await page.getByRole('button', { name: `Remove ${studentName}`, exact: true }).click()
      const confirm = page.getByRole('dialog', { name: `Remove ${studentName}?` })
      await confirm.getByText('Their study history and their questions to teachers are deleted.', { exact: false }).waitFor()
      await confirm.getByRole('button', { name: 'Remove student', exact: true }).click()
      await page.getByRole('status').filter({ hasText: `Removed ${studentName} from the school.` }).waitFor()
      await page.getByRole('button', { name: `${studentName}, details` }).waitFor({ state: 'detached' })
      await page.locator('.sd-tile').filter({ hasText: 'Students' }).getByText('17', { exact: true }).waitFor()
      // Class 7 C has no one left, so it leaves the dashboard, and the list shows every class again.
      await classCount(3)
      await page.getByRole('group', { name: 'Class' }).getByRole('button', { name: 'Class 7 C', exact: true }).waitFor({ state: 'detached' })
      assert.equal(await page.getByRole('group', { name: 'Class' }).getByRole('button', { name: 'All classes', exact: true }).getAttribute('aria-pressed'), 'true')
      assert.equal(await page.locator('.sd-students tbody tr').count(), 17)
      // The removed student is signed out the next time their page talks to the server.
      await studentPage.reload()
      await studentPage.getByRole('heading', { name: 'Sign in', exact: true }).waitFor()
      await newcomer.close()
      console.log('PASS · the principal adds a student to a new class, who signs in with their number, then removes them and they are signed out')

      await page.getByRole('tab', { name: /^Teachers/ }).click()
      await page.getByRole('button', { name: 'Add teacher', exact: true }).click()
      const teacherForm = page.getByRole('dialog', { name: 'Add a teacher' })
      await teacherForm.getByLabel('Full name').fill(teacherName)
      await teacherForm.getByLabel('Mobile number').fill(teacherPhone)
      await teacherForm.getByRole('checkbox', { name: 'Social Science' }).check()
      await teacherForm.getByRole('checkbox', { name: 'Class 5 A' }).check()
      // A class the school does not have yet is added from the picker, and is chosen at once.
      const addClass = teacherForm.getByRole('button', { name: 'Add class', exact: true })
      assert.ok(await addClass.isDisabled(), 'A class must be chosen first')
      await teacherForm.getByRole('combobox', { name: 'Another class', exact: true }).selectOption('11')
      await teacherForm.getByRole('combobox', { name: 'Section', exact: true }).selectOption('D')
      await addClass.click()
      assert.ok(await teacherForm.getByRole('checkbox', { name: 'Class 11 D' }).isChecked())
      await teacherForm.getByText('Class 11 D is a new class for the school', { exact: false }).waitFor()
      await teacherForm.getByLabel('Class teacher of').selectOption('5-A')
      await teacherForm.getByText('Meena Lakshmi is the class teacher of Class 5 A now. The new teacher takes over.').waitFor()
      await teacherForm.getByLabel('Class teacher of').selectOption('11-D')
      await teacherForm.getByRole('button', { name: 'Add teacher', exact: true }).click()
      await page.getByRole('status').filter({ hasText: `Added ${teacherName}.` }).waitFor()
      // Social Science in Class 5 A now has a teacher, and Class 11 D joins the school with its class teacher.
      const grid = page.getByRole('table', { name: 'Teachers by class and subject' })
      const class5Row = grid.getByRole('row', { name: /^Class 5 A/ })
      await class5Row.getByRole('button', { name: teacherName, exact: true }).waitFor()
      assert.equal(await class5Row.getByText('Not assigned').count(), 0)
      await grid.getByRole('row', { name: /^Class 11 D/ }).getByText(`Class teacher: ${teacherName}`).waitFor()
      await classCount(4)
      await page.locator('.sd-teachers tbody tr').filter({ hasText: teacherName }).getByText('11 D · class teacher').waitFor()
      await page.getByRole('button', { name: `${teacherName}, details` }).click()
      const sheet = page.getByRole('dialog', { name: teacherName })
      await sheet.getByRole('button', { name: 'Remove from school', exact: true }).click()
      await page.getByRole('dialog', { name: `Remove ${teacherName}?` }).getByText('Class 11 D will need a new class teacher.', { exact: false }).waitFor()
      await page.getByRole('dialog', { name: `Remove ${teacherName}?` }).getByRole('button', { name: 'Remove teacher', exact: true }).click()
      await page.getByRole('status').filter({ hasText: `Removed ${teacherName} from the school.` }).waitFor()
      await page.locator('.sd-teachers tbody tr').filter({ hasText: teacherName }).waitFor({ state: 'detached' })
      assert.equal(await page.locator('.sd-teachers tbody tr').count(), 5)
      await grid.getByRole('row', { name: /^Class 11 D/ }).waitFor({ state: 'detached' })
      await classCount(3)
      console.log('PASS · the principal adds a teacher to a class and to a new class, sees them in the class grid, and removes them')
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
    await phoneForm.getByRole('button', { name: 'Add class', exact: true }).waitFor()
    assert.ok(await phoneForm.evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth + 1), 'The teacher form, with its class picker, fits a phone screen')
    await phoneForm.getByRole('button', { name: 'Cancel', exact: true }).click()
    await context.close()
    console.log('PASS · the dashboard and the add form fit a phone screen')
  }
  assert.deepEqual(errors, [], 'Unexpected browser errors')
} finally {
  await browser.close()
}
