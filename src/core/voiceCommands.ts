import { normalize } from './matching.ts'
import type { Language } from './models'

/** Spoken controls for hands-free study. Anything else is treated as a question about the lesson. */
export type VoiceCommand =
  | { kind: 'next' }
  | { kind: 'previous' }
  | { kind: 'first' }
  | { kind: 'describe' }
  | { kind: 'repeat' }
  | { kind: 'recording' }
  | { kind: 'help' }
  | { kind: 'library' }
  | { kind: 'stop' }
  | { kind: 'language'; language: Language }
  /** Send the last question to the student's teacher. */
  | { kind: 'teacher' }
  /** Read the teachers' answers to the student's questions. */
  | { kind: 'answers' }
  /** Ask the teacher a follow-up question about an answer the student heard. */
  | { kind: 'followUp' }
  /** List the steps the teacher skipped in this class. */
  | { kind: 'gaps' }

// Politeness and fillers around a command, e.g. "okay can you repeat that please".
const leading = /^(?:(?:ok|okay|so|um+|uh|hmm|hey|please|now|then|alright|all right|can you|could you|will you|would you|சரி|ஓகே|கொஞ்சம்|தயவுசெய்து|ப்ளீஸ்)\s+)+/u
const trailing = /(?:\s+(?:please|now|for me|ப்ளீஸ்|தயவுசெய்து|டீச்சர்|மிஸ்|சார்|பார்க்கலாம்))+$/u

const patterns: [RegExp, VoiceCommand][] = [
  [/^(?:stop|stop (?:listening|talking)|that s all|that is all|thats all|exit|quit|good ?bye|bye|i m done|i am done|thank you|thanks|நிறுத்து(?:ங்கள்|ங்க)?|போதும்|நன்றி)$/u, { kind: 'stop' }],
  [/^(?:next|next (?:step|board|slide|part|1)|go (?:to (?:the )?)?next(?: step| board)?|go forward|move (?:on|ahead|forward)|continue|what s next|what comes next)$/u, { kind: 'next' }],
  [/^அடுத்த\S*(?: (?:படி|பலகை|பகுதி)\S*)?(?: (?:போ|செல்|போங்க|காட்டு)\S*)?$/u, { kind: 'next' }],
  [/^(?:back|go back|previous|previous 1|step back|go to the previous (?:step|board)|பின்னால்|பின்னாடி|பின்னால் போ|பின்னாடி போ|திரும்பிப் போ|திரும்ப போ|முந்தையது)$/u, { kind: 'previous' }],
  [/^(?:start (?:again|over)|from the (?:start|beginning)|go to the (?:start|beginning|first (?:step|board))|first (?:step|board)|restart|முதலில் இருந்து|முதல்ல இருந்து|ஆரம்பத்தில் இருந்து|முதல் பலகை)$/u, { kind: 'first' }],
  [/^(?:describe(?: the)? board|describe (?:it|this)|what (?:is|s) on (?:the|this) board|read(?: the)? board|what do (?:you|i) see(?: on the board)?|பலகையை (?:விவரி|விளக்கு)\S*|பலகையில் என்ன (?:இருக்கிறது|இருக்கு|உள்ளது))$/u, { kind: 'describe' }],
  [/^(?:repeat(?: that| it)?|say (?:that|it) again|again|once more|1 more time|pardon|come again|what|i didn t (?:hear|get) (?:that|it)|மீண்டும்(?: சொல்லு\S*)?|மறுபடியும்(?: சொல்லு\S*)?|திரும்பச்? சொல்லு\S*|இன்னொரு முறை(?: சொல்லு\S*)?|என்ன)$/u, { kind: 'repeat' }],
  [/^(?:play|play (?:it|that|that part|this part|the (?:video|class|part|lesson))|show me(?: that| that part| the video)?|let me (?:see|watch)(?: it| that)?|play (?:the )?(?:teacher s |teachers |original )?(?:voice|recording|audio|clip)|let me hear the teacher|i want to hear the teacher|(?:வீடியோவை\S*|வீடியோ|அதை|அந்தப் பகுதியை\S*) (?:ஓட்டு|போடு|காட்டு|இயக்கு|ப்ளே பண்ணு)\S*|காட்டு\S*|ஆசிரியர் குரலை\S* (?:இயக்கு|போடு|கேட்க வேண்டும்)\S*|ஒலிப்பதிவை\S* (?:இயக்கு|போடு)\S*|ஆசிரியர் ஒலிப்பதிவு)$/u, { kind: 'recording' }],
  [/^(?:help|what can i (?:say|ask|do)|how does this work|commands|options|உதவி|என்ன கேட்கலாம்|என்ன சொல்லலாம்)$/u, { kind: 'help' }],
  // Only phrases about "my" or "the" teacher, so a lesson question such as "what is the answer" stays a question.
  [/^(?:(?:ask|tell|send (?:it |this |that |this question |that question |my question )?to|forward (?:it |this )?to) (?:my |the )?teacher(?: (?:about )?(?:it|this|that))?|i (?:want|would like) to ask (?:my |the )?teacher)$/u, { kind: 'teacher' }],
  [/^(?:(?:இதை|இந்தக் கேள்வியை|என் கேள்வியை) )?(?:(?:ஆசிரியரிடம்|டீச்சரிடம்) (?:கேள|கேட்க)\S*|(?:ஆசிரியருக்கு|டீச்சருக்கு) அனுப்ப\S*)$/u, { kind: 'teacher' }],
  [/^(?:(?:(?:read|play|tell me|show me|what (?:are|is|was)) )?(?:(?:my|the) )?(?:teacher s|teachers) (?:answers?|replies|reply)|my questions|my answers|(?:did|has) my teacher (?:answered|answer|replied|reply)(?: yet)?|what did my teacher (?:say|answer|reply))$/u, { kind: 'answers' }],
  [/^(?:என் கேள்விகள்|(?:ஆசிரியர்|ஆசிரியரின்|டீச்சர்) பதில்\S*|(?:என் )?கேள்விகளுக்கு\S* பதில்\S*)$/u, { kind: 'answers' }],
  [/^(?:(?:i (?:want|would like|d like) to |let me |can i |could i |may i )?ask (?:a |another |1 more )?follow ?up(?: question)?|(?:i (?:have|ve got|got) )?(?:a |another |1 more )?follow ?up(?: question)?|(?:a )?follow ?up(?: question)? (?:for|to) (?:my |the )?teacher)$/u, { kind: 'followUp' }],
  [/^(?:ஒரு |இன்னொரு |இன்னும் ஒரு )?(?:தொடர் கேள்வி|ஃபாலோ ?அப்)(?: (?:கேள்|கேட்க வேண்டும்|கேட்கணும்|கேட்க|இருக்கிறது|இருக்கு)\S*)?$/u, { kind: 'followUp' }],
  [/^(?:what did (?:my |the )?teacher (?:skip|miss|leave out)|(?:which|what) steps? did (?:my |the )?teacher (?:skip|miss)|(?:the )?(?:skipped|missed|missing) steps?|what was (?:skipped|missed))$/u, { kind: 'gaps' }],
  [/^(?:ஆசிரியர் (?:விட்டது|விட்டவை|விட்டுவிட்டது|தவறவிட்டது|விளக்காதது) (?:என்ன|எவை)|(?:விடுபட்ட|விட்டுப்போன|விட்ட) (?:படிகள்|படி)\S*)$/u, { kind: 'gaps' }],
  [/^(?:(?:go to |open )?(?:the )?(?:lesson )?library|other lessons|change (?:the )?lesson|go home|பாட நூலகம்|நூலகம்|நூலகத்துக்கு\S* போ|வேறு பாடம்)$/u, { kind: 'library' }],
  [/^(?:(?:switch to |change (?:the )?language to |speak (?:in )?|in )?tamil|தமிழ்|தமிழில்(?: (?:பேசு|சொல்லு)\S*)?|தமிழுக்கு\S* மாற்று)$/u, { kind: 'language', language: 'ta' }],
  [/^(?:(?:switch to |change (?:the )?language to |speak (?:in )?|in )?english|ஆங்கிலம்|ஆங்கிலத்தில்(?: (?:பேசு|சொல்லு)\S*)?|இங்கிலீஷ்\S*(?: (?:பேசு|சொல்லு)\S*)?|ஆங்கிலத்துக்கு\S* மாற்று)$/u, { kind: 'language', language: 'en' }],
]

const choiceFillers = new Set(('open the a an lesson lessons about i want to start please show me let s us study learn ' +
  'on of go can we do class chapter topic பாடம் பாடத்தை பாடத்தைத் திற திறங்க திறக்கவும் திறந்து வேண்டும் எனக்கு படிக்க ' +
  'கற்க பற்றி காட்டு போ').split(' '))

function choiceWords(text: string): string[] {
  return normalize(text).split(' ').filter(word => word && !choiceFillers.has(word))
}

function similar(spoken: string, name: string): boolean {
  if (spoken === name) return true
  if (Math.min(spoken.length, name.length) < 3) return false
  if (spoken.startsWith(name) || name.startsWith(spoken)) return true
  let shared = 0
  while (shared < spoken.length && spoken[shared] === name[shared]) shared++
  // Tamil case endings change a word's tail (முக்கோணம் / முக்கோணங்கள்).
  return shared >= 5
}

/** Picks the one choice whose names best match a spoken request, or null when nothing or several match equally. */
export function matchSpokenChoice(text: string, choices: { id: string; names: string[] }[]): string | null {
  const spoken = choiceWords(text)
  if (!spoken.length) return null
  let best = 0
  let winners: string[] = []
  for (const choice of choices) {
    const names = choice.names.flatMap(choiceWords)
    const score = spoken.filter(word => names.some(name => similar(word, name))).length
    if (score > best) {
      best = score
      winners = [choice.id]
    } else if (score === best && score > 0) winners.push(choice.id)
  }
  return winners.length === 1 ? winners[0] : null
}

export function parseVoiceCommand(text: string): VoiceCommand | null {
  const spoken = normalize(text)
  for (const candidate of [spoken, spoken.replace(leading, '').replace(trailing, '')]) {
    if (!candidate) continue
    for (const [pattern, command] of patterns) if (pattern.test(candidate)) return command
  }
  return null
}

/**
 * Spoken controls while KuralVizhi takes down a question or an answer by voice, reads it back, and waits for the
 * go-ahead to send it.
 */
export type ReplyCommand = 'send' | 'cancel' | 'add' | 'skip' | 'same' | 'right' | 'repeat' | 'stop' | 'help'

// Full control phrases, which never stand for an answer. Refusals come first, so "do not send it" is never "send it".
const controlPatterns: [RegExp, ReplyCommand][] = [
  [/^(?:cancel(?: (?:it|that|this))?|never ?mind|forget (?:it|that|about it)|(?:don t|do not) send(?: (?:it|that|this))?|ரத்து(?: ?செய்\S*)?|அனுப்ப வேண்டாம்|அனுப்பாதே\S*|அனுப்பாதீர்கள்|கேன்சல்\S*)$/u, 'cancel'],
  [/^(?:stop answering(?: by voice)?|stop reading)$/u, 'stop'],
  [/^(?:(?:send |use )?(?:the )?same answer(?: (?:again|as before))?|same as before|அதே பதில்\S*(?: (?:அனுப்பு|சொல்லு)\S*)?)$/u, 'same'],
  [/^(?:(?:(?:kuralvizhi s|kural vizhi s|the|its|your) )?explanation is (?:right|correct|fine|good)|kural ?vizhi (?:is|was) (?:right|correct)|confirm(?: (?:it|that|this|the explanation))?|i confirm(?: it)?|விளக்கம் சரி\S*|சரியான விளக்கம்|உறுதி ?செய்\S*)$/u, 'right'],
  [/^(?:add more|add (?:something|some more|to (?:it|that|this|the answer|my answer|my question))|more|continue|keep going|let me add(?: (?:something|more))?|i (?:want|would like|d like) to add(?: (?:something|more))?|(?:இன்னும்|மேலும்) சேர்\S*|தொடர்ந்து(?: சொல்\S*)?|இன்னும் (?:சொல்ல வேண்டும்|சொல்லணும்|இருக்கிறது|இருக்கு))$/u, 'add'],
  [/^(?:skip|skip (?:it|this|that|this 1|this question)|next|next (?:question|1)|pass|later|(?:i ll )?answer (?:it |this )?later|move on|go to the next(?: question)?|ஸ்கிப்|அடுத்த\S*(?: கேள்வி\S*)?|பிறகு(?: (?:சொல்கிறேன்|பார்க்கலாம்|பதில் சொல்கிறேன்))?|அப்புறம்|நெக்ஸ்ட்)$/u, 'skip'],
  [/^(?:send|send (?:it|this|that)(?: now)?|send now|send (?:the |my |this )?(?:answer|question)|send (?:it |this |that )?to (?:the )?(?:student|students|everyone|all|all of them|them|him|her)|yes send(?: it)?|go ahead and send(?: it)?|அனுப்பு\S*|அனுப்பி ?விடு\S*|சென்ட்|செண்ட்|சென்ட் (?:பண்ணு|செய்)\S*)$/u, 'send'],
  [/^(?:read (?:it|that|the question|my answer|the answer|my question) (?:again|back)|read (?:it|that) back|repeat (?:the question|my answer|the answer|my question)|கேள்வியை மீண்டும் (?:படி|சொல்லு)\S*|மீண்டும் படி\S*)$/u, 'repeat'],
]

// After a read-back, a plain "yes" or "no" answers the question "shall I send it?".
const goAheadPatterns: [RegExp, ReplyCommand][] = [
  [/^(?:no|nope|no thanks|no thank you|not that|wrong|that s wrong|that is wrong|வேண்டாம்|இல்லை|தவறு)$/u, 'cancel'],
  [/^(?:yes|yeah|yep|yes please|ok|okay|sure|go ahead|right|correct|(?:it|that|this) (?:s|is) (?:right|correct|fine)|ஆம்|ஆமாம்|சரி|சரிதான்|சரியானது|ஓகே|யெஸ்|கரெக்ட்)$/u, 'send'],
]

/**
 * A control spoken while KuralVizhi waits for a question or an answer (`content`), or for the go-ahead to send what
 * it read back (`go-ahead`). While it waits for content, "yes", "no" or "correct" can be the answer itself, so only
 * full control phrases count.
 */
export function parseReplyCommand(text: string, waitingFor: 'content' | 'go-ahead'): ReplyCommand | null {
  const spoken = normalize(text)
  const lists = waitingFor === 'go-ahead' ? [controlPatterns, goAheadPatterns] : [controlPatterns]
  for (const candidate of [spoken, spoken.replace(leading, '').replace(trailing, '')]) {
    if (!candidate) continue
    for (const list of lists) for (const [pattern, command] of list) if (pattern.test(candidate)) return command
  }
  const command = parseVoiceCommand(text)
  switch (command?.kind) {
    case 'stop':
    case 'repeat':
    case 'help':
      return command.kind
    case 'teacher':
      return 'send'
    case 'next':
      return 'skip'
    default:
      return null
  }
}
