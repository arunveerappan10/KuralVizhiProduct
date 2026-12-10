import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowLeft, ArrowRight, ArrowUp, AudioLines, BookOpen, CheckCircle2, ChevronLeft, ChevronRight,
  Camera, Clock3, Crosshair, FileQuestion, Layers3, Link2, LoaderCircle, MessageCircle, Mic,
  Monitor, RotateCcw, Send, Square, Volume2,
} from 'lucide-react'
import { askLesson, listLessons } from '../api'
import { listVideos } from '../videoApi'
import VideoLessonPage from './VideoLessonPage'
import Board from '../components/Board'
import type { Account } from '../auth/accounts'
import {
  askQuestion, formatTime, isVideoLessonId, parseVoiceCommand, sessionTime, worthSending,
  type BoardSnapshot, type VideoLesson, type EvidenceReference, type Lesson, type SpeechSegment, type TutorReply, type TutorTurn,
} from '../core'
import { normalize, previousStep } from '../core/matching'
import LessonLibrary, { demoSubject, demoTitle, LanguageSwitch, type Language } from './LessonLibrary'
import MyQuestions, { answersSpeech, SentNotice, useAnswerReader, useMyDoubts, type MyDoubts, type SentQuestion } from './MyQuestions'
import { handsFreeHandoff, useConversation } from './useConversation'
import { useLessonVoice, type SpeechPart } from './useLessonVoice'
import { useStudyRecord } from './useStudyRecord'
import './student.css'

interface WorkspaceProps {
  /** The signed-in account. The server lists only the lessons it may see. */
  account: Account
  lessonId?: string
  onSelectLesson: (id?: string) => void
  language?: Language
  onLanguageChange?: (language: Language) => void
}

function suggestionsFor(lesson: Lesson, tamil: boolean): string[] {
  if (lesson.id === 'demo-linear') return tamil
    ? ['ஆசிரியர் ஏன் ஏழைக் கழித்தார்?', 'எந்த எண்ணை மறுபக்கத்திற்குக் கொண்டு சென்றார்?', 'முந்தைய படியில் என்ன நடந்தது?', 'அசல் சமன்பாட்டைக் காட்டு.']
    : ['Why did the teacher subtract seven?', 'Which number was moved?', 'What happened in the previous step?', 'Show me the original equation.']
  if (lesson.id === 'demo-geometry') return tamil
    ? ['கர்ணம் எது?', 'செங்கோணம் எங்கே உள்ளது?']
    : ['Which side is the hypotenuse?', 'Where is the right angle?']
  if (lesson.id === 'demo-fractions') return tamil
    ? ['நான்கில் ஒரு பங்கு என்றால் என்ன?', 'பகுதி என்றால் என்ன?', 'விடை என்ன?']
    : ['What does one quarter mean?', 'Why can we add them directly?', 'What is the answer?']
  if (lesson.id === 'demo-matter') return tamil
    ? ['திண்மம் என்றால் என்ன?', 'வாயு என்றால் என்ன?', 'பனிக்கட்டி எப்படி நீராகிறது?']
    : ['What is a solid?', 'What is a gas?', 'How does ice become water?']
  const labels = lesson.bindings.filter((binding) => binding.status === 'confirmed').map((binding) =>
    lesson.snapshots.find((snapshot) => snapshot.id === binding.snapshotId)?.objects.find((object) => object.id === binding.objectId)?.label)
  return Array.from(new Set(labels)).filter((label): label is string => Boolean(label)).slice(0, 3)
}

interface Reply {
  text: string
  evidence: EvidenceReference | null
  /** The AI tutor's explanation, when the lesson's saved explanations did not answer the question. */
  tutor?: TutorReply
  /** The AI tutor is preparing an explanation. */
  thinking?: boolean
}

/** Where an AI explanation came from, as students see it in a board lesson. */
const tutorSources = {
  teacher: { en: 'From your lesson', ta: 'உங்கள் பாடத்திலிருந்து' },
  teacher_and_tutor: { en: 'Lesson + KuralVizhi explanation', ta: 'பாடம் + குரல்விழி விளக்கம்' },
  tutor: { en: 'KuralVizhi’s own explanation · not in the lesson', ta: 'குரல்விழியின் சொந்த விளக்கம் · பாடத்தில் இல்லை' },
}

// Authored descriptions correspond to the objects in the two bilingual sample lessons.
const tamilBoards: Record<string, { title: string; description: string }> = {
  'linear-original': { title: 'தொடக்கச் சமன்பாடு', description: 'மூன்று எக்ஸ் கூட்டல் ஏழு சமம் இருபத்திரண்டு.' },
  'linear-subtract': { title: 'இரு பக்கங்களிலும் கழித்தல்', description: 'மூன்று எக்ஸ் சமம் இருபத்திரண்டு கழித்தல் ஏழு.' },
  'linear-simplify': { title: 'சமன்பாட்டை எளிமைப்படுத்துதல்', description: 'மூன்று எக்ஸ் சமம் பதினைந்து.' },
  'linear-solution': { title: 'எக்ஸின் மதிப்பு', description: 'எக்ஸ் சமம் ஐந்து.' },
  'linear-cleared': { title: 'அழிக்கப்பட்ட பலகை', description: 'பலகையில் இருந்த சமன்பாடு அழிக்கப்பட்டுள்ளது.' },
  'geometry-diagram': { title: 'ABC முக்கோணம்', description: 'B-க்கு மேலே A உள்ளது. B-க்கு வலதுபுறம் C உள்ளது. AB பக்கத்தின் நீளம் மூன்று, BC பக்கத்தின் நீளம் நான்கு, AC பக்கத்தின் நீளம் ஐந்து.' },
  'geometry-angle': { title: 'B முனையில் செங்கோணம்', description: 'ABC முக்கோணத்தில் AB, BC ஆகிய பக்கங்கள் B முனையில் சந்திக்கின்றன. அங்கே குறிக்கப்பட்டுள்ள செங்கோணத்தின் அளவு தொண்ணூறு பாகை.' },
  'geometry-hypotenuse': { title: 'கர்ணத்தை அடையாளம் காணுதல்', description: 'செங்கோணத்திற்கு எதிரே உள்ள AC பக்கம் கர்ணம். அதன் நீளம் ஐந்து அலகுகள்.' },
  'fractions-question': { title: 'இரண்டு பின்னங்களைக் கூட்டுதல்', description: 'நான்கில் ஒன்று கூட்டல் நான்கில் இரண்டு சமம் என்ன?' },
  'fractions-denominator': { title: 'ஒரே பகுதி', description: 'இரண்டு பின்னங்களுக்கும் பகுதி நான்கு.' },
  'fractions-answer': { title: 'தொகுதிகளைக் கூட்டுதல்', description: 'நான்கில் ஒன்று கூட்டல் நான்கில் இரண்டு சமம் நான்கில் மூன்று.' },
  'matter-states': { title: 'பருப்பொருளின் மூன்று நிலைகள்', description: 'திண்மம்: பனிக்கட்டி, நிலையான வடிவம். திரவம்: நீர், ஓடும். வாயு: நீராவி, பரவும்.' },
  'matter-heat': { title: 'வெப்பம் நிலையை மாற்றுகிறது', description: 'வெப்பத்தால் பனிக்கட்டி நீராகிறது, நீர் நீராவியாகிறது.' },
}

const tamilGeometryObjects: Record<string, { label: string; description: string }> = {
  'geo-triangle': { label: 'ABC முக்கோணம்', description: 'B-க்கு மேலே A உள்ளது. B-க்கு வலதுபுறம் C உள்ளது. AB செங்குத்தாகவும் BC கிடைமட்டமாகவும் உள்ளன.' },
  'geo-right-angle': { label: 'B முனையில் செங்கோணம்', description: 'AB, BC ஆகிய பக்கங்கள் B முனையில் தொண்ணூறு பாகைக் கோணத்தில் சந்திக்கின்றன.' },
  'geo-hypotenuse': { label: 'கர்ணம் AC', description: 'AC பக்கம் B முனையில் உள்ள செங்கோணத்திற்கு எதிரே உள்ளது. அதன் நீளம் ஐந்து அலகுகள்.' },
  'frac-same': { label: 'ஒரே பகுதி: 4', description: 'இரண்டு பின்னங்களுக்கும் பகுதி 4.' },
  'matter-solid': { label: 'திண்மம்', description: 'திண்மத்திற்கு நிலையான வடிவம் உண்டு.' },
  'matter-liquid': { label: 'திரவம்', description: 'திரவம் ஓடும், கொள்கலனின் வடிவத்தைப் பெறும்.' },
  'matter-gas': { label: 'வாயு', description: 'வாயு கிடைக்கும் இடம் முழுவதும் பரவும்.' },
  'matter-ice': { label: 'பனிக்கட்டி', description: 'பனிக்கட்டி' },
  'matter-water': { label: 'நீர்', description: 'நீர்' },
  'matter-steam': { label: 'நீராவி', description: 'நீராவி' },
  'matter-shape': { label: 'நிலையான வடிவம்', description: 'நிலையான வடிவம்' },
  'matter-flows': { label: 'ஓடும்', description: 'ஓடும்' },
  'matter-spreads': { label: 'பரவும்', description: 'பரவும்' },
  'matter-heat-melt': { label: 'வெப்பம்', description: 'வெப்பம் பனிக்கட்டியை நீராக்குகிறது.' },
  'matter-heat-boil': { label: 'வெப்பம்', description: 'வெப்பம் நீரை நீராவியாக்குகிறது.' },
}

function segmentsOn(lesson: Lesson, index: number): SpeechSegment[] {
  const board = lesson.snapshots[index]
  const next = lesson.snapshots[index + 1]
  if (!board) return []
  return lesson.segments.filter((segment) => {
    const binding = lesson.bindings.find((item) => item.segmentId === segment.id)
    if (binding) return binding.snapshotId === board.id
    return segment.start >= board.at && (!next || segment.start < next.at)
  })
}

const languageConfirmation: Record<Language, SpeechPart> = {
  en: { text: 'Now speaking English. Ask your question.', language: 'en' },
  ta: { text: 'இனி தமிழில் பேசலாம். உங்கள் கேள்வியைக் கேளுங்கள்.', language: 'ta' },
}

function LessonReader({ lesson, language, recordActivity, doubts, onLanguage, onReturn }: {
  lesson: Lesson
  language: Language
  /** Students' study time, progress and questions are reported to the school. */
  recordActivity: boolean
  /** A student's questions for their teachers. */
  doubts: MyDoubts
  onLanguage: (language: Language) => void
  onReturn: () => void
}) {
  const [step, setStep] = useState(0)
  const [activeSegmentId, setActiveSegmentId] = useState('')
  const [question, setQuestion] = useState('')
  const [reply, setReply] = useState<Reply | null>(null)
  const [utterancePlayed, setUtterancePlayed] = useState(false)
  const [recordingError, setRecordingError] = useState(false)
  const [highlight, setHighlight] = useState<string | undefined>()
  const [audioPlaying, setAudioPlaying] = useState(false)
  const [sent, setSent] = useState<SentQuestion | null>(null)
  const greeted = useRef(false)
  // Set when the server has no AI tutor, so later questions do not ask for one.
  const tutorOff = useRef(false)
  // Recent questions and AI explanations, so follow-up questions have context.
  const tutorHistory = useRef<TutorTurn[]>([])
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const resultRef = useRef<HTMLElement | null>(null)
  const boardRef = useRef<HTMLElement | null>(null)
  const voice = useLessonVoice(language)
  const tamil = language === 'ta'
  const photos = lesson.mediaFrames ?? []
  const savedBoard = lesson.snapshots[step]
  const tamilBoard = tamil && lesson.isDemo && savedBoard ? tamilBoards[savedBoard.id] : undefined
  const snapshot = tamilBoard ? {
    ...savedBoard,
    label: tamilBoard.title,
    objects: savedBoard.objects.map(object => tamilGeometryObjects[object.id]
      ? { ...object, ...tamilGeometryObjects[object.id] } : object),
  } : savedBoard
  const segments = segmentsOn(lesson, step)
  const segment = segments.find((item) => item.id === activeSegmentId) ?? segments[0]
  const segmentIndex = segments.indexOf(segment)
  const binding = segment && lesson.bindings.find((item) => item.segmentId === segment.id && item.snapshotId === snapshot?.id)
  const confirmed = binding?.status === 'confirmed'
  const boundObject = confirmed && snapshot?.objects.find((object) => object.id === binding.objectId)
  const selectedId = highlight ?? (boundObject && (!reply || reply.evidence) ? boundObject.id : undefined)
  const selectedObject = snapshot?.objects.find((object) => object.id === selectedId)
  const explanation = segment && (tamil && segment.translationTa ? segment.translationTa : segment.text)
  const explanationLanguage = tamil && segment?.translationTa ? 'ta' : segment?.language
  const suggestions = suggestionsFor(lesson, tamil)
  const boardLabel = (item: BoardSnapshot) => tamil && lesson.isDemo ? tamilBoards[item.id]?.title ?? item.label : item.label
  const tutorAnswer = reply?.tutor
  const thinking = Boolean(reply?.thinking)
  const answerMissing = reply && !reply.evidence && !tutorAnswer && !thinking
  const previousUnavailable = answerMissing && step === 0 && previousStep(normalize(reply.text))
  const firstBoardMessage = tamil ? 'இது முதல் பலகைப் பதிவு. இதற்கு முந்தைய பதிவு எதுவும் இல்லை.' : 'You are viewing the first saved board state. There is no earlier step to retrieve.'
  const notFoundMessage = tamil ? 'இந்தக் கேள்விக்கான விளக்கம் இப்பாடத்தில் கிடைக்கவில்லை.' : 'No explanation for this question was found in the saved lesson evidence.'
  const missingMessage = previousUnavailable ? firstBoardMessage : notFoundMessage
  const responseText = thinking ? '' : tutorAnswer ? tutorAnswer.speech : answerMissing ? missingMessage : explanation
  const title = demoTitle(lesson, tamil)
  const phrase = (en: string, ta: string): SpeechPart => ({ text: tamil ? ta : en, language })
  const record = useStudyRecord(lesson.id, recordActivity)

  useEffect(() => {
    // Progress is the share of board steps reached. Time counts while the page is visible.
    const reached = Math.round(sessionTime(lesson) * (step + 1) / Math.max(1, lesson.snapshots.length))
    record.progress(0, reached)
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') record.progress(1000, reached) }, 1000)
    return () => window.clearInterval(timer)
  }, [lesson, step, record])

  const conversation = useConversation({
    voice,
    onUtterance: handleUtterance,
    onText: (text) => setQuestion(text.slice(0, 600)),
    // The microphone stays closed while the teacher's recording plays or the AI tutor is thinking.
    paused: audioPlaying || thinking,
    silenceNotice: [phrase('I did not hear anything, so I have stopped listening. Press Start talking when you are ready.',
      'எதுவும் கேட்கவில்லை, அதனால் கேட்பதை நிறுத்திவிட்டேன். தயாரானதும் ‘பேசத் தொடங்கு’ பொத்தானை அழுத்துங்கள்.')],
  })

  const reader = useAnswerReader(conversation, voice, language)
  const lessonDoubts = doubts.doubts.filter((doubt) => doubt.lessonId === lesson.id)
  const sendingPhrase = () => phrase('I am sending your question to your teacher. The answer will appear on this page.',
    'உங்கள் கேள்வியை உங்கள் ஆசிரியருக்கு அனுப்புகிறேன். பதில் இந்தப் பக்கத்தில் தோன்றும்.')

  /**
   * Sends a question to the student's teachers, with the board moment the student was looking at and, when the
   * AI tutor explained it, that explanation for the teacher to check.
   */
  async function sendToTeacher(text: string, reason: 'unanswered' | 'student', aiAnswer?: string, atMs = snapshot?.at) {
    if (!doubts.enabled) return
    setSent({ question: text, reason, state: 'sending', ...(aiAnswer ? { aiAnswer } : {}) })
    try {
      const doubt = await doubts.send({ lessonId: lesson.id, question: text, language, reason, ...(atMs !== undefined ? { atMs } : {}), ...(aiAnswer ? { aiAnswer } : {}) })
      setSent((current) => (current?.question === text ? { ...current, state: 'sent', doubt } : current))
    } catch (problem) {
      const error = problem instanceof Error ? problem.message : undefined
      setSent((current) => (current?.question === text ? { ...current, state: 'failed', error } : current))
    }
  }

  /** Shows the board state at a moment of the lesson, with the explanation the teacher gave then. */
  function showMoment(ms: number) {
    let index = 0
    lesson.snapshots.forEach((item, position) => { if (item.at <= ms) index = position })
    resetPlayback()
    setStep(index)
    const near = segmentsOn(lesson, index)
    const chosen = near.find((item) => item.start <= ms && ms <= item.end) ?? near.find((item) => item.start >= ms) ?? near[near.length - 1]
    setActiveSegmentId(chosen?.id ?? '')
  }

  /**
   * The lesson's saved explanations do not answer this question, so the AI tutor explains it from the lesson's
   * board and the teacher's words. Without an AI tutor, the student is told the lesson has no answer.
   * Either way the question goes to the teacher.
   */
  async function explainWithTutor(text: string, toTeacher: boolean) {
    const atMs = snapshot?.at
    const notFound = () => {
      setReply((current) => (current?.text === text ? { text, evidence: null } : current))
      if (toTeacher) void sendToTeacher(text, 'unanswered', undefined, atMs)
      if (conversation.isActive()) conversation.say([{ text: notFoundMessage, language }, toTeacher ? sendingPhrase()
        : phrase('Try another question, or say help.', 'வேறு கேள்வி கேளுங்கள், அல்லது ‘உதவி’ என்று சொல்லுங்கள்.')])
    }
    if (tutorOff.current) {
      notFound()
      return
    }
    setReply({ text, evidence: null, thinking: true })
    if (conversation.isActive()) conversation.say([phrase('Let me check.', 'ஒரு நிமிடம், பார்க்கிறேன்.')])
    const answer = await askLesson(lesson.id, { question: text, language, history: tutorHistory.current.slice(-6), ...(atMs !== undefined ? { atMs } : {}) })
    if (answer === 'off') tutorOff.current = true
    if (answer === 'off' || answer === 'failed') {
      notFound()
      return
    }
    tutorHistory.current = [...tutorHistory.current, { role: 'student' as const, text }, { role: 'tutor' as const, text: answer.speech }].slice(-12)
    setReply((current) => (current?.text === text ? { text, evidence: null, tutor: answer } : current))
    if (answer.momentMs !== null) showMoment(answer.momentMs)
    if (toTeacher) void sendToTeacher(text, 'unanswered', answer.display || answer.speech, atMs)
    if (conversation.isActive()) {
      conversation.say([{ text: answer.speech, language },
        ...(toTeacher ? [phrase('I have also told your teacher, so they can check it.', 'உங்கள் ஆசிரியருக்கும் தெரிவித்துள்ளேன், அவர் சரிபார்ப்பார்.')] : [])])
    }
  }

  const talkState = !conversation.talking ? 'off'
    : audioPlaying ? 'recording'
      : voice.voiceState === 'listening' ? 'listening'
        : voice.voiceState === 'speaking' ? 'speaking' : 'waiting'
  const talkStatus = tamil ? {
    off: 'பொத்தானை அழுத்தி, உங்கள் கேள்வியைச் சத்தமாகக் கேளுங்கள். பதில் உங்களுக்கு வாசித்துக் காட்டப்படும்.',
    listening: 'கேட்கிறேன்… பேசுங்கள்',
    speaking: 'பதில் சொல்கிறேன்…',
    recording: 'ஆசிரியரின் ஒலிப்பதிவு ஒலிக்கிறது…',
    waiting: 'தயாராகிறது…',
  } : {
    off: 'Press the button and ask your question aloud. The answer is read back to you.',
    listening: 'Listening… speak now',
    speaking: 'Answering aloud…',
    recording: 'Playing the teacher’s recording…',
    waiting: 'Getting ready…',
  }

  useEffect(() => {
    // A spoken request in the library opened this lesson, so keep the conversation going.
    if (!handsFreeHandoff.active) return
    handsFreeHandoff.active = false
    greeted.current = true
    conversation.start([phrase(`Opened ${title}. Ask your question, or say next to go step by step.`,
      `${title} பாடம் திறக்கப்பட்டது. உங்கள் கேள்வியைக் கேளுங்கள், அல்லது படிப்படியாகச் செல்ல ‘அடுத்தது’ என்று சொல்லுங்கள்.`)])
  }, []) // Only when the reader opens.

  function stopAudio() {
    audioRef.current?.pause()
    setAudioPlaying(false)
    voice.stopVoice()
  }

  function resetPlayback() {
    stopAudio()
    setRecordingError(false)
    setUtterancePlayed(false)
    setHighlight(undefined)
  }

  /** The label a student sees for an object, including the Tamil labels of the sample diagram. */
  function objectLabel(snapshotId: string, objectId: string): string {
    const object = lesson.snapshots.find((item) => item.id === snapshotId)?.objects.find((item) => item.id === objectId)
    if (!object) return ''
    return tamil && lesson.isDemo && tamilGeometryObjects[object.id] ? tamilGeometryObjects[object.id].label : object.label
  }

  /** The teacher's words in the student's language when a translation exists, then the board target. */
  function explanationParts(item: SpeechSegment, target?: string): SpeechPart[] {
    const translated = tamil && item.translationTa
    const spokenLanguage: Language = translated ? 'ta' : item.language
    const parts: SpeechPart[] = [{ text: translated ? item.translationTa! : item.text, language: spokenLanguage }]
    if (target) parts.push(spokenLanguage === 'ta'
      ? { text: `பலகையில் ${target} சுட்டிக்காட்டப்பட்டுள்ளது.`, language: 'ta' }
      : { text: `The referenced board object is ${target}.`, language: 'en' })
    return parts
  }

  function stepParts(index: number): SpeechPart[] {
    const board = lesson.snapshots[index]
    const boardTitle = boardLabel(board)
    const parts: SpeechPart[] = [
      phrase(`Step ${index + 1} of ${lesson.snapshots.length}.`, `படி ${index + 1}, மொத்தம் ${lesson.snapshots.length} படிகள்.`),
      { text: boardTitle + '.', language: /[஀-௿]/.test(boardTitle) ? 'ta' : lesson.language },
    ]
    const first = segmentsOn(lesson, index)[0]
    if (!first) return [...parts, phrase('No explanation was saved for this step.', 'இந்தப் படிக்கு விளக்கம் சேமிக்கப்படவில்லை.')]
    const link = lesson.bindings.find((item) => item.segmentId === first.id && item.snapshotId === board.id && item.status === 'confirmed')
    return [...parts, ...explanationParts(first, link?.objectId ? objectLabel(board.id, link.objectId) : undefined)]
  }

  function describeParts(): SpeechPart[] {
    if (!snapshot) return []
    const descriptions = snapshot.objects.map((object) => object.description || object.label)
    const description = tamilBoard?.description || [snapshot.label, ...descriptions].join('. ')
    return [{ text: description, language: /[஀-௿]/.test(description) ? 'ta' : 'en' }]
  }

  function helpParts(): SpeechPart[] {
    const example = suggestions[0]
    return [
      ...(example ? [phrase(`You can ask a question, for example: ${example}`, `கேள்வி கேட்கலாம். உதாரணமாக: ${example}`)] : []),
      phrase('You can also say next, back, describe the board, repeat, play the recording, Tamil, or stop.',
        'அடுத்தது, பின்னால், பலகையை விவரி, மீண்டும் சொல்லு, ஆசிரியர் குரலை இயக்கு, English, நிறுத்து என்றும் சொல்லலாம்.'),
      ...(doubts.enabled ? [phrase('To send your question to your teacher, say ask my teacher. To hear their answers, say my questions.',
        'கேள்வியை ஆசிரியருக்கு அனுப்ப ‘ஆசிரியரிடம் கேள்’ என்றும், அவர்களின் பதில்களைக் கேட்க ‘என் கேள்விகள்’ என்றும் சொல்லுங்கள்.')] : []),
    ]
  }

  function startTalking() {
    audioRef.current?.pause()
    const greeting = greeted.current ? undefined : [phrase(`Ask your question about ${title}, or say help.`,
      `${title} பற்றி உங்கள் கேள்வியைக் கேளுங்கள், அல்லது ‘உதவி’ என்று சொல்லுங்கள்.`)]
    greeted.current = true
    conversation.start(greeting)
  }

  function playRecording() {
    const audio = audioRef.current
    if (!segment?.audioUrl || !audio) {
      conversation.say([phrase('This explanation has no teacher recording.', 'இந்த விளக்கத்திற்கு ஆசிரியரின் ஒலிப்பதிவு இல்லை.')])
      return
    }
    voice.stopVoice()
    setAudioPlaying(true)
    audio.play().catch(() => {
      setAudioPlaying(false)
      setRecordingError(true)
    })
  }

  /** One complete spoken utterance in hands-free mode: a control word, or a question about the lesson. */
  function handleUtterance(text: string) {
    const command = parseVoiceCommand(text)
    if (!command) {
      submitQuestion(text)
      return
    }
    setQuestion('')
    switch (command.kind) {
      case 'stop':
        conversation.stop([phrase('Okay, I have stopped listening. Press Start talking to ask again.',
          'சரி, கேட்பதை நிறுத்திவிட்டேன். மீண்டும் கேட்க ‘பேசத் தொடங்கு’ பொத்தானை அழுத்துங்கள்.')])
        return
      case 'next':
      case 'previous':
      case 'first': {
        const target = command.kind === 'first' ? 0 : step + (command.kind === 'next' ? 1 : -1)
        if (target < 0) {
          conversation.say([phrase('This is the first step. Ask a question, or say next.', 'இதுவே முதல் படி. கேள்வி கேளுங்கள், அல்லது ‘அடுத்தது’ என்று சொல்லுங்கள்.')])
        } else if (target >= lesson.snapshots.length) {
          conversation.say([phrase('This is the last step. Ask a question, or say back.', 'இதுவே கடைசிப் படி. கேள்வி கேளுங்கள், அல்லது ‘பின்னால்’ என்று சொல்லுங்கள்.')])
        } else {
          goToStep(target)
          conversation.say(stepParts(target))
        }
        return
      }
      case 'describe':
        conversation.say(describeParts())
        return
      case 'repeat':
        conversation.say(conversation.lastSaid() ?? stepParts(step))
        return
      case 'recording':
        playRecording()
        return
      case 'help':
        conversation.say(helpParts())
        return
      case 'library':
        handsFreeHandoff.active = true
        onReturn()
        return
      case 'teacher':
        if (!doubts.enabled) conversation.say([phrase('Students can send their questions to their teacher from here.', 'மாணவர்கள் இங்கிருந்து தங்கள் கேள்விகளை ஆசிரியருக்கு அனுப்பலாம்.')])
        else if (!reply) conversation.say([phrase('Ask your question first. Then say ask my teacher to send it.', 'முதலில் உங்கள் கேள்வியைக் கேளுங்கள். பிறகு அதை அனுப்ப ‘ஆசிரியரிடம் கேள்’ என்று சொல்லுங்கள்.')])
        else {
          void sendToTeacher(reply.text, 'student', tutorAnswer ? tutorAnswer.display || tutorAnswer.speech : undefined)
          conversation.say([sendingPhrase()])
        }
        return
      case 'answers':
        conversation.say(answersSpeech(lessonDoubts.length ? lessonDoubts : doubts.doubts, language))
        return
      case 'gaps':
        conversation.say([phrase('Ask about anything that is not clear. When the lesson does not explain it, KuralVizhi explains it and tells your teacher.',
          'புரியாத எதைப் பற்றியும் கேளுங்கள். பாடத்தில் விளக்கம் இல்லையென்றால், குரல்விழி விளக்கி, உங்கள் ஆசிரியருக்கும் தெரிவிக்கும்.')])
        return
      case 'language':
        if (command.language === language) conversation.say([languageConfirmation[language]])
        else {
          changeLanguage(command.language)
          conversation.sayAfterUpdate([languageConfirmation[command.language]])
        }
    }
  }

  function goToStep(index: number) {
    if (index < 0 || index >= lesson.snapshots.length) return
    resetPlayback()
    setReply(null)
    setActiveSegmentId('')
    setStep(index)
  }

  function selectSegment(next: SpeechSegment) {
    resetPlayback()
    setReply(null)
    setActiveSegmentId(next.id)
  }

  /** Finds the evidence for a question and shows it. In hands-free mode the answer is also spoken. */
  function submitQuestion(rawText: string) {
    const text = rawText.trim().slice(0, 600)
    if (!text) return
    resetPlayback()
    setSent(null)
    const evidence = askQuestion(lesson, { text, language, snapshotId: snapshot?.id })
    record.asked(text)
    const answered = evidence && lesson.segments.find((item) => item.id === evidence.segmentId)
    let spoken: SpeechPart[]
    if (evidence && answered) {
      const index = lesson.snapshots.findIndex((item) => item.id === evidence.snapshotId)
      if (index !== -1) setStep(index)
      setActiveSegmentId(evidence.segmentId)
      setHighlight(evidence.objectId)
      spoken = explanationParts(answered, objectLabel(evidence.snapshotId, evidence.objectId))
    } else if (step === 0 && previousStep(normalize(text))) {
      spoken = [{ text: firstBoardMessage, language },
        phrase('Try another question, or say help.', 'வேறு கேள்வி கேளுங்கள், அல்லது ‘உதவி’ என்று சொல்லுங்கள்.')]
    } else {
      // The teacher's saved explanations do not answer it, so the AI tutor explains and the teacher is told.
      setQuestion('')
      requestAnimationFrame(() => resultRef.current?.focus({ preventScroll: false }))
      void explainWithTutor(text, doubts.enabled && worthSending(text))
      return
    }
    setReply({ text, evidence })
    setQuestion('')
    requestAnimationFrame(() => resultRef.current?.focus({ preventScroll: false }))
    if (conversation.talking) conversation.say(spoken)
  }

  function submitForm(event: FormEvent) {
    event.preventDefault()
    submitQuestion(question)
  }

  function changeLanguage(value: Language) {
    resetPlayback()
    onLanguage(value)
    setQuestion('')
    setReply(null)
  }

  function readExplanation() {
    if (!responseText) return
    audioRef.current?.pause()
    setUtterancePlayed(true)
    conversation.say(tutorAnswer ? [{ text: tutorAnswer.speech, language }]
      : answerMissing || !segment ? [{ text: missingMessage, language }]
        : explanationParts(segment, boundObject ? boundObject.label : undefined))
  }

  function describeBoard() {
    if (!snapshot) return
    audioRef.current?.pause()
    conversation.say(describeParts())
  }

  return (
    <section className="sw-reader" lang={language}>
      <div className="sw-topline">
        <button className="sw-back" type="button" onClick={onReturn}><ArrowLeft size={15} />{tamil ? 'பாட நூலகம்' : 'Lesson library'}</button>
        <LanguageSwitch value={language} onChange={changeLanguage} />
      </div>
      <div className="sw-reader-heading">
        <div className="sw-kicker"><span className="sw-kicker-line" />{demoSubject(lesson, tamil)}</div>
        <h1>{demoTitle(lesson, tamil)}</h1>
        <div className="sw-meta">
          {lesson.isDemo && <span className="sw-demo-pill"><BookOpen size={13} />{tamil ? 'மாதிரிப் பாடம்' : 'Demo lesson'}</span>}
          <span><Layers3 size={15} />{lesson.snapshots.length} {tamil ? 'பலகைப் பதிவுகள்' : 'board states'}</span>
          <span><AudioLines size={15} />{lesson.segments.length} {tamil ? 'விளக்கங்கள்' : 'explanations'}</span>
        </div>
      </div>
      <div className="sw-reader-grid">
        <div className="sw-board-column">
          <section ref={boardRef} tabIndex={-1} className="sw-panel sw-board-panel" aria-label={tamil ? 'சேமிக்கப்பட்ட பலகை' : 'Saved board'}>
            <div className="sw-panel-bar">
              <h2><Monitor size={18} />{tamil ? 'பாடப் பலகை' : 'Lesson board'}</h2>
              {snapshot && <span className="sw-version">{tamil ? 'பதிவு' : 'State'} {step + 1} / {lesson.snapshots.length}</span>}
            </div>
            {snapshot ? <>
              <div className="sw-board-surface"><Board snapshot={snapshot} description={tamilBoard?.description} highlightId={selectedId} onPoint={(_x, _y, id) => setHighlight(id)} /></div>
              <div className="sw-board-footer">
                <div><span className="sw-board-time"><Clock3 size={13} />{formatTime(snapshot.at)}</span><strong>{boardLabel(snapshot)}</strong></div>
                {voice.canSpeak && <button type="button" className="sw-icon-btn" onClick={voice.voiceState === 'speaking' ? voice.stopVoice : describeBoard} aria-label={voice.voiceState === 'speaking' ? (tamil ? 'பேச்சை நிறுத்து' : 'Stop speech') : (tamil ? 'பலகையை விவரி' : 'Read board description')} title={tamil ? 'பலகையை விவரி' : 'Read board description'}>{voice.voiceState === 'speaking' ? <Square size={15} /> : <Volume2 size={17} />}</button>}
              </div>
              {selectedObject && <p className="sw-selected"><Crosshair size={15} /><span>{selectedObject.label}{selectedObject.description && selectedObject.description !== selectedObject.label && ` · ${selectedObject.description}`}</span></p>}
            </> : <p className="sw-panel-message">{tamil ? 'பலகைப் பதிவுகள் இல்லை.' : 'This lesson has no board states.'}</p>}
          </section>
          {lesson.snapshots.length > 0 && <section className="sw-panel sw-timeline" aria-label={tamil ? 'பலகை வரலாறு' : 'Board history'}>
            <div className="sw-panel-bar"><h2><Layers3 size={18} />{tamil ? 'பலகை வரலாறு' : 'Board history'}</h2><div className="sw-step-controls">
              <button type="button" className="sw-icon-btn" aria-label={tamil ? 'முந்தைய பலகைப் பதிவு' : 'Previous board state'} onClick={() => goToStep(step - 1)} disabled={step === 0}><ChevronLeft size={17}/></button>
              <button type="button" className="sw-icon-btn" aria-label={tamil ? 'அடுத்த பலகைப் பதிவு' : 'Next board state'} onClick={() => goToStep(step + 1)} disabled={step === lesson.snapshots.length - 1}><ChevronRight size={17}/></button>
            </div></div>
            <ol className="sw-step-list">
              {lesson.snapshots.map((item, index) => <li key={item.id}><button type="button" className={index === step ? 'sw-step sw-step-active' : 'sw-step'} aria-current={index === step ? 'step' : undefined} onClick={() => goToStep(index)}>
                <span className="sw-step-node" /><span className="sw-step-time">{formatTime(item.at)}</span><span className="sw-step-title">{boardLabel(item)}</span>
              </button></li>)}
            </ol>
          </section>}
          {photos.length > 0 && (
            <section className="sw-panel sw-photos" aria-label={tamil ? 'வகுப்பறைப் படங்கள்' : 'Classroom photos'}>
              <div className="sw-panel-bar">
                <h2><Camera size={18} />{tamil ? 'வகுப்பறைப் படங்கள்' : 'Classroom photos'}</h2>
                <span className="sw-count">{photos.length}</span>
              </div>
              {photos.map((frame, index) => {
                const time = formatTime(frame.at)
                const label = tamil ? `பலகைப் படம் ${index + 1}` : `Board photo ${index + 1}`
                return <details className="sw-photo" key={frame.id}>
                  <summary>{label}<span>{time}</span></summary>
                  <img src={frame.imageUrl} width={frame.width} height={frame.height} loading="lazy"
                    alt={tamil ? `பாட நேரம் ${time} இல் ஆசிரியர் சேமித்த பலகைப் படம்` : `Board photographed by the teacher at lesson time ${time}`}/>
                  {frame.sourceTimeMs !== undefined && <p>
                    {tamil ? 'காணொளி நேரம்' : 'Position in source video'} · {formatTime(frame.sourceTimeMs)}
                  </p>}
                </details>
              })}
            </section>
          )}
        </div>
        <div className="sw-context-column">
          <section className="sw-panel sw-question-panel">
            <div className="sw-question-heading"><span className="sw-ask-icon"><MessageCircle size={20} /></span><h2>{tamil ? 'பாடம் குறித்த கேள்வி' : 'Ask about this lesson'}</h2></div>
            {voice.canListen && <div className={'sw-talk sw-talk-' + talkState}>
              <button type="button" className="sw-talk-button" aria-pressed={conversation.talking} aria-describedby="sw-talk-hint" onClick={() => conversation.talking ? conversation.stop() : startTalking()}>
                <span className="sw-talk-icon" aria-hidden="true">{conversation.talking ? <Square size={17} /> : <Mic size={22} />}</span>
                <span>{conversation.talking ? (tamil ? 'உரையாடலை நிறுத்து' : 'Stop talking') : (tamil ? 'பேசத் தொடங்கு' : 'Start talking')}</span>
              </button>
              <p className="sw-talk-status" role="status">{talkStatus[talkState]}</p>
            </div>}
            <form className="sw-question-form" onSubmit={submitForm}>
              <textarea rows={2} maxLength={600} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder={voice.voiceState === 'listening'
                ? (tamil ? 'கேட்கிறது… உங்கள் கேள்வியைப் பேசுங்கள்' : 'Listening… ask your question aloud')
                : voice.canListen
                  ? (tamil ? 'அல்லது உங்கள் கேள்வியை எழுதுங்கள்…' : 'Or type your question…')
                  : (tamil ? 'உங்கள் கேள்வியை எழுதுங்கள்…' : 'Type your question…')} aria-label={tamil ? 'உங்கள் கேள்வி' : 'Your question'} onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  submitQuestion(question)
                }
              }} />
              <div className="sw-form-actions">
                {voice.canListen ? <span /> : <span className="sw-type-hint">{tamil ? 'குரல் உள்ளீடு கிடைக்கவில்லை' : 'Voice input unavailable'}</span>}
                <button type="submit" className="sw-submit" disabled={!question.trim()} aria-label={tamil ? 'கேள்வியை அனுப்பு' : 'Submit question'}><ArrowUp size={17} /></button>
              </div>
            </form>
            {voice.canListen && <p className="sw-talk-hint" id="sw-talk-hint">{tamil
              ? 'கேள்வியுடன், “அடுத்தது”, “பின்னால்”, “பலகையை விவரி”, “மீண்டும் சொல்லு”, “ஆசிரியர் குரலை இயக்கு”, “English”, “நிறுத்து” என்றும் சொல்லலாம்.'
              : 'Besides questions, you can say “next”, “back”, “describe the board”, “repeat”, “play the recording”, “Tamil” or “stop”.'}</p>}
            {voice.canListen && <p className="sw-voice-service" id="sw-voice-service">{tamil ? 'குரல் உள்ளீட்டிற்கு உலாவியின் பேச்சறிதல் சேவை பயன்படும்.' : 'Voice input uses your browser’s speech service.'}</p>}
            {suggestions.length > 0 && <div className="sw-suggestions"><p>{tamil ? 'இந்தக் கேள்விகளை முயலுங்கள்' : 'Try a question'}</p>{suggestions.map((prompt) =>
              <button type="button" key={prompt} onClick={() => submitQuestion(prompt)}>{prompt}<ArrowRight size={14} /></button>)}</div>}
          </section>
          <section ref={resultRef} tabIndex={-1} aria-label={reply ? (tamil ? 'பதிலுக்கான சான்று' : 'Answer evidence') : (tamil ? 'ஆசிரியரின் விளக்கம்' : 'Teacher explanation')} className="sw-panel sw-evidence" aria-live="polite" aria-atomic="false">
            <div className="sw-panel-bar"><h2><Link2 size={18}/>{reply ? (tamil ? 'பதிலுக்கான சான்று' : 'Answer evidence') : (tamil ? 'ஆசிரியரின் விளக்கம்' : 'Teacher explanation')}</h2></div>
            <div className="sw-evidence-inner">
              {reply && <p className="sw-asked"><span>{tamil ? 'உங்கள் கேள்வி' : 'Your question'}</span>{reply.text}</p>}
              {thinking ? <p className="sw-tutor-thinking" role="status"><LoaderCircle size={17} />{tamil ? 'பாடத்தில் விளக்கம் இல்லை. குரல்விழி விளக்கத்தைத் தயாரிக்கிறது…' : 'The lesson has no saved explanation for this. KuralVizhi is preparing one…'}</p> :
                tutorAnswer ? <div className="sw-tutor-answer">
                  <span className={'vl-source vl-source-' + tutorAnswer.source}>{tutorSources[tutorAnswer.source][language]}</span>
                  <p lang={language}>{tutorAnswer.display || tutorAnswer.speech}</p>
                  {tutorAnswer.momentMs !== null && <button type="button" className="sw-object" onClick={() => showMoment(tutorAnswer.momentMs!)}>
                    <Clock3 size={14} />{tamil ? 'அந்தத் தருணத்தின் பலகையைக் காட்டு' : 'Show the board at'} {formatTime(tutorAnswer.momentMs)}</button>}
                </div> :
              answerMissing ? <div className="sw-not-found"><FileQuestion size={23} /><p>{missingMessage}</p></div> :
                segment ? <>
                  {segments.length > 1 && <div className="sw-segment-nav">
                    <span>{tamil ? 'விளக்கம்' : 'Explanation'} {segmentIndex + 1} / {segments.length}</span>
                    <div className="sw-step-controls">
                      <button type="button" className="sw-icon-btn" aria-label={tamil ? 'முந்தைய விளக்கம்' : 'Previous explanation'} disabled={segmentIndex <= 0} onClick={() => selectSegment(segments[segmentIndex - 1])}><ChevronLeft size={15} /></button>
                      <button type="button" className="sw-icon-btn" aria-label={tamil ? 'அடுத்த விளக்கம்' : 'Next explanation'} disabled={segmentIndex >= segments.length - 1} onClick={() => selectSegment(segments[segmentIndex + 1])}><ChevronRight size={15} /></button>
                    </div>
                  </div>}
                  <span className="sw-evidence-label">{tamil && segment.translationTa ? 'தமிழ் மொழிபெயர்ப்பு' : (tamil ? 'ஆசிரியரின் சொற்கள்' : 'Teacher’s words')}</span>
                  <blockquote lang={explanationLanguage}>“{explanation}”</blockquote>
                  {tamil && segment.translationTa && segment.translationTa !== segment.text && <details className="sw-original"><summary>ஆசிரியரின் அசல் சொற்கள்</summary><p lang={segment.language}>{segment.text}</p></details>}
                  <div className="sw-evidence-meta"><span><Clock3 size={14} />{formatTime(reply?.evidence?.at ?? segment.start)}</span>{binding && <span className="sw-binding-status">{confirmed ? <CheckCircle2 size={14} /> : <FileQuestion size={14} />}{confirmed ? (tamil ? 'உறுதியான இணைப்பு' : 'Confirmed link') : (tamil ? 'இணைப்பு உறுதியாகவில்லை' : 'Unresolved link')}</span>}</div>
                  {boundObject && <button type="button" className="sw-object" onClick={() => {
                    setHighlight(boundObject.id)
                    boardRef.current?.focus()
                  }}><Crosshair size={14} />{tamil ? 'பலகையில் காட்டு' : 'Show on board'} · {boundObject.label}</button>}
                  {segment.audioUrl && <div className="sw-recording"><span>{tamil ? 'ஆசிரியரின் ஒலிப்பதிவு' : 'Original teacher recording'}</span><audio key={segment.id} ref={audioRef} controls preload="none" src={segment.audioUrl} onPlay={() => { voice.stopVoice(); setAudioPlaying(true) }} onPause={() => setAudioPlaying(false)} onEnded={() => setAudioPlaying(false)} onError={() => setRecordingError(true)} aria-label={tamil ? 'ஆசிரியரின் ஒலிப்பதிவு' : 'Original teacher recording'} />{recordingError && <p>{tamil ? 'ஒலிப்பதிவை இயக்க முடியவில்லை.' : 'This recording could not be played.'}</p>}</div>}
                </> : <p className="sw-panel-message">{tamil ? 'இந்தப் பலகைப் பதிவுக்கு விளக்கம் சேமிக்கப்படவில்லை.' : 'No teacher explanation was saved for this board state.'}</p>}
              {responseText && (voice.canSpeak ? <button type="button" className="sw-read" onClick={voice.voiceState === 'speaking' ? voice.stopVoice : readExplanation}>{voice.voiceState === 'speaking' ? <Square size={15} /> : utterancePlayed ? <RotateCcw size={15} /> : <Volume2 size={16} />}{voice.voiceState === 'speaking' ? (tamil ? 'பேச்சை நிறுத்து' : 'Stop reading') : utterancePlayed ? (tamil ? 'மீண்டும் வாசி' : 'Read again') : (tamil ? 'உரக்க வாசி' : 'Read aloud')}</button> : <p className="sw-type-hint">{tamil ? 'குரல் வாசிப்பு இங்கே கிடைக்கவில்லை.' : 'Read-aloud is unavailable in this browser.'}</p>)}
              {reply && sent?.question === reply.text && <SentNotice sent={sent} language={language} onRetry={() => void sendToTeacher(sent.question, sent.reason, sent.aiAnswer)} />}
              {reply && !thinking && doubts.enabled && sent?.question !== reply.text && (
                <button type="button" className="mq-ask" onClick={() => void sendToTeacher(reply.text, 'student', tutorAnswer ? tutorAnswer.display || tutorAnswer.speech : undefined)}>
                  <Send size={14} />{tamil ? 'புரியவில்லையா? ஆசிரியரிடம் கேள்' : 'Still unsure? Ask my teacher'}
                </button>
              )}
            </div>
          </section>
          {doubts.enabled && <MyQuestions doubts={doubts.doubts} language={language} lessonId={lesson.id} speakingId={reader.speakingId}
            onListen={voice.canSpeak ? reader.listen : undefined} onStop={reader.stop} onWithdraw={doubts.withdraw} onSeen={(ids) => void doubts.markSeen(ids)} />}
          {voice.voiceMessage && <p className="sw-feedback" role="status">{voice.voiceMessage}</p>}
        </div>
      </div>
    </section>
  )
}

export default function StudentWorkspace({ account, lessonId, onSelectLesson, language: sharedLanguage, onLanguageChange }: WorkspaceProps) {
  const [lessons, setLessons] = useState<Lesson[]>([])
  const [videos, setVideos] = useState<VideoLesson[]>([])
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  // Each view reloads the collection. Until it arrives, show the loading state rather than
  // rendering the page with stale lessons and then mounting it a second time.
  const view = (lessonId ?? '') + ':' + retry
  const [loadedView, setLoadedView] = useState('')
  const loading = loadedView !== view
  const [localLanguage, setLocalLanguage] = useState<Language>('en')
  const language = sharedLanguage ?? localLanguage
  // Kept here so that answers keep arriving while the student moves between the library and lessons.
  const doubts = useMyDoubts(account.role === 'student')
  function setLanguage(value: Language) {
    setLocalLanguage(value)
    onLanguageChange?.(value)
  }
  useEffect(() => {
    let active = true
    setError(false)
    // Each page the student opens also shows any new answers from their teachers.
    doubts.reload()
    Promise.all([listLessons(), listVideos().catch(() => [])]).then(([result, classVideos]) => {
      if (!active) return
      setLessons(result.filter((lesson) => lesson.published))
      setVideos(classVideos.filter((video) => video.status === 'ready'))
    }).catch(() => { if (active) setError(true) }).finally(() => { if (active) setLoadedView(view) })
    return () => { active = false }
  }, [view])

  if (loading) return <div className="sw-empty sw-loading" role="status"><LoaderCircle size={23} />{language === 'ta' ? 'பாடங்கள் ஏற்றப்படுகின்றன…' : 'Loading lessons…'}</div>
  if (error) return <div className="sw-empty" role="alert"><BookOpen size={28} /><h2>{language === 'ta' ? 'பாடங்களை ஏற்ற முடியவில்லை' : 'Could not load the lessons'}</h2><button className="sw-read" type="button" onClick={() => setRetry((value) => value + 1)}><RotateCcw size={15}/>{language === 'ta' ? 'மீண்டும் முயற்சி' : 'Try again'}</button></div>
  const recordActivity = account.role === 'student'
  if (!lessonId) return <LessonLibrary account={account} lessons={lessons} videos={videos.filter((video) => video.published)} doubts={doubts} language={language} onLanguage={setLanguage} onSelectLesson={onSelectLesson} />
  // A ready video opens by link before it is published, so a teacher can preview it.
  const classVideo = isVideoLessonId(lessonId) ? videos.find((item) => item.id === lessonId) : undefined
  if (classVideo) return <VideoLessonPage key={classVideo.id} lesson={classVideo} language={language} recordActivity={recordActivity} doubts={doubts} onLanguage={setLanguage} onReturn={() => onSelectLesson()} />
  const lesson = lessons.find((item) => item.id === lessonId)
  if (!lesson) return <div className="sw-empty"><BookOpen size={28} /><h2>{language === 'ta' ? 'பாடம் கிடைக்கவில்லை' : 'Lesson unavailable'}</h2><p>{language === 'ta' ? 'இந்தப் பாடம் நீக்கப்பட்டிருக்கலாம் அல்லது இன்னும் வெளியிடப்படவில்லை.' : 'This lesson may have been deleted or is awaiting publication.'}</p><button type="button" className="sw-read" onClick={() => onSelectLesson()}><ArrowLeft size={15} />{language === 'ta' ? 'பாட நூலகம்' : 'Return to library'}</button></div>
  return <LessonReader key={lesson.id} lesson={lesson} language={language} recordActivity={recordActivity} doubts={doubts} onLanguage={setLanguage} onReturn={() => onSelectLesson()} />
}
