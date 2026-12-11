import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowRight, CheckCircle2, Clock3, LoaderCircle, MessageCircleQuestion, Send, Square, Volume2, X } from 'lucide-react'
import { textLanguage, type DoubtView, type Language, type NewDoubt } from '../core'
import { doubtsChanged, listDoubts, markDoubtsSeen, onDoubtsChanged, sendDoubt, withdrawDoubt } from '../schoolApi'
import type { SpeechPart } from './useLessonVoice'
import { demoTitle } from './tamilDemo'
import './myQuestions.css'

/** A student's questions for their teachers. New answers arrive while a page is open. */
export function useMyDoubts(enabled: boolean) {
  const [doubts, setDoubts] = useState<DoubtView[]>([])

  const reload = useCallback(() => {
    if (enabled) listDoubts().then(setDoubts).catch(() => undefined)
  }, [enabled])

  useEffect(() => {
    if (!enabled) return
    reload()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') reload() }, 20000)
    // Coming back to the tab shows any answer that arrived meanwhile.
    const returned = () => { if (document.visibilityState === 'visible') reload() }
    document.addEventListener('visibilitychange', returned)
    const stop = onDoubtsChanged(reload)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', returned)
      stop()
    }
  }, [enabled, reload])

  return {
    enabled,
    doubts,
    reload,
    /** Sends a question to the student's teachers. Asking the same question again returns the waiting one. */
    async send(doubt: NewDoubt): Promise<DoubtView> {
      const sent = await sendDoubt(doubt)
      setDoubts((items) => [sent, ...items.filter((item) => item.id !== sent.id)])
      doubtsChanged()
      return sent
    },
    async withdraw(id: string) {
      await withdrawDoubt(id)
      setDoubts((items) => items.filter((item) => item.id !== id))
      doubtsChanged()
    },
    async markSeen(ids: string[]) {
      if (!ids.length) return
      await markDoubtsSeen(ids).catch(() => undefined)
      const seenAt = new Date().toISOString()
      setDoubts((items) => items.map((item) => (ids.includes(item.id) && !item.seenAt ? { ...item, seenAt } : item)))
      doubtsChanged()
    },
  }
}

export type MyDoubts = ReturnType<typeof useMyDoubts>

/** The teachers a question goes to, such as "Kavitha Raman", or "your teacher" when nobody is assigned. */
export function teachersOf(doubt: Pick<DoubtView, 'teachers'>, tamil: boolean): string {
  const names = doubt.teachers.map((teacher) => (tamil ? teacher.nameTa : teacher.name))
  if (!names.length) return tamil ? 'உங்கள் ஆசிரியர்' : 'your teacher'
  return names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + (tamil ? ' அல்லது ' : ' or ') + names[names.length - 1]
}

/** A question on its way to the teacher, shown under the answer that prompted it. */
export interface SentQuestion {
  question: string
  reason: 'unanswered' | 'student'
  state: 'sending' | 'sent' | 'failed'
  /** KuralVizhi's explanation, sent along so the teacher can check it. */
  aiAnswer?: string
  doubt?: DoubtView
  error?: string
}

/** The line under an answer: sending, sent to the named teacher, or failed with a retry. */
export function SentNotice({ sent, language, onRetry }: { sent: SentQuestion; language: Language; onRetry: () => void }) {
  const tamil = language === 'ta'
  if (sent.state === 'failed') {
    return (
      <p className="mq-sent mq-failed" role="alert"><AlertTriangle size={16} />
        <span>{sent.error || (tamil ? 'கேள்வியை ஆசிரியருக்கு அனுப்ப முடியவில்லை.' : 'Your question could not be sent to your teacher.')}</span>
        <button type="button" className="mq-button" onClick={onRetry}>{tamil ? 'மீண்டும் முயல்' : 'Try again'}</button>
      </p>
    )
  }
  return (
    <p className="mq-sent" role="status">
      {sent.state === 'sending' || !sent.doubt ? <LoaderCircle size={16} /> : <Send size={16} />}
      <span>{sent.state === 'sending' || !sent.doubt
        ? (tamil ? 'உங்கள் கேள்வியை ஆசிரியருக்கு அனுப்புகிறது…' : 'Sending your question to your teacher…')
        : sent.aiAnswer
          ? (tamil ? `${teachersOf(sent.doubt, true)} அவர்களும் உங்கள் கேள்வியையும் இந்த விளக்கத்தையும் பார்த்து, சரிபார்ப்பார். அவரது பதில் இந்தப் பக்கத்திலும் உங்கள் பாடங்கள் பக்கத்திலும் தோன்றும்.`
            : `${capitalised(teachersOf(sent.doubt, false))} will also see your question and this explanation, and can check it. Their reply will appear on this page and on your lessons page.`)
          : tamil ? `${teachersOf(sent.doubt, true)} அவர்களுக்கு உங்கள் கேள்வி அனுப்பப்பட்டது. பதில் இந்தப் பக்கத்திலும் உங்கள் பாடங்கள் பக்கத்திலும் தோன்றும்.`
            : `Sent to ${teachersOf(sent.doubt, false)}. The answer will appear on this page and on your lessons page.`}</span>
    </p>
  )
}

const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** The teacher's reply, read aloud in the student's language. The question and answer keep their own language. */
export function answerSpeech(doubt: DoubtView, language: Language): SpeechPart[] {
  const tamil = language === 'ta'
  const teacher = (tamil ? doubt.teacherNameTa : doubt.teacherName) ?? (tamil ? 'உங்கள் ஆசிரியர்' : 'Your teacher')
  const question: SpeechPart = { text: doubt.question, language: doubt.language }
  if (doubt.status === 'answered' && doubt.confirmed) {
    return [
      { text: tamil ? `${teacher} குரல்விழியின் விளக்கத்தைச் சரிபார்த்து, அது சரி என்று உறுதிசெய்துள்ளார். நீங்கள் கேட்டது:` : `${teacher} checked KuralVizhi's explanation and confirmed it. You asked:`, language },
      question,
      { text: tamil ? 'விளக்கம்:' : 'The explanation:', language },
      { text: doubt.answer ?? '', language: textLanguage(doubt.answer ?? '') },
    ]
  }
  if (doubt.status === 'closed') {
    return [{ text: tamil ? `${teacher} இந்தக் கேள்வியைப் பதில் இல்லாமல் மூடிவிட்டார்:` : `${teacher} closed this question without an answer:`, language }, question]
  }
  if (doubt.status === 'open') {
    return [{ text: tamil ? 'இந்தக் கேள்வி இன்னும் ஆசிரியரின் பதிலுக்காகக் காத்திருக்கிறது:' : 'This question is still waiting for your teacher:', language }, question]
  }
  return [
    { text: tamil ? `${teacher} உங்கள் கேள்விக்குப் பதில் அளித்துள்ளார். நீங்கள் கேட்டது:` : `${teacher} answered your question. You asked:`, language },
    question,
    { text: tamil ? 'பதில்:' : 'The answer:', language },
    { text: doubt.answer ?? '', language: textLanguage(doubt.answer ?? '') },
  ]
}

/** Reads one answer aloud, and knows which answer is being read so that its button can stop it. */
export function useAnswerReader(conversation: { say(parts: SpeechPart[]): void; lastSaid(): SpeechPart[] | null },
  voice: { voiceState: string; stopVoice(): void }, language: Language) {
  const reading = useRef<{ id: string; parts: SpeechPart[] } | null>(null)
  const current = reading.current
  return {
    speakingId: voice.voiceState === 'speaking' && current && conversation.lastSaid() === current.parts ? current.id : null,
    listen(doubt: DoubtView) {
      const parts = answerSpeech(doubt, language)
      reading.current = { id: doubt.id, parts }
      conversation.say(parts)
    },
    stop: () => voice.stopVoice(),
  }
}

/** What to say when the student asks for their answers by voice. */
export function answersSpeech(doubts: DoubtView[], language: Language): SpeechPart[] {
  const tamil = language === 'ta'
  const replied = doubts.filter((doubt) => doubt.status !== 'open').slice(0, 3)
  const waiting = doubts.filter((doubt) => doubt.status === 'open').length
  if (!doubts.length) {
    return [{ text: tamil ? 'நீங்கள் இன்னும் ஆசிரியருக்குக் கேள்வி எதுவும் அனுப்பவில்லை. ஒரு கேள்வியைக் கேட்டபின் ‘ஆசிரியரிடம் கேள்’ என்று சொல்லுங்கள்.'
      : 'You have not sent any questions to your teachers yet. After asking a question, say ask my teacher.', language }]
  }
  const parts = replied.flatMap((doubt) => answerSpeech(doubt, language))
  if (waiting) {
    parts.push({ text: tamil ? `${waiting} கேள்விகள் இன்னும் பதிலுக்காகக் காத்திருக்கின்றன.` : `${waiting} ${waiting === 1 ? 'question is' : 'questions are'} still waiting for an answer.`, language })
  }
  return parts
}

function ago(iso: string, tamil: boolean): string {
  const format = new Intl.RelativeTimeFormat(tamil ? 'ta' : 'en', { numeric: 'auto' })
  const minutes = Math.round((Date.parse(iso) - Date.now()) / 60000)
  if (Math.abs(minutes) < 60) return Math.abs(minutes) < 1 ? (tamil ? 'இப்போது' : 'just now') : format.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  return Math.abs(hours) < 24 ? format.format(hours, 'hour') : format.format(Math.round(hours / 24), 'day')
}

/**
 * The student's questions and their teachers' answers. Answers are marked as seen once shown,
 * but keep their "new" label until the student leaves the page.
 */
export default function MyQuestions({ doubts, language, lessonId, speakingId, onListen, onStop, onWithdraw, onSeen, onOpenLesson }: {
  doubts: DoubtView[]
  language: Language
  /** Shows only the questions about this lesson. */
  lessonId?: string
  speakingId?: string | null
  onListen?: (doubt: DoubtView) => void
  onStop?: () => void
  onWithdraw: (id: string) => Promise<void>
  onSeen: (ids: string[]) => void
  onOpenLesson?: (id: string) => void
}) {
  const tamil = language === 'ta'
  const t = (en: string, ta: string) => (tamil ? ta : en)
  const fresh = useRef(new Set<string>())
  const [all, setAll] = useState(false)
  const [problem, setProblem] = useState('')
  const shown = doubts.filter((doubt) => !lessonId || doubt.lessonId === lessonId)
  const unseen = shown.filter((doubt) => doubt.status !== 'open' && !doubt.seenAt).map((doubt) => doubt.id)
  for (const id of unseen) fresh.current.add(id)
  const unseenKey = unseen.join(' ')

  useEffect(() => {
    if (!unseenKey) return
    // A short look counts as seeing the answer.
    const timer = window.setTimeout(() => onSeen(unseenKey.split(' ')), 1500)
    return () => window.clearTimeout(timer)
  }, [unseenKey]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!shown.length) return null
  // New answers first, then questions still waiting, then older answers. Three are shown until the student asks for all.
  const rank = (doubt: DoubtView) => (fresh.current.has(doubt.id) ? 0 : doubt.status === 'open' ? 1 : 2)
  const ordered = [...shown].sort((a, b) => rank(a) - rank(b) || (b.answeredAt ?? b.askedAt).localeCompare(a.answeredAt ?? a.askedAt))
  const visible = all ? ordered : ordered.slice(0, 3)
  const newCount = ordered.filter((doubt) => fresh.current.has(doubt.id)).length

  return (
    <section className="mq-panel" aria-labelledby={'mq-title-' + (lessonId ?? 'all')} lang={language}>
      <h2 id={'mq-title-' + (lessonId ?? 'all')}>
        <MessageCircleQuestion size={18} />
        {lessonId ? t('Your questions to the teacher', 'ஆசிரியருக்கான உங்கள் கேள்விகள்') : t('Your questions to teachers', 'ஆசிரியர்களுக்கான உங்கள் கேள்விகள்')}
        {newCount > 0 && <span className="mq-count">{tamil ? `${newCount} புதிய பதில்` : `${newCount} new ${newCount === 1 ? 'answer' : 'answers'}`}</span>}
      </h2>
      {problem && <p className="mq-problem" role="alert">{problem}</p>}
      <ol className="mq-list">
        {visible.map((doubt) => {
          const isNew = fresh.current.has(doubt.id)
          const teacher = (tamil ? doubt.teacherNameTa : doubt.teacherName) ?? teachersOf(doubt, tamil)
          return (
            <li key={doubt.id} className={'mq-item mq-' + doubt.status + (isNew ? ' mq-new' : '')}>
              <div className="mq-top">
                <span className="mq-status">
                  {doubt.status === 'open' ? <Clock3 size={14} /> : <CheckCircle2 size={14} />}
                  {doubt.status === 'open' ? t(`Waiting for ${teachersOf(doubt, false)}`, `${teachersOf(doubt, true)} பதிலுக்காகக் காத்திருக்கிறது`)
                    : doubt.status === 'closed' ? t('Closed by your teacher', 'ஆசிரியர் மூடிவிட்டார்')
                      : doubt.confirmed ? (isNew ? t('New · checked by your teacher', 'புதிது · ஆசிரியர் சரிபார்த்தார்') : t('Checked by your teacher', 'ஆசிரியர் சரிபார்த்தார்'))
                        : isNew ? t('New answer', 'புதிய பதில்') : t('Answered', 'பதில் கிடைத்தது')}
                </span>
                {!lessonId && <span className="mq-lesson">{demoTitle({ id: doubt.lessonId, title: doubt.lessonTitle }, tamil)}</span>}
              </div>
              <p className="mq-question" lang={doubt.language}>“{doubt.question}”</p>
              {doubt.status === 'open' && doubt.aiAnswer && (
                <div className="mq-answer mq-ai">
                  <span>{t('KuralVizhi explained', 'குரல்விழி விளக்கியது')}</span>
                  <p lang={textLanguage(doubt.aiAnswer)}>{doubt.aiAnswer}</p>
                </div>
              )}
              {doubt.status === 'answered' && (
                <div className="mq-answer">
                  <span>{doubt.confirmed
                    ? t(`${teacher} checked KuralVizhi's explanation · ${ago(doubt.answeredAt ?? doubt.askedAt, false)}`, `${teacher} குரல்விழியின் விளக்கத்தைச் சரிபார்த்தார் · ${ago(doubt.answeredAt ?? doubt.askedAt, true)}`)
                    : tamil ? `${teacher} · ${ago(doubt.answeredAt ?? doubt.askedAt, true)}` : `${teacher} · ${ago(doubt.answeredAt ?? doubt.askedAt, false)}`}</span>
                  <p lang={textLanguage(doubt.answer ?? '')}>{doubt.answer}</p>
                </div>
              )}
              <div className="mq-actions">
                {doubt.status !== 'open' && onListen && (speakingId === doubt.id
                  ? <button type="button" className="mq-button" onClick={onStop}><Square size={14} />{t('Stop', 'நிறுத்து')}</button>
                  : <button type="button" className="mq-button" onClick={() => onListen(doubt)}
                    aria-label={t(`Listen to the answer to: ${doubt.question}`, `பதிலைக் கேளுங்கள்: ${doubt.question}`)}><Volume2 size={15} />{t('Listen', 'கேளுங்கள்')}</button>)}
                {!lessonId && onOpenLesson && (
                  <button type="button" className="mq-button" onClick={() => onOpenLesson(doubt.lessonId)}>{t('Open lesson', 'பாடத்தைத் திற')}<ArrowRight size={14} /></button>
                )}
                {doubt.status === 'open' && (
                  <button type="button" className="mq-button mq-quiet" onClick={() => {
                    setProblem('')
                    onWithdraw(doubt.id).catch((error) => setProblem(error instanceof Error ? error.message : t('Could not withdraw the question.', 'கேள்வியைத் திரும்பப் பெற முடியவில்லை.')))
                  }} aria-label={t(`Withdraw the question: ${doubt.question}`, `கேள்வியைத் திரும்பப் பெறு: ${doubt.question}`)}><X size={14} />{t('Withdraw', 'திரும்பப் பெறு')}</button>
                )}
              </div>
            </li>
          )
        })}
      </ol>
      {ordered.length > 3 && (
        <button type="button" className="mq-more" onClick={() => setAll((value) => !value)}>
          {all ? t('Show fewer', 'குறைவாகக் காட்டு') : t(`Show all ${ordered.length}`, `அனைத்தையும் காட்டு (${ordered.length})`)}
        </button>
      )}
    </section>
  )
}
