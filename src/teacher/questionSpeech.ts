import { clock, textLanguage, type DoubtView, type Language } from '../core'
import type { SpeechPart } from '../student/useLessonVoice'

// What Listen reads to the teacher on Student questions: who asked, where, the question in its own language, and
// then what KuralVizhi told the student or the reply. A follow-up comes with the conversation before it, so the teacher
// can hear a question, speak the answer and send it without reading the screen.

/**
 * The words for one question card, in the workspace language. The students' questions and the replies are parts of their
 * own, in their own language, so each is read with the right voice.
 */
export function questionSpeech({ doubts, earlier, lesson, askedBy, you, tamil }: {
  /** The students who asked the same question, the first to ask first. */
  doubts: DoubtView[]
  /** For a follow-up, the questions and replies before it, oldest first. */
  earlier: DoubtView[]
  /** The lesson's title in the workspace language. */
  lesson: string
  /** Who asked, such as "Karthik M" or "Karthik M and Sneha J". */
  askedBy: string
  /** The teacher listening. */
  you: string
  tamil: boolean
}): SpeechPart[] {
  const language: Language = tamil ? 'ta' : 'en'
  const parts: SpeechPart[] = []
  let words: string[] = []
  const say = (en: string, ta: string) => { words.push(tamil ? ta : en) }
  const flush = () => {
    if (words.length) parts.push({ text: words.join(' '), language })
    words = []
  }
  const quote = (text: string, of: Language) => {
    flush()
    parts.push({ text, language: of })
  }
  /** The reply to an answered or closed question. */
  const reply = (doubt: DoubtView, before: boolean) => {
    if (doubt.status === 'closed') {
      say('It was closed without an answer.', 'அது பதில் இல்லாமல் மூடப்பட்டது.')
      return
    }
    if (doubt.status !== 'answered' || !doubt.answer) return
    const mine = doubt.teacherId === you
    const other = (tamil ? doubt.teacherNameTa : doubt.teacherName) ?? (tamil ? 'வேறொரு ஆசிரியர்' : 'Another teacher')
    if (doubt.confirmed) {
      say(mine ? 'You confirmed KuralVizhi’s explanation:' : `${other} confirmed KuralVizhi’s explanation:`,
        mine ? 'குரல்விழியின் விளக்கத்தை நீங்கள் உறுதிசெய்தீர்கள்:' : `${other} குரல்விழியின் விளக்கத்தை உறுதிசெய்தார்:`)
    } else {
      say(mine ? (before ? 'You replied:' : 'Your answer:') : `${other} replied:`, mine ? (before ? 'நீங்கள் சொன்ன பதில்:' : 'உங்கள் பதில்:') : `${other} சொன்ன பதில்:`)
    }
    quote(doubt.answer, textLanguage(doubt.answer))
  }

  const first = doubts[0]
  const video = first.lessonKind === 'video'
  if (first.followUpOf) {
    say(`${askedBy} asked a follow-up in “${lesson}”.`, `“${lesson}” பாடத்தில் ${askedBy} தொடர் கேள்வி கேட்டுள்ளார்.`)
    earlier.forEach((item, index) => {
      say(index ? 'Then they asked:' : 'Earlier, they asked:', index ? 'பிறகு கேட்டது:' : 'முன்பு கேட்டது:')
      quote(item.question, item.language)
      reply(item, true)
    })
    say('Now they ask:', 'இப்போது கேட்பது:')
  } else {
    const where = first.atMs === undefined ? '' : `, at ${clock(first.atMs)} in the ${video ? 'video' : 'lesson'}`
    const place = first.atMs === undefined ? `“${lesson}” பாடத்தில்` : `“${lesson}” ${video ? 'வீடியோவின்' : 'பாடத்தின்'} ${clock(first.atMs)}-இல்`
    if (doubts.length > 1) say(`${doubts.length} students asked this in “${lesson}”${where}: ${askedBy}.`, `${place} ${doubts.length} மாணவர்கள் இதைக் கேட்டனர்: ${askedBy}.`)
    else say(`${askedBy} asked in “${lesson}”${where}:`, `${place} ${askedBy} கேட்டது:`)
  }
  quote(first.question, first.language)

  if (first.status === 'open') {
    // What KuralVizhi told the students, when they all heard the same explanation.
    const heard = [...new Set(doubts.flatMap((doubt) => (doubt.aiAnswer ? [doubt.aiAnswer] : [])))]
    if (heard.length === 1) {
      const many = doubts.filter((doubt) => doubt.aiAnswer === heard[0]).length > 1
      say(many ? 'KuralVizhi told the students:' : 'KuralVizhi told the student:', many ? 'குரல்விழி மாணவர்களுக்குச் சொன்னது:' : 'குரல்விழி மாணவருக்குச் சொன்னது:')
      quote(heard[0], textLanguage(heard[0]))
    } else if (heard.length > 1) {
      say(`KuralVizhi explained it in ${heard.length} different ways. Each is shown on the page.`, `குரல்விழி இதை ${heard.length} விதமாக விளக்கியது. ஒவ்வொன்றும் பக்கத்தில் உள்ளது.`)
    }
  } else {
    reply(first, false)
  }
  flush()
  return parts
}
