import { useMemo, useState } from 'react'
import { AudioLines, ChevronRight, Mic, Send, Square, Volume2 } from 'lucide-react'
import { subjectIds, subjectName, type DoubtView, type LessonActivity, type LessonSummary, type QuestionMap, type TimeSaved } from '../core'
import { classById, studentGrade, type SchoolClass, type Student, type Teacher } from '../auth/accounts'
import { useWords } from '../i18n'
import { useLessonVoice } from '../student/useLessonVoice'
import { demoTitle, partName } from '../student/tamilDemo'
import { ago } from './dashboardParts'
import { parseSchoolQuestion, type SchoolDirectory } from './schoolQuestions'
import { answerSchoolQuestion, exampleQuestions, type DashboardTarget, type SchoolAnswer, type SchoolFacts } from './schoolAnswers'
import './schoolVoice.css'

/** The dashboard's own figures that the answers are worked out from. */
export interface DashboardFigures {
  now: number
  lessons: LessonSummary[]
  live: LessonSummary[]
  insights: { tone: 'warn' | 'good' | 'info'; text: string }[]
  studentStats: ReadonlyMap<string, { available: LessonSummary[]; opened: number; progress: number; timeMs: number; questions: number; lastAt?: string; activeThisWeek: boolean }>
  classStats: (item: SchoolClass) => { members: Student[]; lessons: LessonSummary[]; active: number; progress: number; classTeacher?: Teacher }
  teacherStats: (teacher: Teacher) => { published: number; drafts: number; reached: number; questions: number; waiting: number; lastUpload?: string }
  lesson: (item: LessonSummary) => { students: Student[]; viewers: LessonActivity[]; progress: number; questions: number; notStarted: Student[] }
  active: number
  questions: number
  progress: number
}

/** The words to speak. Speech is split at each full stop or question mark, so a closing quotation mark would be spoken on its own. */
const spoken = (text: string) => text.replace(/[“”]/gu, '')

/**
 * The principal asks about the school out loud or by typing, in English or Tamil, and hears the answer: what needs
 * attention, how a class, teacher, student or lesson is doing, and more. The answers come from the dashboard's figures,
 * so they need no AI service. "Show Class 5 students" and similar requests move the dashboard itself.
 */
export default function SchoolVoice({ figures, classes, teachers, students, doubts, maps, saved, principal, school, onShow }: {
  figures: DashboardFigures
  classes: SchoolClass[]
  teachers: Teacher[]
  students: Student[]
  doubts: DoubtView[]
  maps: QuestionMap[]
  saved?: TimeSaved
  /** The principal's first name and the school's name, in the workspace language. */
  principal: string
  school: string
  onShow: (target: DashboardTarget) => void
}) {
  const { t, tamil, language } = useWords()
  const voice = useLessonVoice(language)
  const [typed, setTyped] = useState('')
  const [exchange, setExchange] = useState<{ asked: string; answer: SchoolAnswer } | null>(null)
  const [hint, setHint] = useState('')
  const listening = voice.voiceState === 'listening'
  const speaking = voice.voiceState === 'speaking'
  const nameOf = (person: { name: string; nameTa: string }) => (tamil ? person.nameTa : person.name)

  // Everyone's names in both languages: a question in Tamil can name a person whose page is in English.
  const directory = useMemo<SchoolDirectory>(() => ({
    teachers: teachers.map((person) => ({ id: person.id, names: [person.name, person.nameTa] })),
    students: students.map((person) => ({ id: person.id, names: [person.name, person.nameTa] })),
    lessons: figures.lessons.map((item) => ({ id: item.id, names: [item.title, demoTitle(item, true)] })),
  }), [teachers, students, figures.lessons])
  const examples = exampleQuestions({
    grade: classes.find((item) => students.some((person) => person.classId === item.id))?.grade ?? classes[0]?.grade,
    teacher: teachers[0] && nameOf(teachers[0]),
  }, tamil)

  /** The dashboard's figures now, with names and titles in the workspace language. */
  function facts(): SchoolFacts {
    const titleOf = (item: LessonSummary) => demoTitle(item, tamil) || t('Untitled', 'தலைப்பில்லை')
    const open = doubts.filter((doubt) => doubt.status === 'open')
    const visible = new Set(figures.live.map((item) => item.id))
    return {
      hour: new Date().getHours(),
      principal,
      school,
      totals: {
        students: students.length, teachers: teachers.length, subjects: new Set(teachers.flatMap((person) => person.subjects)).size,
        live: figures.live.length, drafts: figures.lessons.length - figures.live.length, active: figures.active, questions: figures.questions,
      },
      progress: figures.progress,
      attention: figures.insights,
      waiting: {
        total: open.length,
        unassigned: open.filter((doubt) => !doubt.teachers.length).length,
        byTeacher: teachers.map((person) => ({ name: nameOf(person), count: open.filter((doubt) => doubt.teachers.some((item) => item.id === person.id)).length }))
          .filter((item) => item.count).sort((a, b) => b.count - a.count),
      },
      saved,
      classes: classes.map((item) => {
        const stats = figures.classStats(item)
        return {
          id: item.id, grade: item.grade, students: stats.members.length, active: stats.active, progress: stats.progress, lessons: stats.lessons.length,
          classTeacher: stats.classTeacher && nameOf(stats.classTeacher),
          inactive: stats.members.filter((person) => !figures.studentStats.get(person.id)?.activeThisWeek).map(nameOf),
          subjects: subjectIds.map((id) => ({
            id, name: subjectName(id, tamil),
            teachers: teachers.filter((person) => person.subjects.includes(id) && person.classIds.includes(item.id)).map(nameOf),
          })),
        }
      }),
      teachers: teachers.map((person) => {
        const stats = figures.teacherStats(person)
        return {
          id: person.id, name: nameOf(person), subjectIds: person.subjects, subjects: person.subjects.map((id) => subjectName(id, tamil)),
          grades: person.classIds.map((id) => classById(id)?.grade).filter((grade): grade is number => grade !== undefined).sort((a, b) => a - b),
          classTeacherOf: person.classTeacherOf ? classById(person.classTeacherOf)?.grade : undefined,
          published: stats.published, drafts: stats.drafts, reached: stats.reached, questions: stats.questions, waiting: stats.waiting,
          lastUpload: stats.lastUpload ? ago(stats.lastUpload, figures.now, tamil) : undefined,
        }
      }),
      students: students.map((person) => {
        const stats = figures.studentStats.get(person.id)
        return {
          id: person.id, name: nameOf(person), grade: studentGrade(person),
          opened: stats?.opened ?? 0, available: stats?.available.length ?? 0, progress: stats?.progress ?? 0, timeMs: stats?.timeMs ?? 0,
          questions: stats?.questions ?? 0, lastActive: stats?.lastAt ? ago(stats.lastAt, figures.now, tamil) : undefined,
          activeThisWeek: Boolean(stats?.activeThisWeek),
        }
      }),
      lessons: figures.lessons.map((item) => {
        const shown = visible.has(item.id)
        const stats = shown ? figures.lesson(item) : undefined
        const teacher = teachers.find((person) => person.id === item.teacherId)
        return {
          id: item.id, title: titleOf(item), grade: item.grade, subject: item.subjectId && subjectName(item.subjectId, tamil),
          teacher: teacher && nameOf(teacher), visible: shown, published: item.published,
          students: stats?.students.length ?? 0, viewers: stats?.viewers.length ?? 0, progress: stats?.progress ?? 0,
          questions: stats?.questions ?? 0, notStarted: stats?.notStarted.map(nameOf) ?? [],
        }
      }),
      lost: maps.flatMap((map) => {
        const item = figures.live.find((lesson) => lesson.id === map.lessonId)
        const part = map.parts[map.busiest]
        return item && part && part.questions > 0
          ? [{ lessonId: item.id, title: titleOf(item), grade: item.grade, where: partName(part, map.busiest, item, tamil), questions: part.questions, students: part.students }]
          : []
      }).sort((a, b) => b.questions - a.questions || b.students - a.students),
    }
  }

  function respond(asked: string) {
    const text = asked.trim()
    if (!text) return
    setHint('')
    const question = parseSchoolQuestion(text, directory)
    if (question.kind === 'stop') {
      voice.stopVoice()
      return
    }
    if (question.kind === 'repeat' && exchange) {
      voice.speak(spoken(exchange.answer.text))
      return
    }
    const answer = answerSchoolQuestion(question, facts(), tamil)
    setExchange({ asked: text, answer })
    if (answer.go && answer.more) onShow(answer.more.target)
    voice.speak(spoken(answer.text))
  }

  function briefing() {
    const answer = answerSchoolQuestion({ kind: 'briefing' }, facts(), tamil)
    setHint('')
    setExchange({ asked: t('Today’s briefing', 'இன்றைய சுருக்கம்'), answer })
    voice.speak(spoken(answer.text))
  }

  function askByVoice() {
    if (listening) {
      voice.stopVoice()
      return
    }
    setHint('')
    voice.listen({
      // The words appear in the question box while the principal speaks.
      onText: setTyped,
      onFinal: (words) => {
        setTyped('')
        respond(words)
      },
      onSilence: () => {
        setTyped('')
        setHint(t('I did not hear a question. Choose Ask by voice and speak, or type your question.',
          'கேள்வி எதுவும் கேட்கவில்லை. ‘குரலில் கேள்’ என்பதைத் தேர்ந்தெடுத்துப் பேசுங்கள், அல்லது கேள்வியைத் தட்டச்சு செய்யுங்கள்.'))
      },
      onFailure: () => setTyped(''),
    })
  }

  const note = hint || voice.voiceMessage
  const shown = exchange?.answer.more
  return (
    <section className="sv" aria-labelledby="sv-title">
      <div className="sv-intro">
        <span className="sv-mark" aria-hidden="true"><AudioLines size={20} /></span>
        <div>
          <h2 id="sv-title">{t('Ask about your school', 'பள்ளியைப் பற்றிக் கேளுங்கள்')}</h2>
          <p>{t('Ask out loud or type, and hear the answer. Answers come from the numbers on this dashboard. To ask in Tamil, switch the language to தமிழ்.',
            'குரலில் கேளுங்கள் அல்லது தட்டச்சு செய்யுங்கள்; பதிலைக் கேட்கலாம். பதில்கள் இந்தப் பலகையில் உள்ள எண்களிலிருந்தே வருகின்றன.')}</p>
        </div>
      </div>

      <div className="sv-actions">
        <button type="button" className="sd-button sd-primary sv-main" onClick={briefing}>
          <Volume2 size={17} />{voice.canSpeak ? t('Hear today’s briefing', 'இன்றைய சுருக்கத்தைக் கேளுங்கள்') : t('Today’s briefing', 'இன்றைய சுருக்கம்')}
        </button>
        {voice.canListen && (
          <button type="button" className="sd-button sv-main" aria-pressed={listening} onClick={askByVoice}>
            {listening
              ? <><span className="sv-live" aria-hidden="true" />{t('Listening… tap to stop', 'கேட்கிறேன்… நிறுத்தத் தட்டுங்கள்')}</>
              : <><Mic size={17} />{t('Ask by voice', 'குரலில் கேள்')}</>}
          </button>
        )}
        {speaking && <button type="button" className="sd-button sv-main" onClick={voice.stopVoice}><Square size={15} />{t('Stop speaking', 'பேசுவதை நிறுத்து')}</button>}
      </div>

      <form className="sv-form" onSubmit={(event) => {
        event.preventDefault()
        const text = typed
        setTyped('')
        respond(text)
      }}>
        <label htmlFor="sv-question" className="sd-hidden">{t('Your question', 'உங்கள் கேள்வி')}</label>
        <input id="sv-question" value={typed} autoComplete="off" placeholder={t('Or type your question', 'அல்லது உங்கள் கேள்வியைத் தட்டச்சு செய்யுங்கள்')}
          onChange={(event) => setTyped(event.target.value)} />
        <button type="submit" className="sd-button" disabled={!typed.trim() || listening}><Send size={15} />{t('Ask', 'கேள்')}</button>
      </form>

      <div className="sv-try" role="group" aria-label={t('Example questions', 'எடுத்துக்காட்டுக் கேள்விகள்')}>
        {examples.map((text) => <button key={text} type="button" onClick={() => respond(text)}>{text}</button>)}
      </div>
      {!voice.canListen && (
        <p className="sv-note">{t('This browser cannot listen. Type your question, or open KuralVizhi in Chrome or Edge to ask by voice.',
          'இந்த உலாவியால் குரலைக் கேட்க முடியாது. கேள்வியைத் தட்டச்சு செய்யுங்கள்; குரலில் கேட்க, குரோம் அல்லது எட்ஜ் உலாவியில் திறங்கள்.')}</p>
      )}

      <div className="sv-result" aria-live="polite">
        {note && <p className="sv-note">{note}</p>}
        {exchange && (
          <div className="sv-answer">
            <p className="sv-asked">{t('You asked', 'நீங்கள் கேட்டது')}: <span lang={/[\u{0B80}-\u{0BFF}]/u.test(exchange.asked) ? 'ta' : 'en'}>“{exchange.asked}”</span></p>
            <p className="sv-reply">{exchange.answer.text}</p>
            {(shown || (voice.canSpeak && !speaking)) && (
              <div className="sv-answer-actions">
                {shown && <button type="button" className="sd-button" onClick={() => onShow(shown.target)}>{shown.label}<ChevronRight size={15} /></button>}
                {voice.canSpeak && !speaking && (
                  <button type="button" className="sd-button" onClick={() => voice.speak(spoken(exchange.answer.text))}><Volume2 size={15} />{t('Say it again', 'மீண்டும் சொல்')}</button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
