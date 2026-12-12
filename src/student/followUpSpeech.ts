import { conversations, textLanguage, type DoubtView, type Language } from '../core'
import type { SpeechPart } from './useLessonVoice'

/** The teachers a question goes to, such as "Kavitha Raman", or "your teacher" when nobody is assigned. */
export function teachersOf(doubt: Pick<DoubtView, 'teachers'>, tamil: boolean): string {
  const names = doubt.teachers.map((teacher) => (tamil ? teacher.nameTa : teacher.name))
  if (!names.length) return tamil ? 'உங்கள் ஆசிரியர்' : 'your teacher'
  return names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + (tamil ? ' அல்லது ' : ' or ') + names[names.length - 1]
}

/** The teacher who replied, or else the teachers the question goes to. */
export const teacherOf = (doubt: Pick<DoubtView, 'teachers' | 'teacherName' | 'teacherNameTa'>, tamil: boolean) =>
  (tamil ? doubt.teacherNameTa : doubt.teacherName) ?? teachersOf(doubt, tamil)

type Linked = Pick<DoubtView, 'id' | 'askedAt' | 'followUpOf'>

/** The latest question in the conversation that `doubt` belongs to. A follow-up continues from there. */
export function latestInConversation<T extends Linked>(doubt: T, all: T[]): T {
  const thread = conversations(all).find((items) => items.some((item) => item.id === doubt.id))
  return thread ? thread[thread.length - 1] : doubt
}

/** The answers that "my questions" reads aloud: the three newest replies. */
export const answersRead = (doubts: DoubtView[]) => doubts.filter((doubt) => doubt.status !== 'open').slice(0, 3)

/**
 * The conversation a spoken "follow up" continues: the one whose answer the student heard last, or else the one
 * answered most recently, on this lesson when it has any. The result can still be waiting for its answer.
 */
export function followUpTarget(all: DoubtView[], heardId: string | null, lessonId?: string): DoubtView | null {
  const heard = heardId ? all.find((doubt) => doubt.id === heardId) : undefined
  if (heard) return latestInConversation(heard, all)
  const own = lessonId ? all.filter((doubt) => doubt.lessonId === lessonId) : []
  const activity = (doubt: DoubtView) => doubt.answeredAt ?? doubt.askedAt
  const latest = conversations(own.length ? own : all).map((thread) => thread[thread.length - 1])
    .sort((a, b) => activity(b).localeCompare(activity(a)))
  return latest.find((doubt) => doubt.status !== 'open') ?? latest[0] ?? null
}

const part = (text: string, language: Language): SpeechPart => ({ text, language })

/** Said after "my questions" reads answers: how to ask about the first answer read. */
export function followUpHint(answers: number, language: Language): SpeechPart {
  const tamil = language === 'ta'
  return part(answers === 1
    ? (tamil ? 'இதைப் பற்றி மேலும் கேட்க, ‘தொடர் கேள்வி’ என்று சொல்லுங்கள்.' : 'To ask more about this, say follow up.')
    : (tamil ? 'முதல் பதிலைப் பற்றி மேலும் கேட்க, ‘தொடர் கேள்வி’ என்று சொல்லுங்கள்.' : 'To ask more about the first one, say follow up.'), language)
}

/** Asks for the follow-up question, naming the question it follows. */
export function followUpPrompt(target: DoubtView, language: Language): SpeechPart[] {
  const tamil = language === 'ta'
  const teacher = teacherOf(target, tamil)
  return [
    part(tamil ? `${teacher} அவர்களிடம் தொடர் கேள்வி. நீங்கள் கடைசியாகக் கேட்டது:` : `A follow-up for ${teacher}. You last asked:`, language),
    part(target.question, target.language),
    part(tamil ? 'இப்போது உங்கள் தொடர் கேள்வியைச் சொல்லுங்கள்.' : 'Now say your follow-up question.', language),
  ]
}

/** Said when the student asks for help, or says send before saying a question. */
export function followUpAskingHelp(target: DoubtView, language: Language): SpeechPart {
  const tamil = language === 'ta'
  const teacher = teacherOf(target, tamil)
  return part(tamil ? `${teacher} அவர்களிடம் கேட்க விரும்புவதைச் சொல்லுங்கள், அல்லது ‘ரத்துசெய்’ என்று சொல்லுங்கள்.`
    : `Say what you want to ask ${teacher}, or say cancel.`, language)
}

/** Reads the follow-up back and asks for the go-ahead. */
export function followUpReadBack(question: string, target: DoubtView, language: Language): SpeechPart[] {
  const tamil = language === 'ta'
  const teacher = teacherOf(target, tamil)
  return [
    part(tamil ? 'உங்கள் தொடர் கேள்வி:' : 'Your follow-up question:', language),
    part(question, textLanguage(question)),
    part(tamil ? `${teacher} அவர்களுக்கு அனுப்ப ‘அனுப்பு’ என்று சொல்லுங்கள். மாற்ற, கேள்வியை மீண்டும் சொல்லுங்கள். வேண்டாம் என்றால் ‘ரத்துசெய்’ என்று சொல்லுங்கள்.`
      : `Say send to send it to ${teacher}, say your question again, or say cancel.`, language),
  ]
}

export function followUpSent(target: DoubtView, language: Language): SpeechPart {
  const tamil = language === 'ta'
  const teacher = teacherOf(target, tamil)
  return part(tamil ? `${teacher} அவர்களுக்கு அனுப்பப்பட்டது. பதில் வந்ததும் கேட்க ‘என் கேள்விகள்’ என்று சொல்லுங்கள்.`
    : `Sent to ${teacher}. When the answer comes, say my questions to hear it.`, language)
}

export function followUpFailed(problem: string, language: Language): SpeechPart {
  const tamil = language === 'ta'
  return part(tamil ? `${problem} மீண்டும் முயல ‘அனுப்பு’ என்று சொல்லுங்கள், அல்லது ‘ரத்துசெய்’ என்று சொல்லுங்கள்.`
    : `${problem} Say send to try again, or say cancel.`, language)
}

/** The conversation's latest question is still waiting, so a follow-up has to wait for the answer. */
export function followUpWaiting(target: DoubtView, language: Language): SpeechPart[] {
  const tamil = language === 'ta'
  const teacher = teachersOf(target, tamil)
  return [
    part(tamil ? `இந்தக் கேள்வி இன்னும் ${teacher} அவர்களின் பதிலுக்காகக் காத்திருக்கிறது:` : `This question is still waiting for an answer from ${teacher}:`, language),
    part(target.question, target.language),
    part(tamil ? 'பதில் வந்த பிறகு தொடர் கேள்வி கேட்கலாம்.' : 'You can ask a follow-up after the answer comes.', language),
  ]
}

export function noAnswersYet(language: Language): SpeechPart {
  return part(language === 'ta'
    ? 'உங்கள் ஆசிரியர்களிடமிருந்து இன்னும் பதில் எதுவும் வரவில்லை. பதில் வந்த பிறகு, மேலும் கேட்க ‘தொடர் கேள்வி’ என்று சொல்லுங்கள்.'
    : 'Your teachers have not answered any of your questions yet. After they answer, say follow up to ask more.', language)
}

export function followUpUnavailable(language: Language): SpeechPart {
  return part(language === 'ta' ? 'மாணவர்கள் இங்கிருந்து ஆசிரியரிடம் தொடர் கேள்வி கேட்கலாம்.' : 'Students can ask their teacher follow-up questions from here.', language)
}

export const followUpCancelled = (language: Language) => part(language === 'ta' ? 'சரி, அனுப்பவில்லை.' : 'Okay, I did not send it.', language)

export const goOn = (language: Language) => part(language === 'ta' ? 'சொல்லுங்கள்.' : 'Go on.', language)
