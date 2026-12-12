import { useEffect, useState } from 'react'
import { AlertTriangle, ChartColumn, Eye, LoaderCircle, MessageCircleQuestion, RefreshCw, Square, Volume2 } from 'lucide-react'
import { gradeName, subjectName, type DoubtView, type Language, type SchoolReport } from '../core'
import { subjectOf } from '../auth/access'
import { teacherGrades, type Account, type Teacher } from '../auth/accounts'
import { partName, QuestionMapView, TimeSavedBand } from '../components/Insights'
import { listDoubts, listPeople, schoolReport } from '../schoolApi'
import { problemText, useWords } from '../i18n'
import { demoTitle } from '../student/tamilDemo'
import { useLessonVoice, type SpeechPart } from '../student/useLessonVoice'
import { classBriefing } from './classBriefing'
import ClassVoice from './ClassVoice'
import '../components/insights.css'

/**
 * Where a teacher's classes got lost: each lesson in their subjects and classes, with the part where students asked
 * KuralVizhi the most, and the teacher time KuralVizhi saved this week by answering students itself.
 */
export default function ClassInsights({ account, onOpenLesson, onOpenQuestions }: {
  account: Teacher
  onOpenLesson: (id: string) => void
  onOpenQuestions: () => void
}) {
  const { t, tamil, language } = useWords()
  const [report, setReport] = useState<SchoolReport | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const voice = useLessonVoice(language)
  // The students' questions for the teacher, the school list for the voice panel, and the spoken briefing with the
  // language it was made in.
  const [doubts, setDoubts] = useState<DoubtView[] | null>(null)
  const [people, setPeople] = useState<Account[] | null>(null)
  const [briefing, setBriefing] = useState<{ language: Language; parts: SpeechPart[] } | null>(null)
  const [briefingOn, setBriefingOn] = useState(false)
  const speaking = voice.voiceState === 'speaking'
  // Without the questions, the briefing leaves out how many are waiting.
  const waiting = doubts ? doubts.filter((doubt) => doubt.status === 'open').length : undefined

  function load() {
    setLoading(true)
    setError('')
    schoolReport()
      .then(setReport)
      .catch((problem) => setError(problemText(problem, t('The class report could not be loaded.', 'வகுப்பு அறிக்கையை ஏற்ற முடியவில்லை.'), tamil)))
      .finally(() => setLoading(false))
    listDoubts().then(setDoubts, () => setDoubts(null))
    // Without the school list, the voice panel cannot name the students, so it stays hidden.
    listPeople().then(setPeople, () => setPeople(null))
  }
  useEffect(load, [])
  useEffect(() => {
    if (!speaking) setBriefingOn(false)
  }, [speaking])

  if (!report) {
    return error
      ? <div className="ci-state" role="alert"><AlertTriangle size={20} />{error}<button type="button" className="ci-button" onClick={load}><RefreshCw size={15} />{t('Try again', 'மீண்டும் முயல்')}</button></div>
      : <div className="ci-state" role="status"><LoaderCircle size={20} className="ci-spin" />{t('Loading your classes…', 'உங்கள் வகுப்புகளை ஏற்றுகிறது…')}</div>
  }

  // Lessons the teacher made, and lessons in their subjects for the classes they teach. The busiest first.
  const grades = new Set(teacherGrades(account))
  const lessons = new Map(report.lessons.map((lesson) => [lesson.id, lesson]))
  const mapped = (report.maps ?? []).flatMap((map) => {
    const lesson = lessons.get(map.lessonId)
    if (!lesson) return []
    const subject = subjectOf(lesson)
    const theirs = lesson.teacherId === account.id || (lesson.grade !== undefined && grades.has(lesson.grade) && subject !== undefined && account.subjects.includes(subject))
    return theirs ? [{ map, lesson }] : []
  }).sort((a, b) => b.map.parts[b.map.busiest].questions - a.map.parts[a.map.busiest].questions || a.lesson.title.localeCompare(b.lesson.title))

  /** Reads out the week's time saved, the questions waiting and where the classes got lost, and shows the same words. */
  function hearBriefing() {
    const parts = classBriefing({
      hour: new Date().getHours(),
      name: (tamil ? account.nameTa : account.name).split(' ')[0],
      saved: report?.saved,
      waiting,
      lost: mapped.flatMap(({ map, lesson }) => {
        const part = map.parts[map.busiest]
        return part.questions > 0 ? [{
          title: demoTitle(lesson, tamil) || t('Untitled', 'தலைப்பில்லை'), grade: lesson.grade, where: partName(part, map.busiest, lesson, tamil),
          questions: part.questions, students: part.students, asked: part.top[0],
        }] : []
      }),
    }, tamil)
    setBriefing({ language, parts })
    setBriefingOn(true)
    // Speech is split at each full stop or question mark, so a closing quotation mark would be spoken on its own.
    voice.speak(parts.map((part) => ({ ...part, text: part.text.replace(/[“”]/gu, '') })))
  }
  const shownBriefing = briefing?.language === language ? briefing.parts : null

  return (
    <section className="ci-page" aria-labelledby="ci-title">
      <header className="ci-head">
        <div>
          <span className="ci-kicker"><ChartColumn size={14} />{t('Teacher · Class insights', 'ஆசிரியர் · வகுப்பு நுண்ணறிவு')}</span>
          <h1 id="ci-title">{t('Where your class got lost', 'உங்கள் வகுப்பு எங்கே தடுமாறியது')}</h1>
          <p>{t('Every question students ask KuralVizhi is placed on the part of the lesson where they asked it. The tallest column is the part to re-teach.',
            'மாணவர்கள் குரல்விழியிடம் கேட்கும் ஒவ்வொரு கேள்வியும், அவர்கள் கேட்ட பாடப் பகுதியில் குறிக்கப்படுகிறது. மிக உயரமான பட்டை, மீண்டும் கற்பிக்க வேண்டிய பகுதியைக் காட்டுகிறது.')}</p>
        </div>
        <div className="ci-actions">
          {speaking && briefingOn
            ? <button type="button" className="ci-button ci-primary" onClick={voice.stopVoice}><Square size={14} />{t('Stop the briefing', 'சுருக்கத்தை நிறுத்து')}</button>
            : <button type="button" className="ci-button ci-primary" onClick={hearBriefing}><Volume2 size={15} />
              {voice.canSpeak ? t('Hear my class briefing', 'என் வகுப்புச் சுருக்கத்தைக் கேள்') : t('Show my class briefing', 'என் வகுப்புச் சுருக்கத்தைக் காட்டு')}</button>}
          <button type="button" className="ci-button" onClick={load} disabled={loading}><RefreshCw size={15} className={loading ? 'ci-spin' : ''} />{t('Refresh', 'புதுப்பி')}</button>
        </div>
      </header>
      <div aria-live="polite">
        {shownBriefing && (
          <section className="ci-brief" aria-labelledby="ci-brief-title">
            <h2 id="ci-brief-title">{t('Your class briefing', 'உங்கள் வகுப்புச் சுருக்கம்')}</h2>
            <p>{shownBriefing.map((part, index) => <span key={index} lang={part.language}>{index ? ' ' : ''}{part.text}</span>)}</p>
            {voice.voiceMessage && <p className="ci-brief-note">{voice.voiceMessage}</p>}
          </section>
        )}
      </div>
      {people && (
        <ClassVoice key={language} account={account} report={report} people={people} doubts={doubts ?? []} voice={voice}
          onBriefing={hearBriefing} onSpeak={() => setBriefingOn(false)} onOpenLesson={onOpenLesson} onOpenQuestions={onOpenQuestions} />
      )}
      {error && <p className="ci-error" role="alert"><AlertTriangle size={16} />{error}</p>}

      {report.saved && <TimeSavedBand saved={report.saved} audience="teacher" />}

      <section className="ci-lessons" aria-labelledby="ci-lessons-title">
        <h2 id="ci-lessons-title">{t('Lessons with questions', 'கேள்விகள் உள்ள பாடங்கள்')}</h2>
        {mapped.length === 0 && (
          <p className="ci-empty"><MessageCircleQuestion size={18} />{t('No questions yet. When students ask KuralVizhi about your lessons, you will see here where they got stuck.',
            'இன்னும் கேள்விகள் இல்லை. உங்கள் பாடங்களைப் பற்றி மாணவர்கள் குரல்விழியிடம் கேட்கும்போது, அவர்கள் எங்கே தடுமாறினார்கள் என்பது இங்கே தெரியும்.')}</p>
        )}
        {mapped.map(({ map, lesson }) => {
          const title = demoTitle(lesson, tamil) || t('Untitled', 'தலைப்பில்லை')
          const subject = subjectOf(lesson)
          return (
            <article key={lesson.id} className="ci-lesson" aria-labelledby={'ci-lesson-' + lesson.id}>
              <header>
                <div>
                  <h3 id={'ci-lesson-' + lesson.id}>{title}</h3>
                  <p>{[lesson.grade !== undefined ? gradeName(lesson.grade, tamil) : t('No class', 'வகுப்பு இல்லை'),
                    subject ? subjectName(subject, tamil) : t('No subject', 'பாடப்பிரிவு இல்லை'),
                    lesson.kind === 'video' ? t('Class video', 'வகுப்பு வீடியோ') : t('Board lesson', 'பலகைப் பாடம்'),
                    tamil ? `${map.placed} கேள்விகள்` : `${map.placed} ${map.placed === 1 ? 'question' : 'questions'}`].join(' · ')}</p>
                </div>
                <button type="button" className="ci-button" onClick={() => onOpenLesson(lesson.id)}><Eye size={15} />{t('Open the lesson', 'பாடத்தைத் திற')}</button>
              </header>
              {/* New questions after a refresh start again from the busiest part. */}
              <QuestionMapView key={map.placed} map={map} lesson={lesson} title={title} audience="teacher" />
            </article>
          )
        })}
      </section>
      <p className="ci-footer">
        <button type="button" className="ci-button" onClick={onOpenQuestions}><MessageCircleQuestion size={15} />{t('Questions sent to you', 'உங்களுக்கு அனுப்பிய கேள்விகள்')}</button>
      </p>
    </section>
  )
}
