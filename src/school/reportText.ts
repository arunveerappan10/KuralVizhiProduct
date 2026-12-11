import { gradeName, type Language, type LessonSummary, type ParentReport, type ParentReportSet } from '../core'
import { classById, demoSchool } from '../auth/accounts'
import type { Site } from '../core'
import { demoTitle, partName } from '../student/tamilDemo'

// The weekly report as a family reads or hears it, in English or Tamil: short lines that fit a WhatsApp message,
// a printed page, or the browser's voice. Only facts from the week are stated; nothing is guessed.

/** Who sends the report, for its last line. */
export interface Sender { name: string; nameTa: string; role: 'teacher' | 'admin' }

function studyTime(ms: number, tamil: boolean): string {
  const total = Math.max(1, Math.round(ms / 60000))
  const hours = Math.floor(total / 60)
  const rest = total % 60
  if (tamil) return hours ? `${hours} மணி${rest ? ` ${rest} நிமிடம்` : ' நேரம்'}` : `${total} நிமிடம்`
  const unit = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
  return hours ? unit(hours, 'hour') + (rest ? ' ' + unit(rest, 'minute') : '') : unit(total, 'minute')
}

/** The week's dates, such as "4–11 Dec" or "4–11 டிச.". */
function weekDates(set: Pick<ParentReportSet, 'since' | 'generatedAt'>, tamil: boolean): string {
  const format = new Intl.DateTimeFormat(tamil ? 'ta-IN' : 'en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
  return format.formatRange(new Date(set.since), new Date(set.generatedAt))
}

/** A quotation that ends a sentence: a question that ends with its own mark takes no full stop after it. */
const quoted = (text: string) => (/[?!.।]$/u.test(text.trim()) ? `“${text.trim()}”` : `“${text.trim()}”.`)

const list = (items: string[], tamil: boolean) =>
  items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + (tamil ? ', ' : ' and ') + items[items.length - 1]

/**
 * The first few of a list, and how many more there are, so a long list keeps a WhatsApp message short: "A, B, C and
 * 4 more", or "A, B, C, மேலும் 4".
 */
function fewOf(items: string[], tamil: boolean, shown = 3): string {
  if (items.length <= shown + 1) return list(items, tamil)
  const rest = items.length - shown
  return items.slice(0, shown).join(', ') + (tamil ? `, மேலும் ${rest}` : ` and ${rest} more`)
}

/**
 * The name a family calls the student: the first part of their name that is not an initial, so "S. Priya" and
 * "Priya S" are both Priya. Tamil initials end with a full stop, such as "செ.".
 */
export function callName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/u)
  const initial = (part: string) => /\.$/u.test(part) || /^\p{L}\.?$/u.test(part)
  return parts.find((part) => !initial(part)) ?? parts[0] ?? fullName
}

/** The report's text in the chosen language, for WhatsApp, printing and reading aloud. */
export function reportMessage(report: ParentReport, set: ParentReportSet, language: Language, sender: Sender,
  school: Site['school'] = demoSchool): string {
  const tamil = language === 'ta'
  const lessons = new Map(set.lessons.map((lesson) => [lesson.id, lesson]))
  const title = (id: string) => {
    const lesson = lessons.get(id)
    return lesson ? demoTitle(lesson, tamil) : id
  }
  const fullName = tamil ? report.student.nameTa : report.student.name
  const name = callName(fullName)
  const item = classById(set.classId)
  const schoolName = tamil ? school.nameTa : school.name
  const minutes = Math.round(report.timeMs / 60000)
  const hardest = report.hardest
  const hardLesson: LessonSummary | undefined = hardest ? lessons.get(hardest.lessonId) : undefined
  const hardPart = hardest && hardLesson ? partName(hardest.part, hardest.index, hardLesson, tamil) : ''
  const lines: string[] = []

  if (tamil) {
    lines.push(`${schoolName}${item ? ` · ${gradeName(item.grade, true)}` : ''}`, `${fullName}: வார அறிக்கை, ${weekDates(set, true)}`, '')
    lines.push(minutes >= 1 ? `இந்த வாரம் குரல்விழியில் ${studyTime(report.timeMs, true)} படித்தார்.`
      : report.lessons.length ? 'இந்த வாரம் குரல்விழியில் பாடங்களைத் திறந்தார்.' : 'இந்த வாரம் குரல்விழியில் படிக்கவில்லை.')
    if (report.lessons.length) lines.push(`பாடங்கள்: ${fewOf(report.lessons.map((lesson) => `${title(lesson.id)} (${Math.round(lesson.progress * 100)}% வரை)`), true, 4)}.`)
    if (report.asked) lines.push(`குரல்விழியிடம் ${report.asked === 1 ? '1 கேள்வி' : `${report.asked} கேள்விகள்`} கேட்டார்; எடுத்துக்காட்டாக: ${quoted(report.questions[0].text)}`)
    if (hardest && hardLesson) lines.push(`கடினமாக இருந்த பகுதி: ${title(hardest.lessonId)} பாடத்தில் “${hardPart}” (${hardest.part.questions} கேள்விகள்).`)
    if (report.answered.length) lines.push(`ஆசிரியர்கள் ${report.answered.length === 1 ? '1 கேள்விக்குப்' : `${report.answered.length} கேள்விகளுக்குப்`} பதில் அளித்தனர்.`)
    if (report.waiting) lines.push(report.waiting === 1 ? '1 கேள்வி ஆசிரியரின் பதிலுக்காகக் காத்திருக்கிறது.' : `${report.waiting} கேள்விகள் ஆசிரியரின் பதிலுக்காகக் காத்திருக்கின்றன.`)
    if (report.notStarted.length) lines.push(`இன்னும் தொடங்காதவை: ${fewOf(report.notStarted.map(title), true)}.`)
    const next = report.notStarted[0] ? title(report.notStarted[0]) : ''
    const tip = hardPart ? `“${hardPart}” பற்றி ${name} உங்களுக்கு விளக்கட்டும்.`
      : !report.lessons.length ? (next ? `இந்த வாரம் ${name} குரல்விழியில் “${next}” பாடத்தைத் தொடங்கட்டும்.` : `இந்த வாரம் ${name} குரல்விழியில் ஒரு பாடத்தைத் திருப்பிப் பார்க்கட்டும்.`)
        : next ? `அடுத்து ${name} “${next}” பாடத்தைத் தொடங்கட்டும்.` : `“${title(report.lessons[0].id)}” பாடத்தில் கற்றதை ${name} உங்களுக்குச் சொல்லட்டும்.`
    lines.push('', `வீட்டில்: ${tip}`, `— ${sender.nameTa}, ${sender.role === 'admin' ? 'தலைமை ஆசிரியர்' : 'வகுப்பாசிரியர்'}`)
    return lines.join('\n')
  }

  const questions = (count: number) => `${count} ${count === 1 ? 'question' : 'questions'}`
  lines.push(`${schoolName}${item ? ` · ${gradeName(item.grade)}` : ''}`, `Weekly report for ${fullName}, ${weekDates(set, false)}`, '')
  lines.push(minutes >= 1 ? `${name} studied on KuralVizhi for ${studyTime(report.timeMs, false)} this week.`
    : report.lessons.length ? `${name} opened lessons on KuralVizhi this week.` : `${name} did not study on KuralVizhi this week.`)
  if (report.lessons.length) lines.push(`Lessons: ${fewOf(report.lessons.map((lesson) => `${title(lesson.id)} (reached ${Math.round(lesson.progress * 100)}%)`), false, 4)}.`)
  if (report.asked) lines.push(`Asked KuralVizhi ${questions(report.asked)}, such as ${quoted(report.questions[0].text)}`)
  if (hardest && hardLesson) lines.push(`Found hardest: “${hardPart}” in ${title(hardest.lessonId)}, with ${questions(hardest.part.questions)}.`)
  if (report.answered.length) lines.push(`Teachers answered ${questions(report.answered.length)}.`)
  if (report.waiting) lines.push(`${questions(report.waiting)} ${report.waiting === 1 ? 'is' : 'are'} waiting for a teacher’s answer.`)
  if (report.notStarted.length) lines.push(`Not started yet: ${fewOf(report.notStarted.map(title), false)}.`)
  const next = report.notStarted[0] ? title(report.notStarted[0]) : ''
  const tip = hardPart ? `ask ${name} to explain “${hardPart}” to you.`
    : !report.lessons.length ? (next ? `ask ${name} to start “${next}” on KuralVizhi this week.` : `ask ${name} to revise a lesson on KuralVizhi this week.`)
      : next ? `ask ${name} to start “${next}” next.` : `ask ${name} to tell you about “${title(report.lessons[0].id)}”.`
  lines.push('', `At home: ${tip}`, `— ${sender.name}, ${sender.role === 'admin' ? 'Principal' : 'Class teacher'}`)
  return lines.join('\n')
}
