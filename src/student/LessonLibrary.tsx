import { useEffect, useState } from 'react'
import { ArrowRight, BookOpen, Clock3, Layers3, LibraryBig, ListVideo, Mic, Search, Square, Video, X } from 'lucide-react'
import { LessonArt } from '../components/Artwork'
import Board from '../components/Board'
import { clock, formatTime, matchSpokenChoice, parseVoiceCommand, sessionTime, type Language, type Lesson, type VideoLesson } from '../core'
import { frameUrl } from '../videoApi'
import { handsFreeHandoff, useConversation } from './useConversation'
import { useLessonVoice, type SpeechPart } from './useLessonVoice'

export type { Language } from '../core'

export function LanguageSwitch({ value, onChange }: { value: Language; onChange: (language: Language) => void }) {
  return (
    <div className="sw-language" role="group" aria-label={value === 'ta' ? 'மொழி' : 'Workspace language'}>
      <button type="button" lang="en" aria-pressed={value === 'en'} onClick={() => onChange('en')}>English</button>
      <button type="button" lang="ta" aria-pressed={value === 'ta'} onClick={() => onChange('ta')}>தமிழ்</button>
    </div>
  )
}

export function demoTitle(lesson: Lesson, tamil: boolean) {
  if (tamil && lesson.id === 'demo-linear') return 'நேரியல் சமன்பாடுகள்'
  if (tamil && lesson.id === 'demo-geometry') return 'செங்கோண முக்கோணங்கள்'
  return lesson.title
}

export function demoSubject(lesson: Lesson, tamil: boolean) {
  if (tamil && lesson.id === 'demo-linear') return 'கணிதம்'
  if (tamil && lesson.id === 'demo-geometry') return 'வடிவியல்'
  return lesson.subject
}

function LessonCover({ lesson }: { lesson: Lesson }) {
  if (lesson.id === 'demo-linear' || lesson.id === 'demo-geometry') {
    return <div className="sw-cover" aria-hidden="true"><LessonArt geometry={lesson.id === 'demo-geometry'} /></div>
  }
  const snapshot = lesson.snapshots.find((item) => item.objects.length)
  return <div className="sw-cover sw-cover-custom" aria-hidden="true">{snapshot ? <Board snapshot={snapshot} /> : <BookOpen size={55} />}</div>
}

/** "A, B or C" in the student's language. */
function spokenList(items: string[], tamil: boolean) {
  if (items.length < 2) return items.join('')
  return items.slice(0, -1).join(', ') + (tamil ? ' அல்லது ' : ' or ') + items[items.length - 1]
}

export default function LessonLibrary({ studentName, lessons, videos = [], language, onLanguage, onSelectLesson }: {
  studentName?: string
  lessons: Lesson[]
  /** Published class videos, listed first. */
  videos?: VideoLesson[]
  language: Language
  onLanguage: (language: Language) => void
  onSelectLesson: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  const [heard, setHeard] = useState('')
  const tamil = language === 'ta'
  const voice = useLessonVoice(language)
  const search = query.trim().toLocaleLowerCase()
  const filtered = lessons.filter((lesson) => [lesson.title, demoTitle(lesson, tamil), lesson.subject, demoSubject(lesson, tamil)]
    .some((text) => text.toLocaleLowerCase().includes(search)))
  const filteredVideos = videos.filter((video) => [video.title, video.subject].some((text) => text.toLocaleLowerCase().includes(search)))
  const total = lessons.length + videos.length
  const phrase = (en: string, ta: string): SpeechPart => ({ text: tamil ? ta : en, language })
  const names = (next: boolean) => spokenList([...videos.map((video) => video.title), ...lessons.map((lesson) => demoTitle(lesson, next))].slice(0, 4), next)
  const titles = names(tamil)

  function prompt(): SpeechPart[] {
    if (!total) return [phrase('No lessons are published yet.', 'இன்னும் பாடங்கள் எதுவும் வெளியிடப்படவில்லை.')]
    const hello = studentName ? (tamil ? `வணக்கம் ${studentName}! ` : `Hello ${studentName}! `) : ''
    return [phrase(`${hello}Which lesson would you like to open? You can say ${titles}.`,
      `${hello}எந்தப் பாடத்தைத் திறக்க வேண்டும்? ${titles} என்று சொல்லுங்கள்.`)]
  }

  const conversation = useConversation({
    voice,
    onText: setHeard,
    onUtterance: chooseLesson,
    silenceNotice: [phrase('I did not hear anything, so I have stopped listening.', 'எதுவும் கேட்கவில்லை, அதனால் கேட்பதை நிறுத்திவிட்டேன்.')],
  })

  useEffect(() => {
    // "Library" was spoken inside a lesson, so keep the conversation going here.
    if (!handsFreeHandoff.active) return
    handsFreeHandoff.active = false
    conversation.start(prompt())
  }, []) // Only when the library opens.

  function chooseLesson(text: string) {
    const command = parseVoiceCommand(text)
    if (command?.kind === 'stop') {
      conversation.stop([phrase('Okay, I have stopped listening.', 'சரி, கேட்பதை நிறுத்திவிட்டேன்.')])
      return
    }
    if (command?.kind === 'language') {
      if (command.language !== language) onLanguage(command.language)
      const next = command.language === 'ta'
      conversation.sayAfterUpdate([next
        ? { text: `இனி தமிழில் பேசலாம். ${names(true)} என்று சொல்லுங்கள்.`, language: 'ta' }
        : { text: `Now speaking English. You can say ${names(false)}.`, language: 'en' }])
      return
    }
    if (command) {
      conversation.say(prompt())
      return
    }
    const id = matchSpokenChoice(text, [
      ...videos.map((video) => ({ id: video.id, names: [video.title, video.subject, ...(video.notes ? [video.notes.title] : [])] })),
      ...lessons.map((lesson) => ({ id: lesson.id, names: [lesson.title, demoTitle(lesson, true), lesson.subject, demoSubject(lesson, true)] })),
    ])
    if (id) {
      handsFreeHandoff.active = true
      onSelectLesson(id)
      return
    }
    conversation.say([phrase(`I could not find that lesson. You can say ${titles}.`,
      `அந்தப் பாடம் கிடைக்கவில்லை. ${titles} என்று சொல்லுங்கள்.`)])
  }

  const status = !conversation.talking ? (tamil ? 'பாடத்தின் பெயரைச் சொல்லித் திறக்கலாம்.' : 'Say the name of a lesson to open it.')
    : voice.voiceState === 'listening' ? (tamil ? 'கேட்கிறேன்… பாடத்தின் பெயரைச் சொல்லுங்கள்' : 'Listening… say a lesson name')
      : voice.voiceState === 'speaking' ? (tamil ? 'பேசுகிறேன்…' : 'Speaking…') : (tamil ? 'தயாராகிறது…' : 'Getting ready…')

  return (
    <section className="sw-library" lang={language}>
      <div className="sw-kicker"><span className="sw-kicker-line" />{studentName ? (tamil ? `வணக்கம், ${studentName}` : `Hello, ${studentName}`) : tamil ? 'மாணவர் பகுதி' : 'Student workspace'}</div>
      <div className="sw-header-row">
        <div>
          <h1>{tamil ? 'பாட நூலகம்' : 'Lesson library'}</h1>
          <p className="sw-intro">{tamil ? 'ஆசிரியரின் விளக்கங்களையும் அவற்றுடன் இணைந்த பலகைப் பதிவுகளையும் பாருங்கள்.' : 'Explore the board, replay an explanation, and ask questions about a lesson.'}</p>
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
      <div className="sw-library-toolbar">
        <h2><LibraryBig size={21} />{tamil ? 'வெளியிடப்பட்ட பாடங்கள்' : 'Published lessons'} <span className="sw-count">{total}</span></h2>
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
                <span className="sw-subject">{video.subject}</span>
                <h3>{video.title}</h3>
                <div className="sw-meta">{video.notes && <span><ListVideo size={15} />{video.notes.sections.length} {tamil ? 'பகுதிகள்' : 'parts'}</span>}<span><Clock3 size={15} />{clock(video.durationMs)}</span></div>
                <button type="button" className="sw-open" onClick={() => onSelectLesson(video.id)} aria-label={tamil ? `${video.title} வகுப்பைத் திற` : `Open class video: ${video.title}`}>{tamil ? 'கேட்டுக் கற்கலாம்' : 'Ask by voice'}<ArrowRight size={17} /></button>
              </div>
            </article>
          ))}
          {filtered.map((lesson) => (
            <article className="sw-lesson-card" key={lesson.id}>
              <div className="sw-cover-wrap">
                <LessonCover lesson={lesson} />
                {lesson.isDemo && <span className="sw-demo-label">{tamil ? 'மாதிரிப் பாடம்' : 'Demo lesson'}</span>}
              </div>
              <div className="sw-card-body">
                <span className="sw-subject">{demoSubject(lesson, tamil)}</span>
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
