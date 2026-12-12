import { useCallback, useEffect, useRef, useState } from 'react'

type Language = 'en' | 'ta'
type VoiceState = 'idle' | 'listening' | 'speaking'

/** One stretch of speech in a single language. Answers can mix a Tamil frame with an English quotation. */
export interface SpeechPart {
  text: string
  language: Language
}

export interface ListenHandlers {
  /** Words heard so far, while the student is still speaking. */
  onText?: (text: string) => void
  /** The student finished an utterance with these words. */
  onFinal?: (text: string) => void
  /** Recognition ended without any words. */
  onSilence?: () => void
  /** The microphone or speech service failed. A message has been set. */
  onFailure?: () => void
}

interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  abort(): void
}

type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition
  webkitSpeechRecognition?: new () => Recognition
}

// Some browser voices stop after about fifteen seconds, so long explanations are spoken sentence by sentence.
function sentences(text: string): string[] {
  return text.match(/[^.!?।]+[.!?।]*\s*/gu)?.map((item) => item.trim()).filter(Boolean) ?? []
}

export function useLessonVoice(language: Language) {
  const [voiceState, setVoiceState] = useState<VoiceState>('idle')
  const [voiceMessage, setVoiceMessage] = useState('')
  const recognitionRef = useRef<Recognition | null>(null)
  const utterancesRef = useRef<SpeechSynthesisUtterance[] | null>(null)
  const browser = window as SpeechWindow
  const Recognizer = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
  const canSpeak = Boolean(window.speechSynthesis) && typeof SpeechSynthesisUtterance === 'function'
  const tamil = language === 'ta'

  const stopVoice = useCallback(() => {
    const recognition = recognitionRef.current
    recognitionRef.current = null
    if (recognition) {
      recognition.onend = null
      recognition.onerror = null
      recognition.onresult = null
      try { recognition.abort() } catch { /* The speech service may have already stopped. */ }
    }
    const utterances = utterancesRef.current
    if (utterances) {
      utterancesRef.current = null
      for (const utterance of utterances) {
        utterance.onend = null
        utterance.onerror = null
      }
      window.speechSynthesis.cancel()
    }
    setVoiceState('idle')
  }, [])

  useEffect(() => {
    setVoiceMessage('')
    return stopVoice
  }, [language, stopVoice])

  /** True while the microphone is open or speech is playing, read from refs so it is never stale. */
  const isBusy = useCallback(() => Boolean(recognitionRef.current || utterancesRef.current), [])

  /** Opens the microphone. Speech is recognised in the page's language unless `spokenLanguage` says otherwise. */
  function listen(handlers: ListenHandlers | ((text: string) => void), spokenLanguage: Language = language) {
    const on: ListenHandlers = typeof handlers === 'function' ? { onText: handlers } : handlers
    stopVoice()
    setVoiceMessage('')
    if (!Recognizer) {
      on.onFailure?.()
      return
    }
    const cannotStart = tamil ? 'மைக்ரோஃபோனைத் திறக்க முடியவில்லை. உங்கள் கேள்வியைத் தட்டச்சு செய்யவும்.' : 'The microphone could not start. Please type your question.'
    let recognition: Recognition
    try {
      recognition = new Recognizer()
    } catch {
      setVoiceMessage(cannotStart)
      on.onFailure?.()
      return
    }
    recognitionRef.current = recognition
    recognition.lang = spokenLanguage === 'ta' ? 'ta-IN' : 'en-IN'
    // Show words in the question field while the student is still speaking.
    recognition.interimResults = true
    recognition.continuous = false
    let heard = ''
    const finish = () => {
      recognitionRef.current = null
      setVoiceState('idle')
      const text = heard.trim()
      if (text) on.onFinal?.(text)
      else on.onSilence?.()
    }
    recognition.onresult = (event) => {
      if (recognitionRef.current !== recognition) return
      const text = Array.from(event.results).map((result) => result[0]?.transcript).filter(Boolean).join(' ')
      if (!text) return
      heard = text
      on.onText?.(text)
    }
    recognition.onerror = (event) => {
      if (recognitionRef.current !== recognition) return
      if (event.error === 'no-speech') {
        finish()
        return
      }
      recognitionRef.current = null
      setVoiceState('idle')
      if (event.error === 'aborted') return
      setVoiceMessage(event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? (tamil ? 'மைக்ரோஃபோனுக்கு அனுமதி தேவை. உங்கள் கேள்வியைத் தட்டச்சு செய்யலாம்.' : 'Microphone access was denied. You can type your question.')
        : (tamil ? 'குரலைப் பதிவு செய்ய முடியவில்லை. மீண்டும் முயலவும் அல்லது தட்டச்சு செய்யவும்.' : 'Speech input could not finish. Try again or type your question.'))
      on.onFailure?.()
    }
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return
      finish()
    }
    try {
      setVoiceState('listening')
      recognition.start()
    } catch {
      stopVoice()
      setVoiceMessage(cannotStart)
      on.onFailure?.()
    }
  }

  function speak(content: string | SpeechPart[], spokenLanguage: Language = language) {
    stopVoice()
    setVoiceMessage('')
    const parts = (typeof content === 'string' ? [{ text: content, language: spokenLanguage }] : content)
      .filter((part) => part.text.trim())
    if (!canSpeak || !parts.length) return
    try {
      const voices = window.speechSynthesis.getVoices()
      const utterances: SpeechSynthesisUtterance[] = []
      let missingTamil = false
      for (const part of parts) {
        const lang = part.language === 'ta' ? 'ta-IN' : 'en-IN'
        const voice = voices.find((item) => item.lang.toLowerCase() === lang.toLowerCase())
          ?? voices.find((item) => item.lang.toLowerCase().startsWith(part.language))
        // Without a Tamil voice, an English voice would mispronounce the Tamil text, so it is shown instead.
        if (!voice && voices.length && part.language === 'ta') {
          missingTamil = true
          continue
        }
        for (const sentence of sentences(part.text)) {
          const utterance = new SpeechSynthesisUtterance(sentence)
          utterance.lang = lang
          if (voice) utterance.voice = voice
          utterances.push(utterance)
        }
      }
      if (missingTamil) {
        setVoiceMessage(tamil ? 'இந்தச் சாதனத்தில் தமிழ்க் குரல் கிடைக்கவில்லை. உரையைப் படிக்கலாம்.' : 'This device has no Tamil voice installed. The text is available below.')
      }
      if (!utterances.length) return
      utterancesRef.current = utterances
      const settle = () => {
        if (utterancesRef.current !== utterances) return
        utterancesRef.current = null
        setVoiceState('idle')
      }
      utterances[utterances.length - 1].onend = settle
      for (const utterance of utterances) {
        utterance.onerror = (event) => {
          if (utterancesRef.current !== utterances) return
          for (const item of utterances) item.onend = item.onerror = null
          window.speechSynthesis.cancel()
          settle()
          if (event.error === 'interrupted' || event.error === 'canceled') return
          setVoiceMessage(tamil ? 'இந்தச் சாதனத்தில் குரல் ஒலிக்கவில்லை. உரையைப் படிக்கலாம்.' : 'Speech playback is unavailable on this device. You can read the text below.')
        }
      }
      setVoiceState('speaking')
      for (const utterance of utterances) window.speechSynthesis.speak(utterance)
    } catch {
      stopVoice()
      setVoiceMessage(tamil ? 'குரல் ஒலிக்கவில்லை. உரையைப் படிக்கலாம்.' : 'Speech playback could not start. You can read the text below.')
    }
  }

  return { canListen: Boolean(Recognizer), canSpeak, voiceState, voiceMessage, stopVoice, isBusy, listen, speak }
}
