import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowUp, BookOpenText, Clock3, Lightbulb, ListVideo, LoaderCircle, Mic, Play, Send, Sparkles, Square, Video } from 'lucide-react'
import {
  clock, frameAt, parseVoiceCommand, sectionAt, spokenClock, worthSending,
  type Language, type SkippedStep, type TutorReply, type TutorTurn, type VideoLesson,
} from '../core'
import { teacherLabels } from './teacherLabels'
import { normalize } from '../core/matching'
import { askVideo, frameUrl, tutorStatus, videoUrl } from '../videoApi'
import { useStudyRecord } from './useStudyRecord'
import { LanguageSwitch } from './LessonLibrary'
import MyQuestions, { SentNotice, useAnswerReader, type MyDoubts, type SentQuestion } from './MyQuestions'
import { useVoiceFollowUp, VoiceFollowUpCard } from './VoiceFollowUp'
import { handsFreeHandoff, useConversation } from './useConversation'
import { useLessonVoice, type SpeechPart } from './useLessonVoice'
import './video.css'

interface Turn {
  id: number
  role: 'student' | 'tutor'
  text: string
  reply?: TutorReply
  /** For a tutor's reply, the question it answers. */
  question?: string
}

const sourceLabels = {
  teacher: { en: 'From your class', ta: 'உங்கள் வகுப்பிலிருந்து' },
  teacher_and_tutor: { en: 'Class + KuralVizhi explanation', ta: 'வகுப்பு + குரல்விழி விளக்கம்' },
  tutor: { en: 'KuralVizhi’s own explanation · not in the video', ta: 'குரல்விழியின் சொந்த விளக்கம் · வீடியோவில் இல்லை' },
}

/** A student agreeing to hear the skipped step explained. */
const agreeing = /^(?:yes|yeah|yes please|ok|okay|sure|explain|explain it|explain that|explain this|please explain|ஆம்|ஆமாம்|சரி|விளக்கு\S*)$/u

/** How long after a skipped step the offer to explain it stays relevant while the video plays. */
const offerWindowMs = 20_000

/** A class video with a voice tutor. Pausing the video is how a student raises a hand. */
export default function VideoLessonPage({ lesson, language, recordActivity = false, doubts, onLanguage, onReturn }: {
  lesson: VideoLesson
  language: Language
  /** Students' watching time, progress and questions are reported to the school. */
  recordActivity?: boolean
  /** A student's questions for their teachers. */
  doubts?: MyDoubts
  onLanguage: (language: Language) => void
  onReturn: () => void
}) {
  const tamil = language === 'ta'
  const t = (en: string, ta: string) => (tamil ? ta : en)
  const phrase = (en: string, ta: string): SpeechPart => ({ text: tamil ? ta : en, language })
  const voice = useLessonVoice(language)
  const video = useRef<HTMLVideoElement>(null)
  const log = useRef<HTMLOListElement>(null)
  const [turns, setTurns] = useState<Turn[]>([])
  const [thinking, setThinking] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [heard, setHeard] = useState('')
  const [typed, setTyped] = useState('')
  const [second, setSecond] = useState(0)
  // Questions sent to the teacher from this page, by question text.
  const [sent, setSent] = useState<Record<string, SentQuestion>>({})
  const canAskTeacher = Boolean(doubts?.enabled)
  // Whether the server has an AI tutor now. A video processed before a key was added still carries a notice from then.
  const [aiOn, setAiOn] = useState<boolean | null>(null)
  const nextTurn = useRef(0)
  const lastMoment = useRef<number | null>(null)
  const record = useStudyRecord(lesson.id, recordActivity)
  const watchedUpTo = useRef<number | null>(null)
  const clipEnd = useRef<number | null>(null)
  const quietPause = useRef(false)
  const notes = lesson.notes
  const sections = notes?.sections ?? []
  const current = sectionAt(sections, second * 1000)
  const questions = (tamil ? notes?.questions.ta : notes?.questions.en)?.slice(0, 4) ?? []
  // Steps the teacher skipped, as the AI tutor noticed them. The tutor offers to explain each one as the video reaches it.
  const gaps = notes?.gaps ?? []
  const [offer, setOffer] = useState<SkippedStep | null>(null)
  const offered = useRef(new Set<SkippedStep>())
  const gapText = (gap: SkippedStep) => (tamil && gap.textTa ? gap.textTa : gap.text)
  const gapLanguage = (gap: SkippedStep): Language => (tamil && gap.textTa ? 'ta' : 'en')

  // A follow-up question for the teacher, asked hands-free after hearing an answer.
  const followUp = useVoiceFollowUp({ doubts, language, lessonId: lesson.id })
  const conversation = useConversation({
    voice,
    onText: (text) => { if (!followUp.onText(text)) setHeard(text) },
    onUtterance: handleUtterance,
    paused: thinking || playing || followUp.sending,
    silenceNotice: [phrase('I did not hear anything, so I have stopped listening. Pause the video or press Start talking to ask again.',
      'எதுவும் கேட்கவில்லை, அதனால் கேட்பதை நிறுத்திவிட்டேன். மீண்டும் கேட்க வீடியோவை நிறுத்துங்கள் அல்லது பேசத் தொடங்கு என்பதை அழுத்துங்கள்.')],
  })

  const reader = useAnswerReader(conversation, voice, language, followUp.heard)
  const sendingPhrase = () => phrase('I am sending your question to your teacher. The answer will appear on this page.',
    'உங்கள் கேள்வியை உங்கள் ஆசிரியருக்கு அனுப்புகிறேன். பதில் இந்தப் பக்கத்தில் தோன்றும்.')

  /**
   * Sends a question to the student's teachers, with the moment in the video the student was watching and, when the
   * AI tutor answered it, that answer for the teacher to check.
   */
  async function sendToTeacher(question: string, reason: 'unanswered' | 'student', aiAnswer?: string) {
    if (!doubts?.enabled) return
    const atMs = Math.round((video.current?.currentTime ?? 0) * 1000)
    const base: SentQuestion = { question, reason, state: 'sending', ...(aiAnswer ? { aiAnswer } : {}) }
    setSent((items) => ({ ...items, [question]: base }))
    try {
      const doubt = await doubts.send({ lessonId: lesson.id, question, language, atMs, reason, ...(aiAnswer ? { aiAnswer } : {}) })
      setSent((items) => ({ ...items, [question]: { ...base, state: 'sent', doubt } }))
    } catch (problem) {
      const error = problem instanceof Error ? problem.message : undefined
      setSent((items) => ({ ...items, [question]: { ...base, state: 'failed', error } }))
    }
  }

  /** Asks the tutor to explain a step the teacher skipped. */
  function explainGap(gap: SkippedStep) {
    setOffer(null)
    offered.current.add(gap)
    const shown = tamil ? `விடுபட்ட படியை விளக்குங்கள்: ${gapText(gap)}` : `Explain the step my teacher skipped: ${gap.text}`
    const question = tamil
      ? `வகுப்பில் ஆசிரியர் இந்தப் படியை விளக்கவில்லை: “${gapText(gap)}”. இதை எனக்கு விளக்குங்கள்.`
      : `My teacher did not explain this step in the class: “${gap.text}”. Please explain it to me.`
    void ask(question, shown, gap)
  }

  /** The skipped steps, read aloud. The first one is then offered, so "yes" explains it. */
  function gapsSpeech(): SpeechPart[] {
    if (!gaps.length) {
      return [phrase('KuralVizhi did not find any skipped steps in this class. Ask about anything that is not clear.',
        'இந்த வகுப்பில் விடுபட்ட படிகள் எதுவும் குரல்விழிக்குத் தெரியவில்லை. புரியாத எதைப் பற்றியும் கேளுங்கள்.')]
    }
    setOffer(gaps[0])
    return [
      phrase(`Your teacher skipped ${gaps.length} ${gaps.length === 1 ? 'step' : 'steps'}.`, `ஆசிரியர் ${gaps.length} படிகளை விளக்காமல் விட்டுவிட்டார்.`),
      ...gaps.slice(0, 5).map((gap, index): SpeechPart => ({ text: `${index + 1}. ${gapText(gap)}.`, language: gapLanguage(gap) })),
      phrase('Shall I explain the first one? Say yes, or ask about any of them.', 'முதலாவதை விளக்கட்டுமா? ஆம் என்று சொல்லுங்கள், அல்லது அவற்றில் எதைப் பற்றியும் கேளுங்கள்.'),
    ]
  }

  function greeting(): SpeechPart[] {
    return [phrase(`I watched your class, ${lesson.title}. Ask me anything about it, in English or Tamil. You can also say summary, quiz me, or play the video.`,
      `${lesson.title} வகுப்பை நான் பார்த்துவிட்டேன். அதைப் பற்றி எதை வேண்டுமானாலும் தமிழிலோ ஆங்கிலத்திலோ கேளுங்கள். சுருக்கம் சொல்லு, என்னைச் சோதி, வீடியோவைக் காட்டு என்றும் சொல்லலாம்.`)]
  }

  function help(): SpeechPart[] {
    return [phrase('Ask any question about the class. You can also say: summary, quiz me, explain it more simply, what did my teacher skip, next part, play it, Tamil, or stop. To ask while the video plays, pause it.',
      'வகுப்பைப் பற்றி எந்தக் கேள்வியும் கேட்கலாம். சுருக்கம் சொல்லு, என்னைச் சோதி, எளிமையாகச் சொல்லு, விடுபட்ட படிகள், அடுத்த பகுதி, காட்டு, ஆங்கிலம், நிறுத்து என்றும் சொல்லலாம். வீடியோ ஓடும்போது கேட்க, அதை நிறுத்துங்கள்.')]
  }

  useEffect(() => {
    tutorStatus().then((status) => setAiOn(status.ai)).catch(() => undefined)
  }, [])

  // Opening the lesson is the student's go-ahead, so the tutor starts talking straight away.
  useEffect(() => {
    const userActivation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
    const allowed = handsFreeHandoff.active || Boolean(userActivation?.hasBeenActive)
    handsFreeHandoff.active = false
    if (allowed && voice.canListen) conversation.start(greeting())
  }, []) // Only when the lesson opens.

  useEffect(() => {
    log.current?.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [turns.length, thinking])

  function addTurn(turn: Omit<Turn, 'id'>) {
    const id = nextTurn.current++
    setTurns((items) => [...items, { ...turn, id }])
  }

  function seek(ms: number) {
    const element = video.current
    if (element) element.currentTime = ms / 1000
    setSecond(Math.floor(ms / 1000))
  }

  /** Plays the part of the class an answer pointed to, then listens again. */
  function playClip(from = lastMoment.current) {
    const element = video.current
    if (!element) return
    voice.stopVoice()
    if (from !== null) {
      const part = sectionAt(sections, from)
      element.currentTime = Math.max(0, from / 1000 - 0.5)
      clipEnd.current = part && part.end > from ? Math.max(part.end, from + 8000) : from + 20000
    } else clipEnd.current = null
    element.play().catch(() => conversation.say([phrase('The video could not start. Press play on the video.', 'வீடியோவைத் தொடங்க முடியவில்லை. வீடியோவில் உள்ள இயக்கு பொத்தானை அழுத்துங்கள்.')]))
  }

  function goToSection(kind: 'next' | 'previous' | 'first') {
    if (!sections.length) {
      conversation.say([phrase('This class has no parts marked yet. Ask me a question instead.', 'இந்த வகுப்பில் பகுதிகள் இன்னும் குறிக்கப்படவில்லை. ஒரு கேள்வி கேளுங்கள்.')])
      return
    }
    const index = current ? sections.indexOf(current) : -1
    const target = kind === 'first' ? 0 : Math.max(0, Math.min(sections.length - 1, index + (kind === 'next' ? 1 : -1)))
    const part = sections[target]
    lastMoment.current = part.start
    seek(part.start)
    conversation.say([phrase(`Part ${target + 1} of ${sections.length}: ${part.title}. ${part.teacherSaid} Say play it to watch this part.`,
      `பகுதி ${target + 1}, மொத்தம் ${sections.length}: ${part.titleTa}. காட்டு என்று சொன்னால் இந்தப் பகுதியைப் பார்க்கலாம்.`)])
  }

  /**
   * Asks the tutor. `shown` is what the conversation shows and the school sees, when it differs from the request.
   * A request to explain a skipped step is placed, for the teacher, where the step was skipped.
   */
  async function ask(question: string, shown = question, skipped?: SkippedStep) {
    const aboutSkippedStep = skipped !== undefined
    const element = video.current
    if (element && !element.paused) {
      quietPause.current = true
      element.pause()
    }
    const history: TutorTurn[] = turns.slice(-12).map((turn) => ({ role: turn.role, text: turn.reply?.speech ?? turn.text }))
    const atMs = Math.round((element?.currentTime ?? 0) * 1000)
    addTurn({ role: 'student', text: shown })
    record.asked(shown, skipped?.at ?? atMs)
    setThinking(true)
    conversation.say([phrase('Let me check.', 'ஒரு நிமிடம், பார்க்கிறேன்.')])
    try {
      const reply = await askVideo(lesson.id, { question, language, history, atMs })
      addTurn({ role: 'tutor', text: reply.display || reply.speech, reply, question: shown })
      if (reply.momentMs !== null) {
        lastMoment.current = reply.momentMs
        seek(reply.momentMs)
      }
      // Nothing in the class answers it, so the question goes to the student's teacher.
      const toTeacher = Boolean(reply.unanswered) && canAskTeacher && worthSending(question) && !aboutSkippedStep
      const follow = toTeacher ? [sendingPhrase()]
        : reply.momentMs !== null && reply.source !== 'tutor'
          ? [phrase('Say play it to watch your teacher explain this.', 'ஆசிரியர் விளக்குவதைப் பார்க்க, காட்டு என்று சொல்லுங்கள்.')] : []
      setThinking(false)
      conversation.say([{ text: reply.speech, language }, ...follow])
      if (toTeacher) void sendToTeacher(question, 'unanswered')
    } catch {
      setThinking(false)
      const sorry = phrase('Sorry, I could not answer that just now. Please ask again.', 'மன்னிக்கவும், இப்போது பதில் சொல்ல முடியவில்லை. மீண்டும் கேளுங்கள்.')
      addTurn({ role: 'tutor', text: sorry.text })
      conversation.say([sorry])
    }
  }

  function handleUtterance(text: string) {
    setHeard('')
    if (followUp.handle(text, conversation)) return
    // The tutor offered to explain a skipped step, and the student agreed.
    if (offer && agreeing.test(normalize(text))) {
      explainGap(offer)
      return
    }
    const command = parseVoiceCommand(text)
    switch (command?.kind) {
      case 'stop':
        conversation.stop([phrase('Okay, I have stopped listening. Pause the video any time to ask again.', 'சரி, கேட்பதை நிறுத்திவிட்டேன். மீண்டும் கேட்க எப்போது வேண்டுமானாலும் வீடியோவை நிறுத்துங்கள்.')])
        return
      case 'language':
        if (command.language !== language) onLanguage(command.language)
        conversation.sayAfterUpdate([command.language === 'ta'
          ? { text: 'இனி தமிழில் பேசலாம். உங்கள் கேள்வியைக் கேளுங்கள்.', language: 'ta' }
          : { text: 'Now speaking English. Ask your question.', language: 'en' }])
        return
      case 'library':
        handsFreeHandoff.active = true
        onReturn()
        return
      case 'repeat':
        conversation.say(conversation.lastSaid() ?? greeting())
        return
      case 'help':
        conversation.say(help())
        return
      case 'recording':
        playClip()
        return
      case 'teacher': {
        const last = [...turns].reverse().find((turn) => turn.role === 'tutor' && turn.question)
        if (!canAskTeacher) conversation.say([phrase('Students can send their questions to their teacher from here.', 'மாணவர்கள் இங்கிருந்து தங்கள் கேள்விகளை ஆசிரியருக்கு அனுப்பலாம்.')])
        else if (!last?.question) conversation.say([phrase('Ask your question first. Then say ask my teacher to send it.', 'முதலில் உங்கள் கேள்வியைக் கேளுங்கள். பிறகு அதை அனுப்ப ‘ஆசிரியரிடம் கேள்’ என்று சொல்லுங்கள்.')])
        else {
          void sendToTeacher(last.question, 'student', last.reply && !last.reply.unanswered ? last.reply.display || last.reply.speech : undefined)
          conversation.say([sendingPhrase()])
        }
        return
      }
      case 'gaps':
        conversation.say(gapsSpeech())
        return
      case 'answers':
        if (doubts?.enabled) {
          const own = doubts.doubts.filter((doubt) => doubt.lessonId === lesson.id)
          followUp.readAnswers(own.length ? own : doubts.doubts, conversation)
          return
        }
        break
      case 'followUp':
        if (doubts?.enabled) {
          followUp.start(conversation)
          return
        }
        break
      case 'next':
      case 'previous':
      case 'first':
        goToSection(command.kind)
        return
      case 'describe':
        if (current?.board) {
          conversation.say([phrase(`On the board: ${current.board}`, `பலகையில்: ${current.board}`)])
          return
        }
    }
    void ask(text)
  }

  function onPause() {
    setPlaying(false)
    if (quietPause.current) {
      quietPause.current = false
      return
    }
    const element = video.current
    const ended = Boolean(element?.ended)
    const at = Math.round((element?.currentTime ?? 0) * 1000)
    const prompt = ended
      ? phrase('That is the end of the class. Ask me anything about it, or say quiz me.', 'வகுப்பு முடிந்தது. எதை வேண்டுமானாலும் கேளுங்கள், அல்லது என்னைச் சோதி என்று சொல்லுங்கள்.')
      : phrase(`Paused at ${spokenClock(at, 'en')}. What would you like to ask?`, `${spokenClock(at, 'ta')}-இல் நிறுத்தியுள்ளேன். என்ன கேட்க வேண்டும்?`)
    // Pausing just after a skipped step: offer to explain it.
    const parts: SpeechPart[] = !ended && offer ? [
      phrase(`Paused at ${spokenClock(at, 'en')}. Your teacher skipped a step here:`, `${spokenClock(at, 'ta')}-இல் நிறுத்தியுள்ளேன். ஆசிரியர் இங்கே ஒரு படியை விளக்காமல் விட்டுவிட்டார்:`),
      { text: gapText(offer) + '.', language: gapLanguage(offer) },
      phrase('Say explain it, or ask your question.', '‘விளக்கு’ என்று சொல்லுங்கள், அல்லது உங்கள் கேள்வியைக் கேளுங்கள்.'),
    ] : [prompt]
    // Pausing is a raised hand: start the conversation if it is not already on.
    if (conversation.talking) conversation.say(parts)
    else if (voice.canListen) conversation.start(parts)
  }

  function onTimeUpdate() {
    const element = video.current
    if (!element) return
    const now = element.currentTime
    // Count only time spent playing. A jump of more than two seconds is a seek, not watching.
    const previous = watchedUpTo.current
    if (!element.paused && previous !== null && now > previous && now - previous < 2) record.progress((now - previous) * 1000, now * 1000)
    watchedUpTo.current = element.paused ? null : now
    if (Math.floor(now) !== second) setSecond(Math.floor(now))
    // The class reached a step the teacher skipped: offer to explain it, once. The offer goes when the video moves on.
    const ms = now * 1000
    if (offer && offer.at !== null && (ms < offer.at || ms - offer.at >= offerWindowMs)) setOffer(null)
    if (!element.paused) {
      const reached = gaps.find((gap) => gap.at !== null && gap.at <= ms && ms - gap.at < offerWindowMs && !offered.current.has(gap))
      if (reached) {
        offered.current.add(reached)
        setOffer(reached)
      }
    }
    if (clipEnd.current !== null && now * 1000 >= clipEnd.current) {
      clipEnd.current = null
      element.pause()
    }
  }

  function submitTyped(event: FormEvent) {
    event.preventDefault()
    const question = typed.trim()
    if (!question || thinking) return
    setTyped('')
    void ask(question)
  }

  const state = thinking ? 'thinking' : playing ? 'playing' : conversation.talking ? voice.voiceState : 'off'
  const status = {
    off: t('Press Start talking, or pause the video, and just ask.', 'பேசத் தொடங்கு என்பதை அழுத்துங்கள், அல்லது வீடியோவை நிறுத்தி நேரடியாகக் கேளுங்கள்.'),
    idle: t('Getting ready…', 'தயாராகிறது…'),
    listening: t('Listening… ask your question', 'கேட்கிறேன்… உங்கள் கேள்வியைக் கேளுங்கள்'),
    speaking: t('Speaking…', 'பேசுகிறேன்…'),
    thinking: t('Checking the class video…', 'வகுப்பு வீடியோவைப் பார்க்கிறேன்…'),
    playing: t('Playing the class. Pause it to ask a question.', 'வகுப்பு ஓடுகிறது. கேள்வி கேட்க நிறுத்துங்கள்.'),
  }[state]
  const poster = lesson.frames[0] ? frameUrl(lesson.id, lesson.frames[0].id) : undefined
  const board = frameAt(lesson.frames, second * 1000)

  return (
    <section className="vl-page" lang={language}>
      <div className="vl-top">
        <button type="button" className="vl-back" onClick={() => onReturn()}><ArrowLeft size={16} />{t('Library', 'நூலகம்')}</button>
        <LanguageSwitch value={language} onChange={onLanguage} />
      </div>
      <div className="vl-heading">
        <span className="vl-kicker"><Video size={14} />{t('Class video', 'வகுப்பு வீடியோ')} · {lesson.subject}</span>
        <h1>{lesson.title}</h1>
        <p className="vl-meta"><span><Clock3 size={14} />{clock(lesson.durationMs)}</span>{sections.length > 0 && <span><ListVideo size={14} />{sections.length} {t('parts', 'பகுதிகள்')}</span>}</p>
      </div>
      <div className="vl-grid">
        <div className="vl-stage">
          <div className="vl-player">
            <video ref={video} src={videoUrl(lesson.id)} poster={poster} controls preload="metadata" playsInline
              onPlay={() => { voice.stopVoice(); setPlaying(true) }} onPause={onPause} onTimeUpdate={onTimeUpdate}
              onSeeked={() => setSecond(Math.floor(video.current?.currentTime ?? 0))} />
          </div>
          {current && <p className="vl-now"><strong>{t('Now', 'இப்போது')}:</strong> {tamil ? current.titleTa : current.title}{current.board && <span className="vl-board-text">{current.board}</span>}</p>}
          {offer && (
            <div className="vl-gap-offer" role="status">
              <Lightbulb size={20} aria-hidden="true" />
              <div>
                <strong>{t('Your teacher skipped a step here', 'ஆசிரியர் இங்கே ஒரு படியை விளக்காமல் விட்டுவிட்டார்')}</strong>
                <p lang={gapLanguage(offer)}>{gapText(offer)}</p>
              </div>
              <div className="vl-gap-actions">
                <button type="button" className="vl-gap-explain" disabled={thinking} onClick={() => explainGap(offer)}><Sparkles size={15} />{t('Explain this', 'இதை விளக்கு')}</button>
                <button type="button" className="vl-gap-later" onClick={() => setOffer(null)}>{t('Not now', 'இப்போது வேண்டாம்')}</button>
              </div>
            </div>
          )}
        </div>

        <aside className="vl-tutor" aria-label={t('Voice tutor', 'குரல் ஆசிரியர்')}>
          <div className={'sw-talk vl-talk sw-talk-' + (state === 'off' ? 'off' : state)}>
            {voice.canListen ? (
              <button type="button" className="sw-talk-button vl-talk-button" aria-pressed={conversation.talking} onClick={() => {
                if (conversation.talking) conversation.stop()
                else {
                  setHeard('')
                  conversation.start(turns.length ? [phrase('I am listening.', 'கேட்கிறேன்.')] : greeting())
                }
              }}>
                <span className="sw-talk-icon" aria-hidden="true">{conversation.talking ? <Square size={18} /> : <Mic size={24} />}</span>
                <span>{conversation.talking ? t('Stop talking', 'உரையாடலை நிறுத்து') : t('Start talking', 'பேசத் தொடங்கு')}</span>
              </button>
            ) : <p className="vl-warning">{t('Voice needs Chrome or Edge. Type your question below.', 'குரலுக்கு Chrome அல்லது Edge தேவை. கீழே தட்டச்சு செய்யுங்கள்.')}</p>}
            <p className="sw-talk-status" role="status">{status}{heard && state === 'listening' && <span className="sw-talk-heard">“{heard}”</span>}</p>
            {voice.voiceMessage && <p className="sw-talk-status">{voice.voiceMessage}</p>}
          </div>
          {voice.canListen && <VoiceFollowUpCard followUp={followUp} talk={conversation} talking={conversation.talking} language={language} />}

          <ol className="vl-log" ref={log} aria-live="polite">
            {turns.length === 0 && <li className="vl-empty"><Sparkles size={18} />{t('Your conversation appears here. Answers are spoken aloud.', 'உங்கள் உரையாடல் இங்கே தோன்றும். பதில்கள் குரலில் சொல்லப்படும்.')}</li>}
            {turns.map((turn) => (
              <li key={turn.id} className={'vl-turn vl-from-' + turn.role}>
                {turn.reply && <span className={'vl-source vl-source-' + turn.reply.source}>
                  {turn.reply.fromTeacher ? teacherLabels[turn.reply.fromTeacher][language] : sourceLabels[turn.reply.source][language]}</span>}
                <p>{turn.text}</p>
                {turn.reply && turn.reply.momentMs !== null && (
                  <button type="button" className="vl-moment" onClick={() => { lastMoment.current = turn.reply!.momentMs; playClip(turn.reply!.momentMs) }}>
                    <Play size={13} fill="currentColor" />{t('Watch at', 'பார்க்க')} {clock(turn.reply.momentMs)}
                  </button>
                )}
                {turn.question && canAskTeacher && (sent[turn.question]
                  ? <SentNotice sent={sent[turn.question]} language={language} onRetry={() => void sendToTeacher(turn.question!, sent[turn.question!].reason, sent[turn.question!].aiAnswer)} />
                  : <button type="button" className="mq-ask" onClick={() => void sendToTeacher(turn.question!, 'student',
                    turn.reply && !turn.reply.unanswered && !turn.reply.fromTeacher ? turn.reply.display || turn.reply.speech : undefined)}>
                    <Send size={14} />{t('Still unsure? Ask my teacher', 'புரியவில்லையா? ஆசிரியரிடம் கேள்')}
                  </button>)}
              </li>
            ))}
            {thinking && <li className="vl-turn vl-from-tutor vl-thinking"><LoaderCircle size={16} />{t('Checking the class video…', 'வகுப்பு வீடியோவைப் பார்க்கிறேன்…')}</li>}
          </ol>

          {questions.length > 0 && (
            <div className="vl-try">
              <p>{t('Try saying', 'இப்படிக் கேட்கலாம்')}</p>
              {questions.map((question) => <button key={question} type="button" disabled={thinking} onClick={() => void ask(question)}>“{question}”</button>)}
            </div>
          )}

          <details className="vl-type">
            <summary>{t('Type instead', 'தட்டச்சு செய்ய')}</summary>
            <form onSubmit={submitTyped}>
              <input value={typed} onChange={(event) => setTyped(event.target.value)} maxLength={1000}
                aria-label={t('Type your question', 'உங்கள் கேள்வியைத் தட்டச்சு செய்யுங்கள்')} placeholder={t('Type your question…', 'உங்கள் கேள்வி…')} />
              <button type="submit" disabled={!typed.trim() || thinking} aria-label={t('Ask', 'கேள்')}><ArrowUp size={17} /></button>
            </form>
          </details>
          {aiOn === false && <p className="vl-notice">{t('This server answers by quoting the teacher. AI explanations are switched off.', 'இந்தச் சர்வர் ஆசிரியரின் சொற்களை மட்டும் சொல்கிறது. AI விளக்கங்கள் அணைக்கப்பட்டுள்ளன.')}</p>}
        </aside>

        <div className="vl-main">
          {doubts?.enabled && <MyQuestions doubts={doubts.doubts} language={language} lessonId={lesson.id} speakingId={reader.speakingId}
            onListen={voice.canSpeak ? reader.listen : undefined} onStop={reader.stop} onWithdraw={doubts.withdraw} onSeen={(ids) => void doubts.markSeen(ids)}
            onFollowUp={doubts.send} voice={voice} pauseConversation={() => { if (conversation.isActive()) conversation.stop() }} />}
          {notes && <section className="vl-card"><h2><BookOpenText size={18} />{t('What this class is about', 'இந்த வகுப்பு எதைப் பற்றியது')}</h2><p>{tamil ? notes.summaryTa : notes.summary}</p></section>}
          {gaps.length > 0 && (
            <section className="vl-card vl-gaps" aria-labelledby="vl-gaps-title">
              <h2 id="vl-gaps-title"><Lightbulb size={18} />{t('Steps your teacher skipped', 'ஆசிரியர் விளக்காமல் விட்ட படிகள்')}</h2>
              <p className="vl-gaps-intro">{t('KuralVizhi noticed these while watching the class. Ask it to explain any of them, or say “what did my teacher skip?”.',
                'வகுப்பைப் பார்க்கும்போது குரல்விழி இவற்றைக் கவனித்தது. எதையும் விளக்கச் சொல்லலாம், அல்லது “விடுபட்ட படிகள்” என்று சொல்லுங்கள்.')}</p>
              <ol>
                {gaps.map((gap, index) => (
                  <li key={index}>
                    {gap.at !== null
                      ? <button type="button" className="vl-gap-time" aria-label={t(`Watch from ${clock(gap.at)}`, `${clock(gap.at)} இலிருந்து பார்`)}
                        onClick={() => { lastMoment.current = gap.at; seek(gap.at!) }}>{clock(gap.at)}</button>
                      : <span className="vl-gap-time vl-gap-whole">{t('Whole class', 'முழு வகுப்பு')}</span>}
                    <span className="vl-gap-text" lang={gapLanguage(gap)}>{gapText(gap)}</span>
                    <button type="button" className="vl-gap-explain" disabled={thinking} onClick={() => explainGap(gap)}
                      aria-label={t(`Explain: ${gap.text}`, `விளக்கு: ${gapText(gap)}`)}><Sparkles size={14} />{t('Explain this', 'இதை விளக்கு')}</button>
                  </li>
                ))}
              </ol>
            </section>
          )}
          {sections.length > 0 && (
            <section className="vl-card">
              <h2><ListVideo size={18} />{t('Parts of the class', 'வகுப்பின் பகுதிகள்')}</h2>
              <ol className="vl-sections">
                {sections.map((part, index) => (
                  <li key={index}>
                    <button type="button" aria-current={part === current ? 'true' : undefined} onClick={() => { lastMoment.current = part.start; seek(part.start) }}>
                      {part.frameId && <img src={frameUrl(lesson.id, part.frameId)} alt="" loading="lazy" />}
                      <span><b>{clock(part.start)}</b>{tamil ? part.titleTa : part.title}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          )}
          {!sections.length && lesson.frames.length > 0 && (
            <section className="vl-card">
              <h2><ListVideo size={18} />{t('Board moments', 'பலகைத் தருணங்கள்')}</h2>
              <ol className="vl-sections">
                {lesson.frames.map((frame) => (
                  <li key={frame.id}><button type="button" aria-current={frame === board ? 'true' : undefined} onClick={() => { lastMoment.current = frame.at; seek(frame.at) }}>
                    <img src={frameUrl(lesson.id, frame.id)} alt="" loading="lazy" /><span><b>{clock(frame.at)}</b>{t('Board', 'பலகை')}</span>
                  </button></li>
                ))}
              </ol>
            </section>
          )}
          {lesson.transcript.length > 0 && (
            <details className="vl-card vl-transcript">
              <summary>{t('What the teacher said', 'ஆசிரியர் சொன்னது')}</summary>
              <ol>
                {lesson.transcript.map((line, index) => (
                  <li key={index}><button type="button" onClick={() => seek(line.start)}>{clock(line.start)}</button><span lang={lesson.language}>{line.text}</span></li>
                ))}
              </ol>
            </details>
          )}
        </div>

      </div>
    </section>
  )
}
