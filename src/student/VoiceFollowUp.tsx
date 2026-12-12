import { useEffect, useRef, useState } from 'react'
import { LoaderCircle, MessageCirclePlus, Send, X } from 'lucide-react'
import { parseReplyCommand, textLanguage, type DoubtView, type Language } from '../core'
import { localMessage } from '../i18n'
import { answersSpeech, type MyDoubts } from './MyQuestions'
import type { SpeechPart } from './useLessonVoice'
import {
  answersRead, followUpAskingHelp, followUpCancelled, followUpFailed, followUpHint, followUpPrompt, followUpReadBack, followUpSent,
  followUpTarget, followUpUnavailable, followUpWaiting, goOn, latestInConversation, noAnswersYet, teacherOf,
} from './followUpSpeech'
import './myQuestions.css'

/** The page's hands-free conversation, which speaks for the follow-up and listens again afterwards. */
interface Talk {
  say(parts: SpeechPart[]): void
  isActive(): boolean
}

type Stage =
  /** Listening for the question. `before` is the question so far, when the student adds to it. */
  | { step: 'asking'; target: DoubtView; heard: string; before?: string }
  /** The question was read back, and KuralVizhi waits for "send". */
  | { step: 'confirm' | 'sending' | 'sent'; target: DoubtView; question: string }
  | { step: 'failed'; target: DoubtView; question: string; error: string }

const longest = 500

/**
 * A follow-up question asked hands-free: after hearing an answer, the student says "follow up", asks, hears the question
 * read back, and says "send". Pages pass every utterance to `handle` first.
 */
export function useVoiceFollowUp({ doubts, language, lessonId }: { doubts?: MyDoubts; language: Language; lessonId?: string }) {
  const [stage, setStage] = useState<Stage | null>(null)
  // The same, updated at once, for an utterance that arrives before the page renders again.
  const current = useRef<Stage | null>(null)
  // The answer the student heard last, from "my questions" or a Listen button.
  const heardId = useRef<string | null>(null)
  const tamil = language === 'ta'

  function update(next: Stage | null) {
    current.current = next
    setStage(next)
  }

  function confirm(talk: Talk, target: DoubtView, question: string) {
    const text = question.trim().slice(0, longest)
    update({ step: 'confirm', target, question: text })
    talk.say(followUpReadBack(text, target, language))
  }

  async function send(talk: Talk) {
    const now = current.current
    if (!doubts || !now || (now.step !== 'confirm' && now.step !== 'failed')) return
    const { target, question } = now
    update({ step: 'sending', target, question })
    const speak = (parts: SpeechPart[]) => { if (talk.isActive()) talk.say(parts) }
    try {
      await doubts.send({ lessonId: target.lessonId, question, language: textLanguage(question), reason: 'student', followUpOf: target.id })
      update({ step: 'sent', target, question })
      speak([followUpSent(target, language)])
    } catch (problem) {
      const error = problem instanceof Error && problem.message ? localMessage(problem.message, tamil)
        : tamil ? 'கேள்வியை ஆசிரியருக்கு அனுப்ப முடியவில்லை.' : 'Your question could not be sent to your teacher.'
      update({ step: 'failed', target, question, error })
      speak([followUpFailed(error, language)])
    }
  }

  return {
    stage,
    /** True while the follow-up is on its way, so the microphone stays closed. */
    sending: stage?.step === 'sending',
    /** Notes the answer a Listen button read aloud. */
    heard(doubt: DoubtView) {
      heardId.current = doubt.id
    },
    /** "My questions": reads the newest answers, and says how to follow up on the first one. */
    readAnswers(list: DoubtView[], talk: Talk) {
      const parts = answersSpeech(list, language)
      const first = answersRead(list)[0]
      if (first && doubts?.enabled) {
        heardId.current = first.id
        if (latestInConversation(first, doubts.doubts).status !== 'open') parts.push(followUpHint(answersRead(list).length, language))
      }
      talk.say(parts)
    },
    /** "Follow up": finds the conversation to continue and asks for the question. */
    start(talk: Talk) {
      if (!doubts?.enabled) return talk.say([followUpUnavailable(language)])
      const target = followUpTarget(doubts.doubts, heardId.current, lessonId)
      if (!target) return talk.say([noAnswersYet(language)])
      if (target.status === 'open') return talk.say(followUpWaiting(target, language))
      update({ step: 'asking', target, heard: '' })
      talk.say(followUpPrompt(target, language))
    },
    /** Words heard so far. True when they belong to the follow-up, so the page does not show them as a lesson question. */
    onText(text: string): boolean {
      const now = current.current
      if (!now || now.step === 'sent') return false
      if (now.step === 'asking') update({ ...now, heard: text })
      return true
    },
    /** One complete utterance. True when the follow-up used it; otherwise the page handles it as usual. */
    handle(text: string, talk: Talk): boolean {
      const now = current.current
      if (!now) return false
      if (now.step === 'sent') {
        update(null)
        return false
      }
      if (now.step === 'sending') return true
      if (now.step === 'asking') {
        switch (parseReplyCommand(text, 'content')) {
          case 'stop':
            update(null)
            return false
          case 'cancel':
          case 'skip':
            update(null)
            talk.say([followUpCancelled(language)])
            return true
          case 'help':
          case 'send':
            update({ ...now, heard: '' })
            talk.say([followUpAskingHelp(now.target, language)])
            return true
          case 'repeat':
            update({ ...now, heard: '' })
            talk.say(now.before ? followUpReadBack(now.before, now.target, language) : followUpPrompt(now.target, language))
            return true
        }
        confirm(talk, now.target, (now.before ? now.before + ' ' : '') + text)
        return true
      }
      // The question was read back: "send", "cancel", "add more", or the question said again.
      switch (parseReplyCommand(text, 'go-ahead')) {
        case 'stop':
          // The question stays on screen, so the student can still send it by touch.
          return false
        case 'send':
        case 'right':
          void send(talk)
          return true
        case 'cancel':
        case 'skip':
          update(null)
          talk.say([followUpCancelled(language)])
          return true
        case 'repeat':
        case 'help':
          talk.say(followUpReadBack(now.question, now.target, language))
          return true
        case 'add':
          update({ step: 'asking', target: now.target, heard: '', before: now.question })
          talk.say([goOn(language)])
          return true
      }
      confirm(talk, now.target, text)
      return true
    },
    send,
    /** Cancel, or close the note after sending. */
    close() {
      update(null)
    },
    /** Hands-free mode stopped: a question not yet spoken is dropped, and one already read back stays to be sent by touch. */
    stopped() {
      if (current.current?.step === 'asking') update(null)
    },
  }
}

export type VoiceFollowUp = ReturnType<typeof useVoiceFollowUp>

/** What the student is asking, shown while they ask it by voice, with buttons to send or cancel it by touch. */
export function VoiceFollowUpCard({ followUp, talk, talking, language }: { followUp: VoiceFollowUp; talk: Talk; talking: boolean; language: Language }) {
  const { stage } = followUp
  const tamil = language === 'ta'
  const t = (en: string, ta: string) => (tamil ? ta : en)

  useEffect(() => {
    if (!talking) followUp.stopped()
  }, [talking]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!stage) return null
  const teacher = teacherOf(stage.target, tamil)
  const spoken = stage.step === 'asking' ? [stage.before, stage.heard].filter(Boolean).join(' ') : stage.question
  return (
    <section className="mq-voice" aria-label={t('Your follow-up question', 'உங்கள் தொடர் கேள்வி')} lang={language}>
      <p className="mq-voice-about">
        <MessageCirclePlus size={15} />
        <span>{t(`Follow-up for ${teacher}, after:`, `${teacher} அவர்களிடம் தொடர் கேள்வி, இதற்குப் பிறகு:`)} <span lang={stage.target.language}>“{stage.target.question}”</span></span>
      </p>
      {spoken
        ? <p className="mq-question" lang={textLanguage(spoken)}>“{spoken}”</p>
        : <p className="mq-voice-hint">{t('Listening… say your follow-up question.', 'கேட்கிறேன்… உங்கள் தொடர் கேள்வியைச் சொல்லுங்கள்.')}</p>}
      {stage.step === 'confirm' && talking && <p className="mq-voice-hint">{t('Say send, say your question again, or say cancel.',
        '‘அனுப்பு’ என்று சொல்லுங்கள், கேள்வியை மீண்டும் சொல்லுங்கள், அல்லது ‘ரத்துசெய்’ என்று சொல்லுங்கள்.')}</p>}
      {stage.step === 'sent' && <p className="mq-note" role="status">{t(`Sent to ${teacher}. The answer will appear with your questions.`,
        `${teacher} அவர்களுக்கு அனுப்பப்பட்டது. பதில் உங்கள் கேள்விகளுடன் தோன்றும்.`)}</p>}
      {stage.step === 'failed' && <p className="mq-note mq-note-problem" role="alert">{stage.error}</p>}
      <div className="mq-actions">
        {(stage.step === 'confirm' || stage.step === 'failed') && (
          <button type="button" className="mq-button mq-send" onClick={() => void followUp.send(talk)}><Send size={15} />{t(`Send to ${teacher}`, `${teacher} அவர்களுக்கு அனுப்பு`)}</button>
        )}
        {stage.step === 'sending'
          ? <span className="mq-voice-hint" role="status"><LoaderCircle size={15} />{t('Sending…', 'அனுப்புகிறது…')}</span>
          : <button type="button" className="mq-button mq-quiet" onClick={followUp.close}><X size={14} />{stage.step === 'sent' ? t('Close', 'மூடு') : t('Cancel', 'ரத்துசெய்')}</button>}
      </div>
    </section>
  )
}
