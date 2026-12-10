import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { setTimeout as pause } from 'node:timers/promises'
import { signIn } from './session.mjs'

// Opt-in, local-only test. Chromium supplies both devices, including all recorded video and audio.
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const base = new URL(process.env.TEST_BASE_URL || 'http://localhost:3000')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use a local test server')
const title = 'Fictional physical classroom ' + randomUUID()
const browser = await chromium.launch({
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
const context = await browser.newContext({ permissions: ['camera', 'microphone'] })
await signIn(context, 'teacher-kavitha')
await context.addInitScript(() => {
  // Observe the track lifecycle while retaining the browser's real media and encoder APIs.
  const openDevice = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  window.testClassroomTracks = []
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    const stream = await openDevice(constraints)
    window.testClassroomTracks.push(...stream.getTracks())
    return stream
  }
})
const page = await context.newPage()
page.setDefaultTimeout(10000)
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
const button = (name) => page.getByRole('button', { name, exact: true })
const dialog = page.getByRole('dialog')
const dialogButton = (name) => dialog.getByRole('button', { name, exact: true })
let lessonId

function isLessonWrite(response) {
  const url = new URL(response.url())
  return response.request().method() === 'PUT' && url.origin === base.origin &&
    url.pathname.startsWith('/api/lessons/') &&
    (!lessonId || url.pathname === '/api/lessons/' + encodeURIComponent(lessonId))
}

async function createOwnLesson() {
  await page.goto(new URL('/#/teacher', base).href)
  await button('New lesson').click()
  await dialog.getByLabel('Lesson title').fill(title)
  await dialog.getByLabel('Class').selectOption('9')
  await dialog.getByLabel('Subject').selectOption('mathematics')
  const [response] = await Promise.all([
    page.waitForResponse(isLessonWrite),
    dialogButton('Create lesson').click(),
  ])
  assert.equal(response.status(), 201, 'A new test lesson was created')
  const created = await response.json()
  assert.equal(created.title, title)
  assert.equal(created.isDemo, false)
  lessonId = created.id
  await page.getByRole('heading', { name: title, exact: true }).waitFor()
}

async function getFrameFromSave(action, source) {
  const [response] = await Promise.all([page.waitForResponse(isLessonWrite), action()])
  assert.equal(response.status(), 200, 'Captured frame persisted')
  const saved = await response.json()
  const frame = saved.mediaFrames.at(-1)
  assert.equal(frame.source, source)
  assert.ok(Number.isInteger(frame.at) && frame.at >= 0)
  assert.ok(Number.isInteger(frame.width) && frame.width > 0 && frame.width <= 960)
  assert.ok(Number.isInteger(frame.height) && frame.height > 0 && frame.height <= 540)
  assert.match(frame.imageUrl, /^data:image\/jpeg;base64,/)
  const bytes = Buffer.from(frame.imageUrl.split(',')[1], 'base64')
  assert.ok(bytes.length > 100 && bytes.length <= 160 * 1024)
  assert.equal(bytes.readUInt16BE(0), 0xffd8, 'JPEG start-of-image marker')
  assert.equal(bytes.readUInt16BE(bytes.length - 2), 0xffd9, 'JPEG end-of-image marker')
  return frame
}

async function waitForVideo(video) {
  await video.waitFor()
  await page.waitForFunction(() => {
    const preview = document.querySelector('dialog video')
    return preview?.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && preview.videoWidth > 0
  })
}

function formatTime(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000)
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':')
}

async function openCamera(withMicrophone) {
  const consent = dialog.getByRole('checkbox', { name: 'I consent to camera use for this lesson.' })
  await consent.check()
  await dialog.getByRole('checkbox', { name: /^Include microphone audio/ }).setChecked(withMicrophone)
  await dialogButton('Enable camera').click()
  const live = dialog.getByLabel('Live classroom camera')
  await waitForVideo(live)
  const kinds = await live.evaluate(el => el.srcObject.getTracks()
    .filter(track => track.readyState === 'live').map(track => track.kind).sort())
  assert.deepEqual(kinds, withMicrophone ? ['audio', 'video'] : ['video'])
}

async function confirmTracksEnded() {
  await page.waitForFunction(() => window.testClassroomTracks.length > 0 &&
    window.testClassroomTracks.every(track => track.readyState === 'ended'))
}

async function checkPlayback(video) {
  await waitForVideo(video)
  await video.evaluate(async el => { el.muted = true; await el.play() })
  await page.waitForFunction(() => document.querySelector('dialog video')?.currentTime > 0.1)
  return video.evaluate(el => {
    el.pause()
    return Math.round(el.currentTime * 1000)
  })
}

try {
  await createOwnLesson()
  await button('Open classroom capture').click()
  assert.ok(await dialogButton('Enable camera').isDisabled())
  assert.ok(!(await dialog.getByRole('checkbox', { name: /^Include microphone audio/ }).isChecked()))
  assert.equal(await page.evaluate(() => window.testClassroomTracks.length), 0)
  await openCamera(true)
  const photograph = await getFrameFromSave(() => dialogButton('Save board image').click(), 'camera')
  assert.equal(photograph.sourceTimeMs, undefined)
  console.log('PASS · consent, synthetic camera and microphone, genuine timestamped JPEG capture')

  await dialogButton('Record video').click()
  await dialogButton('Stop recording').waitFor()
  await pause(1200) // Capture moving frames and the synthetic microphone tone.
  await dialogButton('Stop recording').click()
  await dialog.getByRole('link', { name: 'Download recording' }).waitFor()
  const playback = dialog.getByLabel('Local classroom video')
  await checkPlayback(playback)
  await confirmTracksEnded()
  const [download] = await Promise.all([
    page.waitForEvent('download'), dialog.getByRole('link', { name: 'Download recording' }).click(),
  ])
  const name = download.suggestedFilename()
  assert.match(name, /\.(webm|mp4)$/)
  const mimeType = name.endsWith('.mp4') ? 'video/mp4' : 'video/webm'
  const stream = await download.createReadStream()
  assert.ok(stream, 'Recorded video download completed')
  const videoBuffer = Buffer.concat(await stream.toArray())
  assert.ok(videoBuffer.length > 1000)
  // The browser encoder writes these identifiers into the audio track's description.
  assert.ok(['A_OPUS', 'A_VORBIS', 'mp4a', 'Opus'].some(codec => videoBuffer.includes(codec)),
    'The saved video contains an encoded audio track')
  console.log('PASS · recorded and played a short local video with an audio track, then released both devices')

  const upload = dialog.getByLabel(/^Choose local video/)
  const originalClip = await playback.getAttribute('src')
  await upload.setInputFiles({ name: 'unsupported.txt', mimeType: 'text/plain', buffer: Buffer.from('fictional example') })
  await dialog.getByText('Choose an MP4 or WebM video.', { exact: true }).waitFor()
  await upload.setInputFiles({ name: 'mismatched.mp4', mimeType: 'video/mp4', buffer: Buffer.from('fictional invalid content') })
  await dialog.getByText('The file contents do not match the selected video format.', { exact: true }).waitFor()
  await upload.setInputFiles({ name: 'unplayable.mp4', mimeType: 'video/mp4', buffer: Buffer.from('0000ftyp000000000000') })
  await dialog.getByText('This browser could not decode a frame from the selected video.', { exact: true }).waitFor()
  assert.equal(await playback.getAttribute('src'), originalClip, 'An invalid upload must preserve the recording')
  assert.equal(await dialog.getByRole('link', { name: 'Download recording' }).getAttribute('href'), originalClip)
  await upload.setInputFiles({ name, mimeType, buffer: videoBuffer })
  // The app checks that the file decodes before it replaces the recording, so play only the new video.
  await page.waitForFunction(previous => document.querySelector('dialog video')?.getAttribute('src') !== previous, originalClip)
  const position = await checkPlayback(playback)
  const fromVideo = await getFrameFromSave(() => dialogButton('Save board image').click(), 'video')
  assert.ok(fromVideo.at >= photograph.at)
  assert.ok(Math.abs(fromVideo.sourceTimeMs - position) <= 5, 'Stored local video time matches the displayed frame')
  assert.notEqual(fromVideo.id, photograph.id)
  console.log('PASS · rejected unsupported files and incorrect signatures, then captured a frame from a valid local video')

  await dialogButton('Close dialog').click()
  await page.reload()
  await button('My lessons').click()
  await dialog.getByRole('button').filter({ hasText: title }).click()
  await page.getByRole('heading', { name: title, exact: true }).waitFor()
  await button('Open classroom capture').click()
  for (const [index, expected] of [photograph, fromVideo].entries()) {
    const imageButton = dialogButton(`View board image ${index + 1} at ${formatTime(expected.at)}`)
    await imageButton.click()
    const image = dialog.getByRole('img', { name: 'Teacher-selected classroom board at lesson time ' + formatTime(expected.at) })
    assert.equal(await image.getAttribute('src'), expected.imageUrl)
    assert.deepEqual(await image.evaluate(async el => {
      await el.decode()
      return [el.naturalWidth, el.naturalHeight]
    }), [expected.width, expected.height])
  }
  await openCamera(false)
  await dialogButton('Close dialog').click()
  await confirmTracksEnded()
  console.log('PASS · reopened both saved JPEGs after reload and closed a camera-only preview without leaving a live track')

  await button('Publish lesson').click()
  await page.locator('.ts-save-state').filter({ hasText: 'Saved locally' }).waitFor()
  await button('Student view').click()
  const photos = page.getByRole('region', { name: 'Classroom photos', exact: true })
  await photos.waitFor()
  for (const [index, expected] of [photograph, fromVideo].entries()) {
    const entry = photos.locator('details').nth(index)
    assert.ok((await entry.locator('summary').innerText()).includes(formatTime(expected.at)), 'Student sees the lesson timestamp')
    await entry.locator('summary').click()
    const image = entry.getByRole('img')
    await image.waitFor()
    assert.equal(await image.getAttribute('src'), expected.imageUrl)
    assert.ok(await image.evaluate(async el => { await el.decode(); return el.naturalWidth > 0 }), 'Student photo displays')
  }
  assert.deepEqual(errors, [], 'Unexpected browser errors')
  console.log('PASS · published student gallery displays both saved classroom photos with their lesson timestamps')
} finally {
  try {
    if (lessonId) {
      const result = await context.request.delete(new URL('/api/lessons/' + encodeURIComponent(lessonId), base).href)
      assert.equal(result.status(), 204, 'Removed the temporary fictional test lesson')
    }
  } finally {
    await browser.close()
  }
}
