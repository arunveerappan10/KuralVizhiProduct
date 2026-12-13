import * as z from 'zod/v4'
import {
  clock, meaningWords, sameWord, skippedStep, transcriptText,
  type LessonNotes, type LessonSection, type TranscriptLine, type TutorReply, type TutorRequest, type VideoFrame, type VideoLesson,
} from '../../src/core'

// Instructions, formats and result checks shared by every AI provider, so Claude, Gemini and a
// local model all build the same notes and answer students in the same way.

export interface FramePhoto {
  frame: VideoFrame
  jpeg: Buffer
}

/**
 * What the tutor reads to answer a question: a class video, or a lesson a teacher taught on the KuralVizhi board,
 * given in the same shape. A board lesson's notes list its board states, and its transcript is the teacher's
 * recorded explanations.
 */
export type TutorLesson = Pick<VideoLesson, 'title' | 'subject' | 'language' | 'durationMs' | 'transcript' | 'notes'> & {
  kind?: 'video' | 'board'
}

/** Understands a class video and answers students' questions about it, or about a board lesson. */
export interface Tutor {
  /** A display name such as "Claude" or "Gemini". */
  provider?: string
  /** The model currently answering. */
  model?: () => string
  understand(lesson: VideoLesson, photos: FramePhoto[]): Promise<LessonNotes>
  answer(lesson: TutorLesson, request: TutorRequest, photo?: FramePhoto): Promise<TutorReply>
}

export class TutorError extends Error {}

export const notesFormat = z.object({
  title: z.string(),
  subject: z.string(),
  summary: z.string(),
  summaryTa: z.string(),
  sections: z.array(z.object({
    startSeconds: z.number(),
    endSeconds: z.number(),
    title: z.string(),
    titleTa: z.string(),
    teacherSaid: z.string(),
    board: z.string(),
    frameId: z.string(),
    explanation: z.string(),
  })),
  concepts: z.array(z.object({ term: z.string(), termTa: z.string(), meaning: z.string() })),
  gaps: z.array(z.object({ text: z.string(), textTa: z.string(), startSeconds: z.number() })),
  questions: z.object({ en: z.array(z.string()), ta: z.array(z.string()) }),
})

export const replyFormat = z.object({
  speech: z.string(),
  display: z.string(),
  source: z.enum(['teacher', 'teacher_and_tutor', 'tutor']),
  momentSeconds: z.number(),
})

/** A format as plain JSON Schema, for APIs that take a schema object. */
export function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _version, ...rest } = z.toJSONSchema(schema) as Record<string, unknown>
  return rest
}

/** Reads a model's JSON reply. Some models wrap JSON in a code fence. */
export function parseJson<T>(text: string, schema: z.ZodType<T>): T {
  const body = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  let value: unknown
  try {
    value = JSON.parse(body)
  } catch {
    throw new TutorError('The tutor replied in an unexpected form.')
  }
  const result = schema.safeParse(value)
  if (!result.success) throw new TutorError('The tutor replied with missing or invalid fields.')
  return result.data
}

export const understandSystem = `You prepare class videos for KuralVizhi (குரல்விழி), a voice tutor for school students in Tamil Nadu.
Many of these students are first-generation learners who study in English but think in Tamil.
You receive photos of the board or screen taken from a class video and an automatic transcript of the teacher's speech.
The transcript comes from speech recognition and can contain mistakes. Correct obvious ones by using the board and the subject.`

export const understandTask = `Write study notes that let a tutor answer any question a student asks about this class, by voice, in English or Tamil.

- sections: the natural parts of the class in time order, usually 3 to 10. For each, give startSeconds and endSeconds, a short title in English and in Tamil, teacherSaid (a faithful summary of what the teacher said, with nothing invented), board (what is written or drawn, as plain text; copy equations and labels exactly, for example "3x + 7 = 22"), frameId (the frame that best shows that board, or "" if none does), and explanation (a detailed explanation a 14-year-old could follow, including steps the teacher skipped).
- concepts: the key terms, each with the Tamil term used in Tamil Nadu school textbooks and a one-sentence meaning in English.
- gaps: steps, definitions or prior knowledge the teacher skipped or assumed without explaining. For each, give text (one short sentence in English naming what was skipped, for example "Why 7 is subtracted from both sides"), textTa (the same in simple Tamil), and startSeconds (where in the class it was skipped, or -1 when it concerns the whole class). Students see these and can ask for an explanation of each.
- questions: four questions a student might ask about this class in English, and the same four in natural spoken Tamil.
- title and subject: keep the teacher's title and subject when given. Otherwise choose short ones.
- summary: three or four sentences in English. summaryTa: the same in simple Tamil.

When the transcript and the board disagree about written content, trust the board.
Reply with one JSON object with exactly these fields: title, subject, summary, summaryTa, sections, concepts, gaps, questions (with "en" and "ta" lists).`

export const answerSystem = `You are KuralVizhi (குரல்விழி), a warm and patient voice tutor for school students in Tamil Nadu.
The student has studied their teacher's class, either a class video or a lesson the teacher taught on a digital whiteboard, and is now talking to you by voice. Many students are first-generation learners. Never make them feel slow.

How to answer:
- Reply in the language the request names. For Tamil, use simple spoken Tamil in Tamil script. Keep classroom words such as equation, formula or x in English when that is how students say them.
- Ground every answer in the class. First check what the teacher said and wrote, using the transcript, the board and the notes. If the teacher explained it, explain it the same way and give the moment in the class.
- Teachers often skip steps or assume background. If the class did not cover it, or the student needs more than the teacher gave, explain it yourself and say plainly that this part is your own explanation and not from the class.
- Never claim the teacher said something that is not in the transcript. If you are not sure what the student means, ask one short question back.
- "This", "that" and "here" usually mean the board on the student's screen. A photo of it is attached when available.
- Keep spoken answers short enough to listen to, about three to six sentences. Work through steps one at a time. End with one short question that checks understanding, or an offer such as an example, a simpler explanation or a quick quiz.
- When asked for a quiz, ask one question at a time about this class, wait for the answer, then say whether it is right and why.
- When asked for a summary, give the main idea and the key steps in order.
- For requests that have nothing to do with studying, gently bring the student back to the lesson.

Reply with one JSON object with these fields:
- speech: exactly what a text-to-speech voice will say. Plain sentences only, with no markdown, lists, symbols or LaTeX. Say maths in words, for example "3x plus 7 equals 22" or "x squared", and in Tamil "3x கூட்டல் 7 சமம் 22".
- display: the same answer for the screen. Maths symbols are fine here. Keep it short.
- source: "teacher" when the answer comes from the class, "teacher_and_tutor" when you add your own explanation to what the class covered, "tutor" when the class did not cover it.
- momentSeconds: where in the class the teacher deals with this, or -1 when nowhere.`

const spoken = (lesson: Pick<VideoLesson, 'language'>) => (lesson.language === 'ta' ? 'Tamil' : 'English')

/** The opening of the notes request, before the board photos. */
export function photosIntro(lesson: VideoLesson, count: number): string {
  return `Class video: "${lesson.title || 'untitled'}" (${lesson.subject || 'subject not given'}), ${clock(lesson.durationMs)} long. The teacher speaks ${spoken(lesson)}. ${count} photos of the board follow, each labelled with its frame id and time.`
}

export const photoLabel = (photo: FramePhoto) => `Frame ${photo.frame.id} at ${clock(photo.frame.at)}`

/** The end of the notes request: the transcript and the task. */
export function transcriptAndTask(lesson: VideoLesson): string {
  const transcript = lesson.transcript.length ? transcriptText(lesson.transcript) : '(No speech was detected. Work from the board alone.)'
  return `<transcript>\n${transcript}\n</transcript>\n\n${understandTask}`
}

/**
 * A lesson whose whole material is up to this many characters, about 4,000 tokens, is sent whole with every question.
 * A longer one, such as a 40-minute class, is sent as an outline with only the parts that the question is about.
 */
export const wholeLessonChars = 16_000
/** At most this many parts of a long lesson are sent with one question. */
const partsPerQuestion = 3
/** At most this much of the teacher's words, in characters, is sent for one part of a long lesson. */
const wordsPerPart = 5_000

const lessonHeader = (lesson: TutorLesson) => lesson.kind === 'board'
  ? `Board lesson: "${lesson.title}" (${lesson.subject || 'subject not given'}), ${clock(lesson.durationMs)} long. The teacher taught it on a digital whiteboard and spoke ${spoken(lesson)}. The notes list each state of the board, what was written on it and what the teacher said while it was shown. The transcript holds the teacher's recorded explanations.`
  : `Class video: "${lesson.title}" (${lesson.subject || 'subject not given'}), ${clock(lesson.durationMs)} long. The teacher speaks ${spoken(lesson)}.`

/**
 * The class material that an answer is grounded in. A short lesson is given whole, so providers can cache it. For a
 * long one, a question gets an outline of the whole class and only the parts it is about: the part the student is
 * watching, and the parts whose words best match the question or the student's question before it.
 */
export function material(lesson: TutorLesson, request?: Pick<TutorRequest, 'question' | 'atMs' | 'history'>): string {
  const header = lessonHeader(lesson)
  const notes = lesson.notes ? `\n\n<notes>\n${JSON.stringify(lesson.notes)}\n</notes>` : ''
  const transcript = lesson.transcript.length ? transcriptText(lesson.transcript)
    : lesson.kind === 'board' ? '(The teacher recorded no spoken explanations for this lesson.)' : '(No speech was detected in this video.)'
  const whole = `${header}${notes}\n\n<transcript>\n${transcript}\n</transcript>`
  return !request || whole.length <= wholeLessonChars ? whole : focusedMaterial(lesson, request)
}

/** The parts of a lesson: its notes' sections, or stretches of a few minutes when it has no notes. */
function lessonParts(lesson: TutorLesson): { start: number; end: number; section?: LessonSection }[] {
  const sections = lesson.notes?.sections ?? []
  if (sections.length) return sections.map((section) => ({ start: section.start, end: section.end, section }))
  const stretch = 3 * 60_000
  return Array.from({ length: Math.max(1, Math.ceil(lesson.durationMs / stretch)) }, (_, index) => ({ start: index * stretch, end: (index + 1) * stretch }))
}

function focusedMaterial(lesson: TutorLesson, request: Pick<TutorRequest, 'question' | 'atMs' | 'history'>): string {
  const parts = lessonParts(lesson)
  const linesIn = (part: { start: number; end: number }, last: boolean) =>
    lesson.transcript.filter((line) => line.start >= part.start && (line.start < part.end || (last && line.start >= part.end)))
  const texts = parts.map((part, index) => {
    const { section } = part
    const said = linesIn(part, index === parts.length - 1).map((line) => line.text).join(' ')
    return [section?.title, section?.titleTa, section?.teacherSaid, section?.board, section?.explanation, said].filter(Boolean).join(' ')
  })

  // The question, and the student's question before it, so that "why?" after a question finds the same part.
  const previous = [...request.history].reverse().find((turn) => turn.role === 'student')?.text ?? ''
  const wanted = [...new Set(meaningWords(request.question + ' ' + previous))]
  const words = texts.map((text) => [...new Set(meaningWords(text))])
  const has = (said: string[], term: string) => said.some((word) => sameWord(term, word))
  // A word found in few parts says where the answer is. A word found in every part, such as "example", says nothing.
  const weights = new Map(wanted.map((term) => {
    const count = words.filter((said) => has(said, term)).length
    return [term, count ? Math.log(parts.length / count) : 0]
  }))
  const scores = words.map((said) => wanted.reduce((total, term) => total + (has(said, term) ? weights.get(term)! : 0), 0))
  const watching = request.atMs === undefined ? -1
    : parts.findIndex((part, index) => request.atMs! >= part.start && (request.atMs! < part.end || index === parts.length - 1))
  // Parts that match about as well as the best one, so a part matching one passing word is not sent as well.
  const best = Math.max(0, ...scores)
  const ranked = parts.map((_, index) => index).filter((index) => scores[index] > 0 && scores[index] >= best / 2 && index !== watching)
    .sort((a, b) => scores[b] - scores[a])
  const chosen = [...(watching >= 0 ? [watching] : []), ...ranked].slice(0, partsPerQuestion).sort((a, b) => a - b)

  const outline = parts.map((part, index) => `- [${clock(part.start)}–${clock(part.end)}] ${part.section?.title ?? 'Part ' + (index + 1)}${chosen.includes(index) ? ' (given below)' : ''}`).join('\n')
  const notes = lesson.notes
  const overview = [
    notes?.summary ? `Summary: ${notes.summary}` : '',
    `Parts of the class:\n${outline}`,
    notes?.concepts.length ? `Key terms:\n${notes.concepts.map((concept) => `- ${concept.term}${concept.termTa ? ' (' + concept.termTa + ')' : ''}${concept.meaning ? ': ' + concept.meaning : ''}`).join('\n')}` : '',
    notes?.gaps.length ? `Steps the teacher skipped:\n${notes.gaps.map((gap) => skippedStep(gap)).filter((gap) => gap !== null).map((gap) => `- ${gap.at === null ? '' : '[' + clock(gap.at) + '] '}${gap.text}`).join('\n')}` : '',
  ].filter(Boolean).join('\n\n')

  const given = chosen.map((index) => {
    const part = parts[index]
    const lines = linesIn(part, index === parts.length - 1)
    // A long part keeps the teacher's words nearest the moment the student is watching, or the best match.
    const anchor = index === watching ? request.atMs! : (lines.find((line) => wanted.some((term) => has(meaningWords(line.text), term)))?.start ?? part.start)
    const kept = nearest(lines, anchor, wordsPerPart)
    const said = kept.length ? transcriptText(kept) : '(The teacher said nothing in this part.)'
    return `<part from="${clock(part.start)}" to="${clock(part.end)}">${part.section ? '\n' + JSON.stringify(part.section) : ''}\n<transcript>\n${said}\n</transcript>\n</part>`
  }).join('\n\n')

  const note = chosen.length
    ? 'This class is long, so you are given an outline of the whole class and only the parts that the question is about. If the question is about another part, say which part covers it, using the outline.'
    : 'This class is long, and no part matched the question, so you are given an outline of the whole class. Ask the student which part they mean, or answer from the outline and say so.'
  return `${lessonHeader(lesson)}\n\n${note}\n\n<outline>\n${overview}\n</outline>${given ? '\n\n' + given : ''}`
}

/** The lines nearest a moment, in time order, up to a length in characters. */
function nearest(lines: TranscriptLine[], at: number, chars: number): TranscriptLine[] {
  const kept = new Set<TranscriptLine>()
  let length = 0
  for (const line of [...lines].sort((a, b) => Math.abs(a.start - at) - Math.abs(b.start - at))) {
    if (length + line.text.length > chars && kept.size) break
    kept.add(line)
    length += line.text.length + 16
  }
  return lines.filter((line) => kept.has(line))
}

export function questionText(request: TutorRequest, hasPhoto: boolean, kind: TutorLesson['kind'] = 'video'): string {
  const where = request.atMs === undefined ? ''
    : kind === 'board' ? `The student is looking at the board from ${clock(request.atMs)} in the lesson. `
      : `The student is at ${clock(request.atMs)} in the video.${hasPhoto ? ' The board on their screen is attached.' : ''} `
  return `${where}Answer in ${request.language === 'ta' ? 'Tamil' : 'English'}.\n\nStudent: ${request.question}`
}

/** Keeps the parts inside the video, in time order, pointing only at real frames. */
export function toNotes(notes: z.infer<typeof notesFormat>, lesson: VideoLesson, photos: FramePhoto[]): LessonNotes {
  const ids = new Set(photos.map((photo) => photo.frame.id))
  const end = lesson.durationMs
  return {
    ...notes,
    gaps: notes.gaps.filter((gap) => gap.text.trim()).map((gap) => ({
      text: gap.text.trim(), textTa: gap.textTa.trim(),
      at: gap.startSeconds >= 0 ? Math.max(0, Math.min(end, Math.round(gap.startSeconds * 1000))) : null,
    })).sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity)),
    sections: notes.sections.map((section) => ({
      start: Math.max(0, Math.min(end, Math.round(section.startSeconds * 1000))),
      end: Math.max(0, Math.min(end, Math.round(section.endSeconds * 1000))),
      title: section.title, titleTa: section.titleTa, teacherSaid: section.teacherSaid, board: section.board,
      frameId: ids.has(section.frameId) ? section.frameId : '',
      explanation: section.explanation,
    })).sort((a, b) => a.start - b.start),
  }
}

export function toReply(reply: z.infer<typeof replyFormat>, lesson: Pick<TutorLesson, 'durationMs'>): TutorReply {
  const moment = reply.momentSeconds >= 0 ? Math.min(lesson.durationMs, Math.round(reply.momentSeconds * 1000)) : null
  return { speech: reply.speech, display: reply.display || reply.speech, source: reply.source, momentMs: moment }
}

/** Evenly chosen photos, for providers that should not receive every frame. */
export function somePhotos(photos: FramePhoto[], limit: number): FramePhoto[] {
  if (photos.length <= limit) return photos
  if (limit <= 1) return photos.slice(0, limit)
  return Array.from({ length: limit }, (_, index) => photos[Math.round((index * (photos.length - 1)) / (limit - 1))])
}
