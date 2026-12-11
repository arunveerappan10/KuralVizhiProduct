import { subjectFromText, type Language, type SubjectId } from '../core'
import type { NewPerson } from '../auth/accounts'

// Reading a class list that the principal saved from Excel or Google Sheets as a CSV file, or copied and pasted.
// Columns are found by their headings, in English or Tamil, in any order. A file without headings is read in the
// template's order. The server checks every row again before anyone is added.

/** One row of the file: its line number, for the principal, and its cells. */
export interface TableRow { line: number; cells: string[] }

/** What a file's row became: the person to add, or why it cannot be added. */
export interface ReadRow {
  line: number
  person?: NewPerson
  /** Why the row cannot be added, in the workspace language. */
  problem?: string
  /** The row's name, number and class or subjects, for the preview, as written. */
  shown: { name: string; nameTa: string; phone: string; parentPhone: string; classes: string; subjects: string; language: string }
}

type Field = 'name' | 'nameTa' | 'phone' | 'parentPhone' | 'classes' | 'language' | 'subjects' | 'lead'
type Words = (en: string, ta: string) => string

/** The template's columns, which a file without headings is read in, with their headings in English and Tamil. */
export const templateColumns: Record<'student' | 'teacher', { field: Field; heading: string; headingTa: string }[]> = {
  student: [
    { field: 'name', heading: 'Name', headingTa: 'பெயர்' }, { field: 'nameTa', heading: 'Name in Tamil', headingTa: 'தமிழில் பெயர்' },
    { field: 'phone', heading: 'Mobile', headingTa: 'கைபேசி' }, { field: 'classes', heading: 'Class', headingTa: 'வகுப்பு' },
    { field: 'language', heading: 'Language', headingTa: 'மொழி' }, { field: 'parentPhone', heading: 'Parent mobile', headingTa: 'பெற்றோர் கைபேசி' },
  ],
  teacher: [
    { field: 'name', heading: 'Name', headingTa: 'பெயர்' }, { field: 'nameTa', heading: 'Name in Tamil', headingTa: 'தமிழில் பெயர்' },
    { field: 'phone', heading: 'Mobile', headingTa: 'கைபேசி' }, { field: 'language', heading: 'Language', headingTa: 'மொழி' },
    { field: 'subjects', heading: 'Subjects', headingTa: 'பாடப்பிரிவுகள்' }, { field: 'classes', heading: 'Classes', headingTa: 'வகுப்புகள்' },
    { field: 'lead', heading: 'Class teacher of', headingTa: 'வகுப்பாசிரியர்' },
  ],
}

/** The heading row a template file starts with, in the workspace language. */
export function templateCsv(role: 'student' | 'teacher', tamil = false): string {
  return templateColumns[role].map((column) => (tamil ? column.headingTa : column.heading)).join(',') + '\r\n'
}

/** A heading or word without case, spaces or punctuation, so "Mobile No." and "mobile_no" read the same. */
const key = (text: string) => text.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '')

const headings: Record<Field, string[]> = {
  name: ['name', 'fullname', 'studentname', 'teachername', 'studentsname', 'teachersname', 'nameinenglish', 'englishname', 'பெயர்', 'முழுப்பெயர்'],
  nameTa: ['nameintamil', 'tamilname', 'nametamil', 'தமிழில்பெயர்', 'தமிழ்ப்பெயர்', 'பெயர்தமிழில்'],
  phone: ['mobile', 'mobilenumber', 'mobileno', 'phone', 'phonenumber', 'phoneno', 'contact', 'contactnumber', 'கைபேசி', 'கைபேசிஎண்', 'அலைபேசி', 'அலைபேசிஎண்', 'தொலைபேசி'],
  parentPhone: ['parentmobile', 'parentsmobile', 'parentmobilenumber', 'parentsmobilenumber', 'parentphone', 'parentsphone', 'parentnumber', 'பெற்றோர்கைபேசி', 'பெற்றோர்கைபேசிஎண்', 'பெற்றோர்எண்'],
  classes: ['class', 'classes', 'standard', 'std', 'grade', 'teachesclasses', 'classestaught', 'வகுப்பு', 'வகுப்புகள்'],
  language: ['language', 'medium', 'learnsin', 'teachesin', 'மொழி', 'பயிற்றுமொழி', 'கற்கும்மொழி', 'கற்பிக்கும்மொழி'],
  subjects: ['subjects', 'subject', 'பாடப்பிரிவுகள்', 'பாடப்பிரிவு', 'பாடங்கள்', 'பாடம்'],
  lead: ['classteacherof', 'classteacher', 'வகுப்பாசிரியர்', 'வகுப்பாசிரியர்பொறுப்பு'],
}
const fieldOf = new Map(Object.entries(headings).flatMap(([field, names]) => names.map((name) => [name, field as Field] as const)))

/** The separator a file uses: a tab when pasted from a spreadsheet, a semicolon in some regions, or a comma. */
function separator(text: string): string {
  // Counted in the first row that has any, outside quoted cells, which can hold separators and line breaks.
  const counts = new Map([['\t', 0], [';', 0], [',', 0]])
  let quoted = false
  for (const character of text) {
    if (character === '"') quoted = !quoted
    else if (!quoted && character === '\n' && [...counts.values()].some(Boolean)) break
    else if (!quoted && counts.has(character)) counts.set(character, counts.get(character)! + 1)
  }
  const [mark, count] = [...counts].sort((a, b) => b[1] - a[1])[0]
  return count ? mark : ','
}

/** Splits CSV or pasted spreadsheet text into rows of cells. Quoted cells can hold separators, quotes ("") and line breaks. */
export function readTable(text: string): TableRow[] {
  const source = text.replace(/^\u{FEFF}/u, '')
  const mark = separator(source)
  const rows: TableRow[] = []
  let cells: string[] = []
  let cell = ''
  let quoted = false
  let line = 1
  let start = 1
  const endRow = () => {
    cells.push(cell.trim())
    if (cells.some(Boolean)) rows.push({ line: start, cells })
    cells = []
    cell = ''
  }
  for (let index = 0; index < source.length; index++) {
    const character = source[index]
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        cell += '"'
        index++
      } else if (character === '"') quoted = false
      else {
        if (character === '\n') line++
        cell += character
      }
    } else if (character === '"' && !cell.trim()) {
      quoted = true
      cell = ''
    } else if (character === mark) {
      cells.push(cell.trim())
      cell = ''
    } else if (character === '\n') {
      endRow()
      line++
      start = line
    } else if (character !== '\r') cell += character
  }
  endRow()
  return rows
}

const romans: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12 }

/** A class written as 9, Class 9, Std IX, 9th, 9-A or 9ஆம் வகுப்பு, as the standard's id, such as "9". Sections are ignored. */
export function classFrom(text: string): string | undefined {
  const value = text.normalize('NFKC').toLocaleLowerCase().replace(/class|standard|std\.?|grade|வகுப்பு/gu, ' ').trim()
  const digits = /^(\d{1,2})\s*(?:st|nd|rd|th|ஆம்|ம்|-ஆம்)?(?:\s*[-/ ]\s*[a-z])?$/u.exec(value)
  if (digits) return String(Number(digits[1]))
  const roman = /^([ivx]+)(?:\s*[-/ ]\s*[a-z])?$/u.exec(value)
  return roman && romans[roman[1]] ? String(romans[roman[1]]) : undefined
}

/** English or Tamil, written in either language. Undefined when the cell is empty, and null when it is neither. */
export function languageFrom(text: string): Language | undefined | null {
  const value = key(text)
  if (!value) return undefined
  if (value.includes('tamil') || value.includes('தமிழ்') || value === 'ta' || value === 'tam') return 'ta'
  if (value.includes('english') || value.includes('ஆங்கிலம்') || value === 'en' || value === 'eng') return 'en'
  return null
}

/** The items in a cell such as "5, 9 and 10" or "Maths; Science". */
const items = (text: string) => text.split(/[,;/|&+\n]|\band\b|மற்றும்/u).map((item) => item.trim()).filter(Boolean)
  .flatMap((item) => (/^\d+(?:\s+\d+)+$/u.test(item) ? item.split(/\s+/u) : [item]))

/** The cells of each field, found by the headings in the first row or in the template's order. */
function fieldsOf(rows: TableRow[], role: 'student' | 'teacher'): { columns: Map<Field, number>; body: TableRow[] } {
  const first = rows[0]?.cells ?? []
  const found = new Map<Field, number>()
  first.forEach((cell, index) => {
    const field = fieldOf.get(key(cell))
    if (field && !found.has(field)) found.set(field, index)
  })
  if (found.has('name') && found.has('phone')) return { columns: found, body: rows.slice(1) }
  return { columns: new Map(templateColumns[role].map((column, index) => [column.field, index])), body: rows }
}

/** The people in a file, with a reason for each row that cannot be added. */
export function peopleFromTable(rows: TableRow[], role: 'student' | 'teacher', t: Words): ReadRow[] {
  const { columns, body } = fieldsOf(rows, role)
  const cell = (row: TableRow, field: Field) => {
    const index = columns.get(field)
    return index === undefined ? '' : (row.cells[index] ?? '').trim()
  }
  return body.map((row): ReadRow => {
    const shown = {
      name: cell(row, 'name'), nameTa: cell(row, 'nameTa'), phone: cell(row, 'phone'), parentPhone: cell(row, 'parentPhone'),
      classes: cell(row, 'classes'), subjects: cell(row, 'subjects'), language: cell(row, 'language'),
    }
    const fail = (problem: string): ReadRow => ({ line: row.line, problem, shown })
    if (!shown.name) return fail(t('There is no name.', 'பெயர் இல்லை.'))
    if (!shown.phone) return fail(t('There is no mobile number.', 'கைபேசி எண் இல்லை.'))
    const language = languageFrom(shown.language)
    if (language === null) return fail(t(`The language “${shown.language}” is not English or Tamil.`, `“${shown.language}” என்ற மொழி ஆங்கிலமோ தமிழோ அல்ல.`))
    const common = { name: shown.name, ...(shown.nameTa ? { nameTa: shown.nameTa } : {}), phone: shown.phone, language: language ?? 'en' }
    if (role === 'student') {
      if (!shown.classes) return fail(t('There is no class.', 'வகுப்பு இல்லை.'))
      const classId = classFrom(shown.classes)
      if (!classId) return fail(t(`“${shown.classes}” is not a class from 1 to 10.`, `“${shown.classes}” என்பது 1 முதல் 10 வரையுள்ள வகுப்பு அல்ல.`))
      return { line: row.line, shown, person: { role: 'student', ...common, classId, ...(shown.parentPhone ? { parentPhone: shown.parentPhone } : {}) } }
    }
    const subjects: SubjectId[] = []
    for (const item of items(shown.subjects)) {
      const subject = subjectFromText(item)
      if (!subject) return fail(t(`“${item}” is not one of the school’s subjects.`, `“${item}” பள்ளியின் பாடப்பிரிவுகளில் ஒன்று அல்ல.`))
      if (!subjects.includes(subject)) subjects.push(subject)
    }
    if (!subjects.length) return fail(t('There are no subjects.', 'பாடப்பிரிவுகள் இல்லை.'))
    const classIds: string[] = []
    for (const item of items(shown.classes)) {
      const id = classFrom(item)
      if (!id) return fail(t(`“${item}” is not a class from 1 to 10.`, `“${item}” என்பது 1 முதல் 10 வரையுள்ள வகுப்பு அல்ல.`))
      if (!classIds.includes(id)) classIds.push(id)
    }
    if (!classIds.length) return fail(t('There are no classes.', 'வகுப்புகள் இல்லை.'))
    const leadText = cell(row, 'lead')
    const lead = leadText ? classFrom(leadText) : undefined
    if (leadText && !lead) return fail(t(`“${leadText}” is not a class from 1 to 10.`, `“${leadText}” என்பது 1 முதல் 10 வரையுள்ள வகுப்பு அல்ல.`))
    return { line: row.line, shown, person: { role: 'teacher', ...common, subjects, classIds, ...(lead ? { classTeacherOf: lead } : {}) } }
  })
}
