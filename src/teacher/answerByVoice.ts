import { textLanguage, type Language } from '../core'
import type { SpeechPart } from '../student/useLessonVoice'

/** A waiting question as the teacher hears it when answering by voice. */
export interface SpokenQuestion {
  key: string
  /** The question card read aloud: who asked, where, the question, and what KuralVizhi told the students. */
  speech: SpeechPart[]
  /** The question's language. The teacher's answer is heard in it, as with Speak answer. */
  language: Language
  /** Who the answer goes to, in the teacher's language: "Karthik M", or "கார்த்திக் எம் அவர்களுக்கு". */
  to: string
  /** The teacher's earlier answer to the same question. */
  previous?: string
  /** What KuralVizhi told every student who asked, for the teacher to confirm. */
  explanation?: string
}

const part = (text: string, tamil: boolean): SpeechPart => ({ text, language: tamil ? 'ta' : 'en' })

/** "Karthik M", "Karthik M and Sneha J" or "all 3 students"; in Tamil, the same with the "to" ending. */
export function recipients(students: { studentName: string; studentNameTa: string }[], tamil: boolean): string {
  const names = [...new Set(students.map((student) => (tamil ? student.studentNameTa : student.studentName)))]
  if (tamil) return names.length === 1 ? `${names[0]} அவர்களுக்கு` : `${names.length} மாணவர்களுக்கும்`
  return names.length === 1 ? names[0] : names.length === 2 ? names.join(' and ') : `all ${names.length} students`
}

export function voiceIntro(count: number, tamil: boolean): SpeechPart {
  return part(tamil
    ? `${count === 1 ? '1 கேள்வி காத்திருக்கிறது' : `${count} கேள்விகள் காத்திருக்கின்றன`}. ஒவ்வொன்றையும் படித்து, உங்கள் பதிலைக் கேட்கிறேன்.`
    : `${count === 1 ? '1 question is' : `${count} questions are`} waiting. I will read each one, then listen to your answer.`, tamil)
}

/** One question: its number, the card, and what the teacher can say. */
export function questionPrompt(question: SpokenQuestion, position: number, total: number, tamil: boolean): SpeechPart[] {
  const parts: SpeechPart[] = []
  if (total > 1) parts.push(part(tamil ? `கேள்வி ${position}, மொத்தம் ${total}.` : `Question ${position} of ${total}.`, tamil))
  parts.push(...question.speech)
  if (question.previous) {
    parts.push(part(tamil ? 'இந்தக் கேள்விக்கு முன்பு நீங்கள் சொன்ன பதில்:' : 'You answered this question before:', tamil),
      { text: question.previous, language: textLanguage(question.previous) },
      part(tamil ? 'அதையே அனுப்ப ‘அதே பதில்’ என்று சொல்லுங்கள்.' : 'To send it again, say same answer.', tamil))
  }
  if (question.explanation) {
    parts.push(part(tamil ? 'குரல்விழியின் விளக்கம் சரி என்றால், ‘விளக்கம் சரி’ என்று சொல்லுங்கள்.' : "If KuralVizhi's explanation is right, say confirm.", tamil))
  }
  parts.push(part(tamil ? 'உங்கள் பதிலைச் சொல்லுங்கள், அல்லது ‘அடுத்தது’ என்று சொல்லுங்கள்.' : 'Say your answer, or say skip.', tamil))
  return parts
}

/** Reads the answer back, or names the explanation being confirmed, and asks for the go-ahead. */
export function readBack(text: string, action: 'answer' | 'confirm', question: SpokenQuestion, tamil: boolean): SpeechPart[] {
  if (action === 'confirm') {
    return [part(tamil ? `குரல்விழியின் விளக்கத்தை ${question.to} உறுதிசெய்கிறீர்கள். உறுதிசெய்ய ‘அனுப்பு’ என்று சொல்லுங்கள், அல்லது உங்கள் சொந்தப் பதிலைச் சொல்லுங்கள்.`
      : `You are confirming KuralVizhi's explanation for ${question.to}. Say send to confirm it, or say your own answer.`, tamil)]
  }
  return [
    part(tamil ? 'உங்கள் பதில்:' : 'Your answer:', tamil),
    { text, language: textLanguage(text) },
    part(tamil ? `${question.to} அனுப்ப ‘அனுப்பு’ என்று சொல்லுங்கள். மேலும் சேர்க்க ‘இன்னும் சேர்’ என்று சொல்லுங்கள், அல்லது பதிலை மீண்டும் சொல்லுங்கள்.`
      : `Say send to send it to ${question.to}, say add more, or say your answer again.`, tamil),
  ]
}

export const sentTo = (question: SpokenQuestion, action: 'answer' | 'confirm', tamil: boolean) => part(action === 'confirm'
  ? (tamil ? `${question.to} உறுதிசெய்யப்பட்டது.` : `Confirmed for ${question.to}.`)
  : (tamil ? `${question.to} அனுப்பப்பட்டது.` : `Sent to ${question.to}.`), tamil)

export const skipped = (tamil: boolean) => part(tamil ? 'சரி, இதைப் பிறகு பார்க்கலாம்.' : 'Skipped.', tamil)

/** The end of the round. Skipped questions are still waiting on the page. */
export function finished(left: number, tamil: boolean): SpeechPart {
  if (!left) return part(tamil ? 'காத்திருந்த எல்லாக் கேள்விகளும் முடிந்தன.' : 'That was the last waiting question.', tamil)
  return part(tamil ? `இதுவே கடைசிக் கேள்வி. நீங்கள் தவிர்த்த ${left} ${left === 1 ? 'கேள்வி இன்னும் காத்திருக்கிறது' : 'கேள்விகள் இன்னும் காத்திருக்கின்றன'}.`
    : `That was the last question. ${left === 1 ? 'The question you skipped is' : `The ${left} questions you skipped are`} still waiting.`, tamil)
}

export const nothingWaiting = (tamil: boolean) => part(tamil ? 'எந்தக் கேள்வியும் காத்திருக்கவில்லை.' : 'No questions are waiting.', tamil)

export const answerFirst = (tamil: boolean) =>
  part(tamil ? 'முதலில் உங்கள் பதிலைச் சொல்லுங்கள், அல்லது ‘அடுத்தது’ என்று சொல்லுங்கள்.' : 'Say your answer first, or say skip.', tamil)

export const notSent = (tamil: boolean) =>
  part(tamil ? 'சரி, அனுப்பவில்லை. பதிலை மீண்டும் சொல்லுங்கள், அல்லது ‘அடுத்தது’ என்று சொல்லுங்கள்.' : 'Okay, I did not send it. Say your answer again, or say skip.', tamil)

export const goOn = (tamil: boolean) => part(tamil ? 'சொல்லுங்கள்.' : 'Go on.', tamil)

export function answerHelp(question: SpokenQuestion, tamil: boolean): SpeechPart {
  const extra = [
    question.previous ? (tamil ? '‘அதே பதில்’' : 'same answer') : '',
    question.explanation ? (tamil ? '‘விளக்கம் சரி’' : 'confirm') : '',
  ].filter(Boolean)
  return part(tamil
    ? `உங்கள் பதிலைச் சொல்லுங்கள், நான் அதைத் திரும்பப் படிக்கிறேன். ${[...extra, '‘மீண்டும் சொல்லு’', '‘அடுத்தது’', '‘நிறுத்து’'].join(', ')} என்றும் சொல்லலாம்.`
    : `Say your answer, and I will read it back. You can also say ${[...extra, 'repeat', 'skip'].join(', ')} or stop.`, tamil)
}

export function sendFailed(problem: string, tamil: boolean): SpeechPart {
  return part(tamil ? `${problem} மீண்டும் முயல ‘அனுப்பு’ என்று சொல்லுங்கள், அல்லது ‘அடுத்தது’ என்று சொல்லுங்கள்.`
    : `${problem} Say send to try again, or say skip.`, tamil)
}

export const stoppedAnswering = (tamil: boolean) => part(tamil ? 'சரி, குரல் வழிப் பதிலை நிறுத்திவிட்டேன்.' : 'Okay, I have stopped answering by voice.', tamil)

export const silenceStop = (tamil: boolean) => part(tamil
  ? 'எதுவும் கேட்கவில்லை, அதனால் நிறுத்திவிட்டேன். தொடர ‘குரலால் பதில் சொல்லுங்கள்’ பொத்தானை அழுத்துங்கள்.'
  : 'I did not hear anything, so I have stopped. Press Answer by voice to continue.', tamil)
