import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Clock3, Eye, Headphones, LoaderCircle, MessageCircleQuestion, Mic, RefreshCw, Send, Square, Users, Video, Volume2, X } from 'lucide-react'
import { clock, earlierInConversation, gradeName, groupDoubts, sameQuestion, subjectName, textLanguage, type DoubtView, type Language } from '../core'
import { normalize } from '../core/matching'
import type { Teacher } from '../auth/accounts'
import { answerDoubts, closeDoubts, doubtsChanged, listDoubts } from '../schoolApi'
import { localMessage, problemText, useWords } from '../i18n'
import { demoTitle } from '../student/tamilDemo'
import { useLessonVoice, type SpeechPart } from '../student/useLessonVoice'
import { recipients, type SpokenQuestion } from './answerByVoice'
import { questionSpeech } from './questionSpeech'
import { useAnswerByVoice } from './useAnswerByVoice'
import './questions.css'

/** The same question about the same lesson, in the same or alike words, from one or more students. Teachers answer it once. */
interface Group {
  key: string
  doubts: DoubtView[]
  first: DoubtView
  latestAt: string
}

const relativeFormats = {
  en: new Intl.RelativeTimeFormat('en', { numeric: 'auto' }),
  ta: new Intl.RelativeTimeFormat('ta', { numeric: 'auto' }),
}
function ago(iso: string, tamil: boolean, now = Date.now()): string {
  const relativeFormat = relativeFormats[tamil ? 'ta' : 'en']
  const minutes = Math.round((Date.parse(iso) - now) / 60000)
  if (Math.abs(minutes) < 1) return tamil ? 'இப்போது' : 'Just now'
  if (Math.abs(minutes) < 60) return relativeFormat.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return relativeFormat.format(hours, 'hour')
  return relativeFormat.format(Math.round(hours / 24), 'day')
}

function groups(doubts: DoubtView[]): Group[] {
  return groupDoubts(doubts).map(({ key, doubts: ordered }) => ({ key, doubts: ordered, first: ordered[0], latestAt: ordered[ordered.length - 1].askedAt }))
    .sort((a, b) => b.latestAt.localeCompare(a.latestAt))
}

/** The other ways students in a group worded the question, so the teacher reads what each one asked. */
function otherWordings(group: Group): DoubtView[] {
  const seen = new Set([normalize(group.first.question)])
  return group.doubts.filter((doubt) => {
    const words = normalize(doubt.question)
    if (seen.has(words)) return false
    seen.add(words)
    return true
  })
}

/** "Karthik M", "Karthik M and Sneha J", or "Karthik M, Sneha J and 2 others", in either language. */
function askedBy(doubts: DoubtView[], tamil: boolean): string {
  const names = [...new Set(doubts.map((doubt) => (tamil ? doubt.studentNameTa : doubt.studentName)))]
  if (tamil) return names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')}, இன்னும் ${names.length - 2} பேர்`
  if (names.length <= 2) return names.join(' and ')
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} ${names.length === 3 ? 'other' : 'others'}`
}

/**
 * The explanations KuralVizhi gave the students in a group, each with the students who heard it. Students asking the
 * same question can hear different explanations, and a teacher confirms each one they read.
 */
function explanations(doubts: DoubtView[]): { text: string; doubts: DoubtView[] }[] {
  const found = new Map<string, DoubtView[]>()
  for (const doubt of doubts) if (doubt.aiAnswer) found.set(doubt.aiAnswer, [...(found.get(doubt.aiAnswer) ?? []), doubt])
  return [...found.entries()].map(([text, items]) => ({ text, doubts: items }))
}

interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean } & ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type SpeechWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }

/** Speaking an answer instead of typing it. Each finished phrase is added to the text. */
function useDictation() {
  const browser = window as SpeechWindow
  const Recognizer = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
  const [listening, setListening] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const current = useRef<Recognition | null>(null)

  function stop() {
    current.current?.stop()
  }

  function start(key: string, language: Language, add: (text: string) => void) {
    if (!Recognizer) return
    current.current?.abort()
    const recognition = new Recognizer()
    recognition.lang = language === 'ta' ? 'ta-IN' : 'en-IN'
    recognition.continuous = true
    recognition.interimResults = false
    recognition.onresult = (event) => {
      for (let index = event.resultIndex; index < event.results.length; index++) {
        const result = event.results[index]
        if (result.isFinal && result[0]?.transcript.trim()) add(result[0].transcript.trim())
      }
    }
    recognition.onerror = (event) => {
      if (event.error !== 'aborted' && event.error !== 'no-speech') setProblem('The microphone could not be used. Type your answer instead.')
    }
    recognition.onend = () => {
      if (current.current === recognition) current.current = null
      setListening((value) => (value === key ? null : value))
    }
    current.current = recognition
    setProblem('')
    setListening(key)
    try {
      recognition.start()
    } catch {
      current.current = null
      setListening(null)
      setProblem('The microphone could not be used. Type your answer instead.')
    }
  }

  useEffect(() => () => current.current?.abort(), [])
  return { available: Boolean(Recognizer), listening, problem, start, stop }
}

/** Students' questions that their lesson could not answer, or that they sent to the teacher. */
export default function QuestionQueue({ account, onOpenLesson }: { account: Teacher; onOpenLesson: (id: string) => void }) {
  const { t, tamil, language } = useWords()
  // Listen reads a question card aloud. The card being read, so that its button can stop it.
  const voice = useLessonVoice(language)
  const [reading, setReading] = useState<string | null>(null)
  const [doubts, setDoubts] = useState<DoubtView[] | null>(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<'open' | 'settled'>('open')
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const dictation = useDictation()

  const all = doubts ?? []
  const waiting = groups(all.filter((doubt) => doubt.status === 'open'))
  const settled = groups(all.filter((doubt) => doubt.status !== 'open'))
  // Earlier answers to the same or an alike question, so a repeated question can get the same answer in one step.
  const answeredBefore = settled.filter((group) => group.first.answer)
  const earlierFor = (group: Group) => answeredBefore.find((item) => sameQuestion(item.first, group.first))?.first
  // A follow-up comes with the questions and replies before it, so the teacher answers in context.
  const conversationBefore = (group: Group) => (group.first.followUpOf ? earlierInConversation(group.first, all) : [])

  /** Who asked, the question in its own language, and what KuralVizhi said or the reply, as they are read aloud. */
  function speechFor(group: Group): SpeechPart[] {
    const { first } = group
    const parts = questionSpeech({
      doubts: group.doubts, earlier: conversationBefore(group), lesson: demoTitle({ id: first.lessonId, title: first.lessonTitle }, tamil),
      askedBy: askedBy(group.doubts, tamil), you: account.id, tamil,
    })
    // Speech is split at each full stop or question mark, so a closing quotation mark would be spoken on its own.
    return parts.map((part) => ({ ...part, text: part.text.replace(/[“”]/gu, '') }))
  }

  // Answering by voice: each waiting question is read aloud, the answer is read back, and "send" sends it.
  const answering = useAnswerByVoice({
    voice,
    tamil,
    questions: () => waiting.map((group): SpokenQuestion => {
      const heard = explanations(group.doubts)
      const previous = earlierFor(group)?.answer
      return {
        key: group.key,
        speech: speechFor(group),
        language: group.first.language,
        to: recipients(group.doubts, tamil),
        ...(previous ? { previous } : {}),
        // Only an explanation that every student who asked heard can be confirmed in one spoken step.
        ...(heard.length === 1 && heard[0].doubts.length === group.doubts.length ? { explanation: heard[0].text } : {}),
      }
    }),
    draftOf: (key) => drafts[key] ?? '',
    setDraft,
    send: (key, action, text) => {
      const group = waiting.find((item) => item.key === key)
      if (!group) return Promise.resolve(t('This question is no longer waiting.', 'இந்தக் கேள்வி இப்போது காத்திருக்கவில்லை.'))
      const heard = explanations(group.doubts)
      return action === 'confirm' && heard.length === 1 ? act(group, 'confirm', heard[0].text, heard[0].doubts) : act(group, 'answer', text)
    },
  })
  const voiceTurn = answering.turn
  const voiceCard = voiceTurn ? waiting.find((group) => group.key === voiceTurn.key)?.first.id : undefined

  // The question being answered by voice stays in view.
  useEffect(() => {
    if (voiceCard) document.getElementById('qq-card-' + voiceCard)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [voiceCard])

  function load() {
    listDoubts().then((items) => { setDoubts(items); setError('') })
      .catch((problem) => setError(problemText(problem, t('Questions could not be loaded.', 'கேள்விகளை ஏற்ற முடியவில்லை.'), tamil)))
  }

  useEffect(() => {
    load()
    // New questions appear while the page is open, and when the teacher comes back to the tab.
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') load() }, 20000)
    const returned = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', returned)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', returned)
    }
  }, [])

  if (!doubts) {
    return error
      ? <div className="qq-state" role="alert"><AlertTriangle size={20} />{error}<button type="button" className="qq-button" onClick={load}><RefreshCw size={15} />{t('Try again', 'மீண்டும் முயல்')}</button></div>
      : <div className="qq-state" role="status"><LoaderCircle size={20} className="qq-spin" />{t('Loading student questions…', 'மாணவர் கேள்விகளை ஏற்றுகிறது…')}</div>
  }

  const shown = tab === 'open' ? waiting : settled

  const readingKey = voice.voiceState === 'speaking' ? reading : null

  /** Reads one question card aloud. */
  function listen(group: Group) {
    if (answering.active) answering.stop()
    dictation.stop()
    setReading(group.key)
    voice.speak(speechFor(group))
  }

  function startAnswering() {
    dictation.stop()
    setReading(null)
    setTab('open')
    setEditing(null)
    setNotice('')
    answering.start()
  }

  /** What the voice round is doing, under the button that stops it. */
  function voiceStatus(): string {
    if (!voiceTurn) return ''
    const where = voiceTurn.total > 1 ? t(`Question ${voiceTurn.position} of ${voiceTurn.total} · `, `கேள்வி ${voiceTurn.position}, மொத்தம் ${voiceTurn.total} · `) : ''
    const confirming = voiceTurn.step === 'confirm'
    const doing = voiceTurn.step === 'sending' ? t('Sending…', 'அனுப்புகிறது…')
      : answering.voiceState === 'speaking' ? (confirming ? t('Reading your answer back…', 'உங்கள் பதிலைத் திரும்பப் படிக்கிறது…') : t('Reading aloud…', 'உரக்கப் படிக்கிறது…'))
        : answering.voiceState !== 'listening' ? t('Getting ready…', 'தயாராகிறது…')
          : !confirming ? (voiceTurn.step === 'adding' ? t('Listening for the rest of your answer…', 'மீதிப் பதிலைக் கேட்கிறது…') : t('Listening for your answer…', 'உங்கள் பதிலைக் கேட்கிறது…'))
            : voiceTurn.action === 'confirm' ? t('Say send to confirm, or say your own answer.', 'உறுதிசெய்ய ‘அனுப்பு’ என்று சொல்லுங்கள், அல்லது உங்கள் சொந்தப் பதிலைச் சொல்லுங்கள்.')
              : t('Say send, add more, or say your answer again.', '‘அனுப்பு’ அல்லது ‘இன்னும் சேர்’ என்று சொல்லுங்கள், அல்லது பதிலை மீண்டும் சொல்லுங்கள்.')
    return where + doing
  }

  function draftFor(group: Group): string {
    return drafts[group.key] ?? (tab === 'settled' ? group.first.answer ?? '' : '')
  }

  function setDraft(key: string, value: string) {
    setDrafts((items) => ({ ...items, [key]: value }))
  }

  /**
   * Answers, confirms or closes a group's questions, or only `only` of them, such as the students who heard one explanation.
   * Resolves to why it failed, or null once saved.
   */
  async function act(group: Group, action: 'answer' | 'confirm' | 'close', text = '', only?: DoubtView[]): Promise<string | null> {
    const chosen = only ?? group.doubts
    const ids = chosen.map((doubt) => doubt.id)
    setBusy(group.key)
    setNotice('')
    setError('')
    dictation.stop()
    try {
      const changed = action === 'close' ? await closeDoubts(ids) : await answerDoubts(ids, text.trim(), action === 'confirm')
      const byId = new Map(changed.map((doubt) => [doubt.id, doubt]))
      setDoubts((items) => items && items.map((doubt) => byId.get(doubt.id) ?? doubt))
      setDrafts(({ [group.key]: _done, ...rest }) => rest)
      setEditing(null)
      const one = chosen.length === 1
      const people = one ? chosen[0].studentName : `${chosen.length} students`
      const peopleTa = one ? chosen[0].studentNameTa : `${chosen.length} மாணவர்களும்`
      setNotice(action === 'answer' ? t(`Answer sent. ${people} can now read and hear it.`, `பதில் அனுப்பப்பட்டது. ${peopleTa} இப்போது அதைப் படிக்கலாம், கேட்கலாம்.`)
        : action === 'confirm' ? t(`Confirmed. ${people} will see that you checked KuralVizhi's explanation.`, `உறுதிசெய்யப்பட்டது. குரல்விழியின் விளக்கத்தை நீங்கள் சரிபார்த்ததை ${peopleTa} பார்க்கலாம்.`)
          : t(`Closed the question. ${people} will see that you closed it.`, `கேள்வி மூடப்பட்டது. நீங்கள் அதை மூடியதை ${peopleTa} பார்க்கலாம்.`))
      doubtsChanged()
      return null
    } catch (problem) {
      const message = problemText(problem, t('The change could not be saved.', 'மாற்றத்தைச் சேமிக்க முடியவில்லை.'), tamil)
      setError(message)
      return message
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="qq-page" aria-labelledby="qq-title">
      <header className="qq-head">
        <div>
          <span className="qq-kicker"><MessageCircleQuestion size={14} />{t('Teacher · Student questions', 'ஆசிரியர் · மாணவர் கேள்விகள்')}</span>
          <h1 id="qq-title">{t('Student questions', 'மாணவர் கேள்விகள்')}</h1>
          <p>
            {t(`Questions your students asked in ${account.subjects.map((id) => subjectName(id)).join(', ')} that their lesson could not answer, or that they chose to send to you. Answer once, and every student who asked can read it and hear it read aloud.`,
              `${account.subjects.map((id) => subjectName(id, true)).join(', ')} பாடங்களில் உங்கள் மாணவர்கள் கேட்டு, பாடம் பதில் சொல்ல முடியாத கேள்விகளும், அவர்கள் உங்களுக்கு அனுப்பிய கேள்விகளும். ஒருமுறை பதில் சொன்னால், கேட்ட ஒவ்வொரு மாணவரும் அதைப் படிக்கலாம், உரக்கக் கேட்கலாம்.`)}
          </p>
        </div>
        <button type="button" className="qq-button" onClick={load}><RefreshCw size={15} />{t('Refresh', 'புதுப்பி')}</button>
      </header>

      <div className="qq-tabs" role="tablist" aria-label={t('Questions', 'கேள்விகள்')}>
        <button type="button" role="tab" id="qq-tab-open" aria-selected={tab === 'open'} aria-controls="qq-panel" onClick={() => { setTab('open'); setEditing(null) }}>
          {t('Waiting', 'காத்திருப்பவை')}<span>{waiting.length}</span>
        </button>
        <button type="button" role="tab" id="qq-tab-settled" aria-selected={tab === 'settled'} aria-controls="qq-panel" onClick={() => { if (answering.active) answering.stop(); setTab('settled'); setEditing(null) }}>
          {t('Answered', 'பதில் அளித்தவை')}<span>{settled.length}</span>
        </button>
      </div>
      {notice && <p className="qq-notice" role="status"><CheckCircle2 size={16} />{notice}</p>}
      {error && <p className="qq-error" role="alert">{error}</p>}
      {dictation.problem && <p className="qq-error" role="alert">{localMessage(dictation.problem, tamil)}</p>}
      {/* Why the voice round or Listen could not use the microphone or a voice, such as a missing Tamil voice. */}
      {voice.voiceMessage && <p className="qq-error" role="alert">{voice.voiceMessage}</p>}

      {tab === 'open' && (answering.active || (waiting.length > 0 && voice.canListen && voice.canSpeak)) && (
        <div className={'qq-voice' + (answering.active ? ' qq-voice-on' : '')}>
          {answering.active ? <>
            <p className="qq-voice-status" role="status">
              <span className="qq-voice-dot" aria-hidden="true" />
              <span className="qq-voice-text">{voiceStatus()}</span>
              {answering.heard && <span className="qq-voice-heard" lang={textLanguage(answering.heard)}>“{answering.heard}”</span>}
            </p>
            <button type="button" className="qq-button qq-live" onClick={answering.stop} autoFocus><Square size={13} />{t('Stop answering by voice', 'குரல் வழிப் பதிலை நிறுத்து')}</button>
          </> : <>
            <button type="button" className="qq-primary" onClick={startAnswering}><Headphones size={16} />{t('Answer by voice', 'குரலால் பதில் சொல்லுங்கள்')}</button>
            <p>{t('KuralVizhi reads each question aloud and listens to your answer. It reads your answer back, and sends it only when you say send.',
              'குரல்விழி ஒவ்வொரு கேள்வியையும் உரக்கப் படித்து, உங்கள் பதிலைக் கேட்கும். பதிலைத் திரும்பப் படித்து, ‘அனுப்பு’ என்று நீங்கள் சொன்னால் மட்டுமே அனுப்பும்.')}</p>
          </>}
        </div>
      )}

      <div id="qq-panel" role="tabpanel" aria-labelledby={'qq-tab-' + tab} className="qq-list">
        {shown.length === 0 && (
          <p className="qq-empty">
            {tab === 'open' ? t('No questions are waiting. When a lesson cannot answer a student, their question appears here.', 'எந்தக் கேள்வியும் காத்திருக்கவில்லை. பாடம் ஒரு மாணவருக்குப் பதில் சொல்ல முடியாதபோது, அந்தக் கேள்வி இங்கே தோன்றும்.')
              : t('Questions you answer or close appear here.', 'நீங்கள் பதில் சொன்ன அல்லது மூடிய கேள்விகள் இங்கே தோன்றும்.')}
          </p>
        )}
        {shown.map((group) => {
          const { first } = group
          const open = first.status === 'open'
          const changing = !open && editing === group.key
          const previous = open ? earlierFor(group) : undefined
          const wordings = otherWordings(group)
          const draft = draftFor(group)
          const seen = group.doubts.filter((doubt) => doubt.seenAt).length
          const fieldId = 'qq-answer-' + first.id
          const heard = explanations(group.doubts)
          const before = conversationBefore(group)
          const answeringThis = voiceTurn?.key === group.key
          return (
            <article key={group.key} id={'qq-card-' + first.id} className={'qq-card' + (open ? '' : ' qq-settled') + (answeringThis ? ' qq-voice-card' : '')}
              aria-labelledby={'qq-q-' + first.id} aria-current={answeringThis ? 'true' : undefined}>
              <div className="qq-meta">
                <span className="qq-lesson">{first.lessonKind === 'video' ? <Video size={14} /> : <MessageCircleQuestion size={14} />}{demoTitle({ id: first.lessonId, title: first.lessonTitle }, tamil)}</span>
                <span>{gradeName(first.grade, tamil)} · {subjectName(first.subjectId, tamil)}</span>
                {first.atMs !== undefined && <span><Clock3 size={13} />{t(`at ${clock(first.atMs)}${first.lessonKind === 'video' ? ' in the video' : ' in the lesson'}`,
                  `${first.lessonKind === 'video' ? 'வீடியோவில்' : 'பாடத்தில்'} ${clock(first.atMs)}-இல்`)}</span>}
                {voice.canSpeak && (readingKey === group.key
                  ? <button type="button" className="qq-button qq-listen" onClick={voice.stopVoice}><Square size={12} />{t('Stop', 'நிறுத்து')}</button>
                  : <button type="button" className="qq-button qq-listen" onClick={() => listen(group)} aria-label={t('Listen to the question', 'கேள்வியைக் கேளுங்கள்')}
                    aria-describedby={'qq-q-' + first.id}><Volume2 size={14} />{t('Listen', 'கேளுங்கள்')}</button>)}
              </div>
              {before.length > 0 && (
                <div className="qq-thread">
                  <span className="qq-label">{t('Earlier in this conversation', 'இந்த உரையாடலில் முன்பு')}</span>
                  <ol>
                    {before.map((item) => (
                      <li key={item.id}>
                        <p lang={item.language}>“{item.question}”</p>
                        {item.status === 'answered' ? (
                          <p className="qq-thread-reply">
                            <strong>{item.confirmed
                              ? (item.teacherId === account.id ? t("You confirmed KuralVizhi's explanation:", 'குரல்விழியின் விளக்கத்தை நீங்கள் உறுதிசெய்தீர்கள்:')
                                : t(`${item.teacherName ?? 'Another teacher'} confirmed KuralVizhi's explanation:`, `${item.teacherNameTa ?? 'வேறொரு ஆசிரியர்'} குரல்விழியின் விளக்கத்தை உறுதிசெய்தார்:`))
                              : item.teacherId === account.id ? t('You replied:', 'நீங்கள் சொன்ன பதில்:')
                                : t(`${item.teacherName ?? 'Another teacher'} replied:`, `${item.teacherNameTa ?? 'வேறொரு ஆசிரியர்'} சொன்ன பதில்:`)}</strong>{' '}
                            <span lang={textLanguage(item.answer ?? '')}>{item.answer}</span>
                          </p>
                        ) : <p className="qq-thread-reply">{t('Closed without an answer', 'பதில் இல்லாமல் மூடப்பட்டது')}</p>}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
              <h2 id={'qq-q-' + first.id} lang={first.language}>“{first.question}”</h2>
              {wordings.length > 0 && (
                <div className="qq-wordings">
                  <span className="qq-label">{t('Also asked as', 'இப்படியும் கேட்டனர்')}</span>
                  <ul>{wordings.map((doubt) => (
                    <li key={doubt.id} lang={doubt.language}>“{doubt.question}” <span>· {tamil ? doubt.studentNameTa : doubt.studentName}</span></li>
                  ))}</ul>
                </div>
              )}
              <p className="qq-who">
                <Users size={14} />
                {group.doubts.length > 1 ? t(`${group.doubts.length} students asked: `, `${group.doubts.length} மாணவர்கள் கேட்டனர்: `) : t('Asked by ', 'கேட்டவர்: ')}{askedBy(group.doubts, tamil)}
                {' · '}{ago(group.latestAt, tamil)}
                {first.reason === 'unanswered' && <span className="qq-tag">{t('The lesson had no answer', 'பாடத்தில் பதில் இல்லை')}</span>}
                {first.followUpOf ? <span className="qq-tag qq-tag-follow">{t('Follow-up question', 'தொடர் கேள்வி')}</span>
                  : first.reason === 'student' && <span className="qq-tag">{t('Sent by the student', 'மாணவர் அனுப்பியது')}</span>}
                {heard.length > 0 && <span className="qq-tag qq-tag-ai">{t('KuralVizhi explained it', 'குரல்விழி விளக்கியது')}</span>}
              </p>

              {/* Each explanation the students heard, with its own confirmation, so a teacher confirms only what they read. */}
              {open && heard.map((explanation, index) => {
                const everyone = heard.length === 1 && explanation.doubts.length === group.doubts.length
                return (
                  <div key={index} className="qq-ai">
                    <span className="qq-label">{everyone
                      ? (group.doubts.length > 1 ? t('KuralVizhi told the students:', 'குரல்விழி மாணவர்களுக்குச் சொன்னது:') : t('KuralVizhi told the student:', 'குரல்விழி மாணவருக்குச் சொன்னது:'))
                      : t(`KuralVizhi told ${askedBy(explanation.doubts, false)}:`, `குரல்விழி ${askedBy(explanation.doubts, true)} அவர்களுக்குச் சொன்னது:`)}</span>
                    <p lang={/[஀-௿]/u.test(explanation.text) ? 'ta' : 'en'}>{explanation.text}</p>
                    <button type="button" className="qq-button qq-confirm" disabled={busy !== null} onClick={() => void act(group, 'confirm', explanation.text, explanation.doubts)}>
                      <CheckCircle2 size={15} />{heard.length > 1 ? t('This explanation is right', 'இந்த விளக்கம் சரி') : t("KuralVizhi's explanation is right", 'குரல்விழியின் விளக்கம் சரி')}
                    </button>
                  </div>
                )
              })}

              {!open && !changing && (
                <div className="qq-answer">
                  {first.status === 'answered' ? <>
                    <span className="qq-label">{first.confirmed
                      ? (first.teacherId === account.id ? t("You confirmed KuralVizhi's explanation", 'குரல்விழியின் விளக்கத்தை நீங்கள் உறுதிசெய்தீர்கள்')
                        : t(`${first.teacherName ?? 'Another teacher'} confirmed KuralVizhi's explanation`, `${first.teacherNameTa ?? 'வேறொரு ஆசிரியர்'} குரல்விழியின் விளக்கத்தை உறுதிசெய்தார்`))
                      : first.teacherId === account.id ? t('Your answer', 'உங்கள் பதில்') : t(`Answer from ${first.teacherName ?? 'another teacher'}`, `${first.teacherNameTa ?? 'வேறொரு ஆசிரியர்'} அளித்த பதில்`)}{first.answeredAt ? ' · ' + ago(first.answeredAt, tamil) : ''}</span>
                    <p lang={/[஀-௿]/u.test(first.answer ?? '') ? 'ta' : 'en'}>{first.answer}</p>
                    <span className="qq-seen"><Eye size={14} />{seen === group.doubts.length
                      ? (group.doubts.length === 1 ? t('Seen by the student', 'மாணவர் பார்த்துவிட்டார்') : t('Seen by every student who asked', 'கேட்ட எல்லா மாணவர்களும் பார்த்துவிட்டனர்'))
                      : t(`Seen by ${seen} of ${group.doubts.length}`, `${group.doubts.length} பேரில் ${seen} பேர் பார்த்துள்ளனர்`)}</span>
                  </> : <span className="qq-label">{t('Closed without an answer', 'பதில் இல்லாமல் மூடப்பட்டது')}{first.answeredAt ? ' · ' + ago(first.answeredAt, tamil) : ''}</span>}
                  <div className="qq-actions">
                    <button type="button" className="qq-button" onClick={() => { setEditing(group.key); setDraft(group.key, first.answer ?? '') }}>
                      {first.status === 'answered' ? t('Change answer', 'பதிலை மாற்று') : t('Answer it now', 'இப்போது பதில் சொல்லுங்கள்')}
                    </button>
                  </div>
                </div>
              )}

              {(open || changing) && (
                <form className="qq-form" onSubmit={(event) => { event.preventDefault(); if (draft.trim()) void act(group, 'answer', draft) }}>
                  {previous?.answer && !draft && (
                    <div className="qq-previous">
                      <span>{t('You answered this question before:', 'இந்தக் கேள்விக்கு முன்பே நீங்கள் பதில் சொல்லியிருக்கிறீர்கள்:')}</span>
                      <p>{previous.answer}</p>
                      <button type="button" className="qq-button" disabled={busy !== null} onClick={() => void act(group, 'answer', previous.answer!)}>
                        <Send size={14} />{t('Send the same answer', 'அதே பதிலை அனுப்பு')}
                      </button>
                    </div>
                  )}
                  <label htmlFor={fieldId}>{open && heard.length > 0 ? t('Or write your own answer', 'அல்லது உங்கள் சொந்தப் பதிலை எழுதுங்கள்') : t('Your answer', 'உங்கள் பதில்')}</label>
                  <textarea id={fieldId} rows={3} maxLength={2000} value={draft} disabled={busy === group.key}
                    placeholder={first.language === 'ta' ? t('Answer in Tamil or English. Students hear it read aloud.', 'தமிழிலோ ஆங்கிலத்திலோ பதில் சொல்லுங்கள். மாணவர்கள் அதை உரக்கக் கேட்பார்கள்.')
                      : t('Write a short, clear answer. Students hear it read aloud.', 'சுருக்கமான, தெளிவான பதிலை எழுதுங்கள். மாணவர்கள் அதை உரக்கக் கேட்பார்கள்.')}
                    onChange={(event) => setDraft(group.key, event.target.value)} />
                  <div className="qq-actions">
                    <button type="submit" className="qq-primary" disabled={!draft.trim() || busy !== null}>
                      {busy === group.key ? <LoaderCircle size={15} className="qq-spin" /> : <Send size={15} />}
                      {group.doubts.length > 1 ? t(`Send to all ${group.doubts.length}`, `${group.doubts.length} பேருக்கும் அனுப்பு`) : t('Send answer', 'பதிலை அனுப்பு')}
                    </button>
                    {dictation.available && (dictation.listening === group.key
                      ? <button type="button" className="qq-button qq-live" onClick={dictation.stop}><Square size={13} />{t('Stop speaking', 'பேசுவதை நிறுத்து')}</button>
                      : <button type="button" className="qq-button" disabled={busy !== null || dictation.listening !== null}
                        onClick={() => { if (answering.active) answering.stop(); else voice.stopVoice(); dictation.start(group.key, first.language, (text) => setDrafts((items) => {
                          const typed = (items[group.key] ?? draftFor(group)).trim()
                          return { ...items, [group.key]: typed ? typed + ' ' + text : text }
                        })) }}>
                        <Mic size={15} />{t('Speak answer', 'பதிலைப் பேசுங்கள்')}
                      </button>)}
                    {open && <button type="button" className="qq-button qq-quiet" disabled={busy !== null} onClick={() => void act(group, 'close')}>
                      <X size={15} />{t('Close without answering', 'பதில் சொல்லாமல் மூடு')}
                    </button>}
                    {changing && <button type="button" className="qq-button qq-quiet" onClick={() => { setEditing(null); setDrafts(({ [group.key]: _gone, ...rest }) => rest) }}>{t('Cancel', 'ரத்துசெய்')}</button>}
                    <button type="button" className="qq-link" onClick={() => onOpenLesson(first.lessonId)}>{t('Open the lesson', 'பாடத்தைத் திற')}</button>
                  </div>
                </form>
              )}
            </article>
          )
        })}
      </div>
    </section>
  )
}
