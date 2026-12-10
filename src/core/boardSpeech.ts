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
  /** True when the words were an instruction for the board rather than part of the explanation. */
  instruction: boolean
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
const writeFirst = /^(?:please )?(?:write on the board|on the board write|write(?: down)?)\s*[:,-]?\s+(.+)$/u
const pronounOnly = /^(?:this|that|it|these|those|them)(?: down| here| there)?$/iu
const writeLast = /^(?:பலகையில் )?(.+?)\s+(?:என்று\s+)?(?:எழுது|எழுதுங்கள்|எழுதுங்க|எழுதவும்)$/u
const writeTamilFirst = /^(?:பலகையில் )?(?:எழுது|எழுதுங்கள்|எழுதுங்க|எழுதவும்)\s+(.+)$/u

/** Reads one finished phrase of a teacher's speech for anything to write on the board. */
export function readBoardSpeech(spoken: string): BoardSpeech {
  const words = spoken.normalize('NFC').toLocaleLowerCase().replace(/[.!?।]+$/u, '').replace(/\s+/g, ' ').trim()
  if (undo.test(words)) return { command: 'undo', writings: [], instruction: true }
  if (clear.test(words)) return { command: 'clear', writings: [], instruction: true }
  const content = (spoken.normalize('NFC').trim().replace(/[.!?।]+$/u, '').match(new RegExp(writeFirst.source, 'iu'))
    ?? spoken.normalize('NFC').trim().replace(/[.!?।]+$/u, '').match(writeLast)
    ?? spoken.normalize('NFC').trim().replace(/[.!?।]+$/u, '').match(writeTamilFirst))?.[1]?.trim()
  if (content && !pronounOnly.test(content)) {
    const maths = spokenMaths(content)
    const allMaths = tokens(content).every((token) => token.kind !== 'break')
    const writing: BoardWriting = maths.length === 1 && allMaths
      ? { type: 'equation', label: maths[0] }
      : { type: 'text', label: (content[0].toLocaleUpperCase() + content.slice(1)).slice(0, 80) }
    return { writings: [writing], instruction: true }
  }
  return { writings: spokenMaths(spoken).map((label) => ({ type: 'equation', label: label.slice(0, 120) })), instruction: false }
}

/** Places new writing in the first free row of the 760 × 360 board, below what is already there. */
export function placeWriting(objects: BoardObject[], writing: BoardWriting, id: string): BoardObject {
  const height = writing.type === 'equation' ? 56 : 44
  const width = Math.max(110, Math.min(680, Math.round(Array.from(writing.label).length * (writing.type === 'equation' ? 26 : 17) + 40)))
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
