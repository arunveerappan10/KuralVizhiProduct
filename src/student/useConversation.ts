import { useEffect, useRef, useState } from 'react'
import type { Language } from '../core'
import type { SpeechPart, useLessonVoice } from './useLessonVoice'

type Voice = ReturnType<typeof useLessonVoice>

/** Consecutive turns without speech before hands-free mode stops listening. */
const silenceLimit = 3

/** Set when a spoken request opens another page, so that page keeps the conversation going. */
export const handsFreeHandoff = { active: false }

/**
 * Hands-free turn taking: listen, hand the words to the page, speak its reply, then listen again.
 * The microphone never stays open while the page is speaking or playing a recording.
 */
export function useConversation({ voice, onUtterance, onText, paused = false, silenceNotice, listenLanguage }: {
  voice: Voice
  /** Handles one complete utterance. Call `say` to answer aloud. */
  onUtterance: (text: string) => void
  onText?: (text: string) => void
  /** True while something else, such as the teacher's recording, is using the speakers. */
  paused?: boolean
  /** Spoken when hands-free mode stops after a long silence. */
  silenceNotice: SpeechPart[]
  /** The language to recognise, when it is not the page's, such as a teacher answering a Tamil question. */
  listenLanguage?: Language
}) {
  const [talking, setTalking] = useState(false)
  // The same, updated at once. An effect queued before a failure still sees the old state, and must not reopen
  // the microphone after a failure or a stop.
  const active = useRef(false)
  const silentTurns = useRef(0)
  const queued = useRef<SpeechPart[] | null>(null)
  const lastSaid = useRef<SpeechPart[] | null>(null)
  const latest = useRef({ onUtterance, onText, silenceNotice })
  latest.current = { onUtterance, onText, silenceNotice }

  function setActive(value: boolean) {
    active.current = value
    setTalking(value)
  }

  // Runs after every render. Refs inside voice.isBusy keep it from opening a second microphone.
  useEffect(() => {
    if (!active.current || paused) return
    if (queued.current) {
      const parts = queued.current
      queued.current = null
      voice.speak(parts)
      if (voice.isBusy()) return
    }
    if (voice.isBusy()) return
    voice.listen({
      onText: (text) => latest.current.onText?.(text),
      onFinal: (text) => {
        silentTurns.current = 0
        latest.current.onUtterance(text)
      },
      onSilence: () => {
        if (++silentTurns.current < silenceLimit) return
        silentTurns.current = 0
        setActive(false)
        voice.speak(latest.current.silenceNotice)
      },
      onFailure: () => setActive(false),
    }, listenLanguage)
  })

  /** Speaks now. In hands-free mode, listening resumes when the speech ends. */
  function say(parts: SpeechPart[]) {
    lastSaid.current = parts
    voice.speak(parts)
  }

  return {
    talking,
    /** Whether hands-free mode is on now, for replies that arrive later, such as the AI tutor's. */
    isActive: () => active.current,
    lastSaid: () => lastSaid.current,
    say,
    /** Speaks after the next render, for replies that follow a change such as switching language. */
    sayAfterUpdate(parts: SpeechPart[]) {
      lastSaid.current = parts
      queued.current = parts
    },
    start(greeting?: SpeechPart[]) {
      silentTurns.current = 0
      setActive(true)
      if (greeting?.length) say(greeting)
    },
    stop(farewell?: SpeechPart[]) {
      queued.current = null
      setActive(false)
      if (farewell?.length) voice.speak(farewell)
      else voice.stopVoice()
    },
  }
}
