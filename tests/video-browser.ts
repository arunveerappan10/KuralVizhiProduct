// Drives the class-video flow in Chromium: a teacher uploads and publishes a class, then a student
// opens it from the library and holds a spoken conversation. Speech recognition and synthesis are
// scripted, and a stand-in tutor replaces Claude so the run needs no microphone or API key.
// Run `npm run build` first. Set PLAYWRIGHT_MODULE when Playwright is installed outside the project.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import ffmpeg from 'ffmpeg-static'
import { createApp } from '../server/app'
import type { Tutor } from '../server/video/tutor'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')

const directory = await mkdtemp(path.join(os.tmpdir(), 'kuralvizhi-video-browser-'))
const clip = path.join(directory, 'class.webm')
// Twelve seconds of class: a dark board, then a light one, with a tone for the teacher's voice.
await promisify(execFile)(ffmpeg!, ['-hide_banner', '-loglevel', 'error', '-y',
  '-f', 'lavfi', '-i', 'color=c=0x1f3b2d:s=320x180:r=10:d=6', '-f', 'lavfi', '-i', 'color=c=0xe8e8e0:s=320x180:r=10:d=6',
  '-f', 'lavfi', '-i', 'sine=frequency=440:duration=12', '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]',
  '-map', '[v]', '-map', '2:a', '-c:v', 'libvpx', '-b:v', '200k', '-c:a', 'libopus', clip])

const questions: { question: string; language: string; atMs?: number }[] = []
const boardQuestions: { title: string; question: string }[] = []
const tutor: Tutor = {
  provider: 'Stand-in tutor',
  model: () => 'scripted',
  async understand(lesson) {
    return {
      title: 'Solving 3x + 7 = 22', subject: 'Mathematics', summary: 'The teacher solves 3x + 7 = 22 by subtracting 7 and dividing by 3.',
      summaryTa: 'ஆசிரியர் 3x + 7 = 22 என்ற சமன்பாட்டைத் தீர்க்கிறார்.',
      sections: [
        { start: 0, end: 6000, title: 'Subtracting seven', titleTa: 'ஏழைக் கழித்தல்', teacherSaid: 'We subtract 7 from both sides.', board: '3x + 7 = 22', frameId: lesson.frames[0].id, explanation: '' },
        { start: 6000, end: lesson.durationMs, title: 'Dividing by three', titleTa: 'மூன்றால் வகுத்தல்', teacherSaid: 'Then we divide by 3.', board: 'x = 5', frameId: lesson.frames[1].id, explanation: '' },
      ],
      concepts: [], gaps: [{ text: 'Why the same step is done to both sides', textTa: 'இரு பக்கங்களிலும் ஏன் ஒரே செயலைச் செய்கிறோம்', at: 2000 }],
      questions: { en: ['Why did we subtract seven?'], ta: ['ஏன் ஏழைக் கழித்தோம்?'] },
    }
  },
  async answer(lesson, request) {
    if (lesson.kind === 'board') {
      // A board lesson's question that the teacher's saved explanations did not answer.
      boardQuestions.push({ title: lesson.title, question: request.question })
      return { speech: 'To check, put x equals 5 back into the equation.', display: 'Check: 3 × 5 + 7 = 22, so x = 5 is right.', source: 'tutor', momentMs: 31000 }
    }
    questions.push(request)
    if (request.language === 'ta') return { speech: 'இரு பக்கமும் சமமாக இருக்க ஏழைக் கழிக்கிறோம்.', display: 'இரு பக்கமும் 7 கழிக்கிறோம்.', source: 'teacher', momentMs: 2000 }
    return { speech: 'We subtract seven so that x is alone.', display: 'Subtract 7 from both sides: 3x = 15.', source: 'teacher_and_tutor', momentMs: 4000 }
  },
}
const app = await createApp(directory, path.resolve('dist'), {
  tutor,
  transcriber: async () => [{ start: 1000, end: 5000, text: 'We subtract 7 from both sides.' }, { start: 6000, end: 10000, text: 'Then we divide by 3.' }],
})
const server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`

const browser = await chromium.launch()
const errors: string[] = []
try {
  const context = await browser.newContext()
  const signedIn = await context.request.post(base + 'api/session', { data: { accountId: 'teacher-kavitha' } })
  if (!signedIn.ok()) throw new Error('Could not sign in: HTTP ' + signedIn.status())
  // Scripted speech: each time the microphone opens, the next queued utterance is "heard".
  // Plain text keeps the TypeScript loader from adding helpers that do not exist in the page.
  await context.addInitScript({
    content: `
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
    `,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  page.on('pageerror', (error: Error) => errors.push(error.message))
  const say = (...words: string[]) => page.evaluate((items: string[]) => { (window as any).voiceTest.heard.push(...items) }, words)
  const spoken = () => page.evaluate(() => (window as any).voiceTest.spoken.join(' ')) as Promise<string>
  const hasSpoken = (text: string) => page.waitForFunction((value: string) => (window as any).voiceTest.spoken.join(' ').includes(value), text)
  const shot = async (name: string) => { if (process.env.VIDEO_SCREENSHOTS) await page.screenshot({ path: path.join(process.env.VIDEO_SCREENSHOTS, name + '.png'), fullPage: true }) }
  const videoTime = () => page.locator('.vl-player video').evaluate((video: HTMLVideoElement) => video.currentTime) as Promise<number>

  // Teacher: upload, wait for processing, review and publish.
  await page.goto(base + '#/upload')
  await page.getByText('AI tutor is on (Stand-in tutor · scripted).', { exact: false }).waitFor()
  await page.locator('.vu-drop input[type=file]').setInputFiles(clip)
  if (!(await page.getByRole('button', { name: 'Upload and prepare' }).isDisabled())) throw new Error('A video needs a class first')
  await page.locator('.vu-form').getByRole('combobox', { name: /^Class/ }).selectOption('9')
  await page.getByRole('button', { name: 'Upload and prepare' }).click()
  const item = page.locator('.vu-item').filter({ hasText: 'Solving 3x + 7 = 22' })
  await item.getByText('Ready', { exact: true }).waitFor()
  await item.getByText('2 board photos', { exact: false }).waitFor()
  await item.getByText('Review what the tutor learned (2 parts)').click()
  await item.getByText('Why the same step is done to both sides').waitFor()
  await item.getByRole('button', { name: 'Publish to students' }).click()
  await item.getByText('Published', { exact: true }).waitFor()
  await shot('1-upload')
  console.log('PASS · a teacher uploads a class video, sees the board photos and AI notes, and publishes it')

  // Student: the library lists the class first, and opening it starts the conversation.
  await page.getByRole('link', { name: 'Lesson library', exact: true }).click()
  const card = page.locator('.sw-lesson-card').filter({ hasText: 'Solving 3x + 7 = 22' })
  await card.getByText('Class video', { exact: true }).waitFor()
  await shot('2-library')
  await say('Why did the teacher subtract seven?', 'play it')
  await card.getByRole('button', { name: 'Open class video: Solving 3x + 7 = 22' }).click()
  await page.getByRole('heading', { name: 'Solving 3x + 7 = 22', level: 1 }).waitFor()
  await hasSpoken('I watched your class, Solving 3x + 7 = 22.')
  await hasSpoken('We subtract seven so that x is alone.')
  const answer = page.locator('.vl-turn.vl-from-tutor').filter({ hasText: 'Subtract 7 from both sides: 3x = 15.' })
  await answer.getByText('Class + KuralVizhi explanation').waitFor()
  await answer.getByRole('button', { name: 'Watch at 00:04' }).waitFor()
  assert.equal(questions[0].question, 'Why did the teacher subtract seven?')
  assert.equal(questions[0].language, 'en')
  console.log('PASS · opening a class video greets the student, a spoken question is answered aloud with its source and moment')

  // "Play it" plays the teacher's part from that moment. The microphone stays closed while it plays.
  await page.locator('.vl-player video').evaluate((video: HTMLVideoElement) => new Promise((resolve) => {
    if (!video.paused) resolve(true)
    else video.addEventListener('play', () => resolve(true), { once: true })
  }))
  const playedFrom = await videoTime()
  assert.ok(playedFrom >= 3 && playedFrom < 6, 'The clip starts at the moment of the answer, not ' + playedFrom)
  const listensWhilePlaying = await page.evaluate(() => (window as any).voiceTest.listens)
  await page.getByText('Playing the class. Pause it to ask a question.').waitFor()
  assert.equal(await page.evaluate(() => (window as any).voiceTest.listens), listensWhilePlaying)
  console.log('PASS · “play it” plays the teacher’s explanation with the microphone closed')

  // When the clip ends the tutor asks for the next question. The student switches to Tamil and asks.
  await say('Tamil', 'ஏன் ஏழைக் கழிக்கிறோம்?', 'நிறுத்து')
  await page.waitForFunction(() => /Paused at|end of the class/.test((window as any).voiceTest.spoken.join(' ')), undefined, { timeout: 30000 })
  await hasSpoken('இனி தமிழில் பேசலாம்.')
  await hasSpoken('இரு பக்கமும் சமமாக இருக்க ஏழைக் கழிக்கிறோம்.')
  await hasSpoken('சரி, கேட்பதை நிறுத்திவிட்டேன்.')
  assert.equal(questions[1].language, 'ta')
  await shot('3-lesson-tamil')
  await page.locator('.vl-turn.vl-from-tutor').filter({ hasText: 'இரு பக்கமும் 7 கழிக்கிறோம்.' }).getByText('உங்கள் வகுப்பிலிருந்து').waitFor()
  await page.getByRole('button', { name: 'பேசத் தொடங்கு' }).waitFor()
  assert.ok(Math.abs(await videoTime() - 2) < 0.6, 'The Tamil answer moved the video to its moment')
  const transcript = await spoken()
  const order = ['I watched your class', 'Let me check.', 'We subtract seven so that x is alone.', 'Say play it to watch your teacher explain this.',
    'இனி தமிழில் பேசலாம்.', 'ஒரு நிமிடம், பார்க்கிறேன்.', 'இரு பக்கமும் சமமாக இருக்க ஏழைக் கழிக்கிறோம்.', 'சரி, கேட்பதை நிறுத்திவிட்டேன்.']
  let position = -1
  for (const phrase of order) {
    const found = transcript.indexOf(phrase, position + 1)
    assert.ok(found > position, 'Spoken in order: ' + phrase)
    position = found
  }
  console.log('PASS · the conversation continues after the clip, switches to Tamil, answers in Tamil and stops on request')

  // Pausing the video is a raised hand: it reopens the conversation without pressing anything else.
  await say('next part')
  await page.locator('.vl-player video').evaluate(async (video: HTMLVideoElement) => {
    video.currentTime = 1
    await video.play()
    await new Promise((resolve) => setTimeout(resolve, 300))
    video.pause()
  })
  await hasSpoken('நிறுத்தியுள்ளேன். என்ன கேட்க வேண்டும்?')
  await hasSpoken('பகுதி 2, மொத்தம் 2: மூன்றால் வகுத்தல்.')
  assert.ok(Math.abs(await videoTime() - 6) < 0.6, '“Next part” moves the video to the second part')
  await page.getByRole('button', { name: 'உரையாடலை நிறுத்து' }).click()
  console.log('PASS · pausing the video opens the conversation, and “next part” moves to the next section')

  // Phone layout: the tutor sits straight under the video and nothing overflows sideways.
  await page.setViewportSize({ width: 390, height: 844 })
  const layout = await page.evaluate(() => {
    const player = document.querySelector('.vl-player')!.getBoundingClientRect()
    const tutor = document.querySelector('.vl-tutor')!.getBoundingClientRect()
    return { overflow: document.documentElement.scrollWidth - innerWidth, gap: tutor.top - player.bottom }
  })
  assert.ok(layout.overflow <= 1, 'No sideways scrolling on a phone')
  assert.ok(layout.gap >= 0 && layout.gap < 140, 'The tutor follows the video on a phone')
  await shot('4-phone')
  console.log('PASS · on a phone the voice tutor sits directly under the video without sideways scrolling')

  // The teacher renames the published video. Students see the new title. The workspace is in Tamil since the
  // conversation switched to it, so the teacher's page is in Tamil too.
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(base + '#/upload')
  await page.getByRole('button', { name: 'Solving 3x + 7 = 22: தலைப்பைத் திருத்து' }).click()
  const rename = page.locator('.vu-rename')
  await rename.getByLabel('தலைப்பு').fill('Solving linear equations')
  await rename.getByRole('button', { name: 'தலைப்பைச் சேமி' }).click()
  await page.locator('.vu-item').filter({ has: page.getByRole('heading', { name: /^Solving linear equations/ }) }).getByText('வெளியிடப்பட்டது', { exact: true }).waitFor()
  // The student switched to Tamil earlier, so the library is opened by its address.
  await page.goto(base + '#/library')
  await page.locator('.sw-lesson-card h3').filter({ hasText: 'Solving linear equations' }).waitFor()
  console.log('PASS · the teacher renames a published class video in Tamil, and the library shows the new title')

  // Steps the teacher skipped: listed for the student, offered as the class reaches them, and explained on request.
  await page.locator('.sw-lesson-card').filter({ hasText: 'Solving linear equations' }).getByRole('button').click()
  await page.getByRole('heading', { name: 'Solving linear equations', level: 1 }).waitFor()
  await page.locator('.vl-top').getByRole('button', { name: 'English', exact: true }).click()
  const gapsCard = page.getByRole('region', { name: 'Steps your teacher skipped' })
  await gapsCard.getByText('Why the same step is done to both sides', { exact: true }).waitFor()
  await gapsCard.getByRole('button', { name: 'Watch from 00:02' }).waitFor()
  await page.evaluate(() => { (window as any).voiceTest.spoken.length = 0 })
  const asked = questions.length
  await say('explain it', 'what did my teacher skip', 'yes', 'stop')
  const player = page.locator('.vl-player video')
  await player.evaluate(async (video: HTMLVideoElement) => { video.currentTime = 1.2; await video.play() })
  const offerCard = page.locator('.vl-gap-offer')
  await offerCard.getByText('Your teacher skipped a step here', { exact: true }).waitFor()
  await offerCard.getByText('Why the same step is done to both sides', { exact: true }).waitFor()
  await shot('5-skipped-step-offer')
  // Pausing there raises a hand: the tutor mentions the skipped step, and "explain it" asks for the explanation.
  await player.evaluate((video: HTMLVideoElement) => video.pause())
  await hasSpoken('Okay, I have stopped listening.')
  const gapTranscript = await spoken()
  const gapOrder = ['Your teacher skipped a step here:', 'Why the same step is done to both sides.', 'Let me check.', 'We subtract seven so that x is alone.',
    'Your teacher skipped 1 step.', 'Shall I explain the first one?', 'Let me check.', 'We subtract seven so that x is alone.', 'Okay, I have stopped listening.']
  let gapPosition = -1
  for (const phrase of gapOrder) {
    const found = gapTranscript.indexOf(phrase, gapPosition + 1)
    assert.ok(found > gapPosition, 'Spoken in order: ' + phrase)
    gapPosition = found
  }
  assert.equal(questions.length, asked + 2, 'Both requests reached the tutor')
  assert.ok(questions.slice(asked).every((item) => item.question === 'My teacher did not explain this step in the class: “Why the same step is done to both sides”. Please explain it to me.'))
  await page.locator('.vl-turn.vl-from-student').filter({ hasText: 'Explain the step my teacher skipped: Why the same step is done to both sides' }).first().waitFor()
  await gapsCard.getByRole('button', { name: 'Explain: Why the same step is done to both sides' }).click()
  await page.waitForFunction((count: number) => document.querySelectorAll('.vl-turn.vl-from-tutor').length >= count, 3)
  assert.equal(questions.length, asked + 3)
  await shot('6-skipped-steps')
  console.log('PASS · the student sees the steps the teacher skipped, the tutor offers one when the class reaches it, and explains it on request or by voice')

  // A board lesson: KuralVizhi explains what the teacher's saved explanations do not. The explanation is not sent to the
  // teacher by itself. The student asks the teacher with a button when it does not help, and the teacher confirms it.
  const learner = await browser.newContext()
  const learnerSignedIn = await learner.request.post(base + 'api/session', { data: { accountId: 'student-karthik' } })
  if (!learnerSignedIn.ok()) throw new Error('Could not sign in the student: HTTP ' + learnerSignedIn.status())
  const studentPage = await learner.newPage()
  studentPage.setDefaultTimeout(20000)
  studentPage.on('pageerror', (error: Error) => errors.push(error.message))
  await studentPage.goto(base + '#/student/demo-linear')
  await studentPage.getByRole('textbox', { name: 'Your question', exact: true }).fill('How do we check the answer?')
  await studentPage.getByRole('button', { name: 'Submit question', exact: true }).click()
  const explained = studentPage.locator('.sw-tutor-answer')
  await explained.getByText('KuralVizhi’s own explanation · not in the lesson', { exact: true }).waitFor()
  await explained.getByText('Check: 3 × 5 + 7 = 22, so x = 5 is right.', { exact: true }).waitFor()
  assert.deepEqual(boardQuestions, [{ title: 'Linear Equations', question: 'How do we check the answer?' }])
  await explained.getByText('Check: 3 × 5 + 7 = 22, so x = 5 is right.', { exact: true }).waitFor()
  const sentBefore = await (await learner.request.get(base + 'api/doubts')).json() as { question: string }[]
  assert.ok(!sentBefore.some((doubt) => doubt.question === 'How do we check the answer?'), 'An answer from KuralVizhi is not sent to the teacher by itself')
  await studentPage.getByRole('button', { name: 'Still unsure? Ask my teacher', exact: true }).click()
  await studentPage.getByText(/^Kavitha Raman will also see your question and this explanation/).waitFor()
  const studentShot = async (name: string) => { if (process.env.VIDEO_SCREENSHOTS) await studentPage.screenshot({ path: path.join(process.env.VIDEO_SCREENSHOTS, name + '.png'), fullPage: true }) }
  await studentShot('7-board-explanation')
  await explained.getByRole('button', { name: 'Show the board at 00:31' }).click()
  await studentPage.locator('.sw-board-footer').filter({ hasText: 'Solve for x' }).waitFor()
  await page.goto(base + '#/questions')
  const queued = page.locator('.qq-card').filter({ hasText: 'How do we check the answer?' })
  await queued.getByText('KuralVizhi explained it', { exact: true }).waitFor()
  await queued.getByText('Check: 3 × 5 + 7 = 22, so x = 5 is right.', { exact: true }).waitFor()
  await shot('8-teacher-check')
  await queued.getByRole('button', { name: 'KuralVizhi\'s explanation is right' }).click()
  await page.getByText('Confirmed. Karthik M will see that you checked KuralVizhi\'s explanation.').waitFor()
  await studentPage.goto(base + '#/library')
  const confirmedItem = studentPage.getByRole('region', { name: 'Your questions to teachers' }).locator('.mq-item').filter({ hasText: 'How do we check the answer?' })
  await confirmedItem.getByText('New · checked by your teacher', { exact: true }).waitFor()
  await confirmedItem.getByText(/^Kavitha Raman checked KuralVizhi's explanation/).waitFor()
  await studentShot('9-confirmed')
  await learner.close()
  console.log('PASS · a board lesson\'s unanswered question is explained by the AI tutor, reaches the teacher with that explanation, and the teacher confirms it')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server.close()
  server.closeAllConnections()
  await rm(directory, { recursive: true, force: true, maxRetries: 5 })
}
