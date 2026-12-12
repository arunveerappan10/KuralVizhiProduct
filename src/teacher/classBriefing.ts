import { textLanguage, type TimeSaved } from '../core'
import type { SpeechPart } from '../student/useLessonVoice'
import { greetingFor, spokenMinutes } from '../school/schoolAnswers'

// The teacher's class briefing on Class insights, to read aloud: the teacher time KuralVizhi saved this week, the
// students' questions waiting for the teacher, and where the teacher's classes got lost, with what was asked most there.

/** The busiest part of one of the teacher's lessons, with names in the workspace language. */
export interface LostPart {
  title: string
  grade?: number
  where: string
  questions: number
  students: number
  /** The question asked most there. */
  asked?: { text: string; count: number }
}

export interface ClassBriefingFacts {
  /** The hour where the teacher is, for the greeting. */
  hour: number
  /** The teacher's first name. */
  name: string
  saved?: TimeSaved
  /** Students' questions waiting for the teacher's answer, when they could be loaded. */
  waiting?: number
  /** The busiest part of each lesson with questions, the busiest first. */
  lost: LostPart[]
}

const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`
/** A count of questions in Tamil: "1 கேள்வி", "3 கேள்விகள்". */
const questionsTa = (n: number) => (n === 1 ? '1 கேள்வி' : `${n} கேள்விகள்`)

/**
 * The briefing in the workspace language. A student's question is a part of its own in its own language, so that it is
 * read with the right voice and marked as that language on the page.
 */
export function classBriefing(facts: ClassBriefingFacts, tamil: boolean): SpeechPart[] {
  const language = tamil ? 'ta' : 'en'
  const parts: SpeechPart[] = []
  let sentences: string[] = []
  const say = (en: string, ta: string) => { sentences.push(tamil ? ta : en) }
  const flush = () => {
    if (sentences.length) parts.push({ text: sentences.join(' '), language })
    sentences = []
  }
  const { saved, waiting } = facts
  const [first, second] = facts.lost

  say(`${greetingFor(facts.hour)}, ${facts.name}. Here is your class briefing.`, `வணக்கம், ${facts.name}. உங்கள் வகுப்புச் சுருக்கம்.`)
  if (!saved?.asked) {
    say('Your students have not asked KuralVizhi anything in the last 7 days.', 'கடந்த 7 நாட்களில் உங்கள் மாணவர்கள் குரல்விழியிடம் எதுவும் கேட்கவில்லை.')
  } else if (!saved.minutes) {
    say(`Your students asked KuralVizhi ${count(saved.asked, 'question', 'questions')} in the last 7 days, and ${saved.sent} ${saved.sent === 1 ? 'was' : 'were'} sent to you.`,
      `கடந்த 7 நாட்களில் உங்கள் மாணவர்கள் குரல்விழியிடம் ${questionsTa(saved.asked)} கேட்டனர்; ${saved.sent === 1 ? '1 கேள்வி உங்களுக்கு அனுப்பப்பட்டது' : `${saved.sent} கேள்விகள் உங்களுக்கு அனுப்பப்பட்டன`}.`)
  } else {
    say(`KuralVizhi saved you about ${spokenMinutes(saved.minutes, false)} this week. ${saved.sent
      ? `It answered ${count(saved.answered, 'question', 'questions')} from your students, and sent ${saved.sent} to you.`
      : 'It answered every question from your students itself.'}`,
    `இந்த வாரம் குரல்விழி உங்களுக்குச் சுமார் ${spokenMinutes(saved.minutes, true)} மிச்சப்படுத்தியது. ${saved.sent
      ? `உங்கள் மாணவர்களின் ${saved.answered === 1 ? '1 கேள்விக்கு' : `${saved.answered} கேள்விகளுக்கு`} அது பதில் சொன்னது; ${saved.sent === 1 ? '1 கேள்வியை' : `${saved.sent} கேள்விகளை`} உங்களுக்கு அனுப்பியது.`
      : 'உங்கள் மாணவர்களின் எல்லாக் கேள்விகளுக்கும் அதுவே பதில் சொன்னது.'}`)
  }
  if (waiting !== undefined) {
    say(waiting ? `${count(waiting, 'question is', 'questions are')} waiting for your answer.` : 'No questions are waiting for your answer.',
      waiting ? (waiting === 1 ? '1 கேள்வி உங்கள் பதிலுக்காகக் காத்திருக்கிறது.' : `${waiting} கேள்விகள் உங்கள் பதிலுக்காகக் காத்திருக்கின்றன.`)
        : 'உங்கள் பதிலுக்காக எந்தக் கேள்வியும் காத்திருக்கவில்லை.')
  }
  if (!first) {
    say('No questions have been placed in your lessons yet, so there is nothing to re-teach.', 'உங்கள் பாடங்களில் இன்னும் கேள்விகள் இல்லை; அதனால் மீண்டும் கற்பிக்க எதுவும் இல்லை.')
  } else {
    say(`${first.grade !== undefined ? `In Class ${first.grade}, your` : 'Your'} students got lost most at “${first.where}” in “${first.title}”: ${count(first.questions, 'question', 'questions')} from ${count(first.students, 'student', 'students')}. Re-teach this part.`,
      `${first.grade !== undefined ? `${first.grade}ஆம் வகுப்பில், ` : ''}“${first.title}” பாடத்தின் “${first.where}” பகுதியில் உங்கள் மாணவர்கள் அதிகம் தடுமாறினர்: ${first.students} பேர், ${questionsTa(first.questions)}. இந்தப் பகுதியை மீண்டும் கற்பியுங்கள்.`)
    if (first.asked) {
      say(`Most asked there, ${count(first.asked.count, 'time', 'times')}:`, `அங்கே அதிகம் கேட்டது, ${first.asked.count} முறை:`)
      flush()
      parts.push({ text: `“${first.asked.text}”`, language: textLanguage(first.asked.text) })
    }
    if (second) {
      say(`Next is “${second.where}” in “${second.title}”, with ${count(second.questions, 'question', 'questions')}.`,
        `அடுத்து, “${second.title}” பாடத்தின் “${second.where}” பகுதியில் ${questionsTa(second.questions)}.`)
    }
  }
  flush()
  return parts
}
