import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Check, Copy, FileText, Info, LoaderCircle, MessageCircle, Printer, RefreshCw, Square, Volume2 } from 'lucide-react'
import { textLanguage, type Language, type ParentReport, type ParentReportSet } from '../core'
import { classById, classesIn, classLabel, formatPhone, type Principal, type SchoolClass, type Teacher } from '../auth/accounts'
import { listPeople, parentReports } from '../schoolApi'
import { problemText, useWords } from '../i18n'
import { demoTitle, partName } from '../student/tamilDemo'
import { useLessonVoice } from '../student/useLessonVoice'
import { copyText, whatsAppLink } from './pinShare'
import { reportMessage, type Sender } from './reportText'
import { useSite } from '../site'
import './school.css'
import './reports.css'

/**
 * A report's text with the phrases in the other language marked, such as a student's English question quoted in a
 * Tamil report, or a teacher's English lesson title, so that screen readers and voices pronounce them correctly.
 */
function ReportText({ text, language, phrases, className }: { text: string; language: Language; phrases: string[]; className: string }) {
  const foreign = [...new Set(phrases.map((phrase) => phrase.trim()).filter((phrase) => phrase && textLanguage(phrase) !== language))]
    .sort((a, b) => b.length - a.length)
  const parts: ReactNode[] = []
  let rest = text
  while (rest) {
    let at = -1
    let found = ''
    for (const phrase of foreign) {
      const place = rest.indexOf(phrase)
      if (place >= 0 && (at < 0 || place < at)) {
        at = place
        found = phrase
      }
    }
    if (at < 0) {
      parts.push(rest)
      break
    }
    if (at > 0) parts.push(rest.slice(0, at))
    parts.push(<span key={parts.length} lang={textLanguage(found)}>{found}</span>)
    rest = rest.slice(at + found.length)
  }
  return <pre className={className} lang={language}>{parts}</pre>
}

/**
 * The weekly report for each family in a class: the class teacher, or the principal for any class, sends each one on
 * WhatsApp from their own phone or computer, prints them, or plays one aloud. Each report is in the family's language.
 */
export default function ParentReports({ account }: { account: Teacher | Principal }) {
  const { t, tamil, language } = useWords()
  const principal = account.role === 'admin'
  const lead = account.role === 'teacher' ? account.classTeacherOf : undefined
  const [classes, setClasses] = useState<SchoolClass[]>([])
  const [classId, setClassId] = useState(lead ?? '')
  const [set, setSet] = useState<ParentReportSet | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [chosen, setChosen] = useState<Record<string, Language>>({})
  const [playing, setPlaying] = useState<string | null>(null)
  const [copied, setCopied] = useState('')
  const [handCopy, setHandCopy] = useState('')
  const [printOnly, setPrintOnly] = useState<string | null>(null)
  const voice = useLessonVoice(language)
  const site = useSite()
  const sender: Sender = { name: account.name, nameTa: account.nameTa, role: principal ? 'admin' : 'teacher' }

  // The principal chooses among the classes that have students.
  useEffect(() => {
    if (!principal) return
    listPeople().then((people) => {
      const withStudents = classesIn(people).filter((item) => people.some((person) => person.role === 'student' && person.classId === item.id))
      setClasses(withStudents)
      setClassId((current) => current || withStudents[0]?.id || '')
    }).catch((problem) => setError(problemText(problem, t('The school list could not be loaded.', 'பள்ளிப் பட்டியலை ஏற்ற முடியவில்லை.'), tamil)))
  }, [])

  // Only the latest request's answer is shown, so switching class quickly never shows another class's reports.
  const latest = useRef(0)
  function load(id = classId) {
    if (!id) return
    const request = ++latest.current
    setLoading(true)
    setError('')
    voice.stopVoice()
    parentReports(id)
      .then((next) => { if (request === latest.current) setSet(next) })
      .catch((problem) => { if (request === latest.current) setError(problemText(problem, t('The reports could not be loaded.', 'அறிக்கைகளை ஏற்ற முடியவில்லை.'), tamil)) })
      .finally(() => { if (request === latest.current) setLoading(false) })
  }
  useEffect(() => {
    setSet(null)
    load(classId)
  }, [classId])
  useEffect(() => { if (voice.voiceState === 'idle') setPlaying(null) }, [voice.voiceState])
  // One report printed on its own: the printed sheet narrows to it, the browser prints, and the sheet widens again.
  useEffect(() => {
    if (!printOnly) return
    window.print()
    setPrintOnly(null)
  }, [printOnly])

  if (!principal && !lead) {
    return (
      <section className="sd-page pr-page" aria-labelledby="pr-title">
        <h1 id="pr-title">{t('Weekly reports for parents', 'பெற்றோருக்கான வார அறிக்கைகள்')}</h1>
        <p className="sd-note"><Info size={16} />{t('Class teachers send the weekly reports for their class. You are not the class teacher of a class; the principal can make you one.',
          'ஒவ்வொரு வகுப்பின் வார அறிக்கைகளையும் அதன் வகுப்பாசிரியர் அனுப்புவார். நீங்கள் எந்த வகுப்புக்கும் வகுப்பாசிரியர் அல்ல; தலைமை ஆசிரியர் உங்களை வகுப்பாசிரியராக்கலாம்.')}</p>
      </section>
    )
  }

  const languageOf = (report: ParentReport) => chosen[report.student.id] ?? report.student.language
  const messageOf = (report: ParentReport) => (set ? reportMessage(report, set, languageOf(report), sender, site.school) : '')
  const nameOf = (report: ParentReport) => (tamil ? report.student.nameTa : report.student.name)
  /** What a report quotes, which may be in the other language: the student's questions, lesson titles and the hardest part. */
  const phrasesOf = (report: ParentReport) => {
    const inTamil = languageOf(report) === 'ta'
    const lessons = set?.lessons ?? []
    const hard = report.hardest ? lessons.find((lesson) => lesson.id === report.hardest!.lessonId) : undefined
    return [
      ...report.questions.map((question) => question.text),
      ...lessons.map((lesson) => demoTitle(lesson, inTamil)),
      ...(report.hardest && hard ? [partName(report.hardest.part, report.hardest.index, hard, inTamil)] : []),
    ]
  }
  const item = classById(classId)
  const printed = set ? set.reports.filter((report) => !printOnly || report.student.id === printOnly) : []

  function listen(report: ParentReport) {
    if (playing === report.student.id) {
      voice.stopVoice()
      setPlaying(null)
      return
    }
    voice.speak(messageOf(report), languageOf(report))
    setPlaying(report.student.id)
  }

  async function copy(report: ParentReport) {
    const message = messageOf(report)
    if (await copyText(message)) {
      setCopied(report.student.id)
      setHandCopy('')
    } else setHandCopy(message)
  }

  return (
    <section className="sd-page pr-page" aria-labelledby="pr-title">
      <header className="sd-head">
        <div>
          <span className="sd-kicker"><FileText size={14} />{principal ? t('Principal · Parent reports', 'தலைமை ஆசிரியர் · பெற்றோர் அறிக்கைகள்') : t('Class teacher · Parent reports', 'வகுப்பாசிரியர் · பெற்றோர் அறிக்கைகள்')}</span>
          <h1 id="pr-title">{t('Weekly reports for parents', 'பெற்றோருக்கான வார அறிக்கைகள்')}</h1>
          <p>{t('A report for each student’s family on the last 7 days, in the family’s language: time studied, lessons, questions, the part they found hardest, answers from teachers, and one thing to do at home.',
            'ஒவ்வொரு மாணவரின் குடும்பத்துக்கும், கடந்த 7 நாட்களைப் பற்றி, அந்தக் குடும்பத்தின் மொழியில் ஓர் அறிக்கை: படித்த நேரம், பாடங்கள், கேள்விகள், கடினமாக இருந்த பகுதி, ஆசிரியர்களின் பதில்கள், வீட்டில் செய்ய ஒன்று.')}</p>
        </div>
        <button type="button" className="sd-button" onClick={() => load()} disabled={loading || !classId}><RefreshCw size={15} className={loading ? 'sd-spin' : ''} />{t('Refresh', 'புதுப்பி')}</button>
      </header>
      <p className="sd-note"><Info size={16} />{t('Send on WhatsApp opens WhatsApp on this device with the report ready for that family’s number. Nothing is sent until you press Send there. Send each report to its own family, never to a class group.',
        '‘WhatsApp-இல் அனுப்பு’ இந்தச் சாதனத்தில் WhatsApp-ஐ, அந்தக் குடும்பத்தின் எண்ணுக்கு அறிக்கையுடன் திறக்கும். அங்கே நீங்கள் அனுப்பு என்பதை அழுத்தும் வரை எதுவும் அனுப்பப்படாது. ஒவ்வொரு அறிக்கையையும் அந்தக் குடும்பத்துக்கு மட்டும் அனுப்புங்கள்; வகுப்புக் குழுவுக்கு அனுப்ப வேண்டாம்.')}</p>

      <div className="sd-filters pr-toolbar">
        {principal && (
          <div className="sd-chips" role="group" aria-label={t('Class', 'வகுப்பு')}>
            {classes.map((option) => (
              <button key={option.id} type="button" aria-pressed={option.id === classId} onClick={() => setClassId(option.id)}>{classLabel(option, tamil)}</button>
            ))}
          </div>
        )}
        {!principal && item && <strong className="pr-class">{classLabel(item, tamil)}</strong>}
        <span className="sd-filter-actions">
          <button type="button" className="sd-button" disabled={!set?.reports.length} onClick={() => window.print()}><Printer size={15} />{t('Print all reports', 'எல்லா அறிக்கைகளையும் அச்சிடு')}</button>
        </span>
      </div>

      {error && <p className="sd-error" role="alert"><AlertTriangle size={15} />{error}</p>}
      {voice.voiceMessage && <p className="sd-note" role="status"><Info size={16} />{voice.voiceMessage}</p>}
      {handCopy && (
        <label className="sd-copy-fallback">{t('This browser cannot copy here. Select the report and copy it:', 'இந்த உலாவியால் இங்கே நகலெடுக்க முடியாது. அறிக்கையைத் தேர்ந்தெடுத்து நகலெடுங்கள்:')}
          <textarea readOnly rows={8} value={handCopy} autoFocus onFocus={(event) => event.currentTarget.select()} />
        </label>
      )}
      {loading && !set && <p className="sd-state" role="status"><LoaderCircle size={20} className="sd-spin" />{t('Preparing the reports…', 'அறிக்கைகளைத் தயாரிக்கிறது…')}</p>}
      {set && !set.reports.length && <p className="sd-empty">{t('This class has no students yet.', 'இந்த வகுப்பில் இன்னும் மாணவர்கள் இல்லை.')}</p>}

      {set && set.reports.length > 0 && (
        <div className="pr-cards">
          {set.reports.map((report) => {
            const id = report.student.id
            const reportLanguage = languageOf(report)
            const message = messageOf(report)
            const minutes = Math.round(report.timeMs / 60000)
            const name = nameOf(report)
            return (
              <article key={id} className="pr-card" aria-labelledby={'pr-name-' + id}>
                <header>
                  <div>
                    <h2 id={'pr-name-' + id}>{name}</h2>
                    <p>{report.toParent ? t(`To a parent: +91 ${formatPhone(report.phone)}`, `பெற்றோருக்கு: +91 ${formatPhone(report.phone)}`)
                      : t(`To the student’s number: +91 ${formatPhone(report.phone)}`, `மாணவரின் எண்ணுக்கு: +91 ${formatPhone(report.phone)}`)}</p>
                  </div>
                  <div className="pr-language" role="group" aria-label={t(`Language of ${report.student.name}’s report`, `${report.student.nameTa}: அறிக்கையின் மொழி`)}>
                    <button type="button" aria-pressed={reportLanguage === 'en'} onClick={() => setChosen((current) => ({ ...current, [id]: 'en' }))}>English</button>
                    <button type="button" aria-pressed={reportLanguage === 'ta'} onClick={() => setChosen((current) => ({ ...current, [id]: 'ta' }))}>தமிழ்</button>
                  </div>
                </header>
                <ul className="pr-facts" aria-label={t('This week', 'இந்த வாரம்')}>
                  <li>{minutes ? t(`${minutes} min studied`, `${minutes} நிமிடம் படிப்பு`) : t('No study time', 'படிப்பு நேரம் இல்லை')}</li>
                  <li>{t(`${report.lessons.length} ${report.lessons.length === 1 ? 'lesson' : 'lessons'}`, `${report.lessons.length} பாடங்கள்`)}</li>
                  <li>{t(`${report.asked} ${report.asked === 1 ? 'question' : 'questions'}`, `${report.asked} கேள்விகள்`)}</li>
                  {report.hardest && <li className="pr-hard">{t('Found a part hard', 'ஒரு பகுதி கடினம்')}</li>}
                </ul>
                <ReportText className="pr-text" text={message} language={reportLanguage} phrases={phrasesOf(report)} />
                <div className="pr-actions">
                  <a className="sd-button sd-primary" href={whatsAppLink(report.phone, message)} target="_blank" rel="noopener noreferrer"
                    aria-label={t(`Send ${report.student.name}’s report on WhatsApp`, `${report.student.nameTa}: அறிக்கையை WhatsApp-இல் அனுப்பு`)}>
                    <MessageCircle size={15} />{t('Send on WhatsApp', 'WhatsApp-இல் அனுப்பு')}
                  </a>
                  {voice.canSpeak && (
                    <button type="button" className="sd-button" aria-pressed={playing === id} onClick={() => listen(report)}
                      aria-label={playing === id ? t(`Stop reading ${report.student.name}’s report`, `${report.student.nameTa}: படிப்பதை நிறுத்து`) : t(`Listen to ${report.student.name}’s report`, `${report.student.nameTa}: அறிக்கையைக் கேளுங்கள்`)}>
                      {playing === id ? <Square size={14} /> : <Volume2 size={15} />}{playing === id ? t('Stop', 'நிறுத்து') : t('Listen', 'கேளுங்கள்')}
                    </button>
                  )}
                  <button type="button" className="sd-button" aria-label={t(`Copy ${report.student.name}’s report`, `${report.student.nameTa}: அறிக்கையை நகலெடு`)} onClick={() => void copy(report)}>
                    {copied === id ? <Check size={15} /> : <Copy size={15} />}{copied === id ? t('Copied', 'நகலெடுத்தது') : t('Copy', 'நகலெடு')}
                  </button>
                  <button type="button" className="sd-button" aria-label={t(`Print ${report.student.name}’s report`, `${report.student.nameTa}: அறிக்கையை அச்சிடு`)} onClick={() => setPrintOnly(id)}>
                    <Printer size={15} />{t('Print', 'அச்சிடு')}
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {set && printed.length > 0 && createPortal(
        <div className="print-sheet" aria-hidden="true">
          {printed.map((report) => <ReportText key={report.student.id} className="pr-print" text={messageOf(report)} language={languageOf(report)} phrases={phrasesOf(report)} />)}
        </div>,
        document.body,
      )}
    </section>
  )
}
