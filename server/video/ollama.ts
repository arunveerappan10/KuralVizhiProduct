import type * as z from 'zod/v4'
import {
  TutorError, answerSystem, jsonSchema, material, notesFormat, parseJson, photoLabel, photosIntro, questionText,
  replyFormat, somePhotos, toNotes, toReply, transcriptAndTask, understandSystem, type Tutor,
} from './prompts'

// A model running on this computer through Ollama: free and offline, but slower and weaker than
// hosted models, especially in Tamil. A vision model such as gemma3 can read the board photos.

interface Message {
  role: 'system' | 'user' | 'assistant'
  content: string
  images?: string[]
}

export function ollamaTutor(host: string, model: string, fetcher: typeof fetch = fetch): Tutor {
  const url = host.replace(/\/+$/, '') + '/api/chat'

  async function chat<T>(messages: Message[], schema: z.ZodType<T>, timeoutMs: number): Promise<T> {
    const send = (items: Message[]) => fetcher(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, messages: items, stream: false, format: jsonSchema(schema), options: { temperature: 0.2 } }),
      signal: AbortSignal.timeout(timeoutMs),
    })
    let response = await send(messages)
    // A text-only model rejects photos, so try once more with words alone.
    if (!response.ok && messages.some((message) => message.images?.length)) {
      response = await send(messages.map(({ images: _images, ...message }) => message))
    }
    const body = await response.json().catch(() => ({})) as { message?: { content?: string }; error?: string }
    if (!response.ok) throw new TutorError(`Ollama could not answer: ${body.error || 'HTTP ' + response.status}.`)
    return parseJson(body.message?.content ?? '', schema)
  }

  return {
    provider: 'Ollama',
    model: () => model,
    async understand(lesson, photos) {
      // Local models are slow with many images, so a few evenly spaced boards stand for the class.
      const chosen = somePhotos(photos, 6)
      const labels = chosen.map(photoLabel).join('\n')
      const notes = await chat([
        { role: 'system', content: understandSystem },
        { role: 'user', content: `${photosIntro(lesson, chosen.length)}\nThe photos are attached in this order:\n${labels}\n\n${transcriptAndTask(lesson)}`, images: chosen.map((photo) => photo.jpeg.toString('base64')) },
      ], notesFormat, 15 * 60_000)
      return toNotes(notes, lesson, chosen)
    },
    async answer(lesson, request, photo) {
      const reply = await chat([
        { role: 'system', content: answerSystem },
        { role: 'user', content: material(lesson, request) },
        ...request.history.slice(-12).map((turn): Message => ({ role: turn.role === 'student' ? 'user' : 'assistant', content: turn.text })),
        { role: 'user', content: questionText(request, Boolean(photo), lesson.kind), ...(photo ? { images: [photo.jpeg.toString('base64')] } : {}) },
      ], replyFormat, 120_000)
      return toReply(reply, lesson)
    },
  }
}
