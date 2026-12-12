import { useEffect, useRef, useState } from 'react'
import { parseReplyCommand } from '../core'
import { useConversation } from '../student/useConversation'
import type { SpeechPart, useLessonVoice } from '../student/useLessonVoice'
import {
  answerFirst, answerHelp, finished, goOn, notSent, nothingWaiting, questionPrompt, readBack, sendFailed, sentTo, silenceStop, skipped,
  stoppedAnswering, voiceIntro, type SpokenQuestion,
} from './answerByVoice'

type Voice = ReturnType<typeof useLessonVoice>
type Action = 'answer' | 'confirm'

/**
 * Where the round is. `answer`: listening for the answer. `adding`: listening for more of it. `confirm`: the answer
 * was read back, and KuralVizhi waits for "send". `sending`: it is being saved.
 */
export interface VoiceTurn {
  key: string
  step: 'answer' | 'adding' | 'confirm' | 'sending'
  action: Action
  position: number
  total: number
}

/**
 * Answering student questions hands-free: KuralVizhi reads each waiting question, listens to the teacher's answer,
 * reads it back, and sends it when the teacher says "send". Nothing is sent without that go-ahead.
 */
export function useAnswerByVoice({ voice, tamil, questions, draftOf, setDraft, send }: {
  voice: Voice
  tamil: boolean
  /** The questions waiting now, in the order the page shows them. */
  questions: () => SpokenQuestion[]
  /** The answer box of a question, which shows the spoken answer. */
  draftOf: (key: string) => string
  setDraft: (key: string, text: string) => void
  /** Sends an answer, or confirms KuralVizhi's explanation. Resolves to why it failed, or null once saved. */
  send: (key: string, action: Action, text: string) => Promise<string | null>
}) {
  const [turn, setTurn] = useState<VoiceTurn | null>(null)
  const [heard, setHeard] = useState('')
  // The same turn, updated at once, for replies that arrive before the page renders again.
  const current = useRef<VoiceTurn | null>(null)
  // The round's questions in reading order, the ones already read, and the ones the teacher skipped.
  const queue = useRef<string[]>([])
  const done = useRef(new Set<string>())
  const passed = useRef(new Set<string>())
  const latest = useRef({ questions, draftOf, setDraft, send })
  latest.current = { questions, draftOf, setDraft, send }

  const reading = turn ? questions().find((item) => item.key === turn.key) : undefined
  const conversation = useConversation({
    voice,
    onUtterance: reply,
    onText: setHeard,
    paused: turn?.step === 'sending',
    silenceNotice: [silenceStop(tamil)],
    listenLanguage: reading?.language,
  })

  // Hands-free mode can also end by itself, after a long silence or a microphone failure.
  useEffect(() => {
    if (!conversation.talking && current.current) update(null)
  }, [conversation.talking])

  function update(next: VoiceTurn | null) {
    current.current = next
    setTurn(next)
    setHeard('')
  }

  const find = (key: string) => latest.current.questions().find((item) => item.key === key)

  /** The next question to read: still waiting, not read yet, including ones that arrived during the round. */
  function nextKey(): string | undefined {
    const waiting = latest.current.questions()
    for (const item of waiting) if (!queue.current.includes(item.key)) queue.current.push(item.key)
    return queue.current.find((key) => !done.current.has(key) && waiting.some((item) => item.key === key))
  }

  function turnFor(key: string): VoiceTurn {
    return { key, step: 'answer', action: 'answer', position: queue.current.indexOf(key) + 1, total: queue.current.length }
  }

  /** Moves to the next question, after saying `before`, or ends the round. */
  function advance(before: SpeechPart[]) {
    if (current.current) done.current.add(current.current.key)
    const key = nextKey()
    const question = key ? find(key) : undefined
    if (key && question) {
      const next = turnFor(key)
      update(next)
      conversation.say([...before, ...questionPrompt(question, next.position, next.total, tamil)])
      return
    }
    const left = [...passed.current].filter((item) => find(item)).length
    update(null)
    conversation.stop([...before, finished(left, tamil)])
  }

  function confirmTurn(now: VoiceTurn, question: SpokenQuestion, action: Action, text: string) {
    update({ ...now, step: 'confirm', action })
    conversation.say(readBack(text, action, question, tamil))
  }

  async function sendNow(now: VoiceTurn, question: SpokenQuestion) {
    const text = now.action === 'confirm' ? question.explanation ?? '' : latest.current.draftOf(now.key).trim()
    if (!text) {
      update({ ...now, step: 'answer', action: 'answer' })
      conversation.say([answerFirst(tamil)])
      return
    }
    update({ ...now, step: 'sending' })
    const problem = await latest.current.send(now.key, now.action, text)
    // The teacher stopped the round while it was saving.
    if (current.current?.key !== now.key || current.current.step !== 'sending') return
    if (problem) {
      update({ ...now, step: 'confirm' })
      conversation.say([sendFailed(problem, tamil)])
      return
    }
    advance([sentTo(question, now.action, tamil)])
  }

  /** One complete utterance from the teacher: an answer, more of one, or a control such as "send" or "skip". */
  function reply(text: string) {
    const now = current.current
    if (!now || now.step === 'sending') return
    const question = find(now.key)
    // Another teacher answered it, or the student withdrew it, while it was being read.
    if (!question) {
      advance([])
      return
    }
    const stop = () => {
      update(null)
      conversation.stop([stoppedAnswering(tamil)])
    }
    const skip = () => {
      passed.current.add(now.key)
      advance([skipped(tamil)])
    }
    const draft = latest.current.draftOf(now.key).trim()

    if (now.step === 'answer' || now.step === 'adding') {
      const command = parseReplyCommand(text, 'content')
      switch (command) {
        case 'stop':
          return stop()
        case 'skip':
          return skip()
        case 'cancel':
          if (now.step === 'adding') return confirmTurn(now, question, 'answer', draft)
          return skip()
        case 'repeat':
          if (now.step === 'adding') return confirmTurn(now, question, 'answer', draft)
          return conversation.say(questionPrompt(question, now.position, now.total, tamil))
        case 'help':
          return conversation.say([answerHelp(question, tamil)])
        case 'send':
          if (draft) return confirmTurn(now, question, 'answer', draft)
          return conversation.say([answerFirst(tamil)])
        case 'add':
          if (now.step === 'adding') return conversation.say([goOn(tamil)])
          if (draft) {
            update({ ...now, step: 'adding' })
            return conversation.say([goOn(tamil)])
          }
          return conversation.say([answerFirst(tamil)])
        case 'same':
          if (question.previous) {
            latest.current.setDraft(now.key, question.previous)
            return confirmTurn(now, question, 'answer', question.previous)
          }
          break
        case 'right':
          if (question.explanation) return confirmTurn(now, question, 'confirm', question.explanation)
          break
      }
      // The answer. Like Speak answer, it is added to anything already in the answer box.
      const answer = (draft ? draft + ' ' : '') + text.trim()
      latest.current.setDraft(now.key, answer)
      return confirmTurn(now, question, 'answer', answer)
    }

    // The answer was read back: "send", "add more", "no", or the answer said again.
    switch (parseReplyCommand(text, 'go-ahead')) {
      case 'send':
      case 'right':
        void sendNow(now, question)
        return
      case 'stop':
        return stop()
      case 'skip':
        return skip()
      case 'cancel':
        if (now.action === 'answer') latest.current.setDraft(now.key, '')
        update({ ...now, step: 'answer', action: 'answer' })
        return conversation.say([notSent(tamil)])
      case 'repeat':
      case 'help':
        return conversation.say(readBack(now.action === 'confirm' ? question.explanation ?? '' : draft, now.action, question, tamil))
      case 'add':
        if (now.action === 'confirm') return conversation.say(readBack('', 'confirm', question, tamil))
        update({ ...now, step: 'adding' })
        return conversation.say([goOn(tamil)])
      case 'same':
        if (question.previous) {
          latest.current.setDraft(now.key, question.previous)
          return confirmTurn(now, question, 'answer', question.previous)
        }
    }
    latest.current.setDraft(now.key, text.trim())
    confirmTurn(now, question, 'answer', text.trim())
  }

  return {
    turn,
    /** Words heard so far, while the teacher is still speaking. */
    heard,
    active: turn !== null,
    voiceState: voice.voiceState,
    /** Starts a round with the questions waiting now. */
    start() {
      queue.current = latest.current.questions().map((item) => item.key)
      done.current = new Set()
      passed.current = new Set()
      const key = queue.current[0]
      const question = key ? find(key) : undefined
      if (!key || !question) {
        voice.speak([nothingWaiting(tamil)])
        return
      }
      const first = turnFor(key)
      update(first)
      conversation.start([voiceIntro(queue.current.length, tamil), ...questionPrompt(question, first.position, first.total, tamil)])
    },
    /** Ends the round at once. An answer not yet sent stays in its box. */
    stop() {
      update(null)
      conversation.stop()
    },
  }
}
