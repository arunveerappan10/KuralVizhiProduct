import { subjects, type SubjectId } from '../core'
import { normalize } from '../core/matching'

// What the principal asks about the school, spoken or typed, in English or Tamil. Fixed phrases and the names of the
// school's classes, people and lessons decide the kind of question, so no AI service is needed, and every answer is
// worked out from the dashboard's own figures.

export type DashboardTab = 'classes' | 'teachers' | 'students' | 'lessons'

export type SchoolQuestion =
  | { kind: 'briefing' }
  | { kind: 'attention' }
  | { kind: 'waiting' }
  | { kind: 'saved' }
  | { kind: 'progress' }
  | { kind: 'best' }
  | { kind: 'behind' }
  /** Where students asked the most, in one lesson or across the school. */
  | { kind: 'lost'; lessonId?: string }
  /** Students who have not used KuralVizhi in the last 7 days. */
  | { kind: 'inactive'; grade?: number }
  /** Students who have not opened a lesson for their class. */
  | { kind: 'notStarted'; grade?: number; lessonId?: string }
  | { kind: 'count'; what: 'students' | 'teachers' | 'classes' | 'lessons' | 'questions' }
  | { kind: 'class'; grade: number }
  | { kind: 'teaches'; grade?: number; subjectId?: SubjectId }
  | { kind: 'teacher'; id: string }
  | { kind: 'student'; id: string }
  | { kind: 'lesson'; id: string }
  /** Go to a tab of the dashboard, with one class's students or lessons. */
  | { kind: 'show'; tab: DashboardTab; grade?: number }
  /** Open a person's or a lesson's details. */
  | { kind: 'open'; target: 'teacher' | 'student' | 'lesson'; id: string }
  /** A name that fits several people equally well. */
  | { kind: 'ambiguous'; ids: string[] }
  | { kind: 'help' }
  | { kind: 'repeat' }
  | { kind: 'stop' }
  | { kind: 'greeting' }
  | { kind: 'thanks' }
  | { kind: 'unknown' }

/** The names a question can mention: each person's and lesson's names in English and Tamil. */
export interface SchoolDirectory {
  teachers: { id: string; names: string[] }[]
  students: { id: string; names: string[] }[]
  lessons: { id: string; names: string[] }[]
}

const tamilScript = /[\u{0B80}-\u{0BFF}]/u
const finalVirama = /\u{0BCD}$/u

// Politeness and fillers around a short request, such as "okay KuralVizhi, stop please".
const leading = /^(?:(?:ok|okay|so|um+|uh|hey|please|now|kuralvizhi|சரி|ஓகே|ப்ளீஸ்|தயவுசெய்து|குரல்விழி) )+/u
const trailing = /(?: (?:please|now|kuralvizhi|ப்ளீஸ்|தயவுசெய்து|குரல்விழி))+$/u

// Whole requests.
const stopSaid = /^(?:stop|stop (?:it|that|talking|speaking|reading)|quiet|be quiet|enough|that s enough|cancel|shut up|pause|நிறுத்து\S*|போதும்|அமைதி\S*)$/u
const repeatSaid = /^(?:repeat|repeat (?:that|it|the answer)|say (?:that|it) again|again|once more|1 more time|pardon|come again|மீண்டும்(?: சொல்\S*)?|மறுபடியும்(?: சொல்\S*)?|திரும்ப(?:ச்)? சொல்\S*|இன்னொரு முறை(?: சொல்\S*)?)$/u
const thanksSaid = /^(?:thank you|thanks|thank you (?:so|very) much|thanks a lot|நன்றி|ரொம்ப நன்றி|மிக்க நன்றி)$/u
const greetingSaid = /^(?:hi|hello|hey|good (?:morning|afternoon|evening)|vanakkam|வணக்கம்|ஹலோ|ஹாய்)$/u
const helpSaid = /^(?:help|help me|i need help|உதவி|உதவி செய்\S*)$|what can (?:i|you) (?:ask|say|do)|what (?:should|do) i ask|how does this work|how do i use (?:this|it)|என்ன கேட்கலாம்|என்ன சொல்லலாம்|என்ன செய்ய முடியும்|எப்படிப் பயன்படுத்த/u

// What a question is about. English words match whole words; Tamil stems match inside a word, whatever its ending.
const notStartedSaid = /(?:^| )(?:not|never|t|yet to|still to)(?: yet| even)? (?:open|opened|start|started|watch|watched|see|seen|begin|begun|view|viewed)(?= |$)|(?:^| )(?:unopened|unwatched|unseen)(?= |$)|திறக்கவில்லை|திறக்காத|தொடங்கவில்லை|தொடங்காத|ஆரம்பிக்கவில்லை|பார்க்கவில்லை|பார்க்காத/u
const inactiveSaid = /(?:^| )(?:inactive|absent|idle)(?= |$)|(?:^| )(?:not|never|t)(?: been)? (?:active|study|studied|studying|use|used|using|log in|logged in|login|come|came|practi[cs]e|practi[cs]ed)(?= |$)|படிக்கவில்லை|படிக்காத|பயன்படுத்தவில்லை|பயன்படுத்தாத|வரவில்லை|வராத|செயலில் இல்லை|உள்நுழையவில்லை/u
const waitingSaid = /(?:^| )(?:waiting|pending|unanswered|outstanding|doubts?)(?= |$)|(?:^| )(?:not|no|t)(?: been| yet)? answer(?:ed)?(?= |$)|(?:^| )open questions?(?= |$)|காத்திரு|பதில் இல்லா|பதிலளிக்கப்படாத|பதில் சொல்லப்படாத|பதில் வராத|நிலுவை|சந்தேக/u
const lostSaid = /(?:^| )(?:lost|stuck|hard|harder|hardest|difficult|difficulty|difficulties|confused|confusing|confusion|trouble|tough|toughest|tricky|reteach|re teach|reteaching|re teaching|most questions)(?= |$)|தடுமா|கடின|கஷ்ட|புரியவில்லை|புரியாத|சிரம|குழப்ப|மீண்டும் கற்பி/u
const struggleSaid = /(?:^| )struggl[a-z]*(?= |$)/u
const comparingSaid = /(?:^| )(?:which|what) class(?:es)?(?= |$)|எந்த வகுப்பு/u
const savedSaid = /(?:^| )(?:saved|save|saving|savings)(?= |$)|(?:^| )how much time(?= |$)|(?:^| )(?:kuralvizhi|ai) answer(?:ed|s)?(?= |$)|(?:^| )answered by (?:kuralvizhi|ai)(?= |$)|மிச்ச|சேமி|குரல்விழி\S* பதில்/u
const bestSaid = /(?:^| )(?:best|top|highest|leading|ahead|strongest|doing well|performing well|most progress|first place|number 1)(?= |$)|முதலிட|சிறந்த|முன்னணி|அதிக முன்னேற்ற|நன்றாக/u
const behindSaid = /(?:^| )(?:worst|lowest|behind|weak|weakest|least|lagging|slowest|bottom|poorly|poorest|falling behind|needs? (?:the most |more )?help)(?= |$)|பின்தங்கி|குறைந்த|பலவீன|கடைசி|மோசம்|உதவி தேவை/u
const progressSaid = /(?:^| )(?:progress|average|how far)(?= |$)|முன்னேற்ற|சராசரி/u
const countSaid = /(?:^| )(?:how many|number of|total|count|how much)(?= |$)|எத்தனை|மொத்த|எண்ணிக்கை/u
const attentionSaid = /(?:^| )(?:attention|problem|problems|issue|issues|concern|concerns|worry|worried|worrying|alert|alerts|urgent|look at|focus on|anything wrong|what s wrong|red flag|red flags|needs action|need action|to do|todo|should i (?:do|know|check|look at))(?= |$)|கவனி|கவனம்|பிரச்ச|சிக்கல்|கவலை|அவசர|என்ன செய்ய வேண்டும்/u
const briefingSaid = /(?:^| )(?:brief|briefing|summary|summarise|summarize|overview|report|update|updates|status|today|morning|everything|how is (?:the|my|our) school|how s (?:the|my|our) school|school doing|how are things|what s happening|what s new)(?= |$)|சுருக்க|இன்றைய|இன்று|அறிக்கை|நிலவரம்|நிலைமை|பள்ளி எப்படி|என்ன நடக்கிறது/u
const teachesSaid = /(?:^| )(?:teach|teaches|teaching|taught|takes|handles)(?= |$)|(?:^| )who is the (?:[a-z]+ )?teacher(?= |$)|கற்பிக்கிறார்|கற்பிப்பவர்|கற்பிப்பது|கற்பிக்கின்றனர்|எடுக்கிறார்|எடுப்பது|ஆசிரியர் யார்/u
const teacherSaid = /(?:^| )(?:teacher|teachers|sir|madam|miss|mam|maam|mr|mrs|ms)(?= |$)|ஆசிரிய|டீச்சர்|சார்|மேடம்|மிஸ்/u
const studentSaid = /(?:^| )(?:student|students|pupil|pupils|boy|girl|child|kid)(?= |$)|மாணவ/u
// "Show", "open" and their Tamil forms. "திறக்கவில்லை" (has not opened) is not a request to open.
const showSaid = /^(?:(?:please|ok|okay|can you|could you|now|just) )*(?:show|open|display|list|go to|take me to|bring up|switch to)(?= |$)|காட்டு|காண்பி|திற(?:ங்க|க்கவும்|ந்து காட்டு)?(?: |$)|பட்டியலிடு/u
const tabSaid: [DashboardTab, RegExp][] = [
  ['teachers', /(?:^| )(?:teachers?|staff)(?= |$)|ஆசிரிய|டீச்சர்/u],
  ['students', /(?:^| )(?:students?|pupils?|children|kids)(?= |$)|மாணவ/u],
  ['lessons', /(?:^| )(?:lessons?|videos?)(?= |$)|பாடங்க|பாடம்|பாடத்/u],
  ['classes', /(?:^| )classes(?= |$)|வகுப்புக/u],
]
// Questions come first: "how many questions did students ask" counts questions.
const countSaidOf: [Extract<SchoolQuestion, { kind: 'count' }>['what'], RegExp][] = [
  ['questions', /(?:^| )(?:questions?|doubts?)(?= |$)|கேள்வி/u],
  ['teachers', /(?:^| )(?:teachers?|staff)(?= |$)|ஆசிரிய|டீச்சர்/u],
  ['students', /(?:^| )(?:students?|pupils?|children|kids)(?= |$)|மாணவ/u],
  ['lessons', /(?:^| )(?:lessons?|videos?)(?= |$)|பாடங்க|பாடம்|பாடத்/u],
  ['classes', /(?:^| )classes(?= |$)|வகுப்பு/u],
]

const englishOrdinals: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 }
const romanNumerals: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 }
const tamilOrdinals: Record<string, number> = { ஒன்ற: 1, முதல: 1, இரண்ட: 2, மூன்ற: 3, நான்க: 4, ஐந்த: 5, ஆற: 6, ஏழ: 7, எட்ட: 8, ஒன்பத: 9, பத்த: 10 }

/** The standard a question names: "class 9", "9th standard", "ninth std", "class IX", "9ஆம் வகுப்பு" or "ஒன்பதாம் வகுப்பு". */
function findGrade(said: string): number | undefined {
  const digits = /(?:^| )(?:class|grade|standard|std)(?: no| number)? (\d{1,2})(?:st|nd|rd|th)?(?= |$)/u.exec(said)?.[1]
    ?? /(?:^| )(\d{1,2})(?:st|nd|rd|th)? (?:class|grade|standard|std|grader|graders)(?= |$)/u.exec(said)?.[1]
    ?? /(?:^| )(\d{1,2}) ?(?:ஆம்|ஆவது|வது|ம்)? ?(?:வகுப்|கிளாஸ்|க்ளாஸ்)/u.exec(said)?.[1]
    ?? /(?:வகுப்பு|கிளாஸ்|க்ளாஸ்) (\d{1,2})(?= |$)/u.exec(said)?.[1]
  if (digits) {
    const grade = Number(digits)
    return grade >= 1 && grade <= 12 ? grade : undefined
  }
  const ordinal = /(?:^| )(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth) (?:class|grade|standard|std)(?= |$)/u.exec(said)?.[1]
    ?? /(?:^| )(?:class|grade|standard|std) (first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)(?= |$)/u.exec(said)?.[1]
  if (ordinal) return englishOrdinals[ordinal]
  const roman = /(?:^| )(?:class|grade|standard|std) (x|ix|viii|vii|vi|v|iv|iii|ii|i)(?= |$)/u.exec(said)?.[1]
  if (roman) return romanNumerals[roman]
  const tamil = /(ஒன்ற|முதல|இரண்ட|மூன்ற|நான்க|ஐந்த|ஆற|ஏழ|எட்ட|ஒன்பத|பத்த)(?:ாம்|ாவது) ?(?:வகுப்|கிளாஸ்|க்ளாஸ்)/u.exec(said)?.[1]
  return tamil ? tamilOrdinals[tamil] : undefined
}

// Words of a question that are never a person's name, so that a close spelling cannot turn one into a name.
const commonWords = new Set(('how is are was were doing do does did the a an what who whom which where when why tell me about show open ' +
  'details detail teacher teachers student students class classes lesson lessons progress report please can could you give update on ' +
  'of in for to with my our school today this week performance performing perform going status has have been get got lost help need ' +
  'needs attention best worst top time saved average sir madam miss mam maam mr mrs ms and or not yet any all many much questions ' +
  'question waiting there their them they his her him she he its it done').split(' '))

function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let same = 0
  while (same < a.length && same < b.length && a[same] === b[same]) same++
  if (a.length === b.length) return a.slice(same + 1) === b.slice(same + 1)
  return a.length > b.length ? a.slice(same + 1) === b.slice(same) : a.slice(same) === b.slice(same + 1)
}

/** 2 for the same word; 1 for the word with a Tamil case ending, or spelt one letter differently. */
function nameScore(spoken: string, name: string): number {
  if (spoken === name) return 2
  if (tamilScript.test(name)) {
    // Tamil case endings join the name: மீனாவின், ராமனைப் பற்றி.
    const stem = name.replace(finalVirama, '')
    return stem.length >= 3 && spoken.startsWith(stem) && spoken.length - stem.length <= 10 ? 1 : 0
  }
  // Speech recognition spells Indian names in more than one way: Kavita and Kavitha, Karthick and Karthik.
  return name.length >= 5 && !commonWords.has(spoken) && oneEditApart(spoken, name) ? 1 : 0
}

/** The words of a name worth matching: not initials such as "S" or "எஸ்". */
const nameWords = (name: string) => normalize(name).split(' ').filter((word) => word.length >= (tamilScript.test(word) ? 4 : 3))

function personScore(spoken: string[], names: string[]): number {
  return Math.max(0, ...names.map((name) => nameWords(name)
    .reduce((total, word) => total + Math.max(0, ...spoken.map((item) => nameScore(item, word))), 0)))
}

function findPerson(spoken: string[], said: string, directory: SchoolDirectory):
  { role: 'teacher' | 'student'; id: string } | { ids: string[] } | undefined {
  const scored = [
    ...directory.teachers.map((person) => ({ role: 'teacher' as const, id: person.id, score: personScore(spoken, person.names) })),
    ...directory.students.map((person) => ({ role: 'student' as const, id: person.id, score: personScore(spoken, person.names) })),
  ].filter((item) => item.score > 0)
  if (!scored.length) return undefined
  const top = Math.max(...scored.map((item) => item.score))
  let best = scored.filter((item) => item.score === top)
  if (best.length > 1) {
    // "Kumar sir" is the teacher, and "the student Kumar" is the student.
    const role = teacherSaid.test(said) ? 'teacher' : studentSaid.test(said) ? 'student' : undefined
    const narrowed = best.filter((item) => item.role === role)
    if (narrowed.length) best = narrowed
  }
  return best.length === 1 ? { role: best[0].role, id: best[0].id } : { ids: best.map((item) => item.id) }
}

// Words of a lesson's title that say nothing about which lesson it is.
const titleCommon = new Set(('the and of for with from into about lesson lessons class chapter unit part introduction intro revision basic ' +
  'basics new first second right left adding using what how why when your our video பாடம் பாடங்கள் வகுப்பு அறிமுகம் பகுதி').split(' '))
const titleWords = (name: string) => normalize(name).split(' ').filter((word) => word.length >= 4 && !titleCommon.has(word))

function sameTitleWord(spoken: string, word: string): boolean {
  if (spoken === word) return true
  if (tamilScript.test(word)) {
    // பின்னங்கள் and பின்னங்களைக் are the same word with different endings.
    const one = spoken.replace(finalVirama, '')
    const other = word.replace(finalVirama, '')
    return Math.min(one.length, other.length) >= 4 && (one.startsWith(other) || other.startsWith(one))
  }
  // "fraction" and "fractions".
  return spoken.length >= 4 && (word === spoken + 's' || word === spoken + 'es' || spoken === word + 's')
}

/** The one lesson whose title the question names best, if one does. */
function findLesson(spoken: string[], lessons: SchoolDirectory['lessons']): string | undefined {
  let best = 0
  let found: string[] = []
  for (const lesson of lessons) {
    const score = Math.max(0, ...lesson.names.map((name) => titleWords(name).filter((word) => spoken.some((item) => sameTitleWord(item, word))).length))
    if (score > best) {
      best = score
      found = [lesson.id]
    } else if (score === best && score > 0) found.push(lesson.id)
  }
  return found.length === 1 ? found[0] : undefined
}

function findSubject(said: string, spoken: string[]): SubjectId | undefined {
  // Social science first: its Tamil name, சமூக அறிவியல், contains அறிவியல் (science).
  const ordered = [...subjects].sort((a, b) => Number(b.id === 'social') - Number(a.id === 'social'))
  const named = (word: string) => (tamilScript.test(word) ? said.includes(word.replace(finalVirama, '')) : spoken.includes(word))
  return ordered.find((subject) => subject.words.some(named))?.id
}

/** What a spoken or typed question asks about the school. */
export function parseSchoolQuestion(text: string, directory: SchoolDirectory): SchoolQuestion {
  // "9-ஆம்" and "9-th" are one word, not a subtraction.
  const said = normalize(text.replace(/(\d)\s*-\s*(?=\p{L})/gu, '$1'))
  if (!said) return { kind: 'unknown' }
  const bare = said.replace(leading, '').replace(trailing, '')
  if (stopSaid.test(bare)) return { kind: 'stop' }
  if (repeatSaid.test(bare)) return { kind: 'repeat' }
  if (thanksSaid.test(bare)) return { kind: 'thanks' }
  if (greetingSaid.test(bare)) return { kind: 'greeting' }
  if (helpSaid.test(bare)) return { kind: 'help' }

  const spoken = said.split(' ')
  const grade = findGrade(said)
  const lessonId = findLesson(spoken, directory.lessons)
  const person = findPerson(spoken, said, directory)
  const tab = tabSaid.find(([, pattern]) => pattern.test(said))?.[0]

  if (notStartedSaid.test(said)) return { kind: 'notStarted', grade, lessonId }
  if (inactiveSaid.test(said)) return { kind: 'inactive', grade }
  if (waitingSaid.test(said)) return { kind: 'waiting' }
  if (showSaid.test(said)) {
    if (person && 'id' in person) return { kind: 'open', target: person.role, id: person.id }
    if (lessonId) return { kind: 'open', target: 'lesson', id: lessonId }
    if (grade !== undefined && tab === 'teachers') return { kind: 'teaches', grade }
    if (grade !== undefined) return { kind: 'show', tab: tab === 'lessons' ? 'lessons' : 'students', grade }
    if (tab) return { kind: 'show', tab }
  }
  if (person) return 'id' in person ? { kind: person.role, id: person.id } : { kind: 'ambiguous', ids: person.ids }
  const comparing = comparingSaid.test(said)
  if (comparing && (behindSaid.test(said) || struggleSaid.test(said))) return { kind: 'behind' }
  if (comparing && bestSaid.test(said)) return { kind: 'best' }
  if (lostSaid.test(said) || struggleSaid.test(said)) return { kind: 'lost', lessonId }
  const subjectId = findSubject(said, spoken)
  if (teachesSaid.test(said) || (subjectId && teacherSaid.test(said))) return { kind: 'teaches', grade, subjectId }
  if (lessonId) return { kind: 'lesson', id: lessonId }
  if (grade !== undefined) return { kind: 'class', grade }
  if (savedSaid.test(said)) return { kind: 'saved' }
  if (bestSaid.test(said)) return { kind: 'best' }
  if (behindSaid.test(said)) return { kind: 'behind' }
  if (countSaid.test(said)) {
    const what = countSaidOf.find(([, pattern]) => pattern.test(said))?.[0]
    if (what) return { kind: 'count', what }
  }
  if (progressSaid.test(said)) return { kind: 'progress' }
  if (attentionSaid.test(said)) return { kind: 'attention' }
  if (briefingSaid.test(said)) return { kind: 'briefing' }
  // "How are the teachers doing?", or just "students".
  if (tab) return { kind: 'count', what: tab }
  return { kind: 'unknown' }
}
