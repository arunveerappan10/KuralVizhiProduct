import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { AlertTriangle, CheckCircle2, Circle, Eye, LoaderCircle, MessageCircleQuestion, Pencil, RotateCcw, Sparkles, Trash2, UploadCloud, Users, Video } from 'lucide-react'
import { clock, gradeName, subjectName, type Language, type LessonActivity, type SubjectId, type VideoLesson, type VideoStage } from '../core'
import { subjectOf } from '../auth/access'
import { isStudent, studentGrade, teacherGrades, teacherClassList, type Account, type Teacher } from '../auth/accounts'
import { listDoubts, listPeople, schoolReport } from '../schoolApi'
import { deleteVideo, frameUrl, listVideos, retryVideo, tutorStatus, updateVideo, uploadVideo, type TutorStatus } from '../videoApi'
import { noAiNoticeText } from './videoNotice'
import { localMessage, problemText, useWords } from '../i18n'
import '../student/video.css'

const stages: { id: VideoStage; label: string; labelTa: string }[] = [
  { id: 'reading', label: 'Reading the video', labelTa: 'வீடியோவைப் படிக்கிறது' },
  { id: 'frames', label: 'Capturing the board', labelTa: 'பலகையைப் படமெடுக்கிறது' },
  { id: 'transcribing', label: 'Transcribing the teacher’s voice', labelTa: 'ஆசிரியரின் பேச்சை எழுத்தாக்குகிறது' },
  { id: 'understanding', label: 'Understanding the lesson with AI', labelTa: 'AI மூலம் பாடத்தைப் புரிந்துகொள்கிறது' },
]

function megabytes(bytes: number) {
  return (bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0) + ' MB'
}

function Progress({ lesson }: { lesson: VideoLesson }) {
  const { t, tamil } = useWords()
  const active = stages.findIndex((stage) => stage.id === lesson.stage)
  return (
    <ol className="vu-stages" aria-label={t('Processing steps', 'செயலாக்கப் படிகள்')}>
      {stages.map((stage, index) => {
        const state = index < active ? 'done' : index === active ? 'active' : 'waiting'
        return (
          <li key={stage.id} data-state={state}>
            {state === 'done' ? <CheckCircle2 size={16} /> : state === 'active' ? <LoaderCircle size={16} /> : <Circle size={16} />}
            {tamil ? stage.labelTa : stage.label}{state === 'active' && lesson.progress > 0 && lesson.progress < 1 && ` · ${Math.round(lesson.progress * 100)}%`}
          </li>
        )
      })}
    </ol>
  )
}

/** The class and subject a video is filed under. Students see a published video for their class. */
function Filing({ teacher, video, onChange }: { teacher: Teacher; video: VideoLesson; onChange: (changes: { subjectId?: SubjectId; grade?: number }) => void }) {
  const { t, tamil } = useWords()
  const subject = subjectOf(video)
  return (
    <div className="vu-filing">
      <label>{t('Class', 'வகுப்பு')}
        <select value={video.grade ?? ''} onChange={(event) => onChange({ grade: Number(event.target.value) })}>
          {video.grade === undefined && <option value="" disabled>{t('Choose a class', 'வகுப்பைத் தேர்ந்தெடுங்கள்')}</option>}
          {teacherGrades(teacher).map((grade) => <option key={grade} value={grade}>{gradeName(grade, tamil)}</option>)}
        </select>
      </label>
      <label>{t('Subject', 'பாடப்பிரிவு')}
        <select value={subject && teacher.subjects.includes(subject) ? subject : ''} onChange={(event) => onChange({ subjectId: event.target.value as SubjectId })}>
          {!(subject && teacher.subjects.includes(subject)) && <option value="" disabled>{t('Choose a subject', 'பாடப்பிரிவைத் தேர்ந்தெடுங்கள்')}</option>}
          {teacher.subjects.map((id) => <option key={id} value={id}>{subjectName(id, tamil)}</option>)}
        </select>
      </label>
    </div>
  )
}

/** Teachers upload a recorded class. KuralVizhi reads the board, transcribes the voice and prepares the tutor. */
export default function VideoUpload({ account, onOpenStudent, onOpenQuestions }: {
  account: Teacher
  onOpenStudent: (id: string) => void
  onOpenQuestions: () => void
}) {
  const { t, tamil } = useWords()
  const [videos, setVideos] = useState<VideoLesson[]>([])
  const [activity, setActivity] = useState<LessonActivity[]>([])
  // The other teachers, and the students in this teacher's classes.
  const [people, setPeople] = useState<Account[]>([])
  const [waiting, setWaiting] = useState(0)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [newTitle, setNewTitle] = useState('')
  const [status, setStatus] = useState<TutorStatus | null>(null)
  const ai = status ? status.ai : null
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [subjectId, setSubjectId] = useState<SubjectId | ''>(account.subjects.length === 1 ? account.subjects[0] : '')
  const [grade, setGrade] = useState<number | ''>('')
  const [language, setLanguage] = useState<Language>(account.language)
  const [uploading, setUploading] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const cancel = useRef<(() => void) | null>(null)
  const processing = videos.some((video) => video.status === 'processing')
  const nameOf = (id: string) => {
    const person = people.find((item) => item.id === id)
    return person ? (tamil ? person.nameTa : person.name) : t('another teacher', 'வேறொரு ஆசிரியர்')
  }

  async function refresh() {
    try {
      setVideos(await listVideos())
    } catch (problem) {
      setError(problemText(problem, t('Class videos could not be loaded.', 'வகுப்பு வீடியோக்களை ஏற்ற முடியவில்லை.'), tamil))
    }
    schoolReport().then((report) => setActivity(report.activity)).catch(() => undefined)
  }

  useEffect(() => {
    void refresh()
    tutorStatus().then(setStatus).catch(() => setUnavailable(true))
    listPeople().then(setPeople).catch(() => undefined)
    listDoubts().then((doubts) => setWaiting(doubts.filter((doubt) => doubt.status === 'open').length)).catch(() => undefined)
    return () => cancel.current?.()
  }, [])

  // Poll while a video is being processed.
  useEffect(() => {
    if (!processing) return
    const timer = window.setInterval(() => void refresh(), 1500)
    return () => window.clearInterval(timer)
  }, [processing])

  function choose(chosen: File | undefined) {
    if (!chosen) return
    setError('')
    if (!/^(video|audio)\//.test(chosen.type)) {
      setError(t('Choose a video file, such as MP4 or WebM.', 'MP4, WebM போன்ற வீடியோ கோப்பைத் தேர்ந்தெடுங்கள்.'))
      return
    }
    setFile(chosen)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!file || uploading !== null) return
    if (!grade || !subjectId) {
      setError(t('Choose the class and subject this video is for.', 'இந்த வீடியோ எந்த வகுப்புக்கும் பாடப்பிரிவுக்கும் உரியது என்பதைத் தேர்ந்தெடுங்கள்.'))
      return
    }
    setError('')
    setUploading(0)
    const upload = uploadVideo(file, { title: title.trim(), subjectId, grade, language }, setUploading)
    cancel.current = upload.cancel
    try {
      const lesson = await upload.done
      setVideos((items) => [lesson, ...items.filter((item) => item.id !== lesson.id)])
      setFile(null)
      setTitle('')
    } catch (problem) {
      setError(problemText(problem, t('The upload failed.', 'பதிவேற்றம் தோல்வியடைந்தது.'), tamil))
    } finally {
      cancel.current = null
      setUploading(null)
    }
  }

  async function change(action: () => Promise<VideoLesson | void>) {
    setError('')
    try {
      await action()
    } catch (problem) {
      setError(problemText(problem, t('The change could not be saved.', 'மாற்றத்தைச் சேமிக்க முடியவில்லை.'), tamil))
    }
    await refresh()
  }

  function onDrop(event: DragEvent) {
    event.preventDefault()
    setOver(false)
    choose(event.dataTransfer.files[0])
  }

  if (unavailable) {
    return (
      <section className="vu-page">
        <h1>{t('Upload a class video', 'வகுப்பு வீடியோவைப் பதிவேற்றுங்கள்')}</h1>
        <p className="vu-intro">{t('Class videos need the full KuralVizhi server, which runs with Docker Compose or Node.js. This hosted demo cannot process videos.',
          'வகுப்பு வீடியோக்களுக்கு முழுமையான குரல்விழி சேவையகம் தேவை; அது Docker Compose அல்லது Node.js மூலம் இயங்கும். இந்த இணைய மாதிரியால் வீடியோக்களைச் செயலாக்க முடியாது.')}</p>
      </section>
    )
  }

  return (
    <section className="vu-page">
      <span className="vl-kicker"><Video size={14} />{t('Teacher · Class videos', 'ஆசிரியர் · வகுப்பு வீடியோக்கள்')}</span>
      <h1>{t('Upload a class video', 'வகுப்பு வீடியோவைப் பதிவேற்றுங்கள்')}</h1>
      <p className="vu-intro">
        {t('Upload a recording of your class. KuralVizhi captures the board, transcribes what you say, and prepares a voice tutor. Students in the class you choose can then ask questions aloud in English or Tamil and hear detailed explanations, including steps you did not have time to explain.',
          'உங்கள் வகுப்பின் பதிவைப் பதிவேற்றுங்கள். குரல்விழி பலகையைப் படமெடுத்து, நீங்கள் சொல்வதை எழுத்தாக்கி, குரல் வழி விளக்கத்தைத் தயார்செய்யும். பிறகு நீங்கள் தேர்ந்தெடுக்கும் வகுப்பின் மாணவர்கள் ஆங்கிலத்திலோ தமிழிலோ குரலில் கேள்வி கேட்டு, விரிவான விளக்கங்களைக் கேட்கலாம்; நீங்கள் விளக்க நேரம் இல்லாமல் விட்ட படிகளும் அதில் அடங்கும்.')}
      </p>
      {waiting > 0 && (
        <p className="vu-questions">
          <MessageCircleQuestion size={18} />
          <span>{t(`${waiting} student ${waiting === 1 ? 'question is' : 'questions are'} waiting for your answer.`, `${waiting} மாணவர் கேள்விகள் உங்கள் பதிலுக்காகக் காத்திருக்கின்றன.`)}</span>
          <button type="button" className="vu-button" onClick={onOpenQuestions}>{t('Answer questions', 'கேள்விகளுக்குப் பதில் சொல்லுங்கள்')}</button>
        </p>
      )}

      <form className="vu-form" onSubmit={submit}>
        <label className={'vu-drop' + (over ? ' vu-over' : '')} onDragOver={(event) => { event.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
          <UploadCloud size={34} />
          <strong>{file ? file.name : t('Drop a class video here, or choose a file', 'வகுப்பு வீடியோவை இங்கே இழுத்துவிடுங்கள், அல்லது கோப்பைத் தேர்ந்தெடுங்கள்')}</strong>
          <small>{file ? megabytes(file.size) : t('MP4, WebM, MOV or MKV. Up to two hours. Audio recordings also work.', 'MP4, WebM, MOV அல்லது MKV. இரண்டு மணி நேரம் வரை. ஒலிப்பதிவுகளும் ஏற்கப்படும்.')}</small>
          <input type="file" accept="video/*,audio/*" onChange={(event) => choose(event.target.files?.[0])} />
        </label>
        <div className="vu-fields">
          <label>{t('Title (optional)', 'தலைப்பு (விருப்பம்)')}<input value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} placeholder={t('KuralVizhi can suggest one', 'குரல்விழி ஒரு தலைப்பைப் பரிந்துரைக்கும்')} /></label>
          <label>{t('Class', 'வகுப்பு')}
            <select value={grade} required aria-describedby="vu-class-hint" onChange={(event) => setGrade(Number(event.target.value))}>
              <option value="" disabled>{t('Choose a class', 'வகுப்பைத் தேர்ந்தெடுங்கள்')}</option>
              {teacherGrades(account).map((value) => <option key={value} value={value}>{gradeName(value, tamil)}</option>)}
            </select>
          </label>
          <label>{t('Subject', 'பாடப்பிரிவு')}
            <select value={subjectId} required onChange={(event) => setSubjectId(event.target.value as SubjectId)}>
              <option value="" disabled>{t('Choose a subject', 'பாடப்பிரிவைத் தேர்ந்தெடுங்கள்')}</option>
              {account.subjects.map((id) => <option key={id} value={id}>{subjectName(id, tamil)}</option>)}
            </select>
          </label>
          <label>{t('Language you teach in', 'நீங்கள் கற்பிக்கும் மொழி')}<select value={language} onChange={(event) => setLanguage(event.target.value as Language)}><option value="en">English</option><option value="ta">{t('தமிழ் · Tamil', 'தமிழ்')}</option></select></label>
        </div>
        <p className="vu-hint" id="vu-class-hint">{t(`Only the classes you teach are listed: ${teacherClassList(account)}. Students of the class you choose see the video after you publish it.`,
          `நீங்கள் கற்பிக்கும் வகுப்புகள் மட்டுமே உள்ளன: ${teacherClassList(account, true)}. நீங்கள் வெளியிட்ட பிறகு, தேர்ந்தெடுத்த வகுப்பின் மாணவர்கள் வீடியோவைப் பார்ப்பார்கள்.`)}</p>
        {ai !== null && (
          <p className={'vu-ai' + (ai ? ' vu-ai-on' : '')}>
            {ai ? <Sparkles size={16} /> : <AlertTriangle size={16} />}
            {ai ? t(`AI tutor is on (${status?.provider} · ${status?.model}). Students get full spoken explanations in English and Tamil.`,
              `AI விளக்கம் இயங்குகிறது (${status?.provider} · ${status?.model}). மாணவர்களுக்கு ஆங்கிலத்திலும் தமிழிலும் முழுமையான குரல் விளக்கங்கள் கிடைக்கும்.`)
              : t('AI tutor is off. Add a free GEMINI_API_KEY (or an ANTHROPIC_API_KEY) to the server’s .env file and restart it. Until then, students hear the teacher’s own words that best match their question.',
                'AI விளக்கம் அணைக்கப்பட்டுள்ளது. சேவையகத்தின் .env கோப்பில் இலவச GEMINI_API_KEY-ஐ (அல்லது ANTHROPIC_API_KEY-ஐ) சேர்த்து, சேவையகத்தை மீண்டும் தொடங்குங்கள். அதுவரை, மாணவரின் கேள்விக்கு மிகப் பொருத்தமான ஆசிரியரின் சொந்தச் சொற்களே கேட்கும்.')}
          </p>
        )}
        {uploading !== null && <div className="vu-bar" role="progressbar" aria-label={t('Upload progress', 'பதிவேற்ற முன்னேற்றம்')} aria-valuenow={Math.round(uploading * 100)}><span style={{ width: `${uploading * 100}%` }} /></div>}
        {error && <p className="vu-error" role="alert">{error}</p>}
        <div className="vu-actions">
          <button className="vu-primary" disabled={!file || !grade || !subjectId || uploading !== null}><UploadCloud size={16} />{uploading !== null ? t(`Uploading… ${Math.round(uploading * 100)}%`, `பதிவேற்றுகிறது… ${Math.round(uploading * 100)}%`) : t('Upload and prepare', 'பதிவேற்றித் தயார்செய்')}</button>
          {uploading !== null && <button type="button" className="vu-button" onClick={() => cancel.current?.()}>{t('Cancel upload', 'பதிவேற்றத்தை ரத்துசெய்')}</button>}
        </div>
      </form>

      <section className="vu-list" aria-labelledby="vu-list-title">
        <h2 id="vu-list-title">{t(`Class videos in ${account.subjects.map((id) => subjectName(id)).join(', ')}`, `${account.subjects.map((id) => subjectName(id, true)).join(', ')} வகுப்பு வீடியோக்கள்`)}</h2>
        {videos.length === 0 && <p className="vu-intro">{t('No class videos yet.', 'இன்னும் வகுப்பு வீடியோக்கள் இல்லை.')}</p>}
        {videos.map((video) => (
          <article key={video.id} className="vu-item">
            {video.frames[0] ? <img className="vu-thumb" src={frameUrl(video.id, video.frames[0].id)} alt="" /> : <div className="vu-thumb"><Video size={28} /></div>}
            <div>
              {renaming === video.id ? (
                <form className="vu-rename" onSubmit={(event) => {
                  event.preventDefault()
                  const title = newTitle.trim()
                  if (!title) return
                  setRenaming(null)
                  void change(() => updateVideo(video.id, { title }))
                }}>
                  <label htmlFor={'vu-title-' + video.id}>{t('Title', 'தலைப்பு')}</label>
                  <input id={'vu-title-' + video.id} value={newTitle} maxLength={120} autoFocus onChange={(event) => setNewTitle(event.target.value)} />
                  <button className="vu-primary" disabled={!newTitle.trim()}>{t('Save title', 'தலைப்பைச் சேமி')}</button>
                  <button type="button" className="vu-button" onClick={() => setRenaming(null)}>{t('Cancel', 'ரத்துசெய்')}</button>
                </form>
              ) : (
                <h3>
                  {video.title || t('Untitled class', 'பெயரிடப்படாத வகுப்பு')}
                  {video.status === 'processing' && <span className="vu-badge">{t('Preparing', 'தயாராகிறது')}</span>}
                  {video.status === 'failed' && <span className="vu-badge">{t('Failed', 'தோல்வி')}</span>}
                  {video.status === 'ready' && <span className={'vu-badge' + (video.published ? ' vu-live' : '')}>{video.published ? t('Published', 'வெளியிடப்பட்டது') : t('Ready', 'தயார்')}</span>}
                </h3>
              )}
              <p className="vu-item-meta">
                {video.durationMs > 0 && `${clock(video.durationMs)} · `}{megabytes(video.bytes)} · {video.language === 'ta' ? t('Tamil', 'தமிழ்') : t('English', 'ஆங்கிலம்')}
                {video.status === 'ready' && t(` · ${video.frames.length} board photos · ${video.transcript.length} transcript lines`, ` · ${video.frames.length} பலகைப் படங்கள் · ${video.transcript.length} எழுத்து வடிவ வரிகள்`)}
                {video.teacherId && video.teacherId !== account.id && t(` · uploaded by ${nameOf(video.teacherId)}`, ` · பதிவேற்றியவர்: ${nameOf(video.teacherId)}`)}
              </p>
              <Filing teacher={account} video={video} onChange={(changes) => void change(() => updateVideo(video.id, changes))} />
              {(video.grade === undefined || !subjectOf(video)) && <p className="vu-ai"><AlertTriangle size={16} />{t('Students see this video once it has a class and a subject.', 'வகுப்பும் பாடப்பிரிவும் சேர்த்த பிறகுதான் மாணவர்கள் இந்த வீடியோவைப் பார்ப்பார்கள்.')}</p>}
              {video.published && video.grade !== undefined && (() => {
                const classSize = people.filter(isStudent).filter((student) => studentGrade(student) === video.grade).length
                const viewers = activity.filter((record) => record.lessonId === video.id).length
                return <p className="vu-reach"><Users size={15} />{t(`Watched by ${viewers} of ${classSize} students in ${gradeName(video.grade)}`, `${gradeName(video.grade, true)} மாணவர்கள் ${classSize} பேரில் ${viewers} பேர் பார்த்துள்ளனர்`)}</p>
              })()}
              {video.status === 'processing' && <Progress lesson={video} />}
              {video.status === 'failed' && <p className="vu-error">{localMessage(video.error ?? '', tamil)}</p>}
              {video.status === 'ready' && video.notes && <p className="vu-summary">{tamil && video.notes.summaryTa ? video.notes.summaryTa : video.notes.summary}</p>}
              {video.status === 'ready' && video.notice && (() => {
                // A notice saved before an AI key was added says what to do now that AI is on.
                const notice = noAiNoticeText(video.notice, ai, tamil) ?? localMessage(video.notice, tamil)
                return notice && <p className="vu-ai"><AlertTriangle size={16} />{notice}</p>
              })()}
              {video.notes && (
                <details className="vu-notes">
                  <summary>{t(`Review what the tutor learned (${video.notes.sections.length} parts)`, `குரல்விழி கற்றுக்கொண்டதைச் சரிபாருங்கள் (${video.notes.sections.length} பகுதிகள்)`)}</summary>
                  <ol>{video.notes.sections.map((section, index) => <li key={index}><strong>{clock(section.start)} {tamil && section.titleTa ? section.titleTa : section.title}.</strong> {section.teacherSaid}{section.board && <> <em>{t('Board:', 'பலகை:')} {section.board}</em></>}</li>)}</ol>
                  {video.notes.gaps.length > 0 && <><p><strong>{t('Steps you skipped, which students see and the tutor explains:', 'நீங்கள் விட்ட படிகள்; இவை மாணவர்களுக்குத் தெரியும், குரல்விழி இவற்றை விளக்கும்:')}</strong></p>
                    <ol>{video.notes.gaps.map((gap, index) => <li key={index}>{gap.at !== null && <strong>{clock(gap.at)} </strong>}{tamil && gap.textTa ? gap.textTa : gap.text}</li>)}</ol></>}
                </details>
              )}
              <div className="vu-actions">
                {video.status === 'ready' && (video.published
                  ? <button type="button" className="vu-button" onClick={() => void change(() => updateVideo(video.id, { published: false }))}>{t('Unpublish', 'வெளியீட்டை நிறுத்து')}</button>
                  : <button type="button" className="vu-primary" onClick={() => void change(() => updateVideo(video.id, { published: true }))}>{t('Publish to students', 'மாணவர்களுக்கு வெளியிடு')}</button>)}
                {video.status === 'ready' && <button type="button" className="vu-button" onClick={() => onOpenStudent(video.id)}><Eye size={15} />{t('Student view', 'மாணவர் பார்வை')}</button>}
                <button type="button" className="vu-button" aria-label={t(`Edit title of ${video.title || 'this class video'}`, `${video.title || 'இந்த வகுப்பு வீடியோ'}: தலைப்பைத் திருத்து`)} disabled={renaming === video.id}
                  onClick={() => { setRenaming(video.id); setNewTitle(video.title) }}><Pencil size={15} />{t('Edit title', 'தலைப்பைத் திருத்து')}</button>
                {(video.status === 'failed' || (video.status === 'ready' && !video.notes && ai)) && <button type="button" className="vu-button" onClick={() => void change(() => retryVideo(video.id))}><RotateCcw size={15} />{video.status === 'failed' ? t('Try again', 'மீண்டும் முயல்') : t('Create AI notes', 'AI குறிப்புகளை உருவாக்கு')}</button>}
                <button type="button" className="vu-button vu-danger" onClick={() => {
                  if (window.confirm(t(`Delete “${video.title || 'this class video'}”? Students will no longer see it.`, `“${video.title || 'இந்த வகுப்பு வீடியோ'}” நீக்கலாமா? மாணவர்களுக்கு இனி அது தெரியாது.`))) void change(() => deleteVideo(video.id))
                }}><Trash2 size={15} />{t('Delete', 'நீக்கு')}</button>
              </div>
            </div>
          </article>
        ))}
      </section>
    </section>
  )
}
