import type { BoardObject } from './models'

// Turns a teacher's spoken words into board writing, in English and Tamil:
// "3x plus 7 equals 22" becomes 3x + 7 = 22, and "write Pythagoras theorem" writes that text.

export interface BoardWriting {
  type: 'equation' | 'text'
  label: string
}

export interface BoardSpeech {
  command?: 'undo' | 'clear'
  writings: BoardWriting[]
  /** A shape the teacher asked for, such as "draw a triangle ABC with sides 3, 4 and 5 cm". */
  drawing?: BoardDrawing
  /** A formula the teacher asked for, such as "write the area of the circle". */
  formula?: FormulaRequest
  /** True when the words were an instruction for the board rather than part of the explanation. */
  instruction: boolean
}

export type DrawingMeasure = 'sides' | 'radius' | 'diameter' | 'length' | 'breadth' | 'base' | 'height'

/** A shape asked for by voice, with the details the teacher gave. */
export interface BoardDrawing {
  shape: 'triangle' | 'circle' | 'rectangle' | 'square' | 'line' | 'angle'
  /** Point names, such as A, B and C for triangle ABC, or O for the centre of a circle. */
  names: string[]
  /** Lengths by what they measure, each with its unit, such as { sides: ['3 cm', '4 cm', '5 cm'] }. */
  measures: Partial<Record<DrawingMeasure, string[]>>
  /** An angle's size in degrees. */
  degrees?: number
  /** A right-angled triangle, or a right angle. */
  right: boolean
  /** The language the teacher spoke, for the shape's name, labels and description. */
  language: 'en' | 'ta'
}

/** "Write the area of the circle": a formula, worked out when the lengths are known. */
export interface FormulaRequest {
  quantity: 'area' | 'perimeter'
  /** The shape named. Without one, the formula is for the shape drawn last by voice. */
  shape?: 'triangle' | 'circle' | 'rectangle' | 'square'
  /** Lengths said with the request, which take the place of the drawn shape's. */
  measures: Partial<Record<DrawingMeasure, string[]>>
  /** The words after "write", written as they were when no shape is known. */
  said: string
  language: 'en' | 'ta'
}

const units: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  பூஜ்ஜியம்: 0, பூஜ்யம்: 0, ஒன்று: 1, இரண்டு: 2, ரெண்டு: 2, மூன்று: 3, மூணு: 3, நான்கு: 4, நாலு: 4, ஐந்து: 5, அஞ்சு: 5,
  ஆறு: 6, ஏழு: 7, எட்டு: 8, ஒன்பது: 9, பத்து: 10, பதினொன்று: 11, பன்னிரண்டு: 12, பதின்மூன்று: 13, பதினான்கு: 14,
  பதினைந்து: 15, பதினாறு: 16, பதினேழு: 17, பதினெட்டு: 18, பத்தொன்பது: 19,
}
const tens: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  இருபது: 20, முப்பது: 30, நாற்பது: 40, ஐம்பது: 50, அறுபது: 60, எழுபது: 70, எண்பது: 80, தொண்ணூறு: 90,
}
const scales: Record<string, number> = { hundred: 100, thousand: 1000, நூறு: 100, ஆயிரம்: 1000 }

// Longer phrases first, so "square root of" wins over "square".
const spokenSymbols: [string, string][] = [
  ['is equal to', '='], ['is equals to', '='], ['equals to', '='], ['equal to', '='], ['equals', '='], ['equal', '='], ['is', '≐'],
  ['plus', '+'], ['minus', '−'], ['take away', '−'], ['multiplied by', '×'], ['times', '×'], ['into', '×'],
  ['divided by', '÷'], ['over', '/'], ['square root of', '√'], ['square root', '√'], ['root of', '√'],
  ['to the power of', '^'], ['to the power', '^'], ['raised to', '^'], ['power', '^'],
  ['squared', '²'], ['square', '²'], ['cubed', '³'], ['cube', '³'],
  ['open brackets', '('], ['open bracket', '('], ['bracket open', '('], ['open parenthesis', '('],
  ['close brackets', ')'], ['close bracket', ')'], ['bracket close', ')'], ['close parenthesis', ')'],
  ['per cent', '%'], ['percent', '%'], ['pi', 'π'],
  ['கூட்டல்', '+'], ['கூட்டினால்', '+'], ['கூட்டு', '+'], ['பிளஸ்', '+'],
  ['கழித்தல்', '−'], ['கழித்தால்', '−'], ['மைனஸ்', '−'],
  ['பெருக்கல்', '×'], ['பெருக்கினால்', '×'], ['இன்டு', '×'],
  ['வகுத்தல்', '÷'], ['வகுத்தால்', '÷'],
  ['சமம்', '='], ['சமன்', '='], ['ஈக்குவல்ஸ்', '='], ['ஈக்வல்ஸ்', '='],
  ['வர்க்கம்', '²'],
]

type Token =
  | { kind: 'operand'; text: string; number: boolean }
  | { kind: 'binary'; text: string; weak?: boolean }
  | { kind: 'postfix'; text: string }
  | { kind: 'prefix'; text: string }
  | { kind: 'break'; word: string }

// After these words a number is only part of a quantity: "half of eight is four" is not 8 = 4.
const quantityWords = new Set(['half', 'halves', 'quarter', 'quarters', 'third', 'thirds', 'fourth', 'fourths', 'fifth', 'fifths',
  'sixth', 'sixths', 'seventh', 'sevenths', 'eighth', 'eighths', 'ninth', 'ninths', 'tenth', 'tenths', 'twice', 'double', 'triple', 'thrice'])
// Small words that continue such a quantity: "half of the", "a third of".
const connectors = new Set(['of', 'a', 'an', 'the'])

function tokens(spoken: string): Token[] {
  let text = ' ' + spoken.normalize('NFC').toLocaleLowerCase()
    .replace(/(\p{L})-(\p{L})/gu, '$1 $2')
    .replace(/(\d)\s+point\s+(\d)/gu, '$1.$2') + ' '
  for (const [phrase, symbol] of spokenSymbols) text = text.split(' ' + phrase + ' ').join(' ' + symbol + ' ')
  const raw = text.match(/\d+(?:\.\d+)?(?!st\b|nd\b|rd\b|th\b)[a-z]{1,2}\b|\d+(?:\.\d+)?|[a-z]+|[\p{L}\p{M}]+|[+\-−*×/÷=≐^²³()%√π]|[,.;:?!]/gu) ?? []
  const result: Token[] = []
  for (let i = 0; i < raw.length; i++) {
    const word = raw[i]
    if (word in units || word in tens || word in scales) {
      // A run of number words is one number: "twenty two", "one hundred and five".
      let total = 0
      let current = 0
      let used = false
      while (i < raw.length) {
        const next = raw[i]
        if (next in units) current += units[next]
        else if (next in tens) current += tens[next]
        else if (next in scales) {
          if (scales[next] === 1000) { total += (current || 1) * 1000; current = 0 } else current = (current || 1) * 100
        } else if (next === 'and' && used && i + 1 < raw.length && (raw[i + 1] in units || raw[i + 1] in tens)) { i++; continue }
        else break
        used = true
        i++
      }
      i--
      result.push({ kind: 'operand', text: String(total + current), number: true })
    } else if (/^\d/.test(word)) result.push({ kind: 'operand', text: word, number: true })
    else if (/^[a-z]$/.test(word) || word === 'π') result.push({ kind: 'operand', text: word, number: false })
    // "Is" reads as equals only beside a number: "x is 5", but not "x is a variable".
    else if (word === '≐') result.push({ kind: 'binary', text: '=', weak: true })
    else if ('+-−*×/÷^='.includes(word)) result.push({ kind: 'binary', text: word === '-' ? '−' : word === '*' ? '×' : word })
    else if ('²³%)'.includes(word)) result.push({ kind: 'postfix', text: word })
    else if ('√('.includes(word)) result.push({ kind: 'prefix', text: word })
    else result.push({ kind: 'break', word })
  }
  return result
}

/** Writes a run of tokens the way a teacher would on the board. */
function written(run: Token[]): string {
  let out = ''
  for (let i = 0; i < run.length; i++) {
    const token = run[i]
    if (token.kind === 'binary' && token.text === '^') {
      const power = run[i + 1]
      if (power?.kind === 'operand' && (power.text === '2' || power.text === '3')) {
        out += power.text === '2' ? '²' : '³'
        i++
      } else out += '^'
    } else if (token.kind === 'binary' && token.text === '/') out += '/'
    else if (token.kind === 'binary' && token.text === '−' && (i === 0 || run[i - 1].kind === 'binary' || run[i - 1].kind === 'prefix')) out += '−'
    else if (token.kind === 'binary') out += ' ' + token.text + ' '
    else if (token.kind !== 'break') out += token.text
  }
  return out.replace(/\s+/g, ' ').trim()
}

/** Finds the maths in a stretch of speech, such as "so 3x equals 22 minus 7, which is 15". */
export function spokenMaths(spoken: string): string[] {
  const found: string[] = []
  let run: Token[] = []
  let expectOperand = true
  // Maths that begins mid-sentence, as in ", plus 7 is 22", continues something unsaid, so it is skipped.
  let skipping = false
  const finish = () => {
    while (run.length && (run[run.length - 1].kind === 'binary' || run[run.length - 1].kind === 'prefix')) run.pop()
    const operands = run.filter((token) => token.kind === 'operand')
    const operators = run.filter((token) => token.kind === 'binary' && token.text !== '^')
    const definite = operators.some((token) => token.kind === 'binary' && !token.weak) || operands.some((token) => token.kind === 'operand' && token.number)
    if (operands.length >= 2 && operators.length >= 1 && definite) found.push(written(run))
    run = []
    expectOperand = true
  }
  for (const token of tokens(spoken)) {
    if (skipping) {
      // A skipped stretch ends at the next word that is not maths, unless it continues a quantity: "half of the 8".
      if (token.kind === 'break' && !connectors.has(token.word) && !quantityWords.has(token.word)) skipping = false
      continue
    }
    // "half of eight", "twenty percent of fifty": the number that follows is only part of a quantity, so it is skipped.
    if (token.kind === 'break' && (quantityWords.has(token.word) || (token.word === 'of' && run.some((item) => item.kind === 'operand')))) {
      finish()
      skipping = true
      continue
    }
    if (expectOperand) {
      if (token.kind === 'prefix' || (token.kind === 'binary' && token.text === '−' && !run.length)) run.push(token)
      else if (token.kind === 'operand') {
        run.push(token)
        expectOperand = false
      } else {
        finish()
        if (token.kind === 'binary' || token.kind === 'postfix') skipping = true
      }
    } else if (token.kind === 'postfix') run.push(token)
    else if (token.kind === 'binary') {
      run.push(token)
      expectOperand = true
    } else if (token.kind === 'operand') {
      // "3 x" is written 3x.
      const last = run[run.length - 1]
      if (last.kind === 'operand' && !token.number) last.text += token.text
      else {
        finish()
        run.push(token)
        expectOperand = false
      }
    } else finish()
  }
  finish()
  return found
}

const undo = /^(?:undo|undo that|remove that|delete that|erase that|take that off|அதை அழி|அழி|நீக்கு|அதை நீக்கு)$/u
const clear = /^(?:clear(?: the)? board|erase(?: the)? board|wipe(?: the)? board|clean(?: the)? board|பலகையை அழி|பலகையைச் சுத்தம் செய்|பலகையை சுத்தம் செய்)$/u
// Words a teacher says before an instruction: "okay, now let's write …", "can you draw …".
const leadIn = String.raw`(?:(?:ok|okay|so|now|and|then|next|alright|all right|right|well|please|kindly|just|let me|let(?:'|’)?s|let us|can you|could you|will you|would you|i will|i(?:'|’)ll|we will|we(?:'|’)ll|i am going to|i(?:'|’)m going to|we are going to|we(?:'|’)re going to|i want to|we need to)[\s,]+)*`
const tamilLeadIn = String.raw`(?:(?:இப்போது|இப்பொழுது|சரி|இங்கே|பலகையில்|கரும்பலகையில்)\s+)*`
const writeFirst = new RegExp('^' + leadIn + String.raw`(?:write on the board|on the board write|write(?: it| this| that)? down|(?:note|jot)(?: it| this| that)? down|write)(?:\s+on (?:the )?board)?(?:\s+(?:the following|this sentence|the sentence|this line|the line|these words|the words))?\s*[:,-]?\s+(.+)$`, 'iu')
const pronounOnly = /^(?:this|that|it|these|those|them)(?: down| here| there)?$/iu
const writeLast = new RegExp('^' + tamilLeadIn + String.raw`(.+?)\s+(?:என்று\s+)?(?:எழுது|எழுதுங்கள்|எழுதுங்க|எழுதவும்|எழுதுக|எழுதலாம்|எழுதுவோம்)$`, 'u')
const writeTamilFirst = new RegExp('^' + tamilLeadIn + String.raw`(?:எழுது|எழுதுங்கள்|எழுதுங்க|எழுதவும்|எழுதுக)\s+(.+)$`, 'u')
// Speech recognisers often hear "write" as "right", as in "right the sun rises in the east". "Right" at the start counts as
// "write", unless it is a filler or describes something: "right, so …", "right now", "right angle", "right side".
const misheardWrite = new RegExp('^' + leadIn + String.raw`(?:right|rite|wright)(?!\s*[,.!?;:])(?:(?:\s+(?:it|this|that))?\s+down)?(?:\s+on (?:the )?board)?\s+` +
  String.raw`(?!(?:so|now|then|ok|okay|yes|yeah|no|well|let|lets|let(?:'|’)s|we|i|you|class|everyone|children|students|guys|angle|angled|angles|triangle|triangles|side|sides|hand|answer|answers|here|there|away|back|after|before|at|in|on|and|but|or|is|are|was)\b)(.+)$`, 'iu')
// "Draw", in English, or the Tamil verb at the end or the start. A drawing also needs the name of a shape.
const drawFirst = new RegExp('^' + leadIn + String.raw`(?:(?:we|i)\s+)?(?:draw|sketch|construct)\s+(.+)$`, 'iu')
const drawTamilLast = /(?:வரை|வரைக|வரையவும்|வரையுங்கள்|வரையுங்க|வரைவோம்|வரையலாம்|வரைந்து\s*காட்டு\S*)$/u
const drawTamilFirst = new RegExp('^' + tamilLeadIn + String.raw`(?:வரை|வரையவும்|வரையுங்கள்)\s+\S`, 'u')
// A written sentence wraps onto up to four lines that stay readable on the board.
const lineLength = 44
const maxLines = 4

const shapeWords: [RegExp, BoardDrawing['shape']][] = [
  [/\btriangles?\b|முக்கோண/u, 'triangle'], [/\bcircles?\b|வட்ட(?:ம்|த்)/u, 'circle'], [/\brectangles?\b|செவ்வக/u, 'rectangle'],
  [/\bsquares?\b|சதுர(?:ம்|த்)/u, 'square'], [/\b(?:line segment|straight line|line)s?\b|கோட்டுத்துண்டு|நேர்கோ|கோடு|கோட்டை/u, 'line'],
  [/\bangles?\b|கோண(?:ம்|த்)/u, 'angle'],
]
const unitWords: Record<string, string> = {
  cm: 'cm', centimetre: 'cm', centimetres: 'cm', centimeter: 'cm', centimeters: 'cm', சென்டிமீட்டர்: 'cm',
  mm: 'mm', millimetre: 'mm', millimetres: 'mm', millimeter: 'mm', millimeters: 'mm', மில்லிமீட்டர்: 'mm',
  m: 'm', metre: 'm', metres: 'm', meter: 'm', meters: 'm', மீட்டர்: 'm', மீ: 'm',
  km: 'km', kilometre: 'km', kilometres: 'km', kilometer: 'km', kilometers: 'km', கிலோமீட்டர்: 'km',
  unit: 'units', units: 'units', அலகு: 'units', அலகுகள்: 'units', inch: 'in', inches: 'in',
  degree: '°', degrees: '°', '°': '°', பாகை: '°', டிகிரி: '°',
}
const tamilUnits: Record<string, string> = { cm: 'செ.மீ', mm: 'மி.மீ', m: 'மீ', km: 'கி.மீ', units: 'அலகு', in: 'அங்குலம்' }
const measureNames: [RegExp, DrawingMeasure][] = [
  [/^(?:sides?|பக்க(?:ம்|ங்கள்|ங்களும்|மும்|த்தின்|ங்களின்))$/u, 'sides'],
  [/^(?:radius|radii|ஆர(?:ம்|மும்|த்தில்|த்தின்))$/u, 'radius'],
  [/^(?:diameter|விட்ட(?:ம்|மும்|த்தில்|த்தின்))$/u, 'diameter'],
  [/^(?:length|long|நீள(?:ம்|மும்|த்தில்|முள்ள|முடைய))$/u, 'length'],
  [/^(?:breadth|width|wide|அகல(?:ம்|மும்|த்தில்|முள்ள|முடைய))$/u, 'breadth'],
  [/^(?:base|அடிப்பக்க(?:ம்|மும்))$/u, 'base'],
  [/^(?:height|high|tall|altitude|உயர(?:ம்|மும்|த்தில்|முள்ள|முடைய))$/u, 'height'],
]

/** A spoken number that starts at `start`, such as "twenty two" or "one hundred and five", and the index after it. */
function numberAt(raw: string[], start: number): [number, number] | null {
  let i = start
  let total = 0
  let current = 0
  let last: 'unit' | 'tens' | 'scale' | null = null
  while (i < raw.length) {
    const word = raw[i]
    if (word in units) {
      // "three four" is two numbers, as in "sides three four and five".
      if (last === 'unit' || (last === 'tens' && units[word] >= 10)) break
      current += units[word]
      last = 'unit'
    } else if (word in tens) {
      if (last === 'unit' || last === 'tens') break
      current += tens[word]
      last = 'tens'
    } else if (word in scales && last !== null) {
      if (scales[word] === 1000) { total += (current || 1) * 1000; current = 0 } else current = (current || 1) * 100
      last = 'scale'
    } else if (word === 'and' && last === 'scale' && i + 1 < raw.length && (raw[i + 1] in units || raw[i + 1] in tens)) {
      i++
      continue
    } else break
    i++
  }
  return i > start ? [total + current, i] : null
}

/** The words of a phrase, with spoken numbers as digits and Tamil unit abbreviations as units. */
function measureWords(text: string): string[] {
  const raw = text.normalize('NFC').toLocaleLowerCase()
    .replace(/செ\.?\s?மீ\.?/gu, ' cm ').replace(/மி\.?\s?மீ\.?/gu, ' mm ').replace(/கி\.?\s?மீ\.?/gu, ' km ')
    .match(/\d+(?:\.\d+)?|[\p{L}\p{M}]+|°/gu) ?? []
  const words: string[] = []
  for (let i = 0; i < raw.length; i++) {
    const number = numberAt(raw, i)
    if (number) {
      words.push(String(number[0]))
      i = number[1] - 1
    } else words.push(raw[i])
  }
  // "five point five" is 5.5.
  for (let i = 0; i + 2 < words.length; i++) {
    if (/^\d+$/.test(words[i]) && words[i + 1] === 'point' && /^\d+$/.test(words[i + 2])) words.splice(i, 3, words[i] + '.' + words[i + 2])
  }
  return words
}

/** Point names said with a shape, such as ABC, "A B C", or the centre O of a circle. */
function pointNames(text: string, shape: BoardDrawing['shape']): string[] {
  if (shape === 'circle') {
    const centre = /\bcent(?:re|er)(?:\s+(?:at|point|is))?\s+([a-z])\b/iu.exec(text)
    return centre ? [centre[1].toUpperCase()] : []
  }
  const wanted = shape === 'line' ? 2 : shape === 'rectangle' || shape === 'square' ? 4 : 3
  for (const found of text.matchAll(/\b[A-Z]{2,4}\b/gu)) {
    if (found[0].length === wanted && !/^(?:CM|MM|KM|OK)$/u.test(found[0])) return [...found[0]]
  }
  for (const found of text.matchAll(/(?:\b[a-z]\b\s*){2,4}/giu)) {
    const letters = found[0].match(/[a-z]/giu) ?? []
    if (letters.length === wanted) return letters.map((letter) => letter.toUpperCase())
  }
  return []
}

/** The shape a phrase names: the first shape word in it. */
function shapeIn(lower: string): BoardDrawing['shape'] | undefined {
  let shape: BoardDrawing['shape'] | undefined
  let at = Infinity
  for (const [pattern, kind] of shapeWords) {
    const found = pattern.exec(lower)
    if (found && found.index < at) {
      at = found.index
      shape = kind
    }
  }
  return shape
}

/**
 * The lengths said in a phrase, by what they measure, and an angle in degrees. A number said without what it measures
 * is the shape's usual one: a circle's radius, a line's length, a rectangle's length and then its breadth.
 */
function readMeasures(content: string, shape?: BoardDrawing['shape']): { measures: Partial<Record<DrawingMeasure, string[]>>; degrees?: number } {
  const measures: Partial<Record<DrawingMeasure, string[]>> = {}
  const give = (name: DrawingMeasure, values: string[]) => { (measures[name] ??= []).push(...values) }
  let degrees: number | undefined
  let key: DrawingMeasure | null = null
  let pending: string[] = []
  const words = measureWords(content)
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    if (/^\d+(?:\.\d+)?$/u.test(word)) {
      const unit = unitWords[words[i + 1] ?? '']
      if (unit) i++
      if (unit === '°') {
        degrees = Number(word)
        continue
      }
      const value = unit ? word + ' ' + unit : word
      if (key) give(key, [value])
      else pending.push(value)
      continue
    }
    const name = measureNames.find(([pattern]) => pattern.test(word))?.[1]
    if (!name) continue
    // "A 5 cm radius", as Tamil puts it: the number came before the word for what it measures.
    if (pending.length && !key) {
      give(name, pending)
      pending = []
    } else key = name
  }
  if (pending.length) {
    if (key) give(key, pending)
    else if (shape === 'rectangle') {
      give('length', pending.slice(0, 1))
      if (pending[1]) give('breadth', pending.slice(1, 2))
    } else if (shape === 'angle') degrees ??= Number.parseFloat(pending[0])
    else if (shape) give(shape === 'circle' ? 'radius' : shape === 'line' ? 'length' : 'sides', pending)
  }
  // "Sides 3, 4 and 5 cm": the unit said once belongs to each.
  for (const values of Object.values(measures)) {
    const unit = values[values.length - 1].split(' ')[1]
    if (unit) values.forEach((value, index) => { if (!value.includes(' ')) values[index] = value + ' ' + unit })
  }
  return { measures, ...(degrees !== undefined ? { degrees } : {}) }
}

/** Reads a request to draw a shape, with its details, or null when the words do not ask for one. */
export function readDrawing(spoken: string): BoardDrawing | null {
  const said = spoken.normalize('NFC').trim().replace(/[.!?।]+$/u, '')
  const content = drawFirst.exec(said)?.[1] ?? (drawTamilLast.test(said) || drawTamilFirst.test(said) ? said : null)
  if (!content) return null
  const lower = content.toLocaleLowerCase()
  const shape = shapeIn(lower)
  if (!shape) return null
  const { measures, degrees: spokenDegrees } = readMeasures(content, shape)
  let degrees = spokenDegrees
  const right = /\bright[- ]?angle|\bright triangle\b|செங்கோண/iu.test(lower) || (shape === 'triangle' && degrees === 90)
  if (shape === 'angle' && right) degrees ??= 90
  if (degrees !== undefined && !(degrees > 0 && degrees < 180)) degrees = undefined
  return {
    shape, names: pointNames(content, shape), measures,
    ...(shape === 'angle' ? { degrees: degrees ?? 60 } : {}),
    right, language: /[஀-௿]/u.test(said) ? 'ta' : 'en',
  }
}

// "Write the area of the circle", "write the formula for the perimeter of a rectangle", "write its area".
const formulaAsked = /^(?:(?:the|its|their)\s+)?(?:formula\s+(?:for|of)\s+(?:the\s+)?)?(area|perimeter|circumference)\b/iu
// "வட்டத்தின் பரப்பளவை எழுது": the request ends with the word for area or perimeter.
const tamilFormula = /(பரப்ப|சுற்றளவ)[^\s]*(?:\s+(?:சூத்திரம்|சூத்திரத்தை|சூத்திரத்தைக்))?$/u
// A formula the teacher dictates, such as "area equals length times breadth", is written as said.
const equality = /\b(?:equals?|is equal to|is equals to)\b|=|சமம்/iu

/** Reads "the area of the circle" or "இதன் சுற்றளவை", after "write", as a request for a formula. */
function readFormula(content: string): FormulaRequest | null {
  if (equality.test(content)) return null
  const lower = content.toLocaleLowerCase()
  const english = formulaAsked.exec(lower)
  const tamil = english ? null : tamilFormula.exec(content)
  if (!english && !tamil) return null
  const quantity = english ? (english[1] === 'area' ? 'area' : 'perimeter') : tamil![1] === 'பரப்ப' ? 'area' : 'perimeter'
  const named = shapeIn(lower)
  const shape = named === 'triangle' || named === 'circle' || named === 'rectangle' || named === 'square' ? named : undefined
  return { quantity, ...(shape ? { shape } : {}), measures: readMeasures(content, shape).measures, said: content, language: /[஀-௿]/u.test(content) ? 'ta' : 'en' }
}

const squareUnits: Record<string, [string, string]> = {
  cm: ['cm²', 'ச.செ.மீ'], mm: ['mm²', 'ச.மி.மீ'], m: ['m²', 'ச.மீ'], km: ['km²', 'ச.கி.மீ'], units: ['square units', 'சதுர அலகுகள்'], in: ['in²', 'ச.அங்குலம்'],
}
const formulaShapes: Record<NonNullable<FormulaRequest['shape']>, [string, string]> = {
  triangle: ['triangle', 'முக்கோணத்தின்'], circle: ['circle', 'வட்டத்தின்'], rectangle: ['rectangle', 'செவ்வகத்தின்'], square: ['square', 'சதுரத்தின்'],
}

/**
 * The formula for an area or a perimeter, and, when the lengths are known from the request or from the shape drawn by
 * voice, the working and the answer: "Area of circle = πr²", "= π × 5² ≈ 78.54 cm²". Without a known shape, the words
 * are written as they were said.
 */
export function formulaWritings(request: FormulaRequest, drawing?: BoardDrawing): BoardWriting[] {
  const tamil = request.language === 'ta'
  const shape = request.shape ?? drawing?.shape
  if (shape !== 'triangle' && shape !== 'circle' && shape !== 'rectangle' && shape !== 'square') {
    return [{ type: 'text', label: (request.said[0].toLocaleUpperCase() + request.said.slice(1)).slice(0, lineLength * maxLines) }]
  }
  const measures = { ...(drawing?.shape === shape ? drawing.measures : {}), ...request.measures }
  const unit = Object.values(measures).flat().map((value) => value.split(' ')[1]).find(Boolean)
  const size = (value?: string) => (value ? Number.parseFloat(value) : NaN)
  const known = (...values: number[]) => values.every((value) => Number.isFinite(value) && value > 0)
  const num = (value: number) => String(Math.round(value * 100) / 100)
  const lengthUnit = unit ? ' ' + (tamil ? tamilUnits[unit] ?? unit : unit) : ''
  const squareUnit = unit ? ' ' + (squareUnits[unit]?.[tamil ? 1 : 0] ?? unit + '²') : ''
  const area = request.quantity === 'area'
  const title = tamil ? `${formulaShapes[shape][1]} ${area ? 'பரப்பளவு' : 'சுற்றளவு'}`
    : `${area ? 'Area' : shape === 'circle' ? 'Circumference' : 'Perimeter'} of ${formulaShapes[shape][0]}`
  const lines: string[] = []
  if (shape === 'circle') {
    const r = size(measures.radius?.[0]) || size(measures.diameter?.[0]) / 2
    if (area) {
      lines.push(`${title} = πr²`)
      if (known(r)) lines.push(`= π × ${num(r)}² ≈ ${num(Math.PI * r * r)}${squareUnit}`)
    } else {
      lines.push(`${title} = 2πr`)
      if (known(r)) lines.push(`= 2 × π × ${num(r)} ≈ ${num(2 * Math.PI * r)}${lengthUnit}`)
    }
  } else if (shape === 'rectangle') {
    const l = size(measures.length?.[0] ?? measures.sides?.[0])
    const b = size(measures.breadth?.[0] ?? measures.sides?.[1])
    if (area) {
      lines.push(`${title} = l × b`)
      if (known(l, b)) lines.push(`= ${num(l)} × ${num(b)} = ${num(l * b)}${squareUnit}`)
    } else {
      lines.push(`${title} = 2(l + b)`)
      if (known(l, b)) lines.push(`= 2(${num(l)} + ${num(b)}) = ${num(2 * (l + b))}${lengthUnit}`)
    }
  } else if (shape === 'square') {
    const a = size(measures.sides?.[0] ?? measures.length?.[0])
    if (area) {
      lines.push(`${title} = a²`)
      if (known(a)) lines.push(`= ${num(a)}² = ${num(a * a)}${squareUnit}`)
    } else {
      lines.push(`${title} = 4a`)
      if (known(a)) lines.push(`= 4 × ${num(a)} = ${num(4 * a)}${lengthUnit}`)
    }
  } else {
    const base = size(measures.base?.[0])
    const height = size(measures.height?.[0])
    const sides = (measures.sides ?? []).map(size).filter((value) => known(value))
    if (!area) {
      lines.push(`${title} = a + b + c`)
      if (sides.length === 3) lines.push(`= ${sides.map(num).join(' + ')} = ${num(sides[0] + sides[1] + sides[2])}${lengthUnit}`)
    } else if (known(base, height)) {
      lines.push(`${title} = ½ × b × h`, `= ½ × ${num(base)} × ${num(height)} = ${num((base * height) / 2)}${squareUnit}`)
    } else if (sides.length === 3) {
      const [p, q, r] = [...sides].sort((first, second) => first - second)
      if (Math.abs(p * p + q * q - r * r) < 1e-6 * r * r) {
        // A right-angled triangle: half the product of the two shorter sides, its base and height.
        lines.push(`${title} = ½ × b × h`, `= ½ × ${num(q)} × ${num(p)} = ${num((p * q) / 2)}${squareUnit}`)
      } else {
        // Heron's formula, from the three sides.
        const s = (p + q + r) / 2
        const value = Math.sqrt(s * (s - p) * (s - q) * (s - r))
        lines.push(`${title} = √(s(s − a)(s − b)(s − c))`)
        if (value > 0) {
          lines.push(`s = (${sides.map(num).join(' + ')}) ÷ 2 = ${num(s)}`,
            `= √(${num(s)} × ${sides.map((side) => num(s - side)).join(' × ')}) ≈ ${num(value)}${squareUnit}`)
        }
      }
    } else lines.push(`${title} = ½ × b × h`)
  }
  return lines.map((label) => ({ type: 'equation', label }))
}

/** A formula dictated in words, such as "area equals length times breadth", written with its symbols. */
function withSymbols(sentence: string): string {
  // Only a formula: "equals", or "is pi …". "The answer is 5" stays a sentence.
  if (!/\b(?:equals?|is equal to|is equals to)\b|=|\bis\s+pi\b/iu.test(sentence)) return sentence
  return sentence
    .replace(/\s+(?:is equal to|is equals to|equals to|equal to|equals)\s+/giu, ' = ')
    .replace(/\s+is\s+(?=pi\b)/giu, ' = ')
    .replace(/\s+(?:multiplied by|times|into)\s+/giu, ' × ')
    .replace(/\s+plus\s+/giu, ' + ')
    .replace(/\s+minus\s+/giu, ' − ')
    .replace(/\s+divided by\s+/giu, ' ÷ ')
    .replace(/\s+squared\b/giu, '²')
    .replace(/\s+cubed\b/giu, '³')
    .replace(/\bsquare root of\s+/giu, '√')
    .replace(/\bpi\b/giu, 'π')
    // "π r²" is written πr², and "2 l" 2l.
    .replace(/(?<=[π\d]|\b[a-z])\s+(?=[a-zπ](?:[²³]|\b))/gu, '')
}

/** Reads one finished phrase of a teacher's speech for anything to write on the board. */
export function readBoardSpeech(spoken: string): BoardSpeech {
  const words = spoken.normalize('NFC').toLocaleLowerCase().replace(/[.!?।]+$/u, '').replace(/\s+/g, ' ').trim()
  if (undo.test(words)) return { command: 'undo', writings: [], instruction: true }
  if (clear.test(words)) return { command: 'clear', writings: [], instruction: true }
  const drawing = readDrawing(spoken)
  if (drawing) return { writings: [], drawing, instruction: true }
  const said = spoken.normalize('NFC').trim().replace(/[.!?।]+$/u, '')
  let content = (said.match(writeFirst) ?? said.match(writeLast) ?? said.match(writeTamilFirst) ?? said.match(misheardWrite))?.[1]?.trim()
  if (content && !pronounOnly.test(content)) {
    // "Write that the angles add up to 180": the sentence is what follows "that".
    content = content.replace(/^that\s+(?=\S+\s+\S)/iu, '')
    const formula = readFormula(content)
    if (formula) return { writings: [], formula, instruction: true }
    const maths = spokenMaths(content)
    const allMaths = tokens(content).every((token) => token.kind !== 'break')
    const sentence = withSymbols(content)
    const writing: BoardWriting = maths.length === 1 && allMaths
      ? { type: 'equation', label: maths[0] }
      : { type: 'text', label: (sentence[0].toLocaleUpperCase() + sentence.slice(1)).slice(0, lineLength * maxLines) }
    return { writings: [writing], instruction: true }
  }
  return { writings: spokenMaths(spoken).map((label) => ({ type: 'equation', label: label.slice(0, 120) })), instruction: false }
}

/**
 * The spot for a new block under everything already in its column, so that steps read top to bottom, in the order they
 * were said: writing goes down the left of the board and drawings down the right. When its column is full, a block goes
 * under what is in the other one. Null when it fits in neither.
 */
function flowSpot(objects: BoardObject[], width: number, height: number, side: 'left' | 'right'): { x: number; y: number } | null {
  const gap = 10
  const columns = side === 'left' ? [40, 400] : [756 - width, 40]
  for (const x of columns) {
    if (x < 4 || x + width > 756) continue
    // Under the lowest thing that this block would sit beside.
    const y = objects.filter((object) => object.x < x + width && x < object.x + object.width)
      .reduce((lowest, object) => Math.max(lowest, object.y + object.height + gap), side === 'left' ? 24 : 4)
    if (y + height <= 356) return { x, y }
  }
  return null
}

/** Places new writing under the writing before it, so that steps read top to bottom; on a full board, in a free row. */
export function placeWriting(objects: BoardObject[], writing: BoardWriting, id: string): BoardObject {
  const height = writing.type === 'equation' ? 56 : 44
  const width = Math.max(110, Math.min(680, Math.round(Array.from(writing.label).length * (writing.type === 'equation' ? 26 : 17) + 40)))
  const spot = flowSpot(objects, width, height, 'left')
  if (spot) return { id, type: writing.type, label: writing.label, x: spot.x, y: spot.y, width, height }
  const free = (x: number, y: number) => objects.every((object) =>
    x + width + 8 <= object.x || object.x + object.width + 8 <= x || y + height + 8 <= object.y || object.y + object.height + 8 <= y)
  for (const x of [40, 760 - width - 40]) {
    for (let y = 24; y + height <= 352; y += 12) {
      if (free(x, y)) return { id, type: writing.type, label: writing.label, x, y, width, height }
    }
  }
  // A full board: write over the bottom row. The teacher can say "clear the board" first.
  return { id, type: writing.type, label: writing.label, x: 40, y: 360 - height - 8, width, height }
}

/** Splits a sentence into lines of at most `length` characters, breaking between words, on at most `count` lines. */
export function sentenceLines(sentence: string, length = lineLength, count = maxLines): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of sentence.trim().split(/\s+/u)) {
    for (let piece = word; piece; piece = piece.slice(length)) {
      const part = piece.slice(0, length)
      if (line && line.length + 1 + part.length > length) {
        lines.push(line)
        line = part
      } else line = line ? line + ' ' + part : part
      if (piece.length <= length) break
    }
  }
  if (line) lines.push(line)
  if (lines.length <= count) return lines
  const kept = lines.slice(0, count)
  kept[count - 1] = kept[count - 1].slice(0, length - 1).trimEnd() + '…'
  return kept
}

/**
 * Writes the lines of a formula and its working one under another, together, in the first free part of the board from
 * the top left, where writing starts. On a busy board the lines are written smaller, and they never cover each other.
 */
export function placeFormula(objects: BoardObject[], writings: BoardWriting[], nextId: () => string): BoardObject[] {
  if (!writings.length) return []
  const spacing = 6
  // Each line is wide enough for its words at about four-fifths of its height.
  const layout = (lineHeight: number) => {
    const lines = writings.map((writing) => ({ writing, width: Math.min(680, Math.round(Array.from(writing.label).length * lineHeight * 0.5 + 24)) }))
    return { lines, width: Math.max(...lines.map((line) => line.width)), height: lines.length * lineHeight + (lines.length - 1) * spacing }
  }
  const finish = (lineHeight: number, left: number, top: number) => layout(lineHeight).lines.map(({ writing, width }, index): BoardObject => ({
    id: nextId(), type: writing.type, label: writing.label, x: left, y: top + index * (lineHeight + spacing), width, height: lineHeight,
  }))
  // Under the writing before it, smaller if need be, so that the steps read top to bottom.
  for (const lineHeight of [38, 32, 26, 22]) {
    const block = layout(lineHeight)
    const spot = flowSpot(objects, block.width, block.height, 'left')
    if (spot) return finish(lineHeight, spot.x, spot.y)
  }
  // No room under the last step: nothing is placed, and the caller starts a new board.
  return []
}

/**
 * Writes a sentence or an equation under the last step, as one block, so that a long sentence stays together and
 * readable. Where the full width does not fit, it is written narrower, so that it can go down the right of the board.
 * Empty when there is no room under the last step, and the caller starts a new board.
 */
export function placeSentence(objects: BoardObject[], writing: BoardWriting, nextId: () => string): BoardObject[] {
  const spacing = 4
  const layouts = writing.type === 'text'
    ? [{ lines: sentenceLines(writing.label), lineHeight: 44, charWidth: 17 }, { lines: sentenceLines(writing.label, 22, 6), lineHeight: 34, charWidth: 14 }]
    : [{ lines: [writing.label], lineHeight: 56, charWidth: 26 }, { lines: [writing.label], lineHeight: 44, charWidth: 20 }]
  for (const { lines, lineHeight, charWidth } of layouts) {
    const widths = lines.map((line) => Math.max(110, Math.min(680, Math.round(Array.from(line).length * charWidth + 40))))
    const spot = flowSpot(objects, Math.max(...widths), lines.length * lineHeight + (lines.length - 1) * spacing, 'left')
    if (spot) {
      return lines.map((line, index): BoardObject => ({
        id: nextId(), type: writing.type, label: line, x: spot.x, y: spot.y + index * (lineHeight + spacing), width: widths[index], height: lineHeight,
      }))
    }
  }
  return []
}

const shapeNames: Record<BoardDrawing['shape'], [string, string]> = {
  triangle: ['Triangle', 'முக்கோணம்'], circle: ['Circle', 'வட்டம்'], rectangle: ['Rectangle', 'செவ்வகம்'],
  square: ['Square', 'சதுரம்'], line: ['Line', 'கோடு'], angle: ['Angle', 'கோணம்'],
}
const measureLabels: Record<DrawingMeasure, [string, string]> = {
  sides: ['Sides', 'பக்கங்கள்'], radius: ['Radius', 'ஆரம்'], diameter: ['Diameter', 'விட்டம்'], length: ['Length', 'நீளம்'],
  breadth: ['Breadth', 'அகலம்'], base: ['Base', 'அடிப்பக்கம்'], height: ['Height', 'உயரம்'],
}

/** The name of a drawing, such as "Triangle ABC", "Angle of 60°" or "O மையமுள்ள வட்டம்", and a sentence of its details. */
export function drawingWords(drawing: BoardDrawing): { label: string; description: string } {
  const tamil = drawing.language === 'ta'
  const { shape, names, measures, degrees } = drawing
  const shown = (value: string) => (tamil ? value.replace(/ (cm|mm|m|km|units|in)$/u, (_all, unit: string) => ' ' + tamilUnits[unit]) : value)
  const base = shape === 'triangle' && drawing.right ? (tamil ? 'செங்கோண முக்கோணம்' : 'Right triangle') : shapeNames[shape][tamil ? 1 : 0]
  const label = shape === 'circle' && names.length ? (tamil ? `${names[0]} மையமுள்ள வட்டம்` : `Circle with centre ${names[0]}`)
    : names.length ? `${base} ${names.join('')}`
      : shape === 'angle' ? (tamil ? `${degrees}° கோணம்` : `Angle of ${degrees}°`) : base
  const parts = (Object.entries(measures) as [DrawingMeasure, string[]][])
    .map(([name, values]) => `${(name === 'sides' && values.length === 1 ? (tamil ? 'பக்கம்' : 'Side') : measureLabels[name][tamil ? 1 : 0])} ${values.map(shown).join(', ')}`)
  if (shape === 'angle' && names.length) parts.push(`${degrees}°`)
  if (drawing.right && shape === 'triangle') parts.push(tamil ? 'செங்கோணம் உள்ளது' : 'It has a right angle')
  return { label, description: [label, ...parts].join('. ') + '.' }
}

type Sketched = Omit<BoardObject, 'id'>

/**
 * Lays a drawing out with its shape's box at (0, 0), in proportion to the lengths given, at `scale`. Point names and
 * lengths sit around the shape, so they can lie above it or to its left. The shape comes first.
 */
function sketch(drawing: BoardDrawing, scale: number): Sketched[] {
  const tamil = drawing.language === 'ta'
  const { shape, names, measures } = drawing
  const value = (text: string | undefined) => (text ? Number.parseFloat(text) : NaN)
  const shown = (text: string) => (tamil ? text.replace(/ (cm|mm|m|km|units|in)$/u, (_all, unit: string) => ' ' + tamilUnits[unit]) : text)
  const ratio = (across: number, up: number, fallback: number, low: number, high: number) =>
    (across > 0 && up > 0 ? Math.max(low, Math.min(high, across / up)) : fallback)
  const degrees = drawing.degrees ?? 60
  const turn = (degrees * Math.PI) / 180
  const arm = Math.round(150 * scale)
  let width: number
  let height: number
  if (shape === 'triangle') {
    height = Math.round(150 * scale)
    width = Math.round(height * ratio(value(measures.base?.[0] ?? measures.sides?.[1]), value(measures.height?.[0] ?? measures.sides?.[0]), 4 / 3, 0.6, 2.2))
  } else if (shape === 'rectangle') {
    height = Math.round(120 * scale)
    width = Math.round(height * ratio(value(measures.length?.[0]), value(measures.breadth?.[0]), 1.8, 1.2, 3))
  } else if (shape === 'circle') width = height = Math.round(150 * scale)
  else if (shape === 'square') width = height = Math.round(140 * scale)
  else if (shape === 'line') { width = Math.round(280 * scale); height = 1 }
  else {
    width = Math.round(Math.max(arm, arm * Math.cos(turn)) - Math.min(0, arm * Math.cos(turn)))
    height = Math.max(1, Math.round(arm * Math.sin(turn)))
  }
  const x = 0
  const y = 0
  const { label, description } = drawingWords(drawing)
  const items: Sketched[] = []
  const add = (object: Sketched) => { items.push(object) }
  /** A small label centred on a point, or with its right or left edge at the point. */
  const tag = (text: string | undefined, atX: number, atY: number, align: 'centre' | 'left' | 'right' = 'centre') => {
    if (!text) return
    const tagWidth = Math.min(220, Array.from(text).length * 13 + 16)
    add({ type: 'text', label: text, x: align === 'centre' ? atX - tagWidth / 2 : align === 'right' ? atX - tagWidth : atX, y: atY - 14, width: tagWidth, height: 28 })
  }
  if (shape === 'triangle') {
    // The board draws a triangle with its right angle at the bottom left: A at the top, B at that corner, C on the right.
    add({ type: 'triangle', label, description, x, y, width, height })
    if (drawing.right) {
      add({ type: 'angle', x, y: y + height - 22, width: 22, height: 22, color: '#16796d',
        label: names[1] ? (tamil ? `${names[1]}-இல் செங்கோணம்` : `Right angle at ${names[1]}`) : (tamil ? 'செங்கோணம்' : 'Right angle') })
    }
    tag(names[0], x - 18, y - 14)
    tag(names[1], x - 18, y + height + 14)
    tag(names[2], x + width + 18, y + height + 14)
    tag(shown(measures.height?.[0] ?? measures.sides?.[0] ?? ''), x - 10, y + height / 2, 'right')
    tag(shown(measures.base?.[0] ?? measures.sides?.[1] ?? ''), x + width / 2, y + height + 18)
    tag(shown(measures.sides?.[2] ?? ''), x + width / 2 + 18, y + height / 2 - 18, 'left')
  } else if (shape === 'circle') {
    const centreX = x + width / 2
    const centreY = y + height / 2
    add({ type: 'ellipse', label, description, x, y, width, height })
    const radius = measures.radius?.[0]
    const diameter = measures.diameter?.[0]
    if (diameter) {
      add({ type: 'line', slope: 'down', x, y: centreY, width, height: 1, label: tamil ? 'விட்டம்' : 'Diameter' })
      tag(`d = ${shown(diameter)}`, centreX, centreY + 18)
    }
    if (radius) {
      add({ type: 'line', slope: 'down', x: centreX, y: centreY, width: width / 2, height: 1, label: tamil ? 'ஆரம்' : 'Radius' })
      tag(`r = ${shown(radius)}`, centreX + width / 4, centreY - 18)
    }
    if (names[0] || radius || diameter) {
      add({ type: 'ellipse', x: centreX - 3, y: centreY - 3, width: 6, height: 6,
        label: names[0] ? (tamil ? `மையம் ${names[0]}` : `Centre ${names[0]}`) : (tamil ? 'மையம்' : 'Centre') })
    }
    tag(names[0], centreX - 16, centreY + (radius && !diameter ? 16 : -16))
  } else if (shape === 'rectangle' || shape === 'square') {
    // Corners A, B, C, D go round from the bottom left.
    add({ type: 'rectangle', label, description, x, y, width, height })
    tag(names[0], x - 16, y + height + 14)
    tag(names[1], x + width + 16, y + height + 14)
    tag(names[2], x + width + 16, y - 14)
    tag(names[3], x - 16, y - 14)
    if (shape === 'square') tag(shown(measures.sides?.[0] ?? measures.length?.[0] ?? ''), x + width / 2, y + height + 18)
    else {
      tag(shown(measures.length?.[0] ?? measures.sides?.[0] ?? ''), x + width / 2, y + height + 18)
      tag(shown(measures.breadth?.[0] ?? measures.sides?.[1] ?? ''), x + width + 10, y + height / 2, 'left')
    }
  } else if (shape === 'line') {
    add({ type: 'line', slope: 'down', label, description, x, y, width, height })
    tag(names[0], x - 16, y)
    tag(names[1], x + width + 16, y)
    tag(shown(measures.length?.[0] ?? measures.sides?.[0] ?? ''), x + width / 2, y - 20)
  } else {
    // An angle: one arm along the bottom from the vertex, the other turned up by the angle.
    const reach = arm * Math.cos(turn)
    const vertexX = x - Math.min(0, reach)
    const vertexY = y + height
    const rise = Math.max(1, Math.round(arm * Math.sin(turn)))
    if (reach >= 0) add({ type: 'line', slope: 'up', label, description, x: vertexX, y: vertexY - rise, width: Math.max(1, Math.round(reach)), height: rise })
    else add({ type: 'line', slope: 'down', label, description, x: vertexX - Math.round(-reach), y: vertexY - rise, width: Math.round(-reach), height: rise })
    add({ type: 'line', slope: 'down', x: vertexX, y: vertexY - 1, width: arm, height: 1,
      label: names.length === 3 ? (tamil ? `${names[1]}${names[2]} கை` : `Arm ${names[1]}${names[2]}`) : (tamil ? 'கோணத்தின் கை' : 'Arm of the angle') })
    if (degrees === 90) add({ type: 'angle', x: vertexX, y: vertexY - 22, width: 22, height: 22, color: '#16796d', label: tamil ? 'செங்கோணம்' : 'Right angle' })
    tag(`${degrees}°`, vertexX + 48 * Math.cos(turn / 2), vertexY - 48 * Math.sin(turn / 2) - 4)
    tag(names[0], vertexX + reach + (reach >= 0 ? 14 : -14), vertexY - rise - 12)
    tag(names[1], vertexX - 16, vertexY + 12)
    tag(names[2], vertexX + arm + 16, vertexY)
  }
  return items
}

/**
 * Draws a shape asked for by voice, with its point names and lengths, under the drawing before it, down the right of
 * the board, since writing goes down the left; smaller if need be. The shape comes first, so an explanation can be
 * linked to it. Empty when there is no room, and the caller starts a new board.
 */
export function placeDrawing(objects: BoardObject[], drawing: BoardDrawing, nextId: () => string): BoardObject[] {
  const boxOf = (items: Sketched[]) => {
    const left = Math.min(...items.map((item) => item.x))
    const top = Math.min(...items.map((item) => item.y))
    return { left, top, width: Math.max(...items.map((item) => item.x + item.width)) - left, height: Math.max(...items.map((item) => item.y + item.height)) - top }
  }
  for (const scale of [1, 0.8, 0.65, 0.5]) {
    const items = sketch(drawing, scale)
    const box = boxOf(items)
    const spot = flowSpot(objects, box.width, box.height, 'right')
    if (!spot) continue
    return items.map((item): BoardObject => {
      const width = Math.max(1, Math.round(item.width))
      const height = Math.max(1, Math.round(item.height))
      return { id: nextId(), ...item, width, height,
        x: Math.max(0, Math.min(760 - width, Math.round(item.x + spot.x - box.left))), y: Math.max(0, Math.min(360 - height, Math.round(item.y + spot.y - box.top))) }
    })
  }
  return []
}
