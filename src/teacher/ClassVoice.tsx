import { useMemo, useState } from 'react'
import { AudioLines, ChevronRight, Mic, Send, Square, Volume2 } from 'lucide-react'
import type { DoubtView, SchoolReport } from '../core'
import type { Account, Teacher } from '../auth/accounts'
import { useWords } from '../i18n'
import type { useLessonVoice } from '../student/useLessonVoice'
import { answerClassQuestion, classExamples, parseClassQuestion, teacherDirectory, teacherFacts, type ClassAnswer, type ClassTarget } from './classAnswers'
import './classVoice.css'

/** The words to speak. Speech is split at each full stop or question mark, so a closing quotation mark would be spoken on its own. */
const spoken = (text: string) => text.replace(/[“”]/gu, '')

/**
 * The teacher asks about their own classes out loud or by typing, in English or Tamil, and hears the answer: where the
 * class got lost, the students' questions waiting, who has not opened a lesson, how a class or a student is doing, and
 * more. The answers come from the teacher's class report, so they need no AI service.
 */
export default function ClassVoice({ account, report, people, doubts, voice, onBriefing, onSpeak, onOpenLesson, onOpenQuestions }: {
  account: Teacher
  report: SchoolReport
  /** The school's teachers and the students in the teacher's classes. */
  people: Account[]
  doubts: DoubtView[]
  /** The page's voice, shared with the class briefing. */
  voice: ReturnType<typeof useLessonVoice>
  /** Plays the class briefing, which the page shows above. */
  onBriefing: () => void
  /** Before the panel speaks, so the page knows the briefing has stopped. */
  onSpeak: () => void
  onOpenLesson: (id: string) => void
  onOpenQuestions: () => void
}) {
  const { t, tamil } = useWords()
  const [typed, setTyped] = useState('')
  const [exchange, setExchange] = useState<{ asked: string; answer: ClassAnswer } | null>(null)
  const [hint, setHint] = useState('')
  const listening = voice.voiceState === 'listening'
  const speaking = voice.voiceState === 'speaking'
  const directory = useMemo(() => teacherDirectory(account, report, people), [account, report, people])
  const facts = useMemo(() => teacherFacts({ account, report, people, doubts, tamil, hour: new Date().getHours() }), [account, report, people, doubts, tamil])
  const examples = classExamples(facts, tamil)

  function say(answer: ClassAnswer) {
    onSpeak()
    voice.speak(answer.parts ? answer.parts.map((part) => ({ ...part, text: spoken(part.text) })) : spoken(answer.text))
  }

  function go(target: ClassTarget) {
    if (target.kind === 'questions') onOpenQuestions()
    else onOpenLesson(target.id)
  }

  function respond(asked: string) {
    const text = asked.trim()
    if (!text) return
    setHint('')
    const question = parseClassQuestion(text, directory)
    if (question.kind === 'stop') {
      voice.stopVoice()
      return
    }
    if (question.kind === 'repeat' && exchange) {
      if (exchange.answer.briefing) onBriefing()
      else say(exchange.answer)
      return
    }
    const answer = answerClassQuestion(question, facts, tamil)
    setExchange({ asked: text, answer })
    if (answer.briefing) onBriefing()
    // "Open student questions" leaves this page, so there is nothing to say here.
    else if (answer.go && answer.more) go(answer.more.target)
    else say(answer)
  }

  function askByVoice() {
    if (listening) {
      voice.stopVoice()
      return
    }
    setHint('')
    voice.listen({
      // The words appear in the question box while the teacher speaks.
      onText: setTyped,
      onFinal: (words) => {
        setTyped('')
        respond(words)
      },
      onSilence: () => {
        setTyped('')
        setHint(t('I did not hear a question. Choose Ask by voice and speak, or type your question.',
          'கேள்வி எதுவும் கேட்கவில்லை. ‘குரலில் கேள்’ என்பதைத் தேர்ந்தெடுத்துப் பேசுங்கள், அல்லது கேள்வியைத் தட்டச்சு செய்யுங்கள்.'))
      },
      onFailure: () => setTyped(''),
    })
  }

  const note = hint || voice.voiceMessage
  const shown = exchange?.answer.more
  return (
    <section className="cv" aria-labelledby="cv-title">
      <div className="cv-intro">
        <span className="cv-mark" aria-hidden="true"><AudioLines size={20} /></span>
        <div>
          <h2 id="cv-title">{t('Ask about your class', 'உங்கள் வகுப்பைப் பற்றிக் கேளுங்கள்')}</h2>
          <p>{t('Ask out loud or type, and hear the answer: where your class got lost, the questions waiting for you, who has not opened a lesson. To ask in Tamil, switch the language to தமிழ்.',
            'குரலில் கேளுங்கள் அல்லது தட்டச்சு செய்யுங்கள்; பதிலைக் கேட்கலாம்: உங்கள் வகுப்பு எங்கே தடுமாறியது, உங்களுக்காகக் காத்திருக்கும் கேள்விகள், யார் பாடத்தைத் திறக்கவில்லை.')}</p>
        </div>
      </div>

      <div className="cv-actions">
        {voice.canListen && (
          <button type="button" className="ci-button ci-primary cv-main" aria-pressed={listening} onClick={askByVoice}>
            {listening
              ? <><span className="cv-live" aria-hidden="true" />{t('Listening… tap to stop', 'கேட்கிறேன்… நிறுத்தத் தட்டுங்கள்')}</>
              : <><Mic size={17} />{t('Ask by voice', 'குரலில் கேள்')}</>}
          </button>
        )}
        {speaking && <button type="button" className="ci-button cv-main" onClick={voice.stopVoice}><Square size={15} />{t('Stop speaking', 'பேசுவதை நிறுத்து')}</button>}
      </div>

      <form className="cv-form" onSubmit={(event) => {
        event.preventDefault()
        const text = typed
        setTyped('')
        respond(text)
      }}>
        <label htmlFor="cv-question" className="visually-hidden">{t('Your question about your class', 'உங்கள் வகுப்பைப் பற்றிய கேள்வி')}</label>
        <input id="cv-question" value={typed} autoComplete="off" placeholder={t('Or type your question', 'அல்லது உங்கள் கேள்வியைத் தட்டச்சு செய்யுங்கள்')}
          onChange={(event) => setTyped(event.target.value)} />
        <button type="submit" className="ci-button" disabled={!typed.trim() || listening}><Send size={15} />{t('Ask', 'கேள்')}</button>
      </form>

      <div className="cv-try" role="group" aria-label={t('Questions to try', 'கேட்டுப் பார்க்க வேண்டியவை')}>
        {examples.map((text) => <button key={text} type="button" onClick={() => respond(text)}>{text}</button>)}
      </div>
      {!voice.canListen && (
        <p className="cv-note">{t('This browser cannot listen. Type your question, or open KuralVizhi in Chrome or Edge to ask by voice.',
          'இந்த உலாவியால் குரலைக் கேட்க முடியாது. கேள்வியைத் தட்டச்சு செய்யுங்கள்; குரலில் கேட்க, குரோம் அல்லது எட்ஜ் உலாவியில் திறங்கள்.')}</p>
      )}

      <div className="cv-result" aria-live="polite">
        {note && <p className="cv-note">{note}</p>}
        {exchange && (
          <div className="cv-answer">
            <p className="cv-asked">{t('You asked', 'நீங்கள் கேட்டது')}: <span lang={/[\u{0B80}-\u{0BFF}]/u.test(exchange.asked) ? 'ta' : 'en'}>“{exchange.asked}”</span></p>
            <p className="cv-reply">{exchange.answer.parts
              ? exchange.answer.parts.map((part, index) => <span key={index} lang={part.language}>{index ? ' ' : ''}{part.text}</span>)
              : exchange.answer.text}</p>
            {(shown || (voice.canSpeak && !speaking && !exchange.answer.briefing)) && (
              <div className="cv-answer-actions">
                {shown && <button type="button" className="ci-button" onClick={() => go(shown.target)}>{shown.label}<ChevronRight size={15} /></button>}
                {voice.canSpeak && !speaking && !exchange.answer.briefing && (
                  <button type="button" className="ci-button" onClick={() => say(exchange.answer)}><Volume2 size={15} />{t('Say it again', 'மீண்டும் சொல்')}</button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
