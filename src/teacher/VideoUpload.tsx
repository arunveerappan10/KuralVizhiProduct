import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { AlertTriangle, CheckCircle2, Circle, Eye, LoaderCircle, RotateCcw, Sparkles, Trash2, UploadCloud, Video } from 'lucide-react'
import { clock, type Language, type VideoLesson, type VideoStage } from '../core'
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

/** Teachers upload a recorded class. KuralVizhi reads the board, transcribes the voice and prepares the tutor. */
export default function VideoUpload({ onOpenStudent }: { onOpenStudent: (id: string) => void }) {
  const [videos, setVideos] = useState<VideoLesson[]>([])
  const [status, setStatus] = useState<TutorStatus | null>(null)
  const ai = status ? status.ai : null
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [subject, setSubject] = useState('')
  const [language, setLanguage] = useState<Language>('en')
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
  }

  useEffect(() => {
    void refresh()
    tutorStatus().then(setStatus).catch(() => setUnavailable(true))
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
    setError('')
    setUploading(0)
    const upload = uploadVideo(file, { title: title.trim(), subject: subject.trim(), language }, setUploading)
    cancel.current = upload.cancel
    try {
      const lesson = await upload.done
      setVideos((items) => [lesson, ...items.filter((item) => item.id !== lesson.id)])
      setFile(null)
      setTitle('')
      setSubject('')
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
        Students can then ask questions aloud in English or Tamil and hear detailed explanations, including steps you did not have time to explain.
      </p>

      <form className="vu-form" onSubmit={submit}>
        <label className={'vu-drop' + (over ? ' vu-over' : '')} onDragOver={(event) => { event.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
          <UploadCloud size={34} />
          <strong>{file ? file.name : 'Drop a class video here, or choose a file'}</strong>
          <small>{file ? megabytes(file.size) : 'MP4, WebM, MOV or MKV. Up to two hours. Audio recordings also work.'}</small>
          <input type="file" accept="video/*,audio/*" onChange={(event) => choose(event.target.files?.[0])} />
        </label>
        <div className="vu-fields">
          <label>Title (optional)<input value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} placeholder="KuralVizhi can suggest one" /></label>
          <label>Subject (optional)<input value={subject} maxLength={80} onChange={(event) => setSubject(event.target.value)} placeholder="e.g. Mathematics" /></label>
          <label>Language you teach in<select value={language} onChange={(event) => setLanguage(event.target.value as Language)}><option value="en">English</option><option value="ta">தமிழ் · Tamil</option></select></label>
        </div>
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
          <button className="vu-primary" disabled={!file || uploading !== null}><UploadCloud size={16} />{uploading !== null ? `Uploading… ${Math.round(uploading * 100)}%` : 'Upload and prepare'}</button>
          {uploading !== null && <button type="button" className="vu-button" onClick={() => cancel.current?.()}>Cancel upload</button>}
        </div>
      </form>

      <section className="vu-list" aria-labelledby="vu-list-title">
        <h2 id="vu-list-title">Your class videos</h2>
        {videos.length === 0 && <p className="vu-intro">No class videos yet.</p>}
        {videos.map((video) => (
          <article key={video.id} className="vu-item">
            {video.frames[0] ? <img className="vu-thumb" src={frameUrl(video.id, video.frames[0].id)} alt="" /> : <div className="vu-thumb"><Video size={28} /></div>}
            <div>
              <h3>
                {video.title || 'Untitled class'}
                {video.status === 'processing' && <span className="vu-badge">Preparing</span>}
                {video.status === 'failed' && <span className="vu-badge">Failed</span>}
                {video.status === 'ready' && <span className={'vu-badge' + (video.published ? ' vu-live' : '')}>{video.published ? 'Published' : 'Ready'}</span>}
              </h3>
              <p className="vu-item-meta">
                {video.subject && `${video.subject} · `}{video.durationMs > 0 && `${clock(video.durationMs)} · `}{megabytes(video.bytes)} · {video.language === 'ta' ? 'Tamil' : 'English'}
                {video.status === 'ready' && ` · ${video.frames.length} board photos · ${video.transcript.length} transcript lines`}
              </p>
              {video.status === 'processing' && <Progress lesson={video} />}
              {video.status === 'failed' && <p className="vu-error">{video.error}</p>}
              {video.status === 'ready' && video.notes && <p className="vu-summary">{video.notes.summary}</p>}
              {video.status === 'ready' && video.notice && <p className="vu-ai"><AlertTriangle size={16} />{video.notice}</p>}
              {video.notes && (
                <details className="vu-notes">
                  <summary>Review what the tutor learned ({video.notes.sections.length} parts)</summary>
                  <ol>{video.notes.sections.map((section, index) => <li key={index}><strong>{clock(section.start)} {section.title}.</strong> {section.teacherSaid}{section.board && <> <em>Board: {section.board}</em></>}</li>)}</ol>
                  {video.notes.gaps.length > 0 && <><p><strong>Steps the tutor will explain in more depth:</strong></p><ol>{video.notes.gaps.map((gap) => <li key={gap}>{gap}</li>)}</ol></>}
                </details>
              )}
              <div className="vu-actions">
                {video.status === 'ready' && (video.published
                  ? <button type="button" className="vu-button" onClick={() => void change(() => updateVideo(video.id, { published: false }))}>Unpublish</button>
                  : <button type="button" className="vu-primary" onClick={() => void change(() => updateVideo(video.id, { published: true }))}>Publish to students</button>)}
                {video.status === 'ready' && <button type="button" className="vu-button" onClick={() => onOpenStudent(video.id)}><Eye size={15} />Student view</button>}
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
