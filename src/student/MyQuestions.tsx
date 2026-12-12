import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowRight, CheckCircle2, Clock3, LoaderCircle, MessageCirclePlus, MessageCircleQuestion, Mic, Send, Square, Volume2, X } from 'lucide-react'
import { conversations, textLanguage, type DoubtView, type Language, type NewDoubt } from '../core'
import { doubtsChanged, listDoubts, markDoubtsSeen, onDoubtsChanged, sendDoubt, withdrawDoubt } from '../schoolApi'
import { localMessage } from '../i18n'
import type { ListenHandlers, SpeechPart } from './useLessonVoice'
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
    { text: tamil ? `${teacher} உங்கள் ${doubt.followUpOf ? 'தொடர் ' : ''}கேள்விக்குப் பதில் அளித்துள்ளார். நீங்கள் கேட்டது:`
      : `${teacher} answered your ${doubt.followUpOf ? 'follow-up question' : 'question'}. You asked:`, language },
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

/** The page's voice, so that a student can speak a follow-up question. */
export interface FollowUpVoice {
  canListen: boolean
  voiceState: string
  listen(handlers: ListenHandlers): void
  stopVoice(): void
}

/**
 * The student's conversations with their teachers: each question, the teacher's reply, and any follow-up the student
 * asked after it, spoken or typed. Answers are marked as seen once shown, but keep their "new" label until the
 * student leaves the page.
 */
export default function MyQuestions({ doubts, language, lessonId, speakingId, onListen, onStop, onWithdraw, onSeen, onOpenLesson, onFollowUp, voice, pauseConversation }: {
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
  /** Sends a follow-up question to the teachers, in the same conversation. */
  onFollowUp?: (doubt: NewDoubt) => Promise<unknown>
  voice?: FollowUpVoice
  /** Stops the page's hands-free conversation before the student speaks a follow-up. */
  pauseConversation?: () => void
}) {
  const tamil = language === 'ta'
  const t = (en: string, ta: string) => (tamil ? ta : en)
  const fresh = useRef(new Set<string>())
  const [all, setAll] = useState(false)
  const [problem, setProblem] = useState('')
  // The follow-up being written, under the latest question of its conversation.
  const [composing, setComposing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [listeningFor, setListeningFor] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  // A line under one conversation: the follow-up was sent, or something went wrong.
  const [note, setNote] = useState<{ id: string; text: string; problem?: boolean } | null>(null)
  const shown = doubts.filter((doubt) => !lessonId || doubt.lessonId === lessonId)
  const unseen = shown.filter((doubt) => doubt.status !== 'open' && !doubt.seenAt).map((doubt) => doubt.id)
  for (const id of unseen) fresh.current.add(id)
  const unseenKey = unseen.join(' ')
  const voiceState = voice?.voiceState

  useEffect(() => {
    if (!unseenKey) return
    // A short look counts as seeing the answer.
    const timer = window.setTimeout(() => onSeen(unseenKey.split(' ')), 1500)
    return () => window.clearTimeout(timer)
  }, [unseenKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Listening for a follow-up ends when the microphone closes, however it closed.
  useEffect(() => {
    if (voiceState !== 'listening') setListeningFor(null)
  }, [voiceState])

  if (!shown.length) return null
  const lastOf = (thread: DoubtView[]) => thread[thread.length - 1]
  const touched = (thread: DoubtView[]) => thread.reduce((latest, doubt) => {
    const at = doubt.answeredAt ?? doubt.askedAt
    return at > latest ? at : latest
  }, '')
  // New answers first, then questions still waiting, then older answers. Three conversations are shown until the student asks for all.
  const rank = (thread: DoubtView[]) => (thread.some((doubt) => fresh.current.has(doubt.id)) ? 0 : lastOf(thread).status === 'open' ? 1 : 2)
  const ordered = conversations(shown).sort((a, b) => rank(a) - rank(b) || touched(b).localeCompare(touched(a)))
  const visible = all ? ordered : ordered.slice(0, 3)
  const newCount = shown.filter((doubt) => fresh.current.has(doubt.id)).length
  /** The teacher who replied, or the teachers a question goes to. */
  const teacherOf = (doubt: DoubtView, inTamil: boolean) => (inTamil ? doubt.teacherNameTa : doubt.teacherName) ?? teachersOf(doubt, inTamil)

  function listenFor(latest: DoubtView, threadId: string) {
    if (!voice?.canListen) return
    pauseConversation?.()
    setNote(null)
    setListeningFor(latest.id)
    // The words appear in the box while the student speaks. Speaking again replaces them.
    voice.listen({
      onText: setDraft,
      onFinal: setDraft,
      onSilence: () => setNote({ id: threadId, problem: true, text: t('I did not hear anything. Choose Speak and ask again, or type your question.',
        'எதுவும் கேட்கவில்லை. ‘பேசுங்கள்’ என்பதைத் தேர்ந்தெடுத்து மீண்டும் கேளுங்கள், அல்லது கேள்வியைத் தட்டச்சு செய்யுங்கள்.') }),
      onFailure: () => setNote({ id: threadId, problem: true, text: t('The microphone could not be used. Type your question instead.',
        'மைக்ரோஃபோனைப் பயன்படுத்த முடியவில்லை. கேள்வியைத் தட்டச்சு செய்யுங்கள்.') }),
    })
  }

  function startFollowUp(latest: DoubtView, threadId: string) {
    setComposing(latest.id)
    setDraft('')
    setNote(null)
    // Voice first: where the browser can listen, the microphone opens at once.
    if (voice?.canListen) listenFor(latest, threadId)
  }

  function closeFollowUp() {
    if (listeningFor) voice?.stopVoice()
    setComposing(null)
    setDraft('')
  }

  async function sendFollowUp(latest: DoubtView, threadId: string) {
    const question = draft.trim()
    if (!question || !onFollowUp) return
    setSending(true)
    setNote(null)
    try {
      await onFollowUp({ lessonId: latest.lessonId, question, language: textLanguage(question), reason: 'student', followUpOf: latest.id })
      setComposing(null)
      setDraft('')
      setNote({ id: threadId, text: t(`Sent to ${teacherOf(latest, false)}. The answer will appear here.`, `${teacherOf(latest, true)} அவர்களுக்கு அனுப்பப்பட்டது. பதில் இங்கே தோன்றும்.`) })
    } catch (error) {
      setNote({ id: threadId, problem: true, text: error instanceof Error && error.message ? localMessage(error.message, tamil)
        : t('Your question could not be sent to your teacher.', 'கேள்வியை ஆசிரியருக்கு அனுப்ப முடியவில்லை.') })
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="mq-panel" aria-labelledby={'mq-title-' + (lessonId ?? 'all')} lang={language}>
      <h2 id={'mq-title-' + (lessonId ?? 'all')}>
        <MessageCircleQuestion size={18} />
        {lessonId ? t('Your questions to the teacher', 'ஆசிரியருக்கான உங்கள் கேள்விகள்') : t('Your questions to teachers', 'ஆசிரியர்களுக்கான உங்கள் கேள்விகள்')}
        {newCount > 0 && <span className="mq-count">{tamil ? `${newCount} புதிய பதில்` : `${newCount} new ${newCount === 1 ? 'answer' : 'answers'}`}</span>}
      </h2>
      {problem && <p className="mq-problem" role="alert">{problem}</p>}
      <ol className="mq-list">
        {visible.map((thread) => {
          const first = thread[0]
          const latest = lastOf(thread)
          const isNew = thread.some((doubt) => fresh.current.has(doubt.id))
          // The latest reply, which Listen reads, even while a follow-up waits.
          const replied = [...thread].reverse().find((doubt) => doubt.status !== 'open')
          const asking = composing === latest.id && latest.status !== 'open'
          const listeningHere = listeningFor === latest.id && voiceState === 'listening'
          const shownNote = note?.id === first.id ? note : null
          const fieldId = 'mq-follow-' + latest.id
          return (
            <li key={first.id} className={'mq-item mq-' + latest.status + (isNew ? ' mq-new' : '')}>
              <div className="mq-top">
                <span className="mq-status">
                  {latest.status === 'open' ? <Clock3 size={14} /> : <CheckCircle2 size={14} />}
                  {latest.status === 'open' ? t(`Waiting for ${teachersOf(latest, false)}`, `${teachersOf(latest, true)} பதிலுக்காகக் காத்திருக்கிறது`)
                    : latest.status === 'closed' ? t('Closed by your teacher', 'ஆசிரியர் மூடிவிட்டார்')
                      : latest.confirmed ? (isNew ? t('New · checked by your teacher', 'புதிது · ஆசிரியர் சரிபார்த்தார்') : t('Checked by your teacher', 'ஆசிரியர் சரிபார்த்தார்'))
                        : isNew ? t('New answer', 'புதிய பதில்') : t('Answered', 'பதில் கிடைத்தது')}
                </span>
                {!lessonId && <span className="mq-lesson">{demoTitle({ id: first.lessonId, title: first.lessonTitle }, tamil)}</span>}
              </div>
              {thread.map((doubt, index) => {
                const teacher = teacherOf(doubt, tamil)
                return (
                  <div key={doubt.id} className="mq-turn">
                    {index > 0 && <span className="mq-turn-label">{t('Your follow-up', 'உங்கள் தொடர் கேள்வி')}</span>}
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
                    {doubt.status === 'closed' && doubt !== latest && <p className="mq-turn-note">{t('Closed without an answer', 'பதில் இல்லாமல் மூடப்பட்டது')}</p>}
                  </div>
                )
              })}
              {asking && (
                <form className="mq-follow" onSubmit={(event) => { event.preventDefault(); void sendFollowUp(latest, first.id) }}>
                  <label htmlFor={fieldId}>{t('Your follow-up question', 'உங்கள் தொடர் கேள்வி')}</label>
                  <textarea id={fieldId} rows={2} maxLength={500} value={draft} disabled={sending} lang={draft.trim() ? textLanguage(draft) : language}
                    placeholder={voice?.canListen
                      ? t(`Speak or type your question for ${teacherOf(latest, false)}`, `${teacherOf(latest, true)} அவர்களிடம் கேட்பதைப் பேசுங்கள் அல்லது தட்டச்சு செய்யுங்கள்`)
                      : t(`Type your question for ${teacherOf(latest, false)}`, `${teacherOf(latest, true)} அவர்களிடம் கேட்பதைத் தட்டச்சு செய்யுங்கள்`)}
                    onChange={(event) => setDraft(event.target.value)} />
                  <div className="mq-actions">
                    {voice?.canListen && (listeningHere
                      ? <button type="button" className="mq-button mq-live" aria-pressed="true" onClick={() => voice.stopVoice()}>
                        <span className="mq-dot" aria-hidden="true" />{t('Listening… tap to stop', 'கேட்கிறேன்… நிறுத்தத் தட்டுங்கள்')}</button>
                      : <button type="button" className="mq-button" disabled={sending} onClick={() => listenFor(latest, first.id)}>
                        <Mic size={15} />{draft.trim() ? t('Speak again', 'மீண்டும் பேசுங்கள்') : t('Speak', 'பேசுங்கள்')}</button>)}
                    <button type="submit" className="mq-button mq-send" disabled={!draft.trim() || sending || listeningHere}>
                      {sending ? <LoaderCircle size={15} /> : <Send size={15} />}{t(`Send to ${teacherOf(latest, false)}`, `${teacherOf(latest, true)} அவர்களுக்கு அனுப்பு`)}
                    </button>
                    <button type="button" className="mq-button mq-quiet" onClick={closeFollowUp}>{t('Cancel', 'ரத்துசெய்')}</button>
                  </div>
                </form>
              )}
              {shownNote && <p className={'mq-note' + (shownNote.problem ? ' mq-note-problem' : '')} role={shownNote.problem ? 'alert' : 'status'}>{shownNote.text}</p>}
              <div className="mq-actions">
                {replied && onListen && (speakingId === replied.id
                  ? <button type="button" className="mq-button" onClick={onStop}><Square size={14} />{t('Stop', 'நிறுத்து')}</button>
                  : <button type="button" className="mq-button" onClick={() => onListen(replied)}
                    aria-label={t(`Listen to the answer to: ${replied.question}`, `பதிலைக் கேளுங்கள்: ${replied.question}`)}><Volume2 size={15} />{t('Listen', 'கேளுங்கள்')}</button>)}
                {latest.status !== 'open' && onFollowUp && !asking && (
                  <button type="button" className="mq-button" onClick={() => startFollowUp(latest, first.id)}
                    aria-label={t(`Ask a follow-up about: ${latest.question}`, `இதைப் பற்றித் தொடர் கேள்வி கேளுங்கள்: ${latest.question}`)}>
                    {voice?.canListen ? <Mic size={15} /> : <MessageCirclePlus size={15} />}{t('Ask a follow-up', 'தொடர் கேள்வி கேளுங்கள்')}
                  </button>
                )}
                {!lessonId && onOpenLesson && (
                  <button type="button" className="mq-button" onClick={() => onOpenLesson(first.lessonId)}>{t('Open lesson', 'பாடத்தைத் திற')}<ArrowRight size={14} /></button>
                )}
                {latest.status === 'open' && (
                  <button type="button" className="mq-button mq-quiet" onClick={() => {
                    setProblem('')
                    onWithdraw(latest.id).catch((error) => setProblem(error instanceof Error ? error.message : t('Could not withdraw the question.', 'கேள்வியைத் திரும்பப் பெற முடியவில்லை.')))
                  }} aria-label={t(`Withdraw the question: ${latest.question}`, `கேள்வியைத் திரும்பப் பெறு: ${latest.question}`)}><X size={14} />{t('Withdraw', 'திரும்பப் பெறு')}</button>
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
