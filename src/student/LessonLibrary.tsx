import { useEffect, useState } from 'react'
import { ArrowRight, BookOpen, Clock3, Layers3, LibraryBig, ListVideo, Mic, Search, Square, Video, X } from 'lucide-react'
import { LessonArt } from '../components/Artwork'
import Board from '../components/Board'
import {
  clock, formatTime, gradeName, isGrade, matchSpokenChoice, parseVoiceCommand, sessionTime, subjectFromText,
  subjectIds, subjectName, type Language, type Lesson, type SubjectId, type VideoLesson,
} from '../core'
import { normalize } from '../core/matching'
import { subjectOf } from '../auth/access'
import { classById, classLabel, type Account } from '../auth/accounts'
import { frameUrl } from '../videoApi'
import MyQuestions, { useAnswerReader, type MyDoubts } from './MyQuestions'
import { useVoiceFollowUp, VoiceFollowUpCard } from './VoiceFollowUp'
import { handsFreeHandoff, useConversation } from './useConversation'
import { useLessonVoice, type SpeechPart } from './useLessonVoice'
import { boardIn, demoTitle } from './tamilDemo'

export type { Language } from '../core'

export function LanguageSwitch({ value, onChange }: { value: Language; onChange: (language: Language) => void }) {
  return (
    <div className="sw-language" role="group" aria-label={value === 'ta' ? 'மொழி' : 'Workspace language'}>
      <button type="button" lang="en" aria-pressed={value === 'en'} onClick={() => onChange('en')}>English</button>
      <button type="button" lang="ta" aria-pressed={value === 'ta'} onClick={() => onChange('ta')}>தமிழ்</button>
    </div>
  )
}

/** The subject shown on a lesson, in the student's language. The geometry sample names its topic. */
export function demoSubject(lesson: { id: string; subject: string; subjectId?: SubjectId }, tamil: boolean) {
  if (lesson.id === 'demo-geometry') return tamil ? 'வடிவியல்' : 'Geometry'
  const subject = subjectOf(lesson)
  return subject ? subjectName(subject, tamil) : lesson.subject
}

function LessonCover({ lesson, tamil }: { lesson: Lesson; tamil: boolean }) {
  if (lesson.id === 'demo-linear' || lesson.id === 'demo-geometry') {
    return <div className="sw-cover" aria-hidden="true"><LessonArt geometry={lesson.id === 'demo-geometry'} /></div>
  }
  const snapshot = lesson.snapshots.find((item) => item.objects.length)
  return <div className="sw-cover sw-cover-custom" aria-hidden="true">{snapshot ? <Board snapshot={boardIn(lesson, snapshot, tamil)} tamil={tamil} /> : <BookOpen size={55} />}</div>
}

/** "A, B or C" in the student's language. */
function spokenList(items: string[], tamil: boolean, joiner = tamil ? ' அல்லது ' : ' or ') {
  if (items.length < 2) return items.join('')
  return items.slice(0, -1).join(', ') + joiner + items[items.length - 1]
}

const everySubject = /^(?:all|all subjects|all lessons|every subject|everything|எல்லாம்|எல்லாப் பாடங்களும்|எல்லா பாடங்களும்|அனைத்தும்|அனைத்துப் பாடங்களும்)$/u

export default function LessonLibrary({ account, lessons, videos = [], doubts, language, onLanguage, onSelectLesson }: {
  account: Account
  lessons: Lesson[]
  /** Published class videos, listed first. */
  videos?: VideoLesson[]
  /** A student's questions for their teachers, and the answers. */
  doubts?: MyDoubts
  language: Language
  onLanguage: (language: Language) => void
  onSelectLesson: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  const [heard, setHeard] = useState('')
  const [subject, setSubject] = useState<SubjectId | 'all'>('all')
  const [grade, setGrade] = useState<number | 'all'>('all')
  const tamil = language === 'ta'
  const voice = useLessonVoice(language)
  const student = account.role === 'student'
  const studentClass = student ? classById(account.classId) : undefined
  const firstName = (tamil ? account.nameTa : account.name).split(' ')[0]

  // Students only receive their own class's lessons. Teachers and the principal can narrow by class.
  const grades = student ? [] : [...new Set([...videos, ...lessons].map((item) => item.grade).filter(isGrade))].sort((a, b) => a - b)
  const inGrade = (item: { grade?: number }) => grade === 'all' || item.grade === grade
  const gradeVideos = videos.filter(inGrade)
  const gradeLessons = lessons.filter(inGrade)
  const available = subjectIds.filter((id) => [...gradeVideos, ...gradeLessons].some((item) => subjectOf(item) === id))
  const inSubject = (item: { subject: string; subjectId?: SubjectId }, chosen = subject) => chosen === 'all' || subjectOf(item) === chosen
  const search = query.trim().toLocaleLowerCase()
  const matches = (texts: string[]) => texts.some((text) => text.toLocaleLowerCase().includes(search))
  const filteredVideos = gradeVideos.filter((video) => inSubject(video) && matches([video.title, video.subject]))
  const filtered = gradeLessons.filter((lesson) => inSubject(lesson) && matches([lesson.title, demoTitle(lesson, tamil), lesson.subject, demoSubject(lesson, tamil)]))
  const total = gradeLessons.length + gradeVideos.length
  const phrase = (en: string, ta: string): SpeechPart => ({ text: tamil ? ta : en, language })
  const titlesIn = (chosen: SubjectId | 'all', inTamil: boolean) => spokenList([
    ...gradeVideos.filter((video) => inSubject(video, chosen)).map((video) => video.title),
    ...gradeLessons.filter((lesson) => inSubject(lesson, chosen)).map((lesson) => demoTitle(lesson, inTamil)),
  ].slice(0, 4), inTamil)
  const titles = titlesIn(subject, tamil)

  useEffect(() => {
    // A subject or class that no longer has lessons falls back to all of them.
    if (subject !== 'all' && !available.includes(subject)) setSubject('all')
  }, [subject, available.join()])

  const newAnswers = (doubts?.doubts ?? []).filter((doubt) => doubt.status !== 'open' && !doubt.seenAt).length

  function prompt(): SpeechPart[] {
    if (!total) return [phrase('No lessons are published for your class yet.', 'உங்கள் வகுப்புக்கு இன்னும் பாடங்கள் எதுவும் வெளியிடப்படவில்லை.')]
    const answered = newAnswers ? (tamil ? `உங்கள் ஆசிரியர்கள் ${newAnswers} கேள்விகளுக்குப் பதில் அளித்துள்ளனர். கேட்க ‘என் கேள்விகள்’ என்று சொல்லுங்கள். `
      : `Your teachers answered ${newAnswers} of your questions. Say my questions to hear ${newAnswers === 1 ? 'it' : 'them'}. `) : ''
    const hello = (student ? (tamil ? `வணக்கம் ${firstName}! ` : `Hello ${firstName}! `) : '') + answered
    if (subject === 'all' && available.length > 1) {
      const names = spokenList(available.map((id) => subjectName(id, tamil)), tamil, tamil ? ', ' : ' and ')
      return [phrase(`${hello}You have lessons in ${names}. Say a subject, or a lesson name such as ${titles}.`,
        `${hello}உங்களுக்கு ${names} பாடங்கள் உள்ளன. ஒரு பாடப்பிரிவையோ, ${titles} போன்ற பாடத்தின் பெயரையோ சொல்லுங்கள்.`)]
    }
    return [phrase(`${hello}Which lesson would you like to open? You can say ${titles}.`,
      `${hello}எந்தப் பாடத்தைத் திறக்க வேண்டும்? ${titles} என்று சொல்லுங்கள்.`)]
  }

  // A follow-up question for the teacher, asked hands-free after hearing an answer.
  const followUp = useVoiceFollowUp({ doubts, language })
  const conversation = useConversation({
    voice,
    onText: (text) => { if (!followUp.onText(text)) setHeard(text) },
    onUtterance: chooseLesson,
    paused: followUp.sending,
    silenceNotice: [phrase('I did not hear anything, so I have stopped listening.', 'எதுவும் கேட்கவில்லை, அதனால் கேட்பதை நிறுத்திவிட்டேன்.')],
  })
  const reader = useAnswerReader(conversation, voice, language, followUp.heard)

  useEffect(() => {
    // "Library" was spoken inside a lesson, so keep the conversation going here.
    if (!handsFreeHandoff.active) return
    handsFreeHandoff.active = false
    conversation.start(prompt())
  }, []) // Only when the library opens.

  function chooseSubject(next: SubjectId | 'all') {
    setSubject(next)
    setQuery('')
  }

  function chooseLesson(text: string) {
    if (followUp.handle(text, conversation)) {
      setHeard('')
      return
    }
    const command = parseVoiceCommand(text)
    if (command?.kind === 'stop') {
      conversation.stop([phrase('Okay, I have stopped listening.', 'சரி, கேட்பதை நிறுத்திவிட்டேன்.')])
      return
    }
    if (command?.kind === 'language') {
      if (command.language !== language) onLanguage(command.language)
      const next = command.language === 'ta'
      conversation.sayAfterUpdate([next
        ? { text: `இனி தமிழில் பேசலாம். ${titlesIn(subject, true)} என்று சொல்லுங்கள்.`, language: 'ta' }
        : { text: `Now speaking English. You can say ${titlesIn(subject, false)}.`, language: 'en' }])
      return
    }
    if (command?.kind === 'answers' && doubts?.enabled) {
      followUp.readAnswers(doubts.doubts, conversation)
      return
    }
    if (command?.kind === 'followUp' && doubts?.enabled) {
      followUp.start(conversation)
      return
    }
    if (command?.kind === 'teacher' && doubts?.enabled) {
      conversation.say([phrase('Open a lesson and ask your question there. If the lesson cannot answer it, it goes to your teacher.',
        'ஒரு பாடத்தைத் திறந்து அங்கே உங்கள் கேள்வியைக் கேளுங்கள். பாடத்தில் பதில் இல்லையென்றால், அது உங்கள் ஆசிரியருக்குச் செல்லும்.')])
      return
    }
    if (command) {
      conversation.say(prompt())
      return
    }
    if (everySubject.test(normalize(text))) {
      chooseSubject('all')
      conversation.say([phrase(`All subjects. You can say ${titlesIn('all', false)}.`, `எல்லாப் பாடப்பிரிவுகளும். ${titlesIn('all', true)} என்று சொல்லுங்கள்.`)])
      return
    }
    const id = matchSpokenChoice(text, [
      ...gradeVideos.map((video) => ({ id: video.id, names: [video.title, ...(video.notes ? [video.notes.title] : [])] })),
      ...gradeLessons.map((lesson) => ({ id: lesson.id, names: [lesson.title, demoTitle(lesson, true)] })),
    ])
    if (id) {
      handsFreeHandoff.active = true
      onSelectLesson(id)
      return
    }
    const spokenSubject = subjectFromText(text)
    if (spokenSubject && available.includes(spokenSubject)) {
      chooseSubject(spokenSubject)
      const count = [...gradeVideos, ...gradeLessons].filter((item) => subjectOf(item) === spokenSubject).length
      conversation.say([phrase(
        `${subjectName(spokenSubject)}: ${count} ${count === 1 ? 'lesson' : 'lessons'}. You can say ${titlesIn(spokenSubject, false)}.`,
        `${subjectName(spokenSubject, true)}: ${count} பாடங்கள். ${titlesIn(spokenSubject, true)} என்று சொல்லுங்கள்.`)])
      return
    }
    conversation.say([phrase(`I could not find that lesson. You can say ${titles}.`,
      `அந்தப் பாடம் கிடைக்கவில்லை. ${titles} என்று சொல்லுங்கள்.`)])
  }

  const status = !conversation.talking ? (tamil ? 'பாடப்பிரிவையோ பாடத்தின் பெயரையோ சொல்லித் திறக்கலாம்.' : 'Say a subject or a lesson name to open it.')
    : voice.voiceState === 'listening' ? (tamil ? 'கேட்கிறேன்… பாடத்தின் பெயரைச் சொல்லுங்கள்' : 'Listening… say a subject or a lesson')
      : voice.voiceState === 'speaking' ? (tamil ? 'பேசுகிறேன்…' : 'Speaking…') : (tamil ? 'தயாராகிறது…' : 'Getting ready…')

  const kicker = student
    ? (tamil ? `வணக்கம், ${firstName}` : `Hello, ${firstName}`) + (studentClass ? ' · ' + classLabel(studentClass, tamil) : '')
    : tamil ? 'மாணவர் பார்வை' : 'Student view'
  const heading = student ? (tamil ? 'என் பாடங்கள்' : 'My lessons') : (tamil ? 'பாட நூலகம்' : 'Lesson library')
  const intro = student
    ? studentClass
      ? (tamil ? `${classLabel(studentClass, true)}க்கான பாடங்கள். ஒரு பாடப்பிரிவைத் தேர்ந்தெடுங்கள், அல்லது பாடத்தின் பெயரைச் சொல்லுங்கள்.`
        : `Lessons for ${classLabel(studentClass)}. Choose a subject, or say the name of a lesson.`)
      : ''
    : account.role === 'teacher'
      ? (tamil ? `உங்கள் பாடங்களில் மாணவர்கள் பார்க்கும் பாடங்கள்: ${account.subjects.map((id) => subjectName(id, true)).join(', ')}.`
        : `The published lessons students see in your subjects: ${account.subjects.map((id) => subjectName(id)).join(', ')}.`)
      : (tamil ? 'எல்லா வகுப்புகளிலும் வெளியிடப்பட்ட பாடங்கள்.' : 'Published lessons in every class.')
  const allLabel = tamil ? 'எல்லாப் பாடங்களும்' : 'All subjects'

  return (
    <section className="sw-library" lang={language}>
      <div className="sw-kicker"><span className="sw-kicker-line" />{kicker}</div>
      <div className="sw-header-row">
        <div>
          <h1>{heading}</h1>
          <p className="sw-intro">{intro}</p>
        </div>
        <LanguageSwitch value={language} onChange={onLanguage} />
      </div>
      {voice.canListen && total > 0 && (
        <div className={'sw-talk sw-library-talk' + (conversation.talking ? ' sw-talk-' + voice.voiceState : ' sw-talk-off')}>
          <button type="button" className="sw-talk-button" aria-pressed={conversation.talking} onClick={() => {
            if (conversation.talking) conversation.stop()
            else {
              setHeard('')
              conversation.start(prompt())
            }
          }}>
            <span className="sw-talk-icon" aria-hidden="true">{conversation.talking ? <Square size={17} /> : <Mic size={22} />}</span>
            <span>{conversation.talking ? (tamil ? 'உரையாடலை நிறுத்து' : 'Stop talking') : (tamil ? 'குரலால் பாடத்தைத் திற' : 'Open a lesson by voice')}</span>
          </button>
          <p className="sw-talk-status" role="status">{status}{conversation.talking && heard && <span className="sw-talk-heard" lang={language}>“{heard}”</span>}</p>
          {voice.voiceMessage && <p className="sw-talk-status">{voice.voiceMessage}</p>}
        </div>
      )}
      {voice.canListen && <VoiceFollowUpCard followUp={followUp} talk={conversation} talking={conversation.talking} language={language} />}
      {doubts?.enabled && (
        <div className="sw-my-questions">
          <MyQuestions doubts={doubts.doubts} language={language} speakingId={reader.speakingId} onListen={voice.canSpeak ? reader.listen : undefined}
            onStop={reader.stop} onWithdraw={doubts.withdraw} onSeen={(ids) => void doubts.markSeen(ids)} onOpenLesson={onSelectLesson}
            onFollowUp={doubts.send} voice={voice} pauseConversation={() => { if (conversation.isActive()) conversation.stop() }} />
        </div>
      )}
      {(grades.length > 1 || available.length > 0) && (
        <div className="sw-filters">
          {grades.length > 1 && (
            <label className="sw-grade-filter">{tamil ? 'வகுப்பு' : 'Class'}
              <select value={grade} onChange={(event) => setGrade(event.target.value === 'all' ? 'all' : Number(event.target.value))}>
                <option value="all">{tamil ? 'எல்லா வகுப்புகளும்' : 'All classes'}</option>
                {grades.map((value) => <option key={value} value={value}>{gradeName(value, tamil)}</option>)}
              </select>
            </label>
          )}
          {available.length > 0 && (
            <div className="sw-subjects" role="group" aria-label={tamil ? 'பாடப்பிரிவுகள்' : 'Subjects'}>
              {(['all', ...available] as const).map((id) => {
                const count = id === 'all' ? total : [...gradeVideos, ...gradeLessons].filter((item) => subjectOf(item) === id).length
                return (
                  <button key={id} type="button" aria-pressed={subject === id} onClick={() => chooseSubject(id)}>
                    {id === 'all' ? allLabel : subjectName(id, tamil)}<span className="sw-count">{count}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}
      <div className="sw-library-toolbar">
        <h2><LibraryBig size={21} />{subject === 'all' ? (tamil ? 'வெளியிடப்பட்ட பாடங்கள்' : 'Published lessons') : subjectName(subject, tamil)} <span className="sw-count">{filtered.length + filteredVideos.length}</span></h2>
        <label className="sw-search"><Search size={17} /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tamil ? 'பாடங்களைத் தேடுங்கள்…' : 'Search lessons…'} aria-label={tamil ? 'பாடங்களைத் தேடுங்கள்' : 'Search lessons'} />{query && <button type="button" onClick={() => setQuery('')} aria-label={tamil ? 'தேடலை அழி' : 'Clear search'}><X size={15} /></button>}</label>
      </div>
      {filtered.length + filteredVideos.length === 0 ? <div className="sw-empty"><BookOpen size={30} /><h3>{search ? (tamil ? 'பாடங்கள் கிடைக்கவில்லை' : 'No matching lessons') : (tamil ? 'பாடங்கள் இன்னும் வெளியாகவில்லை' : 'No lessons published yet')}</h3><p>{search ? (tamil ? 'வேறு தலைப்பு அல்லது பாடப்பிரிவைத் தேடுங்கள்.' : 'Try another title or subject.') : (tamil ? 'ஆசிரியர் வெளியிடும் பாடங்கள் இங்கே தோன்றும்.' : 'Lessons appear here when a teacher publishes them.')}</p></div> :
        <div className="sw-library-grid">
          {filteredVideos.map((video) => (
            <article className="sw-lesson-card" key={video.id}>
              <div className="sw-cover-wrap">
                <div className="sw-cover sw-cover-video" aria-hidden="true">
                  {video.frames[0] ? <img src={frameUrl(video.id, video.frames[0].id)} alt="" loading="lazy" /> : <Video size={55} />}
                  <span className="sw-video-label"><Video size={13} />{tamil ? 'வகுப்பு வீடியோ' : 'Class video'}</span>
                </div>
              </div>
              <div className="sw-card-body">
                <span className="sw-subject">{demoSubject(video, tamil)}{!student && video.grade ? ' · ' + gradeName(video.grade, tamil) : ''}</span>
                <h3>{video.title}</h3>
                <div className="sw-meta">{video.notes && <span><ListVideo size={15} />{video.notes.sections.length} {tamil ? 'பகுதிகள்' : 'parts'}</span>}<span><Clock3 size={15} />{clock(video.durationMs)}</span></div>
                <button type="button" className="sw-open" onClick={() => onSelectLesson(video.id)} aria-label={tamil ? `${video.title} வகுப்பைத் திற` : `Open class video: ${video.title}`}>{tamil ? 'கேட்டுக் கற்கலாம்' : 'Ask by voice'}<ArrowRight size={17} /></button>
              </div>
            </article>
          ))}
          {filtered.map((lesson) => (
            <article className="sw-lesson-card" key={lesson.id}>
              <div className="sw-cover-wrap">
                <LessonCover lesson={lesson} tamil={tamil} />
                {lesson.isDemo && <span className="sw-demo-label">{tamil ? 'மாதிரிப் பாடம்' : 'Demo lesson'}</span>}
              </div>
              <div className="sw-card-body">
                <span className="sw-subject">{demoSubject(lesson, tamil)}{!student && lesson.grade ? ' · ' + gradeName(lesson.grade, tamil) : ''}</span>
                <h3>{demoTitle(lesson, tamil)}</h3>
                <div className="sw-meta"><span><Layers3 size={15} />{lesson.snapshots.length} {tamil ? 'பலகைப் பதிவுகள்' : 'board states'}</span><span><Clock3 size={15} />{formatTime(sessionTime(lesson))}</span></div>
                <button type="button" className="sw-open" onClick={() => onSelectLesson(lesson.id)} aria-label={tamil ? `${demoTitle(lesson, true)} பாடத்தைத் திற` : `Open lesson: ${lesson.title}`}>{tamil ? 'பாடத்தைத் திற' : 'Open lesson'}<ArrowRight size={17} /></button>
              </div>
            </article>
          ))}
        </div>}
    </section>
  )
}
