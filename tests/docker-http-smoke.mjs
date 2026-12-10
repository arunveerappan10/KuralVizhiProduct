import assert from 'node:assert/strict'

// The CI job runs each phase on its own side of container recreation.
const base = new URL(process.env.TEST_BASE_URL || 'http://127.0.0.1:3000')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Expected a local test server')
const id = process.env.SMOKE_LESSON_ID || ''
assert.match(id, /^ci-check-[a-z0-9-]{1,64}$/, 'Provide an isolated SMOKE_LESSON_ID beginning with ci-check-')
const phase = process.argv[2]
assert.ok(['publish', 'restore'].includes(phase), 'Choose the publish or restore phase')

// Lessons need a signed-in account. The check signs in as the demonstration mathematics teacher.
const signedIn = await fetch(new URL('/api/session', base), {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId: 'teacher-kavitha' }),
  signal: AbortSignal.timeout(15_000),
})
assert.equal(signedIn.status, 200, 'Sign in as a demonstration teacher')
const cookie = signedIn.headers.get('set-cookie').split(';')[0]

async function get(path) {
  const response = await fetch(new URL(path, base), { headers: { cookie }, signal: AbortSignal.timeout(15_000) })
  assert.equal(response.status, 200, path)
  return response
}

const html = await (await get('/')).text()
assert.match(html, /<title>[^<]*KuralVizhi AI/)
assert.match(html, /id="root"/)
const script = html.match(/src="([^"]+\.js)"/)?.[1]
const stylesheet = html.match(/href="([^"]+\.css)"/)?.[1]
assert.ok(script && stylesheet, 'Expected a built Vite page with JavaScript and CSS bundles')
assert.match((await get(script)).headers.get('content-type') || '', /javascript/)
assert.match((await get(stylesheet)).headers.get('content-type') || '', /text\/css/)
assert.deepEqual(await (await get('/api/health')).json(), { status: 'ok' })
assert.equal((await fetch(new URL('/api/lessons', base), { signal: AbortSignal.timeout(15_000) })).status, 401, 'Signed-out requests are refused')
const collection = await (await get('/api/lessons')).json()
// A mathematics teacher sees the three mathematics demonstrations and not the science one.
assert.deepEqual(collection.filter(lesson => lesson.isDemo && lesson.published).map(lesson => lesson.id).sort(),
  ['demo-fractions', 'demo-geometry', 'demo-linear'])
const url = new URL('/api/lessons/' + id, base)
const title = 'Docker validation ' + id

if (phase === 'publish') {
  assert.ok(!collection.some(lesson => lesson.id === id), 'Expected a fresh validation lesson ID')
  const lesson = {
    id, title, subject: 'Mathematics', language: 'en', published: true, isDemo: false,
    createdAt: new Date().toISOString(), pointerEvents: [], segments: [], bindings: [], concepts: [],
    snapshots: [{ id: 'initial', at: 0, label: 'Captured number', objects: [
      { id: 'seven', type: 'number', label: '7', x: 250, y: 100, width: 60, height: 50 },
    ] }],
  }
  const response = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json', cookie },
    body: JSON.stringify(lesson), signal: AbortSignal.timeout(15_000) })
  assert.equal(response.status, 201, await response.text())
  console.log('PASS · Production page, assets, health, sign-in, the teacher’s published demonstrations and lesson creation')
} else {
  const lesson = collection.find(item => item.id === id)
  assert.ok(lesson, 'The test lesson must survive service recreation')
  assert.equal(lesson.title, title)
  assert.equal(lesson.revision, 1)
  assert.equal(lesson.published, true)
  assert.equal(lesson.snapshots[0].objects[0].label, '7')
  assert.equal((await fetch(url, { method: 'DELETE', headers: { cookie }, signal: AbortSignal.timeout(15_000) })).status, 204)
  console.log('PASS · Restored the published lesson and saved board, then removed the test lesson')
}
