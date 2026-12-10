import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import {
  TutorError, answerSystem, material, notesFormat, photoLabel, photosIntro, questionText, replyFormat, toNotes, toReply,
  transcriptAndTask, understandSystem, type FramePhoto, type Tutor,
} from './prompts'

export { TutorError, type FramePhoto, type Tutor } from './prompts'

export const tutorModel = () => process.env.CLAUDE_MODEL || 'claude-opus-5-5'

/** Claude is used when the server has an API key. */
export const hasClaudeCredentials = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN)

function image(photo: FramePhoto): Anthropic.Beta.BetaImageBlockParam {
  return { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: photo.jpeg.toString('base64') } }
}

function checkStop(message: Anthropic.Beta.BetaMessage) {
  if (message.stop_reason === 'refusal') throw new TutorError('The tutor could not answer that request.')
  if (message.stop_reason === 'max_tokens') throw new TutorError('The tutor ran out of space for its answer.')
}

/** The best answers, with a paid Anthropic API key. */
export function claudeTutor(client = new Anthropic()): Tutor {
  return {
    provider: 'Claude',
    model: tutorModel,
    async understand(lesson, photos) {
      const content: Anthropic.Beta.BetaContentBlockParam[] = [{ type: 'text', text: photosIntro(lesson, photos.length) }]
      for (const photo of photos) content.push({ type: 'text', text: photoLabel(photo) }, image(photo))
      content.push({ type: 'text', text: transcriptAndTask(lesson) })
      // Notes for a long class can be large, so the response is streamed.
      const message = await client.beta.messages.stream({
        model: tutorModel(),
        max_tokens: 64000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'high', format: betaZodOutputFormat(notesFormat) },
        system: understandSystem,
        messages: [{ role: 'user', content }],
      }).finalMessage()
      checkStop(message)
      if (!message.parsed_output) throw new TutorError('The tutor returned notes in an unexpected form.')
      return toNotes(message.parsed_output, lesson, photos)
    },

    async answer(lesson, request, photo) {
      const history: Anthropic.Beta.BetaMessageParam[] = request.history.slice(-12).map((turn) => ({
        role: turn.role === 'student' ? 'user' : 'assistant',
        content: turn.text,
      }))
      // The class material comes first and is cached, so follow-up questions are fast and cheap.
      const lessonMessage: Anthropic.Beta.BetaMessageParam = {
        role: 'user',
        content: [{ type: 'text', text: material(lesson), cache_control: { type: 'ephemeral' } }],
      }
      const question: Anthropic.Beta.BetaContentBlockParam[] = []
      if (photo) question.push(image(photo))
      question.push({ type: 'text', text: questionText(request, Boolean(photo), lesson.kind) })
      const message = await client.beta.messages.parse({
        model: tutorModel(),
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low', format: betaZodOutputFormat(replyFormat) },
        system: answerSystem,
        messages: [lessonMessage, ...history, { role: 'user', content: question }],
      // A student is waiting to hear the answer, so a slow request falls back to quoting the teacher.
      }, { timeout: 45_000, maxRetries: 1 })
      checkStop(message)
      if (!message.parsed_output) throw new TutorError('The tutor returned an answer in an unexpected form.')
      return toReply(message.parsed_output, lesson)
    },
  }
}
