import { useState, type CSSProperties } from 'react'
import { Hourglass, Lightbulb, SkipForward } from 'lucide-react'
import { clock, minutesPerQuestion, textLanguage, type LessonSummary, type QuestionMap, type QuestionPart, type TimeSaved } from '../core'
import { boardStepLabel, useWords } from '../i18n'
import { tamilBoards } from '../student/tamilDemo'
import './insights.css'

/** A part's name in the workspace language. Teacher Studio saves board steps in English; the demonstration boards have Tamil names. */
export function partName(part: QuestionPart, index: number, lesson: Pick<LessonSummary, 'kind' | 'isDemo'>, tamil: boolean): string {
  if (lesson.kind === 'board') {
    if (!tamil) return part.label || `Step ${index + 1}`
    const demo = lesson.isDemo && part.boardId ? tamilBoards[part.boardId]?.title : undefined
    return demo ?? (part.label ? boardStepLabel(part.label, true) : `படி ${index + 1}`)
  }
  if (part.label) return tamil && part.labelTa ? part.labelTa : part.label
  return `${clock(part.start)}–${clock(part.end)}`
}

const questionCount = (count: number, tamil: boolean) =>
  tamil ? (count === 1 ? '1 கேள்வி' : `${count} கேள்விகள்`) : `${count} ${count === 1 ? 'question' : 'questions'}`
const studentCount = (count: number, tamil: boolean) =>
  tamil ? (count === 1 ? '1 மாணவர்' : `${count} மாணவர்கள்`) : `${count} ${count === 1 ? 'student' : 'students'}`

/** Teacher time, short: "45 min", "1.5 hours" or "45 நிமிடம்", "1.5 மணி நேரம்". */
export function savedTime(minutes: number, tamil: boolean): string {
  if (minutes < 60) return tamil ? `${minutes} நிமிடம்` : `${minutes} min`
  const hours = Math.round(minutes / 6) / 10
  const text = Number.isInteger(hours) ? String(hours) : hours.toFixed(1)
  return tamil ? `${text} மணி நேரம்` : `${text} ${hours === 1 ? 'hour' : 'hours'}`
}

/**
 * "Where the class got lost": a column for each part of a lesson, as tall as the questions students asked there.
 * The part with the most questions is in the accent colour and chosen first. Choosing a part shows what students
 * asked there, what the teacher said, any step KuralVizhi found was skipped, and, for the busiest part, a re-teach note.
 */
export function QuestionMapView({ map, lesson, title, audience }: {
  map: QuestionMap
  lesson: Pick<LessonSummary, 'kind' | 'isDemo'>
  /** The lesson's title in the workspace language. */
  title: string
  audience: 'teacher' | 'principal'
}) {
  const { t, tamil } = useWords()
  const [chosen, setChosen] = useState(map.busiest)
  const [hovered, setHovered] = useState<number | null>(null)
  const index = Math.min(chosen, map.parts.length - 1)
  const part = map.parts[index]
  const board = lesson.kind === 'board'
  const count = map.parts.length
  const most = Math.max(1, ...map.parts.map((item) => item.questions))
  const name = (item: QuestionPart, position: number) => partName(item, position, lesson, tamil)
  const where = (item: QuestionPart, position: number) => board
    ? t(`Step ${position + 1} of ${count} · ${clock(item.start)}`, `படி ${position + 1} / ${count} · ${clock(item.start)}`)
    : `${clock(item.start)}–${clock(item.end)}`
  // With many parts, only the first, last, busiest and chosen parts are labelled under the columns.
  const labelled = (position: number) => count <= 12 || [0, count - 1, map.busiest, index].includes(position)
  const said = tamil ? part.saidTa || part.said : part.said
  const shown = hovered !== null && hovered !== index ? hovered : null
  const busiest = index === map.busiest && part.questions > 0

  return (
    <div className="qm" style={{ '--qm-n': count } as CSSProperties}>
      <p className="qm-readout" aria-hidden="true">
        {shown !== null
          ? <><strong>{questionCount(map.parts[shown].questions, tamil)}</strong> · {name(map.parts[shown], shown)}</>
          : t('Choose a column to see what students asked there.', 'அங்கே மாணவர்கள் கேட்டதைப் பார்க்க ஒரு பட்டையைத் தேர்ந்தெடுங்கள்.')}
      </p>
      <div className="qm-plot" role="group" aria-label={t(`Questions in each part of ${title}`, `${title}: ஒவ்வொரு பகுதியிலும் கேட்ட கேள்விகள்`)}>
        {map.parts.map((item, position) => (
          <button key={position} type="button" className="qm-column" aria-pressed={position === index}
            data-busiest={position === map.busiest && item.questions > 0 ? '' : undefined}
            style={{ '--qm-h': `${(item.questions / most) * 100}%` } as CSSProperties}
            aria-label={`${name(item, position)}, ${where(item, position)}: ${questionCount(item.questions, tamil)}`}
            onClick={() => setChosen(position)}
            onPointerEnter={() => setHovered(position)} onPointerLeave={() => setHovered(null)}
            onFocus={() => setHovered(position)} onBlur={() => setHovered(null)}>
            {item.questions > 0 && <span className="qm-bar" />}
            {(position === map.busiest || position === index) && item.questions > 0 && <span className="qm-cap" aria-hidden="true">{item.questions}</span>}
          </button>
        ))}
      </div>
      <div className="qm-axis" aria-hidden="true">
        {map.parts.map((item, position) => (
          <span key={position} data-chosen={position === index ? '' : undefined}>{labelled(position) ? (board ? position + 1 : clock(item.start)) : ''}</span>
        ))}
      </div>

      <div className="qm-part" aria-live="polite">
        <p className="qm-where">{where(part, index)}</p>
        <h4>{name(part, index)}</h4>
        <p className="qm-count">
          {part.questions === 0 ? t('No questions here yet.', 'இங்கே இன்னும் கேள்விகள் இல்லை.')
            : tamil ? `${studentCount(part.students, true)} ${questionCount(part.questions, true)} ${part.students === 1 ? 'கேட்டார்' : 'கேட்டனர்'}${busiest && count > 1 ? '; இந்தப் பாடத்தில் இதுவே அதிகம்.' : '.'}`
              : `${questionCount(part.questions, false)} from ${studentCount(part.students, false)}${busiest && count > 1 ? ', the most in this lesson.' : '.'}`}
        </p>
        {part.top.length > 0 && (
          <>
            <p className="qm-label">{t('What students asked here', 'இங்கே மாணவர்கள் கேட்டவை')}</p>
            <ul className="qm-asked">
              {part.top.map((question) => (
                <li key={question.text}><span lang={textLanguage(question.text)}>“{question.text}”</span>{question.count > 1 && <b>×{question.count}</b>}</li>
              ))}
            </ul>
          </>
        )}
        {said && <p className="qm-said"><span className="qm-label">{t('Said in class', 'வகுப்பில் சொன்னது')}</span><q lang={textLanguage(said)}>{said}</q></p>}
        {part.skipped.map((step) => (
          <p key={step.text} className="qm-skipped"><SkipForward size={15} aria-hidden="true" />
            <span>{t('KuralVizhi found a step skipped here: ', 'இங்கே விடுபட்ட ஒரு படியைக் குரல்விழி கண்டறிந்தது: ')}
              <span lang={tamil && step.textTa ? 'ta' : textLanguage(step.text)}>“{tamil && step.textTa ? step.textTa : step.text}”</span></span>
          </p>
        ))}
        {busiest && (
          <p className="qm-reteach"><Lightbulb size={16} aria-hidden="true" />
            <span><strong>{audience === 'teacher' ? t('Re-teach this part. ', 'இந்தப் பகுதியை மீண்டும் கற்பியுங்கள். ') : t('Suggest that the teacher re-teaches this part. ', 'இந்தப் பகுதியை மீண்டும் கற்பிக்க ஆசிரியருக்குப் பரிந்துரையுங்கள். ')}</strong>
              {t('Start the next class with it, explain it again with one more example, and answer the questions students asked.',
                'அடுத்த வகுப்பை இதிலிருந்து தொடங்கி, இன்னொரு எடுத்துக்காட்டுடன் மீண்டும் விளக்கி, மாணவர்கள் கேட்ட கேள்விகளுக்குப் பதில் சொல்லலாம்.')}</span>
          </p>
        )}
      </div>

      <details className="qm-table">
        <summary>{t('Show every part as a table', 'எல்லாப் பகுதிகளையும் அட்டவணையாகக் காட்டு')}</summary>
        <table>
          <thead><tr><th scope="col">{t('Part', 'பகுதி')}</th><th scope="col">{t('Starts', 'தொடக்கம்')}</th><th scope="col">{t('Questions', 'கேள்விகள்')}</th><th scope="col">{t('Students', 'மாணவர்கள்')}</th></tr></thead>
          <tbody>
            {map.parts.map((item, position) => (
              <tr key={position}><th scope="row">{name(item, position)}</th><td>{clock(item.start)}</td><td>{item.questions}</td><td>{item.students}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}

/** The week's questions answered by KuralVizhi, as teacher time saved, with the estimate behind it. */
export function TimeSavedBand({ saved, audience }: { saved: TimeSaved; audience: 'teacher' | 'principal' }) {
  const { t, tamil } = useWords()
  const number = (value: number) => value.toLocaleString('en-IN')
  return (
    <section className="qm-saved" aria-labelledby="qm-saved-title">
      <Hourglass size={22} aria-hidden="true" className="qm-saved-icon" />
      <div className="qm-saved-main">
        <strong className="qm-saved-value">{savedTime(saved.minutes, tamil)}</strong>
        <h2 id="qm-saved-title">{audience === 'teacher' ? t('Your time saved this week', 'இந்த வாரம் உங்களுக்கு மிச்சமான நேரம்') : t('Teacher time saved this week', 'இந்த வாரம் ஆசிரியர்களுக்கு மிச்சமான நேரம்')}</h2>
      </div>
      <dl className="qm-saved-figures">
        <div><dt>{t('Answered by KuralVizhi', 'குரல்விழி பதில் சொன்னவை')}</dt><dd>{number(saved.answered)}</dd></div>
        <div><dt>{t('Sent to teachers', 'ஆசிரியர்களுக்குச் சென்றவை')}</dt><dd>{number(saved.sent)}</dd></div>
      </dl>
      <p className="qm-saved-note">
        {t(`Students asked ${number(saved.asked)} ${saved.asked === 1 ? 'question' : 'questions'} in the last 7 days. Each one KuralVizhi answered counts as ${minutesPerQuestion} minutes, the time a teacher takes to answer one student.`,
          `கடந்த 7 நாட்களில் மாணவர்கள் ${number(saved.asked)} கேள்விகள் கேட்டனர். குரல்விழி பதில் சொன்ன ஒவ்வொரு கேள்விக்கும் ${minutesPerQuestion} நிமிடம் கணக்கிடப்படுகிறது; ஒரு மாணவருக்கு ஆசிரியர் பதில் சொல்ல ஆகும் நேரம் அது.`)}
      </p>
    </section>
  )
}
