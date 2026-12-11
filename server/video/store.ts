import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readdir, readFile, rm, statfs, unlink } from 'node:fs/promises'
import path from 'node:path'
import { Transform, type Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import {
  findInTranscript, frameAt, isVideoLessonId, skippedStep, spokenClock,
  type Language, type SkippedStep, type SubjectId, type TutorReply, type TutorRequest, type VideoFrame, type VideoLesson, type VideoStage,
} from '../../src/core'
import { RequestError, writeJsonFile } from '../store'
import { distinctMoments, grabFrame, probe, readAudio, sampleTimes } from './media'
import type { Transcriber } from './transcribe'
import type { FramePhoto, Tutor } from './prompts'
import { noTutorNotice } from './providers'

export const videoByteLimit = Number(process.env.VIDEO_MAX_MB || 500) * 1024 * 1024
const maximumDurationMs = 2 * 60 * 60 * 1000
const maximumVideos = 100
/** Videos one teacher can have waiting to be processed. Videos are processed one at a time, so one teacher cannot fill the queue. */
export const waitingVideosPerTeacher = 3
/** Space the disk must keep free after an upload, for the board photos, notes and everything else the server saves. */
const spareBytes = 1024 * 1024 * 1024

/** The bytes free on the disk that holds this folder, or Infinity when the system cannot say. */
async function freeBytes(directory: string): Promise<number> {
  try {
    const stats = await statfs(directory)
    return Number(stats.bavail) * Number(stats.bsize)
  } catch {
    return Infinity
  }
}

const extensions: Record<string, string> = {
  'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov', 'video/x-matroska': '.mkv',
  'video/x-msvideo': '.avi', 'video/3gpp': '.3gp', 'audio/mpeg': '.mp3', 'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a',
  'audio/wav': '.wav', 'audio/x-wav': '.wav', 'audio/webm': '.weba', 'audio/ogg': '.ogg',
}
export const acceptedMediaTypes = Object.keys(extensions)

export interface VideoStoreOptions {
  transcriber: Transcriber
  tutor: Tutor | null
}

export interface NewVideo {
  title: string
  subject: string
  subjectId?: SubjectId
  grade?: number
  teacherId?: string
  language: Language
  mime: string
}

export type VideoChanges = Partial<Pick<VideoLesson, 'title' | 'subject' | 'subjectId' | 'grade' | 'published'>>

function fail(stage: VideoStage, error: unknown): string {
  const detail = error instanceof Error ? error.message : 'Unknown error'
  const step = { reading: 'reading the video', frames: 'capturing the board', transcribing: 'transcribing the speech', understanding: 'understanding the lesson' }[stage]
  return `Processing stopped while ${step}. ${detail}`
}

/** Stores uploaded class videos and turns each one into frames, a transcript and AI study notes. */
export class VideoStore {
  private readonly lessons = new Map<string, VideoLesson>()
  private queue: Promise<unknown> = Promise.resolve()
  private writes: Promise<unknown> = Promise.resolve()

  private constructor(private readonly directory: string, private readonly options: VideoStoreOptions) {}

  static async open(directory: string, options: VideoStoreOptions): Promise<VideoStore> {
    const store = new VideoStore(directory, options)
    // The folder is created with the first upload, so a server without videos leaves no trace.
    const entries = await readdir(directory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return []
      throw error
    })
    for (const entry of entries) {
      if (!entry.isDirectory() || !isVideoLessonId(entry.name)) continue
      try {
        const lesson = JSON.parse(await readFile(path.join(directory, entry.name, 'lesson.json'), 'utf8')) as VideoLesson
        if (lesson.id !== entry.name) continue
        // Notes written before skipped steps had times list them as plain sentences.
        if (lesson.notes) {
          const saved: unknown = lesson.notes.gaps
          lesson.notes.gaps = (Array.isArray(saved) ? saved : []).map(skippedStep).filter((step): step is SkippedStep => step !== null)
        }
        store.lessons.set(lesson.id, lesson)
        // A restart interrupted this video, so start it again.
        if (lesson.status === 'processing') store.enqueue(lesson.id)
      } catch {
        // An upload that never finished has no lesson file.
      }
    }
    return store
  }

  /** Which AI tutor answers, for the status display. */
  tutorInfo(): { provider: string; model: string } | null {
    const tutor = this.options.tutor
    return tutor ? { provider: tutor.provider ?? 'AI', model: tutor.model?.() ?? '' } : null
  }

  list(): VideoLesson[] {
    return [...this.lessons.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  get(id: string): VideoLesson {
    const lesson = isVideoLessonId(id) ? this.lessons.get(id) : undefined
    if (!lesson) throw new RequestError(404, 'Class video could not be found.')
    return lesson
  }

  private folder(id: string) { return path.join(this.directory, id) }

  mediaFile(id: string): string {
    const lesson = this.get(id)
    return path.join(this.folder(id), 'source' + (extensions[lesson.mime] ?? '.bin'))
  }

  frameFile(id: string, frameId: string): string {
    const lesson = this.get(id)
    if (!lesson.frames.some((frame) => frame.id === frameId)) throw new RequestError(404, 'Board photo could not be found.')
    return path.join(this.folder(id), 'frames', frameId + '.jpg')
  }

  async create(body: Readable, details: NewVideo): Promise<VideoLesson> {
    if (!extensions[details.mime]) throw new RequestError(415, 'Upload an MP4, WebM, MOV or MKV video, or an audio recording.')
    if (this.lessons.size >= maximumVideos) throw new RequestError(409, 'The video library is full. Delete a video to make room.')
    if (details.teacherId && this.list().filter((lesson) => lesson.teacherId === details.teacherId && lesson.status === 'processing').length >= waitingVideosPerTeacher)
      throw new RequestError(429, `You have ${waitingVideosPerTeacher} videos waiting to be processed. Upload more when they are ready.`)
    const id = 'v-' + randomUUID().replace(/-/g, '').slice(0, 12)
    const folder = this.folder(id)
    await mkdir(path.join(folder, 'frames'), { recursive: true })
    if (await freeBytes(this.directory) < videoByteLimit + spareBytes) {
      await rm(folder, { recursive: true, force: true })
      throw new RequestError(507, 'The server’s disk is almost full. Delete old videos, or ask whoever runs the server to free some space.')
    }
    let bytes = 0
    const counter = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        bytes += chunk.length
        if (bytes > videoByteLimit) done(new RequestError(413, `Videos can be up to ${Math.round(videoByteLimit / 1024 / 1024)} MB.`))
        else done(null, chunk)
      },
    })
    try {
      await pipeline(body, counter, createWriteStream(path.join(folder, 'source' + extensions[details.mime]), { flags: 'wx' }))
      if (!bytes) throw new RequestError(400, 'The uploaded file is empty.')
    } catch (error) {
      await rm(folder, { recursive: true, force: true })
      throw error
    }
    const lesson: VideoLesson = {
      id, title: details.title, subject: details.subject, language: details.language,
      ...(details.subjectId ? { subjectId: details.subjectId } : {}),
      ...(details.grade ? { grade: details.grade } : {}),
      ...(details.teacherId ? { teacherId: details.teacherId } : {}),
      createdAt: new Date().toISOString(), published: false, status: 'processing', stage: 'reading', progress: 0,
      durationMs: 0, bytes, mime: details.mime, frames: [], transcript: [],
    }
    this.lessons.set(id, lesson)
    await this.save(lesson)
    this.enqueue(id)
    return lesson
  }

  async update(id: string, changes: VideoChanges): Promise<VideoLesson> {
    const lesson = this.get(id)
    if (changes.published && lesson.status !== 'ready') throw new RequestError(409, 'A video can be published when processing has finished.')
    Object.assign(lesson, changes)
    await this.save(lesson)
    return lesson
  }

  async delete(id: string): Promise<void> {
    this.get(id)
    this.lessons.delete(id)
    await this.writes.catch(() => undefined)
    await rm(this.folder(id), { recursive: true, force: true, maxRetries: 5 })
  }

  /**
   * Runs processing again. A ready video keeps its board photos and transcript and only
   * gets new AI notes, for example after an API key is added.
   */
  retry(id: string): VideoLesson {
    const lesson = this.get(id)
    if (lesson.status === 'processing') throw new RequestError(409, 'This video is already being processed.')
    const notesOnly = lesson.status === 'ready'
    Object.assign(lesson, { status: 'processing', stage: notesOnly ? 'understanding' : 'reading', progress: 0, error: undefined, notice: undefined })
    void this.save(lesson)
    this.enqueue(id, notesOnly)
    return lesson
  }

  /** Whisper and ffmpeg use most of the CPU, so videos are processed one at a time. */
  private enqueue(id: string, notesOnly = false) {
    this.queue = this.queue.then(() => notesOnly ? this.understandAgain(id) : this.process(id)).catch(() => undefined)
  }

  private async photos(lesson: VideoLesson): Promise<FramePhoto[]> {
    return Promise.all(lesson.frames.map(async (frame) => ({ frame, jpeg: await readFile(this.frameFile(lesson.id, frame.id)) })))
  }

  private async understandAgain(id: string) {
    const lesson = this.lessons.get(id)
    if (!lesson) return
    try {
      await this.understand(lesson, await this.photos(lesson))
      Object.assign(lesson, { status: 'ready', stage: undefined, progress: 1 })
    } catch (error) {
      Object.assign(lesson, { status: 'ready', stage: undefined, progress: 1, notice: fail('understanding', error) })
    }
    await this.save(lesson).catch(() => undefined)
  }

  private async understand(lesson: VideoLesson, photos: FramePhoto[]) {
    if (!this.options.tutor) {
      lesson.notice = noTutorNotice
      return
    }
    try {
      const notes = await this.options.tutor.understand(lesson, photos)
      lesson.notes = notes
      if (!lesson.title.trim()) lesson.title = notes.title.slice(0, 120)
      if (!lesson.subject.trim()) lesson.subject = notes.subject.slice(0, 80)
    } catch (error) {
      lesson.notice = 'The AI notes could not be created. Students can still ask about what the teacher said. ' +
        (error instanceof Error ? error.message : '')
    }
  }

  /** The finished queue, for tests. */
  idle(): Promise<void> { return this.queue.then(() => this.writes).then(() => undefined) }

  private async save(lesson: VideoLesson) {
    const write = this.writes.then(async () => {
      if (!this.lessons.has(lesson.id)) return
      await writeJsonFile(this.folder(lesson.id), 'lesson.json', lesson)
    })
    this.writes = write.catch(() => undefined)
    return write
  }

  private async process(id: string) {
    const lesson = this.lessons.get(id)
    if (!lesson) return
    let stage: VideoStage = 'reading'
    const step = async (next: VideoStage) => {
      stage = next
      Object.assign(lesson, { stage, progress: 0 })
      await this.save(lesson)
    }
    try {
      await step('reading')
      const file = this.mediaFile(id)
      const info = await probe(file)
      if (!info.hasVideo && !info.hasAudio) throw new Error('The file has no video or audio that can be read.')
      if (info.durationMs <= 0) throw new Error('The length of the video could not be read.')
      if (info.durationMs > maximumDurationMs) throw new Error('Videos can be up to two hours long.')
      lesson.durationMs = info.durationMs

      await step('frames')
      if (info.hasVideo) {
        const folder = path.join(this.folder(id), 'frames')
        await rm(folder, { recursive: true, force: true })
        await mkdir(folder, { recursive: true })
        const width = Math.min(1280, info.width)
        const height = Math.round((info.height * width) / info.width / 2) * 2
        const taken: { frame: VideoFrame; thumbnail: Uint8Array }[] = []
        const times = sampleTimes(info.durationMs)
        for (const [index, at] of times.entries()) {
          const frameId = 'f' + String(index + 1).padStart(2, '0')
          const thumbnail = await grabFrame(file, at, path.join(folder, frameId + '.jpg'))
          if (thumbnail) taken.push({ frame: { id: frameId, at, width, height }, thumbnail })
          lesson.progress = (index + 1) / times.length
        }
        const kept = new Set(distinctMoments(taken.map((item) => item.thumbnail)))
        for (const [index, item] of taken.entries()) {
          if (!kept.has(index)) await unlink(path.join(folder, item.frame.id + '.jpg')).catch(() => undefined)
        }
        lesson.frames = taken.filter((_, index) => kept.has(index)).map((item) => item.frame)
      }

      await step('transcribing')
      lesson.transcript = info.hasAudio
        ? await this.options.transcriber(await readAudio(file, Math.ceil(info.durationMs / 1000) + 1), lesson.language,
          (fraction) => { lesson.progress = fraction })
        : []

      await step('understanding')
      lesson.notes = undefined
      await this.understand(lesson, await this.photos(lesson))
      if (!lesson.title.trim()) lesson.title = 'Class video ' + lesson.createdAt.slice(0, 10)
      if (!lesson.subject.trim()) lesson.subject = 'Class video'
      Object.assign(lesson, { status: 'ready', stage: undefined, progress: 1 })
      await this.save(lesson)
    } catch (error) {
      Object.assign(lesson, { status: 'failed', error: fail(stage, error) })
      await this.save(lesson).catch(() => undefined)
    }
  }

  /** Answers with Claude when available. Otherwise, or when Claude is unreachable, quotes the teacher. */
  async answer(id: string, request: TutorRequest): Promise<TutorReply> {
    const lesson = this.get(id)
    if (lesson.status !== 'ready') throw new RequestError(409, 'This video is still being processed.')
    const tutor = this.options.tutor
    let unreachable = false
    if (tutor) {
      try {
        const frame = request.atMs === undefined ? undefined : frameAt(lesson.frames, request.atMs)
        const photo = frame ? { frame, jpeg: await readFile(this.frameFile(id, frame.id)) } : undefined
        return await tutor.answer(lesson, request, photo)
      } catch (error) {
        console.error('Tutor request failed:', error instanceof Error ? error.message : error)
        unreachable = true
      }
    }
    return quoteTeacher(lesson, request.question, request.language, unreachable)
  }
}

export function quoteTeacher(lesson: VideoLesson, question: string, language: Language, unreachable = false): TutorReply {
  const tamil = language === 'ta'
  const lead = unreachable
    ? (tamil ? 'இப்போது என் விளக்கச் சேவையை அணுக முடியவில்லை. ' : 'I cannot reach my explanation service right now. ')
    : ''
  const found = findInTranscript(lesson.transcript, question)
  if (!found) {
    const text = lead + (tamil
      ? 'இந்த வகுப்பில் ஆசிரியர் அதைப் பற்றிப் பேசியதாக எனக்குக் கிடைக்கவில்லை. ஆசிரியர் பயன்படுத்திய சொற்களுடன் மீண்டும் கேளுங்கள்.'
      : 'I could not find that in what your teacher said in this class. Try asking with words the teacher used.')
    return { speech: text, display: text, source: 'teacher', momentMs: null, unanswered: true }
  }
  const speech = lead + (tamil
    ? `வகுப்பில் ${spokenClock(found.start, 'ta')} அளவில் ஆசிரியர் சொன்னது: ${found.text}`
    : `At ${spokenClock(found.start, 'en')} in the class, your teacher said: ${found.text}`)
  return { speech, display: speech, source: 'teacher', momentMs: found.start }
}
