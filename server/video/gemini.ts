import type * as z from 'zod/v4'
import {
  TutorError, answerSystem, jsonSchema, material, notesFormat, parseJson, photoLabel, photosIntro, questionText,
  replyFormat, toNotes, toReply, transcriptAndTask, understandSystem, type FramePhoto, type Tutor,
} from './prompts'

// Gemini's free tier, through its REST API. Google can use free-tier requests to improve its products,
// so this suits demonstrations and consented material rather than real student data.

const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/'

/** GEMINI_MODEL first, then current free-tier models in case one is unavailable, out of quota or slow. */
export function geminiModels(): string[] {
  const models = [process.env.GEMINI_MODEL, 'gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite']
  return [...new Set(models.filter((model): model is string => Boolean(model?.trim())).map((model) => model.trim()))]
}

interface Part {
  text?: string
  inline_data?: { mime_type: string; data: string }
}
interface Content {
  role: 'user' | 'model'
  parts: Part[]
}
interface Reply {
  candidates?: { content?: { parts?: (Part & { thought?: boolean })[] }; finishReason?: string }[]
  promptFeedback?: { blockReason?: string }
  error?: { message?: string }
}

const photoPart = (photo: FramePhoto): Part => ({ inline_data: { mime_type: 'image/jpeg', data: photo.jpeg.toString('base64') } })

/** Gemini expects turns to alternate, so neighbouring turns from the same side are joined. */
function alternate(contents: Content[]): Content[] {
  const joined: Content[] = []
  for (const content of contents) {
    const last = joined[joined.length - 1]
    if (last?.role === content.role) last.parts.push(...content.parts)
    else joined.push({ role: content.role, parts: [...content.parts] })
  }
  return joined
}

/**
 * How long each model gets to reply before the next one is tried. A student is waiting for an answer, while study notes
 * read every board photo and the whole transcript, so they take longer.
 */
export interface GeminiWaits {
  answerMs: number
  notesMs: number
}
export const geminiWaits: GeminiWaits = { answerMs: 15_000, notesMs: 5 * 60_000 }

export function geminiTutor(apiKey: string, fetcher: typeof fetch = fetch, waits: GeminiWaits = geminiWaits): Tutor {
  let working: string | undefined

  async function generate<T>(system: string, contents: Content[], schema: z.ZodType<T>, timeoutMs: number): Promise<T> {
    const models = working ? [working, ...geminiModels().filter((model) => model !== working)] : geminiModels()
    let problem = 'No Gemini model is available.'
    for (const model of models) {
      // A model that cannot take a response schema still returns JSON, because the prompt asks for it.
      for (const withSchema of [true, false]) {
        // A model that is busy on the free tier, or cannot be reached, gives way to the next one.
        const signal = AbortSignal.timeout(timeoutMs)
        const slow = `Gemini model ${model} did not reply within ${Math.round(timeoutMs / 1000)} seconds.`
        const response = await fetcher(endpoint + encodeURIComponent(model) + ':generateContent', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents,
            generationConfig: { responseMimeType: 'application/json', ...(withSchema ? { responseJsonSchema: jsonSchema(schema) } : {}) },
          }),
          signal,
        }).catch((error: unknown) => (error instanceof Error ? error : new Error(String(error))))
        if (response instanceof Error) {
          problem = signal.aborted ? slow : `Gemini model ${model} could not be reached: ${response.message}`
          break
        }
        const body = await response.json().catch(() => (signal.aborted ? null : {})) as Reply | null
        // The reply started in time but did not finish arriving.
        if (!body) {
          problem = slow
          break
        }
        if (response.ok) {
          const candidate = body.candidates?.[0]
          const text = candidate?.content?.parts?.filter((part) => !part.thought).map((part) => part.text ?? '').join('') ?? ''
          if (!text) {
            const reason = body.promptFeedback?.blockReason || candidate?.finishReason || 'no text'
            throw new TutorError(`Gemini returned no answer (${reason}).`)
          }
          working = model
          return parseJson(text, schema)
        }
        problem = body.error?.message || `Gemini returned HTTP ${response.status}.`
        if (response.status === 401 || response.status === 403) throw new TutorError('Gemini rejected the API key. ' + problem)
        if (response.status === 400 && withSchema && /schema/i.test(problem)) continue
        // Another model may exist where this one does not, or may still have free-tier quota.
        if (response.status === 404 || response.status === 429 || response.status >= 500 || (response.status === 400 && /model/i.test(problem))) break
        throw new TutorError(problem)
      }
    }
    throw new TutorError(problem)
  }

  return {
    provider: 'Gemini',
    model: () => working ?? geminiModels()[0],
    async understand(lesson, photos) {
      const parts: Part[] = [{ text: photosIntro(lesson, photos.length) }]
      for (const photo of photos) parts.push({ text: photoLabel(photo) }, photoPart(photo))
      parts.push({ text: transcriptAndTask(lesson) })
      const notes = await generate(understandSystem, [{ role: 'user', parts }], notesFormat, waits.notesMs)
      return toNotes(notes, lesson, photos)
    },
    async answer(lesson, request, photo) {
      const question: Part[] = photo ? [photoPart(photo)] : []
      question.push({ text: questionText(request, Boolean(photo), lesson.kind) })
      const contents = alternate([
        { role: 'user', parts: [{ text: material(lesson, request) }] },
        ...request.history.slice(-12).map((turn): Content => ({ role: turn.role === 'student' ? 'user' : 'model', parts: [{ text: turn.text }] })),
        { role: 'user', parts: question },
      ])
      return toReply(await generate(answerSystem, contents, replyFormat, waits.answerMs), lesson)
    },
  }
}
