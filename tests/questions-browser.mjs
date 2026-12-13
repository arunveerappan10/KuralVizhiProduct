// Students' questions for their teachers: a question the lesson cannot answer goes to the teacher of that subject
// in the student's class, the teacher answers it, and the student reads and hears the answer. By voice, a student
// sends a question with "ask my teacher", hears the answers with "my questions" and asks more with "follow up", and a
// teacher answers the waiting questions hands-free with "Answer by voice". Questions in other words reach the teacher
// as one, and once the teacher answers, the next student who asks hears that answer at once.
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
// A made-up word keeps the question unanswerable and tells this run's question apart from earlier runs.
const tag = 'zq' + Date.now().toString(36)
const question = `How do we check the answer ${tag}?`
const answer = `Put x = 5 back into 3x + 7. You get 22, so the answer is right. (${tag})`

async function open(accountId, { voice = false, viewport = { width: 1360, height: 950 } } = {}) {
  const context = await browser.newContext({ viewport })
  await signIn(context, accountId)
  if (voice) {
    // Scripted recognition and synthesis drive the real conversation without a microphone. Each phrase is a final result,
    // as both the student's listening and the teacher's dictation expect.
    await context.addInitScript(() => {
      const test = window.voiceTest = { heard: [], spoken: [] }
      class Recognizer {
        start() {
          if (!test.heard.length) return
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
  }
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => errors.push(error.message))
  return { context, page }
}

const fitsScreen = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)

try {
  const { context: studentContext, page } = await open('student-karthik', { voice: true })
  const spoken = () => page.evaluate(() => window.voiceTest.spoken.join(' '))
  const hasSpoken = text => page.waitForFunction(value => window.voiceTest.spoken.join(' ').includes(value), text)
  const say = (...words) => page.evaluate(items => { window.voiceTest.heard.push(...items) }, words)

  await page.goto(url('student/demo-linear'))
  await page.getByRole('heading', { name: 'Linear Equations', exact: true }).waitFor()
  await page.getByRole('textbox', { name: 'Your question', exact: true }).fill(question)
  await page.getByRole('button', { name: 'Submit question', exact: true }).click()
  await page.getByText('No explanation for this question was found in the saved lesson evidence.').waitFor()
  await page.getByText('Sent to Kavitha Raman. The answer will appear on this page and on your lessons page.').waitFor()
  const lessonPanel = page.getByRole('region', { name: 'Your questions to the teacher' })
  await lessonPanel.locator('.mq-item').filter({ hasText: question }).getByText('Waiting for Kavitha Raman').waitFor()
  console.log('PASS · a question the lesson cannot answer goes to the mathematics teacher of the student’s class')

  const { context: teacherContext, page: teacher } = await open('teacher-kavitha', { voice: true })
  await teacher.goto(url('upload'))
  await teacher.getByText(/student questions? (?:is|are) waiting for your answer\./).waitFor()
  await teacher.getByRole('link', { name: /^Student questions\s*,\s*\d+ waiting$/ }).click()
  await teacher.getByRole('heading', { name: 'Student questions', exact: true }).waitFor()
  const card = teacher.locator('.qq-card').filter({ hasText: question })
  await card.getByText('Asked by Karthik M', { exact: false }).waitFor()
  await card.getByText(/^at \d\d:\d\d in the lesson$/).waitFor()
  await card.getByText('The lesson had no answer', { exact: true }).waitFor()
  assert.ok(await card.getByRole('button', { name: 'Send answer', exact: true }).isDisabled(), 'An empty answer cannot be sent')
  await card.getByLabel('Your answer').fill(answer)
  await card.getByRole('button', { name: 'Send answer', exact: true }).click()
  await teacher.getByText('Answer sent. Karthik M can now read and hear it.').waitFor()
  await card.waitFor({ state: 'detached' })
  await teacher.getByRole('tab', { name: /^Answered/ }).click()
  await teacher.locator('.qq-card').filter({ hasText: question }).getByText(answer).waitFor()
  console.log('PASS · the teacher finds the question from the class videos page, sees who asked and where, and answers it')

  await page.goto(url('library'))
  const libraryPanel = page.getByRole('region', { name: 'Your questions to teachers' })
  const item = libraryPanel.locator('.mq-item').filter({ hasText: question })
  await item.getByText('New answer', { exact: true }).waitFor()
  await item.getByText(answer).waitFor()
  await item.getByText('Linear Equations', { exact: true }).waitFor()
  await item.getByRole('button', { name: `Listen to the answer to: ${question}` }).click()
  await hasSpoken('Kavitha Raman answered your question. You asked:')
  await hasSpoken(answer)
  // Showing the answer marks it as seen, so the teacher knows the student has it.
  for (let attempt = 0; ; attempt++) {
    const doubts = await (await studentContext.request.get(new URL('/api/doubts', base).href)).json()
    if (doubts.some(doubt => doubt.question === question && doubt.seenAt)) break
    assert.ok(attempt < 40, 'The answer is marked as seen soon after it is shown')
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  await teacher.reload()
  await teacher.getByRole('tab', { name: /^Answered/ }).click()
  await teacher.locator('.qq-card').filter({ hasText: question }).getByText('Seen by the student', { exact: true }).waitFor()
  console.log('PASS · the student sees the new answer on their lessons page, hears it read aloud, and the teacher sees it was read')

  // A classmate asks the same question. The teacher sends the same answer in one step.
  const sneha = await browser.newContext()
  await signInWithPin(sneha, '9000000209') // Sneha is not a sample account, so she signs in with the demo PIN.
  const asked = await sneha.request.post(new URL('/api/doubts', base).href, {
    data: { lessonId: 'demo-linear', question, language: 'en', reason: 'unanswered' }, headers: { origin: base.origin },
  })
  assert.equal(asked.status(), 201)
  await teacher.reload()
  const repeat = teacher.locator('.qq-card').filter({ hasText: question })
  await repeat.getByText('You answered this question before:').waitFor()
  await repeat.getByRole('button', { name: 'Send the same answer', exact: true }).click()
  await teacher.getByText('Answer sent. Sneha J can now read and hear it.').waitFor()
  await teacher.getByRole('tab', { name: /^Answered/ }).click()
  await teacher.locator('.qq-card').filter({ hasText: question }).getByText('2 students asked:', { exact: false }).waitFor()
  const snehaDoubts = await (await sneha.request.get(new URL('/api/doubts', base).href)).json()
  assert.equal(snehaDoubts.find(doubt => doubt.question === question)?.answer, answer)
  await sneha.request.post(new URL('/api/doubts/seen', base).href, { data: { ids: snehaDoubts.map(doubt => doubt.id) }, headers: { origin: base.origin } })
  await sneha.close()
  console.log('PASS · a repeated question from a classmate gets the earlier answer in one step, and both students are listed')

  await page.goto(url('student/demo-linear'))
  await page.getByRole('heading', { name: 'Linear Equations', exact: true }).waitFor()
  await page.evaluate(() => { window.voiceTest.spoken.length = 0 })
  await say('Which number was moved?', 'ask my teacher', 'my questions', 'stop')
  await page.getByRole('button', { name: 'Start talking', exact: true }).click()
  await hasSpoken('Okay, I have stopped listening.')
  const transcript = await spoken()
  const order = ['Move this number to the other side.', 'I am sending your question to your teacher.', 'Kavitha Raman answered your question.', answer, 'Okay, I have stopped listening.']
  let position = -1
  for (const phrase of order) {
    const found = transcript.indexOf(phrase, position + 1)
    assert.ok(found > position, 'Spoken in order: ' + phrase)
    position = found
  }
  const moved = page.getByRole('region', { name: 'Your questions to the teacher' }).locator('.mq-item').filter({ hasText: 'Which number was moved?' })
  await moved.getByText('Waiting for Kavitha Raman').waitFor()
  await moved.getByRole('button', { name: 'Withdraw the question: Which number was moved?' }).click()
  await moved.waitFor({ state: 'detached' })
  console.log('PASS · by voice the student sends a question with “ask my teacher”, hears the answers with “my questions”, and can withdraw a question')

  // After the answer, the student speaks a follow-up in the same conversation. The teacher sees the conversation so far
  // and speaks the answer, and the student reads and hears it there.
  const followUp = `Can I check it with x = 4 too ${tag}?`
  const reply = `No. x = 4 gives 19, not 22, so 4 is not the answer. (${tag})`
  const valueIs = async (field, text) => {
    for (let attempt = 0; (await field.inputValue()) !== text; attempt++) {
      assert.ok(attempt < 40, `The box shows the spoken words: ${text}`)
      await new Promise(resolve => setTimeout(resolve, 100))
    }
  }
  await page.goto(url('library'))
  const thread = page.getByRole('region', { name: 'Your questions to teachers' }).locator('.mq-item').filter({ hasText: question })
  await say(followUp)
  await thread.getByRole('button', { name: `Ask a follow-up about: ${question}` }).click()
  await valueIs(thread.getByLabel('Your follow-up question'), followUp)
  await thread.getByRole('button', { name: 'Send to Kavitha Raman', exact: true }).click()
  await thread.getByText('Sent to Kavitha Raman. The answer will appear here.').waitFor()
  await thread.getByText('Your follow-up', { exact: true }).waitFor()
  await thread.getByText('Waiting for Kavitha Raman').waitFor()
  assert.ok(await thread.getByText(answer).isVisible(), 'The earlier answer stays in the conversation')

  await teacher.reload()
  const followCard = teacher.locator('.qq-card').filter({ hasText: followUp })
  await followCard.getByText('Follow-up question', { exact: true }).waitFor()
  const earlier = followCard.locator('.qq-thread')
  await earlier.getByText('Earlier in this conversation', { exact: true }).waitFor()
  await earlier.getByText(question).waitFor()
  await earlier.getByText('You replied:', { exact: true }).waitFor()
  await earlier.getByText(answer).waitFor()
  // Listen reads the follow-up with the conversation so far, so the teacher can answer without reading the screen.
  await followCard.getByRole('button', { name: 'Listen to the question', exact: true }).click()
  await teacher.waitForFunction(text => window.voiceTest.spoken.join(' ').includes(text), followUp)
  const heardByTeacher = await teacher.evaluate(() => window.voiceTest.spoken.join(' '))
  let said = -1
  for (const phrase of ['Karthik M asked a follow-up in Linear Equations.', 'Earlier, they asked:', question, 'You replied:', answer, 'Now they ask:', followUp]) {
    const found = heardByTeacher.indexOf(phrase, said + 1)
    assert.ok(found > said, 'Listen says, in order: ' + phrase)
    said = found
  }
  await teacher.evaluate(words => { window.voiceTest.heard.push(words) }, reply)
  await followCard.getByRole('button', { name: 'Speak answer', exact: true }).click()
  await valueIs(followCard.getByLabel('Your answer'), reply)
  await followCard.getByRole('button', { name: 'Send answer', exact: true }).click()
  await teacher.getByText('Answer sent. Karthik M can now read and hear it.').waitFor()

  await page.reload()
  const answered = page.getByRole('region', { name: 'Your questions to teachers' }).locator('.mq-item').filter({ hasText: followUp })
  await answered.getByText(reply).waitFor()
  await answered.getByText('New answer', { exact: true }).waitFor()
  await page.evaluate(() => { window.voiceTest.spoken.length = 0 })
  await answered.getByRole('button', { name: `Listen to the answer to: ${followUp}` }).click()
  await hasSpoken('Kavitha Raman answered your follow-up question. You asked:')
  await hasSpoken(reply)
  await answered.getByRole('button', { name: `Ask a follow-up about: ${followUp}` }).waitFor()
  console.log('PASS · the student asks a follow-up by voice in the same conversation, the teacher hears it with Listen, sees it in context and speaks the answer, and the student hears it')

  // Hands-free in the lesson: "my questions" reads the newest answer first, "follow up" asks about it, and "send" sends
  // the question KuralVizhi read back, without touching the screen.
  const spokenFollowUp = `What if the 7 was on the left side ${tag}?`
  await page.goto(url('student/demo-linear'))
  await page.getByRole('heading', { name: 'Linear Equations', exact: true }).waitFor()
  await page.evaluate(() => { window.voiceTest.spoken.length = 0 })
  await say('my questions', 'follow up', spokenFollowUp, 'send')
  await page.getByRole('button', { name: 'Start talking', exact: true }).click()
  await hasSpoken('Sent to Kavitha Raman. When the answer comes, say my questions to hear it.')
  const handsFree = await spoken()
  let heardAt = -1
  for (const phrase of ['Kavitha Raman answered your follow-up question. You asked:', followUp, reply, 'To ask more about the first one, say follow up.',
    'A follow-up for Kavitha Raman. You last asked:', followUp, 'Now say your follow-up question.', 'Your follow-up question:', spokenFollowUp,
    'Say send to send it to Kavitha Raman, say your question again, or say cancel.', 'Sent to Kavitha Raman.']) {
    const found = handsFree.indexOf(phrase, heardAt + 1)
    assert.ok(found > heardAt, 'Spoken in order: ' + phrase)
    heardAt = found
  }
  const voiceCard = page.getByRole('region', { name: 'Your follow-up question' })
  await voiceCard.getByText(spokenFollowUp, { exact: false }).waitFor()
  await voiceCard.getByText('Sent to Kavitha Raman. The answer will appear with your questions.', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Stop talking', exact: true }).click()
  await voiceCard.getByRole('button', { name: 'Close', exact: true }).click()
  await voiceCard.waitFor({ state: 'detached' })
  const voiced = page.getByRole('region', { name: 'Your questions to the teacher' }).locator('.mq-item').filter({ hasText: spokenFollowUp })
  await voiced.getByText('Waiting for Kavitha Raman').waitFor()
  assert.ok(await voiced.getByText(reply).isVisible(), 'The spoken follow-up continues the same conversation')
  console.log('PASS · hands-free in the lesson, the student hears the answer, says “follow up”, hears the question read back and says “send”')

  // The teacher answers hands-free: KuralVizhi reads the follow-up with the conversation so far, hears the answer, reads
  // it back, and sends it only on "send". "No" drops a wrong answer, and "add more" adds to the answer.
  const wrong = `Use x = 3 instead (${tag})`
  const voiceAnswer = `Then subtract 7 from the left side first (${tag})`
  const more = 'Check it by putting the value back.'
  await teacher.reload()
  await teacher.locator('.qq-card').filter({ hasText: spokenFollowUp }).waitFor()
  await teacher.evaluate(words => { window.voiceTest.spoken.length = 0; window.voiceTest.heard.push(...words) }, [wrong, 'no', voiceAnswer, 'add more', more, 'send'])
  await teacher.getByRole('button', { name: 'Answer by voice', exact: true }).click()
  await teacher.getByText('Answer sent. Karthik M can now read and hear it.').waitFor()
  const round = await teacher.evaluate(() => window.voiceTest.spoken.join(' '))
  let roundAt = -1
  for (const phrase of ['waiting. I will read each one, then listen to your answer.', 'Karthik M asked a follow-up in Linear Equations.', 'Now they ask:',
    spokenFollowUp, 'Say your answer, or say skip.', 'Your answer:', wrong, 'Okay, I did not send it.', 'Your answer:', voiceAnswer, 'Go on.',
    'Your answer:', `${voiceAnswer} ${more}`, 'Say send to send it to Karthik M, say add more, or say your answer again.', 'Sent to Karthik M.']) {
    const found = round.indexOf(phrase, roundAt + 1)
    assert.ok(found > roundAt, 'The voice round says, in order: ' + phrase)
    roundAt = found
  }
  assert.ok(!round.includes(`Sent to Karthik M. ${wrong}`) && !(await teacher.getByText(wrong).count()), 'The answer dropped with “no” was never sent')
  // The round goes on to any other waiting question, so it is stopped here.
  const stopRound = teacher.getByRole('button', { name: 'Stop answering by voice', exact: true })
  if (await stopRound.isVisible()) await stopRound.click()
  await page.reload()
  const voicedAnswer = page.getByRole('region', { name: 'Your questions to the teacher' }).locator('.mq-item').filter({ hasText: spokenFollowUp })
  await voicedAnswer.getByText(`${voiceAnswer} ${more}`, { exact: true }).waitFor()
  console.log('PASS · the teacher answers by voice: KuralVizhi reads the question, drops an answer on “no”, adds to one on “add more”, and sends it on “send”')

  // Two classmates ask the same thing in other words. The teacher sees one question with both wordings and answers
  // once, and the next student who asks hears that answer in the lesson at once, without a new question for the teacher.
  const rule = 'wq' + tag
  const wordings = [`What is the ${rule} rule?`, `${rule} rule means what?`]
  const classmates = []
  for (const [index, phone] of ['9000000211', '9000000213'].entries()) {
    const classmate = await browser.newContext()
    await signInWithPin(classmate, phone)
    const sent = await classmate.request.post(new URL('/api/doubts', base).href, {
      data: { lessonId: 'demo-linear', question: wordings[index], language: 'en', reason: 'student' }, headers: { origin: base.origin },
    })
    assert.equal(sent.status(), 201)
    classmates.push(classmate)
  }
  await teacher.reload()
  await teacher.getByRole('heading', { name: 'Student questions', exact: true }).waitFor()
  const together = teacher.locator('.qq-card').filter({ hasText: wordings[0] })
  await together.getByText('2 students asked:', { exact: false }).waitFor()
  await together.getByText('Also asked as', { exact: true }).waitFor()
  await together.getByText(`“${wordings[1]}”`, { exact: false }).waitFor()
  assert.equal(await teacher.locator('.qq-card').filter({ hasText: wordings[1] }).count(), 1, 'Both wordings are on one card')
  const ruleAnswer = `The ${rule} rule: do the same to both sides.`
  await together.getByLabel('Your answer').fill(ruleAnswer)
  await together.getByRole('button', { name: 'Send to all 2', exact: true }).click()
  await teacher.getByText('Answer sent. 2 students can now read and hear it.').waitFor()
  for (const classmate of classmates) await classmate.close()

  await page.goto(url('student/demo-linear'))
  await page.reload()
  await page.getByRole('textbox', { name: 'Your question', exact: true }).fill(`Explain the ${rule} rule please`)
  await page.getByRole('button', { name: 'Submit question', exact: true }).click()
  const fromTeacher = page.locator('.sw-tutor-answer')
  await fromTeacher.getByText('Your teacher’s answer', { exact: true }).waitFor()
  await fromTeacher.getByText(ruleAnswer, { exact: true }).waitFor()
  const karthikDoubts = await (await studentContext.request.get(new URL('/api/doubts', base).href)).json()
  assert.ok(!karthikDoubts.some(doubt => doubt.question.includes(rule)), 'The question was not sent to the teacher again')
  console.log('PASS · classmates’ questions in other words reach the teacher as one, and the next student hears the teacher’s answer at once')

  await teacher.setViewportSize({ width: 390, height: 844 })
  await teacher.reload()
  await teacher.getByRole('heading', { name: 'Student questions', exact: true }).waitFor()
  await teacher.getByRole('tab', { name: /^Answered/ }).click()
  assert.ok(await fitsScreen(teacher), 'The questions page fits a phone screen')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(url('library'))
  await page.getByRole('region', { name: 'Your questions to teachers' }).waitFor()
  assert.ok(await fitsScreen(page), 'The student’s questions fit a phone screen')
  await teacherContext.close()
  await studentContext.close()
  assert.deepEqual(errors, [], 'Unexpected browser errors')
  console.log('PASS · the teacher’s questions page and the student’s answers fit a phone screen')
} finally {
  await browser.close()
}
