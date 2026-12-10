import assert from 'node:assert/strict'
import test from 'node:test'
import {
  addSegment, appendSnapshot, askQuestion, bindSegment, confirmBinding, createDemoLessons,
  createLesson, getSnapshotAt, sessionTime,
} from '../src/core/index.ts'
import type { BoardObject, Lesson, PointerEvent, SpeechSegment } from '../src/core/models.ts'

const seven: BoardObject = { id: 'constant', type: 'number', label: '7', x: 100, y: 100, width: 40, height: 40 }
const nine: BoardObject = { ...seven, id: 'other', label: '9', x: 250 }
const move: SpeechSegment = { id: 's1', start: 6000, end: 7000, language: 'en', text: 'Move this number.' }
function board(): Lesson {
  return appendSnapshot(createLesson('Variables', 'Algebra'), [seven, nine], 500, 'Two constants')
}
function point(at: number, x: number, objectId?: string): PointerEvent {
  return { id: 'p-' + at + '-' + x, at, x, y: 120, objectId, kind: objectId ? 'select' : 'point' }
}

test('a spatiotemporal gesture selects a stable object and preserves the spoken words', () => {
  const lesson = { ...board(), pointerEvents: [point(5900, 120)] }
  const saved = addSegment(lesson, move)
  const binding = saved.bindings[0]
  assert.equal(binding.objectId, seven.id)
  assert.equal(binding.snapshotId, saved.snapshots[1].id)
  assert.equal(binding.at, move.start)
  assert.equal(binding.status, 'confirmed')
  assert.equal(saved.segments[0].text, 'Move this number.')
  assert.equal(addSegment(saved, move).segments.length, 1)
})

test('similar selections are unresolved until the teacher confirms a historical object', () => {
  const lesson = addSegment({ ...board(), pointerEvents: [point(6000, 120, seven.id), point(6300, 270, nine.id)] }, move)
  const binding = lesson.bindings[0]
  assert.equal(binding.status, 'unresolved')
  assert.equal(binding.objectId, null)
  assert.equal(binding.candidates[0].score, binding.candidates[1].score)
  assert.equal(askQuestion(lesson, { text: move.text, language: 'en' }), null)
  const confirmed = confirmBinding(lesson, binding.id, nine.id)
  assert.equal(confirmed.bindings[0].status, 'confirmed')
  assert.equal(confirmed.bindings[0].objectId, nine.id)
  assert.equal(lesson.bindings[0].status, 'unresolved')
  assert.throws(() => confirmBinding(lesson, binding.id, 'nonexistent'))
})

test('event window excludes stale and future gestures and retains a recent gesture', () => {
  const lesson = { ...board(), pointerEvents: [point(1100, 120, seven.id), point(8500, 120, seven.id)] }
  assert.equal(bindSegment(lesson, move).objectId, null)
  lesson.pointerEvents.push(point(5700, 270, nine.id))
  assert.equal(bindSegment(lesson, move).objectId, nine.id)
  assert.equal(sessionTime(lesson), 8500)
})

test('unrelated speech does not acquire a visual reference merely because a pointer is present', () => {
  const lesson = { ...board(), pointerEvents: [point(6000, 120)] }
  assert.equal(bindSegment(lesson, { ...move, text: 'Welcome back everyone.' }).objectId, null)
})

test('explicit labels and Tamil reference types participate in ranking', () => {
  assert.equal(bindSegment(board(), { ...move, text: 'Subtract seven from both sides.' }).objectId, seven.id)
  const lesson = { ...board(), pointerEvents: [point(6020, 120)] }
  assert.equal(bindSegment(lesson, { ...move, text: 'இந்த எண்ணை மாற்றுங்கள்.', language: 'ta' }).objectId, seven.id)
})

test('updating and erasing objects preserves prior snapshots, object identifiers and evidence', () => {
  const original = board()
  const spoken = addSegment({ ...original, pointerEvents: [point(6010, 120)] }, move)
  const updated = { ...seven, label: '8' }
  const changed = appendSnapshot(spoken, [updated], 8000, 'Edit the constant')
  updated.label = '10'
  const cleared = appendSnapshot(changed, [], 9000, 'Erase the board')
  assert.deepEqual(cleared.snapshots.map(s => s.objects.map(o => o.label)), [[], ['7', '9'], ['8'], []])
  assert.equal(cleared.snapshots[1].objects[0].id, cleared.snapshots[2].objects[0].id)
  assert.equal(getSnapshotAt(cleared, 7999).id, cleared.snapshots[1].id)
  assert.equal(getSnapshotAt(cleared, 8000).id, cleared.snapshots[2].id)
  assert.equal(cleared.bindings[0].snapshotId, original.snapshots[1].id)
  assert.equal(cleared.bindings[0].objectId, seven.id)
  assert.throws(() => appendSnapshot(cleared, [], 2, 'Out of order'))
})

test('the binder respects a board change within the speech interval', () => {
  const prior = board()
  const changed = appendSnapshot(prior, [{ ...nine, x: 120 }], 6500, 'Replace board')
  const lesson = { ...changed, pointerEvents: [point(6700, 130, nine.id)] }
  const matching = bindSegment(lesson, move)
  assert.equal(matching.snapshotId, changed.snapshots[2].id)
  assert.equal(matching.objectId, nine.id)
  // An earlier gesture on an erased board cannot support a new utterance.
  const stale = { ...changed, pointerEvents: [point(6300, 130, seven.id)] }
  assert.equal(bindSegment(stale, { ...move, start: 6600 }).objectId, null)
})

test('spoken previous-step references use the prior board with its original label', () => {
  const first = appendSnapshot(createLesson('Algebra', 'Math'), [seven], 1000, 'Before edit')
  const second = appendSnapshot(first, [{ ...seven, label: '12' }], 3000, 'After edit')
  const binding = bindSegment(second, { ...move, text: 'Recall the previous step.' })
  assert.equal(binding.snapshotId, first.snapshots[1].id)
  assert.equal(binding.objectId, seven.id)
  assert.equal(binding.status, 'confirmed')
})

test('all four fictional demos contain reproducible confirmed bindings from real pointer events', () => {
  const lessons = createDemoLessons()
  assert.deepEqual(lessons.map(lesson => [lesson.id, lesson.subjectId, lesson.grade]), [
    ['demo-linear', 'mathematics', 9], ['demo-geometry', 'mathematics', 9], ['demo-fractions', 'mathematics', 5], ['demo-matter', 'science', 5],
  ])
  assert.deepEqual(lessons, createDemoLessons())
  for (const lesson of lessons) {
    assert.ok(lesson.published && lesson.isDemo)
    assert.deepEqual(lesson.bindings.map(b => b.status), lesson.segments.map(() => 'confirmed'))
    assert.equal(lesson.pointerEvents.length, lesson.segments.length)
    for (const segment of lesson.segments) assert.ok(segment.translationTa)
  }
})

test('the Class 5 samples answer questions in English and Tamil from confirmed board evidence', () => {
  const lessons = createDemoLessons()
  const fractions = lessons.find(lesson => lesson.id === 'demo-fractions')!
  const matter = lessons.find(lesson => lesson.id === 'demo-matter')!
  for (const [lesson, text, language, objectId] of [
    [fractions, 'What does one quarter mean?', 'en', 'frac-quarter'],
    [fractions, 'பகுதி என்றால் என்ன?', 'ta', 'frac-same'],
    [fractions, 'How do we add fractions?', 'en', 'frac-answer'],
    [matter, 'What is a solid?', 'en', 'matter-solid'],
    [matter, 'வாயு என்றால் என்ன?', 'ta', 'matter-gas'],
    [matter, 'What does heat do?', 'en', 'matter-heat-melt'],
  ] as const) assert.equal(askQuestion(lesson, { text, language })?.objectId, objectId, text)
})

test('linear questions restore specific historical evidence including the moved number', () => {
  const [lesson] = createDemoLessons()
  for (const [text, snapshotId, objectId] of [
    ['Which number was moved?', 'linear-original', 'linear-seven'],
    ['Why did the teacher subtract seven?', 'linear-subtract', 'linear-seven'],
    ['Show me the original equation.', 'linear-original', 'linear-3x'],
    ['What is the value of x?', 'linear-solution', 'linear-5'],
  ]) {
    const answer = askQuestion(lesson, { text, language: 'en' })
    assert.ok(answer, text)
    assert.equal(answer.snapshotId, snapshotId, text)
    assert.equal(answer.objectId, objectId)
    const segment = lesson.segments.find(s => s.id === answer.segmentId)!
    assert.equal(answer.originalText, segment.text)
    assert.equal(answer.at, segment.start)
    assert.equal(answer.explanation, segment.text)
    assert.ok(answer.confidence > 0)
  }
  assert.equal(askQuestion(lesson, { text: 'What happened in the previous step?', language: 'en', snapshotId: 'linear-solution' })?.snapshotId, 'linear-simplify')
  assert.equal(askQuestion(lesson, { text: 'What happened in the previous step?', language: 'en', snapshotId: 'linear-original' }), null)
})

test('English and Tamil demo questions retrieve the same recorded evidence and the requested language', () => {
  const [linear, geometry] = createDemoLessons()
  for (const [lesson, english, tamil, context, expected] of [
    [linear, 'Why did the teacher subtract seven?', 'ஆசிரியர் ஏன் ஏழைக் கழித்தார்?', 'linear-original', 'linear-balance'],
    [linear, 'Which number was moved?', 'எந்த எண்ணை மறுபக்கத்திற்குக் கொண்டு சென்றார்?', 'linear-cleared', 'linear-move'],
    [linear, 'Show me the original equation.', 'அசல் சமன்பாட்டைக் காட்டு.', 'linear-cleared', 'linear-intro'],
    [linear, 'What happened in the previous step?', 'முந்தைய படியில் என்ன நடந்தது?', 'linear-cleared', 'linear-divide'],
    [geometry, 'Which side is the hypotenuse?', 'கர்ணம் எது?', 'geometry-diagram', 'geo-opposite'],
    [geometry, 'Where is the right angle?', 'செங்கோணம் எங்கே உள்ளது?', 'geometry-diagram', 'geo-angle'],
  ] as const) {
    const answer = askQuestion(lesson, { text: tamil, language: 'ta', snapshotId: context })
    const source = askQuestion(lesson, { text: english, language: 'en', snapshotId: context })
    assert.ok(answer, tamil)
    assert.ok(source, english)
    const captured = lesson.segments.find(s => s.id === expected)!
    assert.equal(answer.segmentId, expected, tamil)
    assert.equal(source.segmentId, expected, english)
    assert.equal(answer.snapshotId, source.snapshotId, tamil)
    assert.equal(answer.objectId, source.objectId, tamil)
    assert.equal(answer.at, captured.start, tamil)
    assert.equal(answer.explanation, captured.translationTa)
    assert.equal(answer.originalText, captured.text)
    assert.equal(source.explanation, captured.text)
  }
  assert.equal(askQuestion(linear, { text: 'எந்த எண் மாற்றப்பட்டது?', language: 'ta' })?.segmentId, 'linear-move')
  assert.equal(askQuestion(linear, { text: 'முந்தைய படியில் என்ன நடந்தது?', language: 'ta', snapshotId: 'linear-original' }), null)
})

test('geometry questions resolve the angle and the hypotenuse to distinct objects', () => {
  const [, geometry] = createDemoLessons()
  assert.equal(askQuestion(geometry, { text: 'Which side is the hypotenuse?', language: 'en' })?.objectId, 'geo-hypotenuse')
  assert.equal(askQuestion(geometry, { text: 'Where is the right angle?', language: 'en' })?.objectId, 'geo-right-angle')
})

test('unsupported questions provide no fabricated answer, including one with partial keyword overlap', () => {
  const [lesson] = createDemoLessons()
  for (const text of ['', 'What is the capital of Japan?', 'Why did the teacher subtract eleven?', 'தமிழ்நாட்டின் தலைநகரம் எது?'])
    assert.equal(askQuestion(lesson, { text, language: 'en' }), null, text)
})

test('identical instructions follow different gestures in an authored four-term equation', () => {
  const coefficient = { ...seven, id: 'coefficient', label: '4', x: 20 }
  const variable: BoardObject = { ...seven, id: 'variable', label: 'x +', type: 'equation', x: 65 }
  const right: BoardObject = { ...seven, id: 'right-side', label: '= 23', type: 'equation', x: 170 }
  const original = appendSnapshot(createLesson('Balancing four x', 'Algebra'),
    [coefficient, variable, seven, right], 500, '4x + 7 = 23')
  const prompt = { ...move, text: 'Move this number to the other side.' }
  const noGesture = bindSegment(original, prompt)
  assert.equal(noGesture.objectId, null)
  assert.equal(noGesture.status, 'unresolved')
  const first = addSegment({ ...original, pointerEvents: [point(6050, 120, seven.id)] }, prompt)
  const second = addSegment({ ...first, pointerEvents: [...first.pointerEvents, point(12050, 40)] },
    { ...prompt, id: 's2', start: 12000, end: 13000 })
  assert.deepEqual(second.bindings.map(link => link.objectId), [seven.id, coefficient.id])
  const published = { ...appendSnapshot(second, [], 18000, 'Board cleared'), published: true }
  const ask = (text: string) => askQuestion(published, { text, language: 'en', snapshotId: published.snapshots.at(-1)!.id })
  assert.equal(ask('Which number was moved?'), null, 'Two different objects fit this question')
  for (const [target, start] of [[seven, 6000], [coefficient, 12000]] as const) {
    const evidence = ask('Show where ' + target.label + ' was moved')
    assert.ok(evidence)
    assert.equal(evidence.originalText, prompt.text)
    assert.equal(evidence.at, start)
    assert.equal(evidence.objectId, target.id)
    assert.equal(evidence.snapshotId, original.snapshots[1].id)
    assert.equal(getSnapshotAt(published, evidence.at).objects.find(o => o.id === target.id)?.label, target.label)
  }
})

test('history shortcuts respect the question subject and reject unsupported extra terms', () => {
  const [algebra, geometry] = createDemoLessons()
  for (const text of [
    'Why subtract 10 from both sides?', 'Why subtract seven from both sides of a photosynthesis experiment?',
    'Who invented the equation in the previous step?', 'What was the weather in the previous step?',
    'Show me the original diagram.', 'What was the original equation 3x − 7 = 22?',
    'Was the equation 3x + 22 = 7?',
  ]) assert.equal(askQuestion(algebra, { text, language: 'en', snapshotId: 'linear-solution' }), null, text)
  assert.equal(askQuestion(geometry, { text: 'Show me the original equation.', language: 'en' }), null)
  assert.equal(askQuestion(geometry, { text: 'Show me the original diagram.', language: 'en' })?.segmentId, 'geo-intro')
})

test('an English article alone cannot confirm a reference to the geometry vertex A', () => {
  const [, lesson] = createDemoLessons()
  const noGestures = { ...lesson, pointerEvents: [] }
  assert.equal(bindSegment(noGestures, { ...move, text: 'Take a short break.' }).objectId, null)
  assert.equal(bindSegment(noGestures, { ...move, text: 'Start at vertex A.' }).objectId, 'geo-a')
})

test('natural spoken phrasings in English and Tamil retrieve the same evidence as the scripted questions', () => {
  const [algebra, geometry] = createDemoLessons()
  const cases: [Lesson, string, 'en' | 'ta', string][] = [
    [algebra, 'So why did the teacher subtract seven', 'en', 'linear-seven'],
    [algebra, "Why did ma'am subtract seven", 'en', 'linear-seven'],
    [algebra, 'why did she subtract seven there', 'en', 'linear-seven'],
    [algebra, 'why we are subtracting 7', 'en', 'linear-seven'],
    [algebra, 'which number got moved', 'en', 'linear-seven'],
    [algebra, 'டீச்சர் ஏன் ஏழை கழிச்சாங்க', 'ta', 'linear-seven'],
    [geometry, 'which one is the hypotenuse', 'en', 'geo-hypotenuse'],
    [geometry, 'கர்ணம் எது சொல்லுங்க', 'ta', 'geo-hypotenuse'],
  ]
  for (const [lesson, text, language, objectId] of cases)
    assert.equal(askQuestion(lesson, { text, language })?.objectId, objectId, text)
  for (const text of ['what did we do before this', 'what happened before this', 'இதற்கு முன் என்ன நடந்தது'])
    assert.equal(askQuestion(algebra, { text, language: 'en', snapshotId: 'linear-subtract' })?.snapshotId, 'linear-original', text)
  assert.equal(askQuestion(algebra, { text: 'what did we do before this', language: 'en', snapshotId: 'linear-original' }), null)
})

test('spoken fillers never unlock evidence for unrelated or altered questions', () => {
  const [algebra, geometry] = createDemoLessons()
  for (const text of [
    'So okay what is the capital of Japan', 'Why did she subtract eleven there', 'Umm which one is the photosynthesis step',
    'டீச்சர் தமிழ்நாட்டின் தலைநகரம் எது சொல்லுங்க', 'what did we do before lunch',
  ]) assert.equal(askQuestion(algebra, { text, language: 'en', snapshotId: 'linear-solution' }), null, text)
  assert.equal(askQuestion(geometry, { text: 'which one is the longest river', language: 'en' }), null)
})
