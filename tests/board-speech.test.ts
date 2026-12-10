import assert from 'node:assert/strict'
import test from 'node:test'
import { addWrittenSegment, appendSnapshot, createLesson, placeWriting, readBoardSpeech, spokenMaths } from '../src/core'
import { lessonSchema } from '../server/schema'

const write = (spoken: string) => readBoardSpeech(spoken).writings.map((writing) => writing.label)

test('spoken maths in English and Tamil is written as a teacher would write it', () => {
  assert.deepEqual(write('one plus two equals three'), ['1 + 2 = 3'])
  assert.deepEqual(write('1 + 2 = 3'), ['1 + 2 = 3'], 'Recognisers often return symbols already')
  assert.deepEqual(write('twenty two minus seven is fifteen'), ['22 − 7 = 15'])
  assert.deepEqual(write('one hundred and five divided by five equals twenty one'), ['105 ÷ 5 = 21'])
  assert.deepEqual(write('x squared plus 2x plus 1 equals 0'), ['x² + 2x + 1 = 0'])
  assert.deepEqual(write('open bracket a plus b close bracket squared equals a squared plus 2ab plus b squared'), ['(a + b)² = a² + 2ab + b²'])
  assert.deepEqual(write('square root of 16 is 4'), ['√16 = 4'])
  assert.deepEqual(write('3 point 5 times 2 equals 7'), ['3.5 × 2 = 7'])
  assert.deepEqual(write('3 into 4 is 12'), ['3 × 4 = 12'], 'Indian English "into" means times')
  assert.deepEqual(write('x to the power 4 minus 1'), ['x^4 − 1'])
  assert.deepEqual(write('minus 3 plus 5 equals 2'), ['−3 + 5 = 2'])
  assert.deepEqual(write('ஒன்று கூட்டல் இரண்டு சமம் மூன்று'), ['1 + 2 = 3'])
  assert.deepEqual(write('3x கூட்டல் 7 சமம் 22'), ['3x + 7 = 22'])
  assert.deepEqual(write('பத்து பெருக்கல் நான்கு சமம் 40'), ['10 × 4 = 40'])
})

test('ordinary speech around maths is not written', () => {
  assert.deepEqual(write('So 3x equals 22 minus 7, which is 15.'), ['3x = 22 − 7'])
  assert.deepEqual(write('3 times 5 is 15, plus 7 is 22.'), ['3 × 5 = 15'], 'A sum that starts mid-sentence is skipped')
  for (const spoken of ['First, we move this 7 to the other side.', 'Now we divide both sides by 3.', 'x is a variable',
    'a square has 4 sides', 'we have two equations', 'split it into 2 parts', 'இரு பக்கங்களிலிருந்தும் 7-ஐக் கழிக்கிறோம்', 'one more thing']) {
    assert.deepEqual(write(spoken), [], spoken)
  }
  assert.deepEqual(spokenMaths('x is 5 and y is 6'), ['x = 5', 'y = 6'])
})

test('a number that is only part of a quantity is not written as an equation', () => {
  for (const spoken of ['half of eight is four', 'one third of nine is three', 'twenty percent of fifty is ten',
    'the square of five is twenty five', 'twice five is ten', 'a quarter of the 12 apples is 3']) {
    assert.deepEqual(write(spoken), [], spoken)
  }
  assert.deepEqual(write('x equals 4, which is half of 8'), ['x = 4'], 'Maths before the quantity is still written')
  assert.deepEqual(write('the value of x is 5'), ['x = 5'], '“Of” without a number before it is ordinary speech')
  assert.deepEqual(write('in the fifth line x is 5'), ['x = 5'], 'The skip ends at the next ordinary word')
})

test('board instructions by voice', () => {
  assert.deepEqual(readBoardSpeech('write Pythagoras theorem'), { writings: [{ type: 'text', label: 'Pythagoras theorem' }], instruction: true })
  assert.deepEqual(readBoardSpeech('Write 3x plus 7 equals 22.'), { writings: [{ type: 'equation', label: '3x + 7 = 22' }], instruction: true })
  assert.deepEqual(readBoardSpeech('பித்தகோரஸ் தேற்றம் என்று எழுது').writings, [{ type: 'text', label: 'பித்தகோரஸ் தேற்றம்' }])
  assert.equal(readBoardSpeech('undo').command, 'undo')
  assert.equal(readBoardSpeech('அதை அழி').command, 'undo')
  assert.equal(readBoardSpeech('Clear the board.').command, 'clear')
  assert.equal(readBoardSpeech('பலகையை அழி').command, 'clear')
  assert.deepEqual(readBoardSpeech('write this down'), { writings: [], instruction: false }, 'A pronoun alone is not writing')
})

test('writing goes to a free row, and an explanation is linked to what the teacher wrote by voice', () => {
  const first = placeWriting([], { type: 'equation', label: '3x + 7 = 22' }, 'w1')
  assert.deepEqual([first.x, first.y], [40, 24])
  const second = placeWriting([first], { type: 'equation', label: '3x = 15' }, 'w2')
  assert.ok(second.y >= first.y + first.height + 8, 'The next line goes below')
  const full = Array.from({ length: 5 }, (_, index) => placeWriting([], { type: 'text', label: 'x' }, 'f' + index)).map((object, index) => ({ ...object, y: index * 70, x: 0, width: 760, height: 60 }))
  const crowded = placeWriting(full, { type: 'equation', label: '1 + 1 = 2' }, 'w3')
  assert.ok(crowded.y + crowded.height <= 360 && crowded.x + crowded.width <= 760, 'A full board still keeps writing inside it')

  let lesson = createLesson('Dictation', 'Mathematics')
  lesson = appendSnapshot(lesson, [first], 1500, 'Wrote 3x + 7 = 22')
  const segment = { id: 'seg1', start: 1000, end: 4000, text: 'So we start with this.', language: 'en' as const }
  const linked = addWrittenSegment(lesson, segment, 'w1')
  const binding = linked.bindings[0]
  assert.equal(binding.status, 'confirmed')
  assert.equal(binding.objectId, 'w1')
  assert.equal(binding.snapshotId, lesson.snapshots[1].id, 'The board that shows the writing')
  assert.ok(lessonSchema.safeParse(linked).success, 'The server accepts the linked lesson')
  assert.equal(addWrittenSegment(lesson, { ...segment, id: 'seg2' }, 'missing').bindings[0].status, 'unresolved')
})
