import assert from 'node:assert/strict'
import test from 'node:test'
import { addWrittenSegment, appendSnapshot, createLesson, formulaWritings, placeDrawing, placeFormula, placeSentence, placeWriting, readBoardSpeech,
  readDrawing, sentenceLines, spokenMaths, type BoardObject } from '../src/core'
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

test('"write" writes the whole sentence, after words such as "now" or "let us", on as many lines as it needs', () => {
  const sentence = 'Now write the sun rises in the east and sets in the west every single day'
  assert.deepEqual(readBoardSpeech(sentence), {
    writings: [{ type: 'text', label: 'The sun rises in the east and sets in the west every single day' }], instruction: true,
  })
  for (const [spoken, label] of [
    ["Okay, let's write area of a rectangle equals length times breadth", 'Area of a rectangle = length × breadth'],
    ['can you write down the angles of a triangle add up to 180 degrees', 'The angles of a triangle add up to 180 degrees'],
    ['write that a prime number has exactly two factors', 'A prime number has exactly two factors'],
    ['please write on the board: Water boils at 100 degrees', 'Water boils at 100 degrees'],
    ['இப்போது சூரியன் கிழக்கில் உதிக்கும் என்று எழுதுங்கள்', 'சூரியன் கிழக்கில் உதிக்கும்'],
  ]) assert.deepEqual(write(spoken), [label], spoken)
  assert.deepEqual(write('can you write x squared plus 2x plus 1 equals 0'), ['x² + 2x + 1 = 0'], 'Spoken maths is still written as maths')
  // Ordinary speech that mentions writing stays speech, and its maths is written as before.
  assert.deepEqual(readBoardSpeech('students should write their answers in the notebook'), { writings: [], instruction: false })
  assert.deepEqual(readBoardSpeech('so we write x equals 5'), { writings: [{ type: 'equation', label: 'x = 5' }], instruction: false })

  assert.deepEqual(sentenceLines('The sun rises in the east and sets in the west every single day'),
    ['The sun rises in the east and sets in the', 'west every single day'])
  const long = sentenceLines('word '.repeat(60))
  assert.equal(long.length, 4, 'At most four lines')
  assert.ok(long.every((line) => line.length <= 44) && long[3].endsWith('…'), 'Lines fit the board, and a longer sentence ends with an ellipsis')
  const lines = placeSentence([], { type: 'text', label: 'The sun rises in the east and sets in the west every single day' }, (() => { let id = 0; return () => 'l' + id++ })())
  assert.deepEqual(lines.map((line) => line.label), ['The sun rises in the east and sets in the', 'west every single day'])
  assert.ok(lines[1].y >= lines[0].y + lines[0].height, 'The second line goes under the first')
})

test('"draw" draws a shape with the names and lengths said, in English and Tamil', () => {
  const drawing = (spoken: string) => readBoardSpeech(spoken).drawing
  assert.deepEqual(drawing('Draw a triangle ABC with sides 3 cm, 4 cm and 5 cm'),
    { shape: 'triangle', names: ['A', 'B', 'C'], measures: { sides: ['3 cm', '4 cm', '5 cm'] }, right: false, language: 'en' })
  assert.equal(readBoardSpeech('Draw a triangle ABC with sides 3 cm, 4 cm and 5 cm').instruction, true, 'The request stays out of the explanation')
  assert.deepEqual(drawing('draw a right angled triangle with base 6 and height 4'),
    { shape: 'triangle', names: [], measures: { base: ['6'], height: ['4'] }, right: true, language: 'en' })
  assert.deepEqual(drawing('please draw a circle with radius five centimetres')?.measures, { radius: ['5 cm'] })
  assert.deepEqual(drawing('Draw a circle with centre O and diameter 10 cm'),
    { shape: 'circle', names: ['O'], measures: { diameter: ['10 cm'] }, right: false, language: 'en' })
  assert.deepEqual(drawing('draw a rectangle PQRS with length 8 cm and breadth 5 cm')?.measures, { length: ['8 cm'], breadth: ['5 cm'] })
  assert.deepEqual(drawing('draw a rectangle 8 by 5')?.measures, { length: ['8'], breadth: ['5'] })
  assert.deepEqual(drawing('draw a square of side 4 cm')?.measures, { sides: ['4 cm'] })
  assert.deepEqual(drawing('draw a line segment A B of length 6 cm')?.names, ['A', 'B'])
  assert.equal(drawing('draw an angle of 120 degrees')?.degrees, 120)
  assert.equal(drawing('draw a right angle')?.degrees, 90)
  assert.deepEqual(drawing('sides 3, 4 and 5 cm: draw a triangle'), undefined, '“Draw” starts the request')
  assert.deepEqual(drawing('draw a triangle with sides 3, 4 and 5 cm')?.measures, { sides: ['3 cm', '4 cm', '5 cm'] }, 'A unit said once belongs to each length')
  assert.deepEqual(drawing('we draw a 5 cm radius circle')?.measures, { radius: ['5 cm'] })
  assert.deepEqual(drawing('பக்கங்கள் 3, 4, 5 செ.மீ உள்ள முக்கோணம் வரையுங்கள்'),
    { shape: 'triangle', names: [], measures: { sides: ['3 cm', '4 cm', '5 cm'] }, right: false, language: 'ta' })
  assert.deepEqual(drawing('5 செ.மீ ஆரம் உள்ள வட்டம் வரை')?.measures, { radius: ['5 cm'] })
  assert.equal(drawing('செங்கோண முக்கோணம் வரை')?.right, true)
  // Speech about shapes, or "draw" without one, is not a request to draw.
  for (const spoken of ['if we draw a triangle it has three sides', 'draw your attention to this step', 'a triangle has three sides',
    'ஒன்று முதல் பத்து வரை எண்ணுங்கள்']) assert.equal(readDrawing(spoken), null, spoken)
})

test('a drawing goes to a free part of the board, with its labels, and is saved like any board object', () => {
  let id = 0
  const nextId = () => 'd' + id++
  const triangle = placeDrawing([], readDrawing('Draw a triangle ABC with sides 3 cm, 4 cm and 5 cm')!, nextId)
  assert.deepEqual(triangle.map((object) => [object.type, object.label]), [['triangle', 'Triangle ABC'], ['text', 'A'], ['text', 'B'], ['text', 'C'],
    ['text', '3 cm'], ['text', '4 cm'], ['text', '5 cm']])
  assert.equal(triangle[0].description, 'Triangle ABC. Sides 3 cm, 4 cm, 5 cm.')
  assert.equal(triangle[0].width / triangle[0].height, 4 / 3, 'Drawn in proportion: BC is 4 and AB is 3')
  const circle = placeDrawing(triangle, readDrawing('draw a circle with radius 5 cm')!, nextId)
  assert.deepEqual(circle.map((object) => object.type), ['ellipse', 'line', 'text', 'ellipse'])
  const shapeBox = (object: BoardObject) => [object.x, object.y, object.x + object.width, object.y + object.height]
  const [ax, ay, ax2, ay2] = shapeBox(triangle[0])
  const [bx, by, bx2, by2] = shapeBox(circle[0])
  assert.ok(bx2 <= ax || ax2 <= bx || by2 <= ay || ay2 <= by, 'The second shape does not cover the first')
  assert.equal(placeDrawing([], readDrawing('5 செ.மீ ஆரம் உள்ள வட்டம் வரை')!, nextId).find((object) => object.type === 'text')?.label, 'r = 5 செ.மீ',
    'Tamil lengths keep Tamil units')

  let lesson = createLesson('Shapes', 'Mathematics')
  let board: BoardObject[] = []
  let clock = 1000
  for (const spoken of ['Draw a triangle ABC with sides 3 cm, 4 cm and 5 cm', 'draw a right angled triangle with base 6 and height 4',
    'Draw a circle with centre O and diameter 10 cm', 'draw a rectangle PQRS with length 8 cm and breadth 5 cm', 'draw a square of side 4 cm',
    'draw a line segment AB of length 6 cm', 'draw an angle ABC of 120 degrees', 'draw a right angle', 'draw an angle of 30 degrees',
    'பக்கங்கள் 3, 4, 5 செ.மீ உள்ள முக்கோணம் வரையுங்கள்']) {
    let placed = placeDrawing(board, readDrawing(spoken)!, nextId)
    // No room under the last drawing: a new board, as the studio starts.
    if (!placed.length) {
      board = []
      placed = placeDrawing(board, readDrawing(spoken)!, nextId)
    }
    for (const object of placed) {
      assert.ok(object.x >= 0 && object.y >= 0 && object.width > 0 && object.height > 0 && object.x + object.width <= 760 && object.y + object.height <= 360,
        `${spoken}: ${object.label} stays on the board`)
    }
    board = [...board, ...placed]
    lesson = appendSnapshot(lesson, board, clock += 100, 'Drew ' + placed[0].label)
  }
  assert.ok(lessonSchema.safeParse(lesson).success, 'The server accepts every drawing')
})

test('"write the area" writes the formula, and the answer when the drawing or the request gives the lengths', () => {
  const formula = (spoken: string, drawn?: string) => {
    const heard = readBoardSpeech(spoken)
    assert.ok(heard.formula, spoken)
    assert.equal(heard.instruction, true, 'The request stays out of the explanation')
    return formulaWritings(heard.formula!, drawn ? readDrawing(drawn)! : undefined).map((writing) => writing.label)
  }
  assert.deepEqual(formula('write the area of the circle', 'draw a circle with radius 5 cm'), ['Area of circle = πr²', '= π × 5² ≈ 78.54 cm²'])
  assert.deepEqual(formula('write the area', 'draw a rectangle PQRS with length 8 cm and breadth 5 cm'), ['Area of rectangle = l × b', '= 8 × 5 = 40 cm²'],
    'Without a shape named, the shape drawn')
  assert.deepEqual(formula('write the perimeter of the rectangle', 'draw a rectangle with length 8 cm and breadth 5 cm'), ['Perimeter of rectangle = 2(l + b)', '= 2(8 + 5) = 26 cm'])
  assert.deepEqual(formula('write the circumference of the circle', 'draw a circle with diameter 10 cm'), ['Circumference of circle = 2πr', '= 2 × π × 5 ≈ 31.42 cm'])
  assert.deepEqual(formula('write the area of the triangle', 'Draw a triangle ABC with sides 3 cm, 4 cm and 5 cm'), ['Area of triangle = ½ × b × h', '= ½ × 4 × 3 = 6 cm²'],
    'A right-angled triangle')
  assert.deepEqual(formula('write the area of the triangle', 'draw a triangle with sides 5, 6 and 7 cm'),
    ['Area of triangle = √(s(s − a)(s − b)(s − c))', 's = (5 + 6 + 7) ÷ 2 = 9', '= √(9 × 4 × 3 × 2) ≈ 14.7 cm²'], 'Any other triangle, by Heron’s formula')
  assert.deepEqual(formula('write the area of the triangle', 'draw a right angled triangle with base 6 cm and height 4 cm'), ['Area of triangle = ½ × b × h', '= ½ × 6 × 4 = 12 cm²'])
  assert.deepEqual(formula('write the perimeter of the triangle', 'draw a triangle with sides 3, 4 and 5 cm'), ['Perimeter of triangle = a + b + c', '= 3 + 4 + 5 = 12 cm'])
  assert.deepEqual(formula('right the area of the square', 'draw a square of side 4 cm'), ['Area of square = a²', '= 4² = 16 cm²'], '“Write” heard as “right”')
  assert.deepEqual(formula('write the area of a circle with radius 7 cm'), ['Area of circle = πr²', '= π × 7² ≈ 153.94 cm²'], 'Lengths said with the request')
  assert.deepEqual(formula('write the formula for the area of a rectangle'), ['Area of rectangle = l × b'], 'Without lengths, the formula alone')
  assert.deepEqual(formula('write the area'), ['The area'], 'Without a shape, the words as they were said')
  assert.deepEqual(formula('வட்டத்தின் பரப்பளவை எழுது', '5 செ.மீ ஆரம் உள்ள வட்டம் வரை'), ['வட்டத்தின் பரப்பளவு = πr²', '= π × 5² ≈ 78.54 ச.செ.மீ'])
  assert.deepEqual(formula('இதன் சுற்றளவை எழுதுங்கள்', 'பக்கங்கள் 3, 4, 5 செ.மீ உள்ள முக்கோணம் வரையுங்கள்'),
    ['முக்கோணத்தின் சுற்றளவு = a + b + c', '= 3 + 4 + 5 = 12 செ.மீ'])
  // A formula the teacher dictates is written with its symbols.
  assert.deepEqual(write('write area of rectangle equals length times breadth'), ['Area of rectangle = length × breadth'])
  assert.deepEqual(write('now write the area of a circle equals pi r squared'), ['The area of a circle = πr²'])
  // "Right" stands for "write" only before a formula.
  assert.deepEqual(readBoardSpeech('right so x is 5'), { writings: [{ type: 'equation', label: 'x = 5' }], instruction: false })
})

test('a formula is written as one block, line under line, clear of what is on the board', () => {
  let id = 0
  const nextId = () => 'f' + id++
  const triangle = placeDrawing([], readDrawing('Draw a triangle ABC with sides 3 cm, 4 cm and 5 cm')!, nextId)
  const circle = placeDrawing(triangle, readDrawing('draw a circle with radius 5 cm')!, nextId)
  const board = [...triangle, ...circle]
  const lines = placeFormula(board, formulaWritings(readBoardSpeech('write the area of the circle').formula!, readDrawing('draw a circle with radius 5 cm')!), nextId)
  assert.deepEqual(lines.map((line) => line.label), ['Area of circle = πr²', '= π × 5² ≈ 78.54 cm²'])
  assert.equal(lines[0].x, lines[1].x, 'The working starts under the formula')
  assert.ok(lines[1].y >= lines[0].y + lines[0].height, 'and goes below it')
  const overlaps = (a: BoardObject, b: BoardObject) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  assert.ok(lines.every((line) => !board.some((object) => overlaps(line, object))), 'Clear of the drawings and their labels')
  // A full board has no room under the last step, so nothing is placed and the studio starts a new board, where the lines
  // go at the top, line under line.
  const full = Array.from({ length: 6 }, (_, index): BoardObject => ({ id: 'w' + index, type: 'text', label: 'x', x: 0, y: index * 60, width: 760, height: 56 }))
  const heron = formulaWritings(readBoardSpeech('write the area of the triangle').formula!, readDrawing('draw a triangle with sides 5, 6 and 7 cm')!)
  assert.deepEqual(placeFormula(full, heron, nextId), [])
  const fresh = placeFormula([], heron, nextId)
  assert.equal(fresh.length, 3)
  assert.deepEqual([fresh[0].x, fresh[0].y], [40, 24])
  assert.ok(fresh.every((line, index) => index === 0 || line.y >= fresh[index - 1].y + fresh[index - 1].height), 'Line under line')
})

test('"write" heard as "right" still writes, unless "right" is a filler or describes something', () => {
  for (const [spoken, label] of [
    ['right the sun rises in the east and sets in the west', 'The sun rises in the east and sets in the west'],
    ['Now right the definition of a prime number has exactly two factors', 'The definition of a prime number has exactly two factors'],
    ['right x squared plus 1 equals 10', 'x² + 1 = 10'],
    ['right the answer is 5', 'The answer is 5'],
    ['note down water boils at 100 degrees', 'Water boils at 100 degrees'],
  ]) {
    assert.deepEqual(write(spoken), [label], spoken)
    assert.equal(readBoardSpeech(spoken).instruction, true, spoken)
  }
  assert.equal(readBoardSpeech('okay right the area of the circle').formula?.shape, 'circle')
  // A filler, or "right" describing something, is speech: only its maths is written, as before.
  assert.deepEqual(readBoardSpeech('Right, so x is 5'), { writings: [{ type: 'equation', label: 'x = 5' }], instruction: false })
  for (const spoken of ['right now we subtract 7', 'right angle is 90 degrees', 'right side equals 22', 'right then let us move on', "right let's see", 'right',
    'that is right', 'all right the next step is 3x equals 15']) {
    assert.deepEqual(readBoardSpeech(spoken), { writings: [], instruction: false }, spoken)
  }
})

test('steps said one after another are written one under another: writing down the left, drawings down the right', () => {
  let id = 0
  const nextId = () => 's' + id++
  let board: BoardObject[] = []
  const say = (spoken: string) => {
    const heard = readBoardSpeech(spoken)
    let placed: BoardObject[] = []
    for (const writing of heard.writings) placed = placed.concat(placeSentence([...board, ...placed], writing, nextId))
    if (heard.drawing) placed = placed.concat(placeDrawing(board, heard.drawing, nextId))
    board = [...board, ...placed]
    return placed
  }
  const first = say('three x plus seven equals twenty two')
  const second = say('three x equals fifteen')
  const third = say('x equals five')
  assert.deepEqual([first, second, third].map(([object]) => [object.label, object.x]), [['3x + 7 = 22', 40], ['3x = 15', 40], ['x = 5', 40]])
  assert.ok(second[0].y >= first[0].y + first[0].height && third[0].y >= second[0].y + second[0].height, 'Each step goes under the one before')
  const triangle = say('draw a triangle ABC with sides 3 cm, 4 cm and 5 cm')
  assert.ok(triangle[0].x >= 380, 'Drawings go down the right')
  const sentence = say('write the triangle has a right angle at B')
  assert.ok(sentence[0].y >= third[0].y + third[0].height, 'Writing after a drawing still goes under the last step')
  // After "undo", the next step goes where the removed one was.
  board = board.filter((object) => !sentence.some((line) => line.id === object.id))
  assert.equal(say('write the hypotenuse is the longest side')[0].y, sentence[0].y)
})

test('when the left of the board is full, steps go on down the right, a sentence kept together; with no room, a new board', () => {
  let id = 0
  const nextId = () => 'c' + id++
  let board: BoardObject[] = []
  const step = (spoken: string) => {
    const writing = readBoardSpeech(spoken).writings[0]
    const placed = placeSentence(board, writing, nextId)
    board = [...board, ...placed]
    return placed
  }
  const left = ['x plus 1 equals 2', 'x equals 2 minus 1', 'x equals 1', 'y plus 2 equals 5', 'y equals 3'].map(step)
  assert.ok(left.every(([object]) => object.x === 40), 'Five steps down the left')
  const sixth = step('y equals 5 minus 2')
  assert.deepEqual([sixth[0].x, sixth[0].y], [400, 24], 'The next step starts at the top of the right half')
  const sentence = step('write so x is 1 and y is 3 and both answers check out when we put them back')
  assert.ok(sentence.length > 1 && sentence.every((line) => line.x === 400 && line.x + line.width <= 760), 'A sentence is written narrower, down the right, together')
  assert.ok(sentence.every((line, index) => index === 0 || line.y >= sentence[index - 1].y + sentence[index - 1].height))
  const right = Array.from({ length: 6 }, () => step('z equals 0')).filter((placed) => placed.length)
  assert.ok(right.length >= 1, 'The right half fills up too')
  assert.deepEqual(placeSentence(board, { type: 'equation', label: 'a = b' }, nextId), [], 'With no room left, nothing is placed: the studio starts a new board')
})
