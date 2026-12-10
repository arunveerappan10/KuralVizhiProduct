import type { Language, TranscriptLine } from '../../src/core'
import { loudness, splitAtPauses } from './media'

export type Transcriber = (samples: Float32Array, language: Language, onProgress: (fraction: number) => void) => Promise<TranscriptLine[]>

interface Recognition {
  text: string
  chunks?: { timestamp: [number, number | null]; text: string }[]
}
type Recognizer = (audio: Float32Array, options: Record<string, unknown>) => Promise<Recognition>

export const whisperModel = () => process.env.WHISPER_MODEL || 'onnx-community/whisper-small'

let loading: Promise<Recognizer> | null = null

/** Loads Whisper once. The first call downloads the model into cacheDirectory. */
export function loadRecognizer(cacheDirectory: string): Promise<Recognizer> {
  if (!loading) {
    loading = (async () => {
      const { pipeline, env } = await import('@huggingface/transformers')
      env.cacheDir = cacheDirectory
      const recognizer = await pipeline('automatic-speech-recognition', whisperModel(), { dtype: 'q8' })
      return recognizer as unknown as Recognizer
    })()
    loading.catch(() => { loading = null })
  }
  return loading
}

/** Whisper sometimes repeats a phrase over background noise. */
export function tidyTranscript(lines: TranscriptLine[]): TranscriptLine[] {
  const tidy: TranscriptLine[] = []
  for (const line of lines) {
    const text = line.text.replace(/\s+/g, ' ').trim()
    if (!text || /^[\s.,!?♪-]*$/.test(text)) continue
    const previous = tidy[tidy.length - 1]
    if (previous && previous.text.toLocaleLowerCase() === text.toLocaleLowerCase()) {
      previous.end = Math.max(previous.end, line.end)
      continue
    }
    tidy.push({ start: line.start, end: Math.max(line.start, line.end), text })
  }
  return tidy
}

/** Offline speech recognition with Whisper, in pieces that end at pauses. */
export function whisperTranscriber(cacheDirectory: string): Transcriber {
  return async (samples, language, onProgress) => {
    const recognize = await loadRecognizer(cacheDirectory)
    const pieces = splitAtPauses(samples)
    const lines: TranscriptLine[] = []
    for (const [index, piece] of pieces.entries()) {
      const audio = samples.subarray(piece.start, piece.end)
      // Whisper invents words for silence, so near-silent pieces are skipped.
      if (loudness(audio) >= 0.003) {
        const result = await recognize(audio, { language, task: 'transcribe', return_timestamps: true })
        const offset = piece.start / 16
        const length = audio.length / 16
        for (const chunk of result.chunks ?? [{ timestamp: [0, null], text: result.text }]) {
          const start = offset + Math.min(length, chunk.timestamp[0] * 1000)
          const end = offset + Math.min(length, (chunk.timestamp[1] ?? audio.length / 16000) * 1000)
          lines.push({ start: Math.round(start), end: Math.round(end), text: chunk.text })
        }
      }
      onProgress((index + 1) / pieces.length)
    }
    return tidyTranscript(lines)
  }
}
