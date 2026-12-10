import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Clock3, Eye, LoaderCircle, MessageCircleQuestion, Mic, RefreshCw, Send, Square, Users, Video, X } from 'lucide-react'
import { clock, doubtGroupKey, gradeName, subjectName, type DoubtView, type Language } from '../core'
import type { Teacher } from '../auth/accounts'
import { answerDoubts, closeDoubts, doubtsChanged, listDoubts } from '../schoolApi'
import './questions.css'

/** The same question about the same lesson, from one or more students. Teachers answer it once. */
interface Group {
  key: string
  doubts: DoubtView[]
  first: DoubtView
  latestAt: string
}

const relativeFormat = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
function ago(iso: string, now = Date.now()): string {
  const minutes = Math.round((Date.parse(iso) - now) / 60000)
  if (Math.abs(minutes) < 1) return 'Just now'
  if (Math.abs(minutes) < 60) return relativeFormat.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return relativeFormat.format(hours, 'hour')
  return relativeFormat.format(Math.round(hours / 24), 'day')
}

function groups(doubts: DoubtView[]): Group[] {
  const found = new Map<string, DoubtView[]>()
  for (const doubt of doubts) {
    const key = doubtGroupKey(doubt)
    found.set(key, [...(found.get(key) ?? []), doubt])
  }
  return [...found.entries()].map(([key, items]) => {
    const ordered = [...items].sort((a, b) => a.askedAt.localeCompare(b.askedAt))
    return { key, doubts: ordered, first: ordered[0], latestAt: ordered[ordered.length - 1].askedAt }
  }).sort((a, b) => b.latestAt.localeCompare(a.latestAt))
}

/** "Karthik M", "Karthik M and Sneha J", or "Karthik M, Sneha J and 2 others". */
function askedBy(doubts: DoubtView[]): string {
  const names = [...new Set(doubts.map((doubt) => doubt.studentName))]
  if (names.length <= 2) return names.join(' and ')
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} ${names.length === 3 ? 'other' : 'others'}`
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
  const [doubts, setDoubts] = useState<DoubtView[] | null>(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<'open' | 'settled'>('open')
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const dictation = useDictation()

  function load() {
    listDoubts().then((items) => { setDoubts(items); setError('') })
      .catch((problem) => setError(problem instanceof Error ? problem.message : 'Questions could not be loaded.'))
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
      ? <div className="qq-state" role="alert"><AlertTriangle size={20} />{error}<button type="button" className="qq-button" onClick={load}><RefreshCw size={15} />Try again</button></div>
      : <div className="qq-state" role="status"><LoaderCircle size={20} className="qq-spin" />Loading student questions…</div>
  }

  const waiting = groups(doubts.filter((doubt) => doubt.status === 'open'))
  const settled = groups(doubts.filter((doubt) => doubt.status !== 'open'))
  // Earlier answers to the same question, so a repeated question can get the same answer in one step.
  const earlier = new Map(settled.filter((group) => group.first.answer).map((group) => [group.key, group.first]))
  const shown = tab === 'open' ? waiting : settled

  function draftFor(group: Group): string {
    return drafts[group.key] ?? (tab === 'settled' ? group.first.answer ?? '' : '')
  }

  function setDraft(key: string, value: string) {
    setDrafts((items) => ({ ...items, [key]: value }))
  }

  async function act(group: Group, action: 'answer' | 'confirm' | 'close', text = '') {
    const ids = group.doubts.map((doubt) => doubt.id)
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
      const people = group.doubts.length === 1 ? group.first.studentName : `${group.doubts.length} students`
      setNotice(action === 'answer' ? `Answer sent. ${people} can now read and hear it.`
        : action === 'confirm' ? `Confirmed. ${people} will see that you checked KuralVizhi's explanation.`
          : `Closed the question. ${people} will see that you closed it.`)
      doubtsChanged()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The change could not be saved.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="qq-page" aria-labelledby="qq-title">
      <header className="qq-head">
        <div>
          <span className="qq-kicker"><MessageCircleQuestion size={14} />Teacher · Student questions</span>
          <h1 id="qq-title">Student questions</h1>
          <p>
            Questions your students asked in {account.subjects.map((id) => subjectName(id)).join(', ')} that their lesson could not answer,
            or that they chose to send to you. Answer once, and every student who asked can read it and hear it read aloud.
          </p>
        </div>
        <button type="button" className="qq-button" onClick={load}><RefreshCw size={15} />Refresh</button>
      </header>

      <div className="qq-tabs" role="tablist" aria-label="Questions">
        <button type="button" role="tab" id="qq-tab-open" aria-selected={tab === 'open'} aria-controls="qq-panel" onClick={() => { setTab('open'); setEditing(null) }}>
          Waiting<span>{waiting.length}</span>
        </button>
        <button type="button" role="tab" id="qq-tab-settled" aria-selected={tab === 'settled'} aria-controls="qq-panel" onClick={() => { setTab('settled'); setEditing(null) }}>
          Answered<span>{settled.length}</span>
        </button>
      </div>
      {notice && <p className="qq-notice" role="status"><CheckCircle2 size={16} />{notice}</p>}
      {error && <p className="qq-error" role="alert">{error}</p>}
      {dictation.problem && <p className="qq-error" role="alert">{dictation.problem}</p>}

      <div id="qq-panel" role="tabpanel" aria-labelledby={'qq-tab-' + tab} className="qq-list">
        {shown.length === 0 && (
          <p className="qq-empty">
            {tab === 'open' ? 'No questions are waiting. When a lesson cannot answer a student, their question appears here.' : 'Questions you answer or close appear here.'}
          </p>
        )}
        {shown.map((group) => {
          const { first } = group
          const open = first.status === 'open'
          const changing = !open && editing === group.key
          const previous = open ? earlier.get(group.key) : undefined
          const draft = draftFor(group)
          const seen = group.doubts.filter((doubt) => doubt.seenAt).length
          const fieldId = 'qq-answer-' + first.id
          return (
            <article key={group.key} className={'qq-card' + (open ? '' : ' qq-settled')} aria-labelledby={'qq-q-' + first.id}>
              <div className="qq-meta">
                <span className="qq-lesson">{first.lessonKind === 'video' ? <Video size={14} /> : <MessageCircleQuestion size={14} />}{first.lessonTitle}</span>
                <span>{gradeName(first.grade)} · {subjectName(first.subjectId)}</span>
                {first.atMs !== undefined && <span><Clock3 size={13} />at {clock(first.atMs)}{first.lessonKind === 'video' ? ' in the video' : ' in the lesson'}</span>}
              </div>
              <h2 id={'qq-q-' + first.id} lang={first.language}>“{first.question}”</h2>
              <p className="qq-who">
                <Users size={14} />
                {group.doubts.length > 1 ? `${group.doubts.length} students asked: ` : 'Asked by '}{askedBy(group.doubts)}
                {' · '}{first.classId.replace('-', ' ')} · {ago(group.latestAt)}
                {first.reason === 'unanswered' && <span className="qq-tag">The lesson had no answer</span>}
                {first.reason === 'student' && <span className="qq-tag">Sent by the student</span>}
                {first.aiAnswer && <span className="qq-tag qq-tag-ai">KuralVizhi explained it</span>}
              </p>

              {open && first.aiAnswer && (
                <div className="qq-ai">
                  <span className="qq-label">KuralVizhi told {group.doubts.length > 1 ? 'the students' : 'the student'}:</span>
                  <p lang={/[஀-௿]/u.test(first.aiAnswer) ? 'ta' : 'en'}>{first.aiAnswer}</p>
                  <button type="button" className="qq-button qq-confirm" disabled={busy !== null} onClick={() => void act(group, 'confirm', first.aiAnswer)}>
                    <CheckCircle2 size={15} />KuralVizhi's explanation is right
                  </button>
                </div>
              )}

              {!open && !changing && (
                <div className="qq-answer">
                  {first.status === 'answered' ? <>
                    <span className="qq-label">{first.confirmed ? (first.teacherId === account.id ? 'You confirmed KuralVizhi\'s explanation' : `${first.teacherName ?? 'Another teacher'} confirmed KuralVizhi's explanation`)
                      : first.teacherId === account.id ? 'Your answer' : `Answer from ${first.teacherName ?? 'another teacher'}`}{first.answeredAt ? ' · ' + ago(first.answeredAt) : ''}</span>
                    <p lang={/[஀-௿]/u.test(first.answer ?? '') ? 'ta' : 'en'}>{first.answer}</p>
                    <span className="qq-seen"><Eye size={14} />{seen === group.doubts.length ? (group.doubts.length === 1 ? 'Seen by the student' : 'Seen by every student who asked') : `Seen by ${seen} of ${group.doubts.length}`}</span>
                  </> : <span className="qq-label">Closed without an answer{first.answeredAt ? ' · ' + ago(first.answeredAt) : ''}</span>}
                  <div className="qq-actions">
                    <button type="button" className="qq-button" onClick={() => { setEditing(group.key); setDraft(group.key, first.answer ?? '') }}>
                      {first.status === 'answered' ? 'Change answer' : 'Answer it now'}
                    </button>
                  </div>
                </div>
              )}

              {(open || changing) && (
                <form className="qq-form" onSubmit={(event) => { event.preventDefault(); if (draft.trim()) void act(group, 'answer', draft) }}>
                  {previous?.answer && !draft && (
                    <div className="qq-previous">
                      <span>You answered this question before:</span>
                      <p>{previous.answer}</p>
                      <button type="button" className="qq-button" disabled={busy !== null} onClick={() => void act(group, 'answer', previous.answer!)}>
                        <Send size={14} />Send the same answer
                      </button>
                    </div>
                  )}
                  <label htmlFor={fieldId}>{open && first.aiAnswer ? 'Or write your own answer' : 'Your answer'}</label>
                  <textarea id={fieldId} rows={3} maxLength={2000} value={draft} disabled={busy === group.key}
                    placeholder={first.language === 'ta' ? 'Answer in Tamil or English. Students hear it read aloud.' : 'Write a short, clear answer. Students hear it read aloud.'}
                    onChange={(event) => setDraft(group.key, event.target.value)} />
                  <div className="qq-actions">
                    <button type="submit" className="qq-primary" disabled={!draft.trim() || busy !== null}>
                      {busy === group.key ? <LoaderCircle size={15} className="qq-spin" /> : <Send size={15} />}
                      {group.doubts.length > 1 ? `Send to all ${group.doubts.length}` : 'Send answer'}
                    </button>
                    {dictation.available && (dictation.listening === group.key
                      ? <button type="button" className="qq-button qq-live" onClick={dictation.stop}><Square size={13} />Stop speaking</button>
                      : <button type="button" className="qq-button" disabled={busy !== null || dictation.listening !== null}
                        onClick={() => dictation.start(group.key, first.language, (text) => setDrafts((items) => {
                          const before = (items[group.key] ?? draftFor(group)).trim()
                          return { ...items, [group.key]: before ? before + ' ' + text : text }
                        }))}>
                        <Mic size={15} />Speak answer
                      </button>)}
                    {open && <button type="button" className="qq-button qq-quiet" disabled={busy !== null} onClick={() => void act(group, 'close')}>
                      <X size={15} />Close without answering
                    </button>}
                    {changing && <button type="button" className="qq-button qq-quiet" onClick={() => { setEditing(null); setDrafts(({ [group.key]: _gone, ...rest }) => rest) }}>Cancel</button>}
                    <button type="button" className="qq-link" onClick={() => onOpenLesson(first.lessonId)}>Open the lesson</button>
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
