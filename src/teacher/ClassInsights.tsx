import { useEffect, useState } from 'react'
import { AlertTriangle, ChartColumn, Eye, LoaderCircle, MessageCircleQuestion, RefreshCw } from 'lucide-react'
import { gradeName, subjectName, type SchoolReport } from '../core'
import { subjectOf } from '../auth/access'
import { teacherGrades, type Teacher } from '../auth/accounts'
import { QuestionMapView, TimeSavedBand } from '../components/Insights'
import { schoolReport } from '../schoolApi'
import { problemText, useWords } from '../i18n'
import { demoTitle } from '../student/tamilDemo'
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
  const { t, tamil } = useWords()
  const [report, setReport] = useState<SchoolReport | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  function load() {
    setLoading(true)
    setError('')
    schoolReport()
      .then(setReport)
      .catch((problem) => setError(problemText(problem, t('The class report could not be loaded.', 'வகுப்பு அறிக்கையை ஏற்ற முடியவில்லை.'), tamil)))
      .finally(() => setLoading(false))
  }
  useEffect(load, [])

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

  return (
    <section className="ci-page" aria-labelledby="ci-title">
      <header className="ci-head">
        <div>
          <span className="ci-kicker"><ChartColumn size={14} />{t('Teacher · Class insights', 'ஆசிரியர் · வகுப்பு நுண்ணறிவு')}</span>
          <h1 id="ci-title">{t('Where your class got lost', 'உங்கள் வகுப்பு எங்கே தடுமாறியது')}</h1>
          <p>{t('Every question students ask KuralVizhi is placed on the part of the lesson where they asked it. The tallest column is the part to re-teach.',
            'மாணவர்கள் குரல்விழியிடம் கேட்கும் ஒவ்வொரு கேள்வியும், அவர்கள் கேட்ட பாடப் பகுதியில் குறிக்கப்படுகிறது. மிக உயரமான பட்டை, மீண்டும் கற்பிக்க வேண்டிய பகுதியைக் காட்டுகிறது.')}</p>
        </div>
        <button type="button" className="ci-button" onClick={load} disabled={loading}><RefreshCw size={15} className={loading ? 'ci-spin' : ''} />{t('Refresh', 'புதுப்பி')}</button>
      </header>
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
