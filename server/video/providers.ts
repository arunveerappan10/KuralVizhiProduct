import { geminiTutor } from './gemini'
import { ollamaTutor } from './ollama'
import type { Tutor } from './prompts'
import { claudeTutor } from './tutor'

/**
 * Picks the AI tutor from the environment. AI_PROVIDER can name one of claude, gemini, ollama or off.
 * Otherwise the first configured provider wins: Claude (paid), then Gemini (free tier), then Ollama (local).
 */
export function chooseTutor(env: NodeJS.ProcessEnv = process.env): Tutor | null {
  const wanted = (env.AI_PROVIDER || '').trim().toLowerCase()
  if (wanted === 'off' || wanted === 'none') return null
  const geminiKey = env.GEMINI_API_KEY || env.GOOGLE_API_KEY
  if ((!wanted || wanted === 'claude') && (env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN)) return claudeTutor()
  if ((!wanted || wanted === 'gemini') && geminiKey) return geminiTutor(geminiKey)
  if ((!wanted || wanted === 'ollama') && env.OLLAMA_MODEL) return ollamaTutor(env.OLLAMA_HOST || 'http://127.0.0.1:11434', env.OLLAMA_MODEL)
  return null
}

export const noTutorNotice = 'AI explanations are off because the server has no AI provider. Add a free GEMINI_API_KEY, an ANTHROPIC_API_KEY or an OLLAMA_MODEL. Students can still ask about what the teacher said.'
