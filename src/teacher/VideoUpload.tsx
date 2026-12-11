import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { AlertTriangle, CheckCircle2, Circle, Eye, LoaderCircle, MessageCircleQuestion, Pencil, RotateCcw, Sparkles, Trash2, UploadCloud, Users, Video } from 'lucide-react'
import { clock, gradeName, subjectName, type Language, type LessonActivity, type SubjectId, type VideoLesson, type VideoStage } from '../core'
import { subjectOf } from '../auth/access'
import { isStudent, studentGrade, teacherGrades, teacherClassList, type Account, type Teacher } from '../auth/accounts'
import { listDoubts, listPeople, schoolReport } from '../schoolApi'
import { deleteVideo, frameUrl, listVideos, retryVideo, tutorStatus, updateVideo, uploadVideo, type TutorStatus } from '../videoApi'
import '../student/video.css'

const stages: { id: VideoStage; label: string }[] = [
  { id: 'reading', label: 'Reading the video' },
  { id: 'frames', label: 'Capturing the board' },
  { id: 'transcribing', label: 'Transcribing the teacher’s voice' },
  { id: 'understanding', label: 'Understanding the lesson with AI' },
]

function megabytes(bytes: number) {
  return (bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0) + ' MB'
}

function Progress({ lesson }: { lesson: VideoLesson }) {
  const active = stages.findIndex((stage) => stage.id === lesson.stage)
  return (
    <ol className="vu-stages" aria-label="Processing steps">
      {stages.map((stage, index) => {
        const state = index < active ? 'done' : index === active ? 'active' : 'waiting'
        return (
          <li key={stage.id} data-state={state}>
            {state === 'done' ? <CheckCircle2 size={16} /> : state === 'active' ? <LoaderCircle size={16} /> : <Circle size={16} />}
            {stage.label}{state === 'active' && lesson.progress > 0 && lesson.progress < 1 && ` · ${Math.round(lesson.progress * 100)}%`}
          </li>
        )
      })}
    </ol>
  )
}

/** The class and subject a video is filed under. Students see a published video for their class. */
function Filing({ teacher, video, onChange }: { teacher: Teacher; video: VideoLesson; onChange: (changes: { subjectId?: SubjectId; grade?: number }) => void }) {
  const subject = subjectOf(video)
  return (
    <div className="vu-filing">
      <label>Class
        <select value={video.grade ?? ''} onChange={(event) => onChange({ grade: Number(event.target.value) })}>
          {video.grade === undefined && <option value="" disabled>Choose a class</option>}
          {teacherGrades(teacher).map((grade) => <option key={grade} value={grade}>{gradeName(grade)}</option>)}
        </select>
      </label>
      <label>Subject
        <select value={subject && teacher.subjects.includes(subject) ? subject : ''} onChange={(event) => onChange({ subjectId: event.target.value as SubjectId })}>
          {!(subject && teacher.subjects.includes(subject)) && <option value="" disabled>Choose a subject</option>}
          {teacher.subjects.map((id) => <option key={id} value={id}>{subjectName(id)}</option>)}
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

  async function refresh() {
    try {
      setVideos(await listVideos())
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Class videos could not be loaded.')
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
      setError('Choose a video file, such as MP4 or WebM.')
      return
    }
    setFile(chosen)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!file || uploading !== null) return
    if (!grade || !subjectId) {
      setError('Choose the class and subject this video is for.')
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
      setError(problem instanceof Error ? problem.message : 'The upload failed.')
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
      setError(problem instanceof Error ? problem.message : 'The change could not be saved.')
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
      <section className="vu-page" lang="en">
        <h1>Upload a class video</h1>
        <p className="vu-intro">Class videos need the full KuralVizhi server, which runs with Docker Compose or Node.js. This hosted demo cannot process videos.</p>
      </section>
    )
  }

  return (
    <section className="vu-page" lang="en">
      <span className="vl-kicker"><Video size={14} />Teacher · Class videos</span>
      <h1>Upload a class video</h1>
      <p className="vu-intro">
        Upload a recording of your class. KuralVizhi captures the board, transcribes what you say, and prepares a voice tutor.
        Students in the class you choose can then ask questions aloud in English or Tamil and hear detailed explanations, including steps you did not have time to explain.
      </p>
      {waiting > 0 && (
        <p className="vu-questions">
          <MessageCircleQuestion size={18} />
          <span>{waiting} student {waiting === 1 ? 'question is' : 'questions are'} waiting for your answer.</span>
          <button type="button" className="vu-button" onClick={onOpenQuestions}>Answer questions</button>
        </p>
      )}

      <form className="vu-form" onSubmit={submit}>
        <label className={'vu-drop' + (over ? ' vu-over' : '')} onDragOver={(event) => { event.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
          <UploadCloud size={34} />
          <strong>{file ? file.name : 'Drop a class video here, or choose a file'}</strong>
          <small>{file ? megabytes(file.size) : 'MP4, WebM, MOV or MKV. Up to two hours. Audio recordings also work.'}</small>
          <input type="file" accept="video/*,audio/*" onChange={(event) => choose(event.target.files?.[0])} />
        </label>
        <div className="vu-fields">
          <label>Title (optional)<input value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} placeholder="KuralVizhi can suggest one" /></label>
          <label>Class
            <select value={grade} required aria-describedby="vu-class-hint" onChange={(event) => setGrade(Number(event.target.value))}>
              <option value="" disabled>Choose a class</option>
              {teacherGrades(account).map((value) => <option key={value} value={value}>{gradeName(value)}</option>)}
            </select>
          </label>
          <label>Subject
            <select value={subjectId} required onChange={(event) => setSubjectId(event.target.value as SubjectId)}>
              <option value="" disabled>Choose a subject</option>
              {account.subjects.map((id) => <option key={id} value={id}>{subjectName(id)}</option>)}
            </select>
          </label>
          <label>Language you teach in<select value={language} onChange={(event) => setLanguage(event.target.value as Language)}><option value="en">English</option><option value="ta">தமிழ் · Tamil</option></select></label>
        </div>
        <p className="vu-hint" id="vu-class-hint">Only the classes you teach are listed: {teacherClassList(account)}. Students of the class you choose see the video after you publish it.</p>
        {ai !== null && (
          <p className={'vu-ai' + (ai ? ' vu-ai-on' : '')}>
            {ai ? <Sparkles size={16} /> : <AlertTriangle size={16} />}
            {ai ? `AI tutor is on (${status?.provider} · ${status?.model}). Students get full spoken explanations in English and Tamil.`
              : 'AI tutor is off. Add a free GEMINI_API_KEY (or an ANTHROPIC_API_KEY) to the server’s .env file and restart it. Until then, students hear the teacher’s own words that best match their question.'}
          </p>
        )}
        {uploading !== null && <div className="vu-bar" role="progressbar" aria-label="Upload progress" aria-valuenow={Math.round(uploading * 100)}><span style={{ width: `${uploading * 100}%` }} /></div>}
        {error && <p className="vu-error" role="alert">{error}</p>}
        <div className="vu-actions">
          <button className="vu-primary" disabled={!file || !grade || !subjectId || uploading !== null}><UploadCloud size={16} />{uploading !== null ? `Uploading… ${Math.round(uploading * 100)}%` : 'Upload and prepare'}</button>
          {uploading !== null && <button type="button" className="vu-button" onClick={() => cancel.current?.()}>Cancel upload</button>}
        </div>
      </form>

      <section className="vu-list" aria-labelledby="vu-list-title">
        <h2 id="vu-list-title">Class videos in {account.subjects.map((id) => subjectName(id)).join(', ')}</h2>
        {videos.length === 0 && <p className="vu-intro">No class videos yet.</p>}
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
                  <label htmlFor={'vu-title-' + video.id}>Title</label>
                  <input id={'vu-title-' + video.id} value={newTitle} maxLength={120} autoFocus onChange={(event) => setNewTitle(event.target.value)} />
                  <button className="vu-primary" disabled={!newTitle.trim()}>Save title</button>
                  <button type="button" className="vu-button" onClick={() => setRenaming(null)}>Cancel</button>
                </form>
              ) : (
                <h3>
                  {video.title || 'Untitled class'}
                  {video.status === 'processing' && <span className="vu-badge">Preparing</span>}
                  {video.status === 'failed' && <span className="vu-badge">Failed</span>}
                  {video.status === 'ready' && <span className={'vu-badge' + (video.published ? ' vu-live' : '')}>{video.published ? 'Published' : 'Ready'}</span>}
                </h3>
              )}
              <p className="vu-item-meta">
                {video.durationMs > 0 && `${clock(video.durationMs)} · `}{megabytes(video.bytes)} · {video.language === 'ta' ? 'Tamil' : 'English'}
                {video.status === 'ready' && ` · ${video.frames.length} board photos · ${video.transcript.length} transcript lines`}
                {video.teacherId && video.teacherId !== account.id && ` · uploaded by ${people.find((person) => person.id === video.teacherId)?.name ?? 'another teacher'}`}
              </p>
              <Filing teacher={account} video={video} onChange={(changes) => void change(() => updateVideo(video.id, changes))} />
              {(video.grade === undefined || !subjectOf(video)) && <p className="vu-ai"><AlertTriangle size={16} />Students see this video once it has a class and a subject.</p>}
              {video.published && video.grade !== undefined && (() => {
                const classSize = people.filter(isStudent).filter((student) => studentGrade(student) === video.grade).length
                const viewers = activity.filter((record) => record.lessonId === video.id).length
                return <p className="vu-reach"><Users size={15} />Watched by {viewers} of {classSize} students in {gradeName(video.grade)}</p>
              })()}
              {video.status === 'processing' && <Progress lesson={video} />}
              {video.status === 'failed' && <p className="vu-error">{video.error}</p>}
              {video.status === 'ready' && video.notes && <p className="vu-summary">{video.notes.summary}</p>}
              {video.status === 'ready' && video.notice && <p className="vu-ai"><AlertTriangle size={16} />{video.notice}</p>}
              {video.notes && (
                <details className="vu-notes">
                  <summary>Review what the tutor learned ({video.notes.sections.length} parts)</summary>
                  <ol>{video.notes.sections.map((section, index) => <li key={index}><strong>{clock(section.start)} {section.title}.</strong> {section.teacherSaid}{section.board && <> <em>Board: {section.board}</em></>}</li>)}</ol>
                  {video.notes.gaps.length > 0 && <><p><strong>Steps you skipped, which students see and the tutor explains:</strong></p>
                    <ol>{video.notes.gaps.map((gap, index) => <li key={index}>{gap.at !== null && <strong>{clock(gap.at)} </strong>}{gap.text}</li>)}</ol></>}
                </details>
              )}
              <div className="vu-actions">
                {video.status === 'ready' && (video.published
                  ? <button type="button" className="vu-button" onClick={() => void change(() => updateVideo(video.id, { published: false }))}>Unpublish</button>
                  : <button type="button" className="vu-primary" onClick={() => void change(() => updateVideo(video.id, { published: true }))}>Publish to students</button>)}
                {video.status === 'ready' && <button type="button" className="vu-button" onClick={() => onOpenStudent(video.id)}><Eye size={15} />Student view</button>}
                <button type="button" className="vu-button" aria-label={`Edit title of ${video.title || 'this class video'}`} disabled={renaming === video.id}
                  onClick={() => { setRenaming(video.id); setNewTitle(video.title) }}><Pencil size={15} />Edit title</button>
                {(video.status === 'failed' || (video.status === 'ready' && !video.notes && ai)) && <button type="button" className="vu-button" onClick={() => void change(() => retryVideo(video.id))}><RotateCcw size={15} />{video.status === 'failed' ? 'Try again' : 'Create AI notes'}</button>}
                <button type="button" className="vu-button vu-danger" onClick={() => {
                  if (window.confirm(`Delete “${video.title || 'this class video'}”? Students will no longer see it.`)) void change(() => deleteVideo(video.id))
                }}><Trash2 size={15} />Delete</button>
              </div>
            </div>
          </article>
        ))}
      </section>
    </section>
  )
}
