// Everyone who chooses Tamil sees Tamil everywhere: a student, a teacher and the principal open every page, panel and
// dialog they can reach, and each is checked for English words. Allowed are brand and product names, file formats,
// maths, the few English words used as they are in Tamil, and content marked as English, such as a student's own
// English question.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const base = new URL(process.env.TEST_BASE_URL || 'http://localhost:3000')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use a local test server')
const browser = await chromium.launch()
const errors = []

// Words kept in English in the Tamil interface: the product's name, names of other products and file formats, the PIN,
// the language choice "English", and keyboard keys. Names with digits, dots, dashes or underscores, such as Node.js,
// .env or GEMINI_API_KEY, single letters, and triangle vertices such as ABC are allowed too.
const allowed = new Set(['KuralVizhi', 'AI', 'PIN', 'English', 'Tab', 'Enter', 'Gemini', 'Ollama', 'Docker', 'Claude', 'WebM', 'MOV', 'MKV', 'MiB', 'KiB', 'MB',
  'WhatsApp', 'Excel', 'Google', 'Sheets', 'CSV'])
const englishWords = (text) => (text.replace(/\bhttps?:\/\/\S+/gu, ' ').match(/\.?[A-Za-z][\w.-]*/gu) ?? [])
  .filter((word) => word.length > 1 && !/[\d._-]/u.test(word) && !allowed.has(word) && !/^[A-C]{2,3}$/u.test(word))

const problems = []
const checked = []
/** Every visible text, label, title and placeholder on the page, including words drawn on boards. */
async function check(page, where) {
  checked.push(where)
  const texts = await page.evaluate(() => {
    const out = []
    const visible = (el) => el.checkVisibility({ checkVisibilityCSS: true })
    // Content marked as English, such as a student's English question, may stay English. A marked element that holds
    // controls or headings is part of the interface, so it is checked.
    const englishContent = (el) => {
      const marked = el.closest('[lang]')
      return marked?.getAttribute('lang') === 'en' && !marked.querySelector('button, a, input, select, textarea, label, h1, h2, h3')
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement
      const text = node.textContent.replace(/\s+/g, ' ').trim()
      // Avatars show a person's initials.
      if (text && el && !el.closest('script, style, [class*="avatar"]') && visible(el) && !englishContent(el)) out.push(text)
    }
    for (const el of document.querySelectorAll('[aria-label], [title], [placeholder], img[alt]')) {
      if (!visible(el) || englishContent(el)) continue
      for (const name of ['aria-label', 'title', 'placeholder', 'alt']) if (el.getAttribute(name)) out.push(el.getAttribute(name))
    }
    return out
  })
  for (const text of texts) {
    const words = englishWords(text)
    if (words.length) problems.push(`${where}: ${words.join(', ')} in “${text}”`)
  }
}

const settle = (page, ms = 800) => page.waitForTimeout(ms)
/**
 * Scripted speech for the hands-free steps, so they run without a microphone: each recognition gives the next phrase in
 * window.voiceTest.heard, and speech ends at once.
 */
function scriptedSpeech() {
  const test = window.voiceTest = { heard: [], spoken: [] }
  class Recognizer {
    start() {
      if (!test.heard.length) return
      const words = test.heard.shift()
      setTimeout(() => {
        this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: words }], { isFinal: true })] })
        this.onend?.()
      }, 30)
    }
    stop() {}
    abort() {}
  }
  Object.defineProperty(window, 'SpeechRecognition', { value: Recognizer, configurable: true })
  window.speechSynthesis.getVoices = () => []
  window.speechSynthesis.speak = (utterance) => {
    test.spoken.push(utterance.text)
    setTimeout(() => utterance.onend?.(), 10)
  }
  window.speechSynthesis.cancel = () => {}
}
const url = (route) => new URL('/#/' + route, base).href
/** A new browser window for one person, signed in from the sign-in page as a sample account. */
async function open(role, button) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url('login/' + role))
  await page.getByRole('button', { name: button, exact: true }).click()
  await page.locator('.app-shell').waitFor()
  return page
}
/** Switches the workspace to Tamil from the language panel. */
async function chooseTamil(page) {
  await page.locator('.lang-button').click()
  await page.locator('dialog[open]').getByRole('button', { name: 'தமிழ்' }).click()
  await page.locator('dialog[open]').waitFor({ state: 'detached' })
}
/** Opens a dialog, checks it, and closes it with its own button. */
async function checkDialog(page, where, openIt, closeName = 'மூடு') {
  await openIt()
  const dialog = page.locator('dialog[open]').last()
  await dialog.waitFor()
  await settle(page, 300)
  await check(page, where)
  await dialog.getByRole('button', { name: closeName, exact: true }).first().click()
}

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(base.href)
  await page.locator('.home-language').getByRole('button', { name: 'தமிழ்' }).click()
  await page.getByRole('heading', { name: 'செயல்முறை', exact: true }).waitFor()
  await check(page, 'home page')
  await page.goto(url('login/student'))
  await page.getByLabel('கைபேசி எண்').fill('9000000205')
  await page.getByLabel('PIN எண்', { exact: true }).fill('000000')
  await page.getByRole('button', { name: 'உள்நுழை', exact: true }).click()
  await page.getByRole('alert').waitFor()
  await check(page, 'sign-in page')
  console.log('PASS · the home and sign-in pages are in Tamil')

  // Nila V is a Class 5 student who learns in Tamil, so the workspace switches to Tamil at sign-in.
  await page.getByLabel('PIN எண்', { exact: true }).fill('123456')
  await page.getByRole('button', { name: 'உள்நுழை', exact: true }).click()
  await page.getByRole('heading', { name: 'என் பாடங்கள்', exact: true }).waitFor()
  await settle(page)
  await check(page, 'my lessons')
  for (const [where, openIt] of [
    ['how it works', () => page.getByRole('button', { name: 'செயல்முறை', exact: true }).click()],
    ['accessibility', () => page.locator('.side-bottom .nav-link').click()],
    ['language', () => page.getByRole('button', { name: 'பணியிட மொழியைத் தேர்ந்தெடு', exact: true }).click()],
    ['account', () => page.getByRole('button', { name: 'உங்கள் கணக்கு, நிலா வி', exact: true }).click()],
  ]) await checkDialog(page, where, openIt)
  console.log('PASS · My lessons, How it works, accessibility, language and account are in Tamil')

  // Each lesson: a question it answers, one it cannot, which goes to the teacher by itself, and the talk button.
  const lessons = await page.locator('.sw-lesson-card .sw-open').count()
  assert.equal(lessons, 2, 'The two Class 5 lessons')
  for (let index = 0; index < lessons; index++) {
    await page.goto(url('library'))
    await page.locator('.sw-lesson-card .sw-open').nth(index).click()
    await page.locator('.sw-back').waitFor()
    await settle(page, 1200)
    const where = 'lesson ' + (index + 1)
    await check(page, where)
    await page.locator('.sw-suggestions button').first().click()
    await page.locator('.mq-ask').waitFor()
    await check(page, where + ', an answer from the lesson')
    const box = page.getByRole('textbox', { name: 'உங்கள் கேள்வி', exact: true })
    await box.fill('வானம் ஏன் நீல நிறமாக உள்ளது?')
    await box.press('Enter')
    await page.locator('.mq-sent').waitFor()
    await page.locator('.mq-panel').waitFor()
    await check(page, where + ', a question sent to the teacher')
    await page.locator('.sw-talk-button').click()
    await settle(page, 1200)
    await check(page, where + ', talking')
    await page.locator('.sw-talk-button').click()
  }
  console.log('PASS · both Class 5 lessons, their answers, a question sent to the teacher and the talk button are in Tamil')

  // Meena Lakshmi teaches in Tamil, so her pages are in Tamil from sign-in.
  const meena = await open('teacher', 'Continue as Meena Lakshmi')
  await meena.getByRole('heading', { name: 'வகுப்பு வீடியோவைப் பதிவேற்றுங்கள்', exact: true }).waitFor()
  await settle(meena)
  await check(meena, 'class videos')
  await meena.goto(url('teacher'))
  await meena.getByRole('heading', { name: 'ஆசிரியர் அரங்கு', exact: true }).waitFor()
  await settle(meena)
  await check(meena, 'teacher studio')
  await checkDialog(meena, 'new lesson', () => meena.getByRole('button', { name: 'புதிய பாடம்', exact: true }).click(), 'ரத்துசெய்')
  await meena.getByRole('button', { name: 'பொருளைச் சேர்', exact: true }).click()
  const editor = meena.locator('dialog[open]')
  await check(meena, 'adding a board object')
  await editor.getByLabel('பலகையில் எழுதுவது').fill('x = 5')
  await editor.getByRole('button', { name: 'பலகையில் சேர்', exact: true }).click()
  await meena.getByText('x = 5 சேர்க்கப்பட்டது.').waitFor()
  await meena.getByText('சேமிக்கப்பட்டது', { exact: true }).waitFor()
  await check(meena, 'teacher studio with a board object')
  await checkDialog(meena, 'lesson details', () => meena.getByRole('button', { name: 'பாட விவரங்களைத் திருத்து', exact: true }).click(), 'ரத்துசெய்')
  await checkDialog(meena, 'my lessons', () => meena.getByRole('button', { name: /^என் பாடங்கள்/ }).click())
  await checkDialog(meena, 'classroom capture', () => meena.getByRole('button', { name: 'வகுப்பறைப் படப்பிடிப்பைத் திற', exact: true }).click())
  await checkDialog(meena, 'clearing the board', () => meena.getByRole('button', { name: 'பலகையை அழி', exact: true }).click(), 'ரத்துசெய்')
  await meena.getByRole('button', { name: 'பாடத்தை நீக்கு', exact: true }).click()
  const deleting = meena.locator('dialog[open]')
  await check(meena, 'deleting the lesson')
  await deleting.getByRole('button', { name: 'பாடத்தை நீக்கு', exact: true }).click()
  await meena.getByText(/நீக்கப்பட்டது\.$/).waitFor()
  await check(meena, 'teacher studio after deleting the lesson')
  await meena.goto(url('questions'))
  await meena.getByRole('heading', { name: 'மாணவர் கேள்விகள்', exact: true }).waitFor()
  await settle(meena)
  await check(meena, 'student questions')
  await meena.goto(url('insights'))
  await meena.getByRole('heading', { name: 'உங்கள் வகுப்பு எங்கே தடுமாறியது', exact: true }).waitFor()
  await settle(meena)
  await check(meena, 'class insights')
  await meena.goto(url('reports'))
  await meena.getByRole('heading', { name: 'பெற்றோருக்கான வார அறிக்கைகள்', exact: true }).waitFor()
  await meena.locator('.pr-card').first().waitFor()
  await settle(meena)
  await check(meena, 'parent reports')
  await meena.close()
  console.log('PASS · a teacher who teaches in Tamil gets Class videos, Teacher Studio and its dialogs, Student questions, Class insights and Parent reports in Tamil')

  // Kavitha Raman switches to Tamil and answers Nila's mathematics question. The science teacher answers too.
  const kavitha = await open('teacher', 'Continue as Kavitha Raman')
  await kavitha.goto(url('questions'))
  await kavitha.getByRole('heading', { name: 'Student questions', exact: true }).waitFor()
  await chooseTamil(kavitha)
  const card = kavitha.locator('.qq-card').filter({ hasText: 'வானம் ஏன் நீல நிறமாக உள்ளது?' }).first()
  await card.waitFor()
  await check(kavitha, 'student questions, chosen in Tamil')
  await card.getByLabel('உங்கள் பதில்', { exact: true }).fill('சூரிய ஒளி காற்றில் சிதறுவதால் வானம் நீலமாகத் தெரிகிறது.')
  await card.getByRole('button', { name: 'பதிலை அனுப்பு', exact: true }).click()
  await kavitha.getByRole('status').filter({ hasText: 'பதில் அனுப்பப்பட்டது.' }).waitFor()
  await check(kavitha, 'student questions, after answering')
  // Nila asks a follow-up in the same conversation, and Kavitha sees the conversation so far in Tamil and answers it.
  const doubtsUrl = new URL('/api/doubts', base).href
  const sky = (await (await page.request.get(doubtsUrl)).json()).find((doubt) => doubt.question === 'வானம் ஏன் நீல நிறமாக உள்ளது?' && doubt.status === 'answered')
  assert.ok(sky, 'Kavitha answered Nila’s question')
  assert.equal((await page.request.post(doubtsUrl, {
    data: { lessonId: sky.lessonId, question: 'சூரிய ஒளி ஏன் சிதறுகிறது?', language: 'ta', reason: 'student', followUpOf: sky.id }, headers: { origin: base.origin },
  })).status(), 201)
  await kavitha.addInitScript(scriptedSpeech)
  await kavitha.reload()
  const followUp = kavitha.locator('.qq-card').filter({ hasText: 'சூரிய ஒளி ஏன் சிதறுகிறது?' })
  await followUp.getByText('இந்த உரையாடலில் முன்பு', { exact: true }).waitFor()
  await check(kavitha, 'student questions, a follow-up')
  // Kavitha answers it by voice: KuralVizhi reads the follow-up, hears the Tamil answer and reads it back before sending.
  const spokenAnswer = 'நீல ஒளி காற்றின் சிறு துகள்களில் அதிகம் சிதறுகிறது.'
  await kavitha.evaluate((words) => { window.voiceTest.heard.push(words) }, spokenAnswer)
  await kavitha.getByRole('button', { name: 'குரலால் பதில் சொல்லுங்கள்', exact: true }).click()
  const answerBox = followUp.getByLabel('உங்கள் பதில்', { exact: true })
  for (let attempt = 0; (await answerBox.inputValue()) !== spokenAnswer; attempt++) {
    assert.ok(attempt < 50, 'The spoken answer appears in its box')
    await settle(kavitha, 100)
  }
  await kavitha.locator('.qq-voice-status').getByText('‘அனுப்பு’ அல்லது ‘இன்னும் சேர்’', { exact: false }).waitFor()
  assert.ok((await kavitha.evaluate(() => window.voiceTest.spoken.join(' '))).includes('உங்கள் பதில்: ' + spokenAnswer), 'The answer is read back in Tamil')
  await check(kavitha, 'student questions, answering by voice')
  await followUp.getByRole('button', { name: 'பதிலை அனுப்பு', exact: true }).click()
  await kavitha.getByRole('status').filter({ hasText: 'பதில் அனுப்பப்பட்டது.' }).waitFor()
  await kavitha.getByRole('button', { name: 'குரல் வழிப் பதிலை நிறுத்து', exact: true }).click()
  // Where her classes got lost: a lesson's busiest part, another part, the table of every part, and a column pointed at.
  await kavitha.goto(url('insights'))
  await kavitha.getByRole('heading', { name: 'உங்கள் வகுப்பு எங்கே தடுமாறியது', exact: true }).waitFor()
  const linear = kavitha.locator('.ci-lesson').filter({ has: kavitha.getByRole('heading', { name: 'நேரியல் சமன்பாடுகள்', exact: true }) })
  await linear.getByText('இந்தப் பகுதியை மீண்டும் கற்பியுங்கள்.', { exact: true }).waitFor()
  await check(kavitha, 'class insights')
  // The spoken class briefing is in Tamil, apart from students' questions marked as English.
  await kavitha.getByRole('button', { name: 'என் வகுப்புச் சுருக்கத்தைக் கேள்', exact: true }).click()
  await kavitha.getByRole('region', { name: 'உங்கள் வகுப்புச் சுருக்கம்' }).getByText('இந்தப் பகுதியை மீண்டும் கற்பியுங்கள்.', { exact: false }).waitFor()
  await settle(kavitha, 300)
  await check(kavitha, 'class insights, the class briefing')
  // Asking about the class: the answer is Tamil, apart from a student's question marked as English.
  await kavitha.getByRole('group', { name: 'கேட்டுப் பார்க்க வேண்டியவை' }).getByRole('button', { name: 'என் வகுப்பு எங்கே தடுமாறியது?', exact: true }).click()
  await kavitha.locator('.cv-reply').getByText('இந்தப் பகுதியை மீண்டும் கற்பியுங்கள்.', { exact: false }).waitFor()
  await settle(kavitha, 300)
  await check(kavitha, 'class insights, asking about the class')
  await linear.locator('.qm-column').first().click()
  await linear.getByText('எல்லாப் பகுதிகளையும் அட்டவணையாகக் காட்டு', { exact: true }).click()
  await linear.locator('.qm-table tbody tr').first().waitFor()
  await linear.locator('.qm-column').nth(1).hover()
  await check(kavitha, 'class insights, another part and the table')
  await kavitha.close()
  const senthil = await browser.newContext()
  await senthil.request.post(new URL('/api/session', base).href, { data: { accountId: 'teacher-senthil' }, headers: { origin: base.origin } })
  const waiting = (await (await senthil.request.get(new URL('/api/doubts', base).href)).json())
    .filter((doubt) => doubt.studentId === 'student-nila' && doubt.status === 'open').map((doubt) => doubt.id)
  if (waiting.length) {
    assert.ok((await senthil.request.post(new URL('/api/doubts/answer', base).href, {
      data: { ids: waiting, answer: 'வெப்பம் பனிக்கட்டியை நீராக்குகிறது.' }, headers: { origin: base.origin },
    })).ok())
  }
  await senthil.close()
  console.log('PASS · a teacher who chooses Tamil answers a student’s question and sees where her classes got lost in Tamil')

  // Back to Nila: My lessons lists the answers, with the lessons' Tamil names. Pages she may not open say so in Tamil.
  await page.goto(url('library'))
  await page.addInitScript(scriptedSpeech)
  await page.reload()
  await page.locator('.mq-panel').getByText('பருப்பொருளின் நிலைகள்').first().waitFor()
  await page.locator('.mq-panel').getByText('பின்னங்களைக் கூட்டுதல்').first().waitFor()
  await check(page, 'my lessons, with answers')
  // The conversation shows Nila's follow-up and its answer, and the box for another follow-up is in Tamil too.
  const sky2 = page.locator('.mq-item').filter({ hasText: 'சூரிய ஒளி ஏன் சிதறுகிறது?' })
  await sky2.getByText('உங்கள் தொடர் கேள்வி', { exact: true }).waitFor()
  await sky2.getByRole('button', { name: 'இதைப் பற்றித் தொடர் கேள்வி கேளுங்கள்: சூரிய ஒளி ஏன் சிதறுகிறது?', exact: true }).click()
  await sky2.getByLabel('உங்கள் தொடர் கேள்வி', { exact: true }).waitFor()
  await settle(page, 500)
  await check(page, 'my lessons, a follow-up question')
  await sky2.getByRole('button', { name: 'ரத்துசெய்', exact: true }).click()
  // A follow-up asked hands-free: after "my questions", "follow up" and the question, the card shows it in Tamil.
  await page.evaluate(() => { window.voiceTest.heard.push('என் கேள்விகள்', 'தொடர் கேள்வி', 'நீல ஒளி மட்டும் ஏன் அதிகம் சிதறுகிறது?') })
  await page.getByRole('button', { name: 'குரலால் பாடத்தைத் திற', exact: true }).click()
  const spokenCard = page.getByRole('region', { name: 'உங்கள் தொடர் கேள்வி' })
  await spokenCard.getByText('நீல ஒளி மட்டும் ஏன் அதிகம் சிதறுகிறது?', { exact: false }).waitFor()
  await spokenCard.getByRole('button', { name: 'கவிதா ராமன் அவர்களுக்கு அனுப்பு', exact: true }).waitFor()
  await check(page, 'my lessons, a follow-up asked by voice')
  await spokenCard.getByRole('button', { name: 'ரத்துசெய்', exact: true }).click()
  await spokenCard.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'உரையாடலை நிறுத்து', exact: true }).click()
  for (const route of ['student/demo-linear', 'upload', 'school']) {
    await page.goto(url(route))
    await settle(page, 1200)
    await check(page, route)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(url('library'))
  await settle(page)
  await check(page, 'my lessons on a phone')
  await page.getByRole('button', { name: 'வழிசெலுத்தலைத் திற', exact: true }).click()
  await page.locator('dialog[open]').waitFor()
  await check(page, 'menu on a phone')
  console.log('PASS · the student’s answers, links to other pages and the phone menu are in Tamil')

  // Revathi Sundaram, the principal, switches to Tamil.
  const principal = await open('admin', 'Continue as Revathi Sundaram')
  await principal.getByRole('heading', { name: 'School dashboard', exact: true }).waitFor()
  await chooseTamil(principal)
  await principal.getByRole('heading', { name: 'பள்ளிப் பார்வைப் பலகை', exact: true }).waitFor()
  await settle(principal)
  await check(principal, 'dashboard')
  // A question to the voice panel is answered in Tamil.
  await principal.getByRole('group', { name: 'எடுத்துக்காட்டுக் கேள்விகள்' }).getByRole('button', { name: 'எதைக் கவனிக்க வேண்டும்?', exact: true }).click()
  await principal.locator('.sv-reply').filter({ hasText: 'கவனிக்க வேண்டியவை' }).waitFor()
  await settle(principal, 300)
  await check(principal, 'the voice panel’s answer')
  for (const [tab, where] of [['ஆசிரியர்கள்', 'teachers'], ['மாணவர்கள்', 'students'], ['பாடங்கள்', 'lessons']]) {
    await principal.getByRole('tab', { name: new RegExp('^' + tab) }).click()
    await settle(principal, 300)
    await check(principal, where)
    if (where === 'teachers') await checkDialog(principal, 'a teacher’s panel', () => principal.getByRole('button', { name: 'மீனா லட்சுமி, விவரங்கள்', exact: true }).click())
    if (where === 'students') await checkDialog(principal, 'a student’s panel', () => principal.getByRole('button', { name: 'நிலா வி, விவரங்கள்', exact: true }).click())
    if (where === 'lessons') await checkDialog(principal, 'a lesson’s panel', () => principal.getByRole('button', { name: 'பின்னங்களைக் கூட்டுதல், யார் பார்த்தார்கள்', exact: true }).click())
  }
  // A new student who learns in Tamil gets a Tamil sign-in slip. A new PIN and removing the student are asked in Tamil.
  const phone = '96' + String(Date.now()).slice(-8)
  await principal.getByRole('tab', { name: /^மாணவர்கள்/ }).click()
  await principal.locator('.sd-filters').getByRole('button', { name: 'மாணவரைச் சேர்', exact: true }).click()
  const form = principal.locator('dialog[open]')
  await form.getByLabel('முழுப் பெயர்').waitFor()
  await check(principal, 'adding a student')
  await form.getByLabel('முழுப் பெயர்').fill('கவின் ராஜ்')
  await form.getByLabel('கைபேசி எண்').fill(phone)
  await form.getByRole('combobox', { name: 'கற்கும் மொழி', exact: true }).selectOption('ta')
  await form.getByRole('combobox', { name: 'வகுப்பு', exact: true }).selectOption('7')
  await form.getByRole('button', { name: 'மாணவரைச் சேர்', exact: true }).click()
  const slip = principal.locator('dialog[open]').filter({ hasText: 'கவின் ராஜ் இப்போது உள்நுழையலாம்' })
  await slip.locator('.sd-pin').waitFor()
  await check(principal, 'the sign-in slip')
  await slip.getByRole('button', { name: 'முடிந்தது', exact: true }).click()
  await principal.getByRole('status').filter({ hasText: 'கவின் ராஜ் 7ஆம் வகுப்பில் சேர்க்கப்பட்டார்.' }).waitFor()
  await check(principal, 'students, after adding')
  await principal.getByRole('button', { name: 'கவின் ராஜ், விவரங்கள்', exact: true }).click()
  await checkDialog(principal, 'a new PIN', () => principal.locator('dialog[open]').getByRole('button', { name: 'PIN-ஐ மாற்று', exact: true }).click(), 'ரத்துசெய்')
  await principal.locator('dialog[open]').getByRole('button', { name: 'பள்ளியிலிருந்து நீக்கு', exact: true }).click()
  const removal = principal.locator('dialog[open]').filter({ hasText: 'பள்ளியிலிருந்து நீக்கலாமா?' })
  await removal.waitFor()
  await check(principal, 'removing a student')
  await removal.getByRole('button', { name: 'மாணவரை நீக்கு', exact: true }).click()
  await principal.getByRole('status').filter({ hasText: 'கவின் ராஜ் பள்ளியிலிருந்து நீக்கப்பட்டார்.' }).waitFor()
  await check(principal, 'students, after removing')

  // Students added from a file with Tamil headings and names, their sheet of PINs, new PINs for their class, the
  // teachers' file, and the parent reports. The test students are removed afterwards.
  const stem = '94' + String(Date.now()).slice(-7)
  const request = principal.context().request
  try {
    await principal.locator('.sd-filters').getByRole('button', { name: 'கோப்பிலிருந்து சேர்', exact: true }).click()
    const importer = principal.getByRole('dialog', { name: 'கோப்பிலிருந்து மாணவர்களைச் சேர்' })
    await importer.getByRole('link', { name: 'மாதிரிக் கோப்பைப் பதிவிறக்கு', exact: true }).waitFor()
    await check(principal, 'adding students from a file')
    const file = [
      'பெயர்,கைபேசி,வகுப்பு,மொழி,பெற்றோர் கைபேசி', `யாழினி கா,${stem}1,8,தமிழ்,${stem}9`, `இளங்கோ மு,${stem}2,8ஆம் வகுப்பு,தமிழ்,`,
      `,${stem}3,8,,`, `மதி சு,${stem}4,13,தமிழ்,`,
    ].join('\r\n')
    await importer.locator('input[type=file]').setInputFiles({ name: 'vagupu8.csv', mimeType: 'text/csv', buffer: Buffer.from(file) })
    await importer.getByText('2 பேர் சேர்க்கத் தயார்', { exact: false }).waitFor()
    await check(principal, 'checking a file')
    await importer.getByRole('button', { name: '2 மாணவர்களைச் சேர்', exact: true }).click()
    const pinSheet = principal.getByRole('dialog', { name: '2 மாணவர்கள் சேர்க்கப்பட்டனர்' })
    await pinSheet.locator('.sd-pin-cell').first().waitFor()
    await check(principal, 'the sheet of PINs')
    await pinSheet.getByRole('button', { name: 'முடிந்தது', exact: true }).click()
    await principal.locator('.sd-chips').getByRole('button', { name: '8ஆம் வகுப்பு', exact: true }).click()
    await checkDialog(principal, 'new PINs for a class', () => principal.getByRole('button', { name: '8ஆம் வகுப்பு: புதிய PIN-கள்', exact: true }).click(), 'ரத்துசெய்')
  } finally {
    for (const person of await (await request.get(new URL('/api/school/people', base).href)).json()) {
      if (person.phone.startsWith(stem)) await request.delete(new URL('/api/school/people/' + person.id, base).href, { headers: { origin: base.origin } })
    }
  }
  await principal.getByRole('tab', { name: /^ஆசிரியர்கள்/ }).click()
  await checkDialog(principal, 'adding teachers from a file', () => principal.locator('.sd-toolbar').getByRole('button', { name: 'கோப்பிலிருந்து சேர்', exact: true }).click())
  await principal.getByRole('link', { name: 'பெற்றோர் அறிக்கைகள்', exact: true }).click()
  await principal.locator('.pr-card').first().waitFor()
  await settle(principal)
  await check(principal, 'parent reports')
  await principal.close()
  console.log('PASS · a principal who chooses Tamil gets the dashboard, every tab and panel, adding a student, the PIN slip, removal, adding a class from a file and parent reports in Tamil')

  assert.ok(checked.length >= 45, 'Every screen was checked')
  assert.deepEqual(problems, [], 'English words in the Tamil interface')
  assert.deepEqual(errors, [], 'Unexpected browser errors')
  console.log(`PASS · no English words on ${checked.length} Tamil screens`)
} finally {
  await browser.close()
}
