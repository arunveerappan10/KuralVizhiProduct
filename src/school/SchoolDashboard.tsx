import { Fragment, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertTriangle, BookOpen, Check, CheckCircle2, ChevronRight, Clock3, Copy, Eye, FileUp, GraduationCap, Info, KeyRound, LoaderCircle,
  MessageCircleQuestion, Pencil, Presentation, Printer, RefreshCw, Save, School, Search, Trash2, TrendingUp, UserPlus, Users, Video, X,
} from 'lucide-react'
import {
  completion, gradeName, isGrade, subjectIds, subjectName,
  type DoubtView, type Language, type LessonActivity, type LessonSummary, type SchoolReport, type SubjectId,
} from '../core'
import {
  allClasses, classById, classesIn, classLabel, demoPin, demoSchool, describeAccount, formatPhone, initials, isStudent, isTeacher, studentGrade,
  type Account, type NewPerson, type Principal, type SchoolClass, type Student, type Teacher,
} from '../auth/accounts'
import { addPerson, listDoubts, listPeople, removePerson, resetPin, schoolReport, updatePerson, type IssuedPin } from '../schoolApi'
import { problemText, useWords } from '../i18n'
import { partName, QuestionMapView, TimeSavedBand } from '../components/Insights'
import { demoTitle } from '../student/tamilDemo'
import { Sheet } from './Sheet'
import { ConfirmClassPins, ImportPeople, PinSheet, SignInSlip } from './BulkAdd'
import { pinMessage } from './pinShare'
import './school.css'

type Tab = 'classes' | 'teachers' | 'students' | 'lessons'

const day = 24 * 60 * 60 * 1000
const percent = (value: number) => Math.round(value * 100) + '%'
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const mean = (values: number[]) => (values.length ? sum(values) / values.length : 0)
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`
/** "Class 7", or "Classes 7, 8 and 10". */
function classList(items: SchoolClass[]): string {
  const names = items.map((item) => String(item.grade))
  if (names.length < 2) return items.length ? classLabel(items[0]) : ''
  return 'Classes ' + names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]
}
/** "7ஆம் வகுப்புக்கு", or "7, 10 ஆகிய வகுப்புகளுக்கு": classes as the subject of a Tamil sentence about what they have. */
function classesFor(items: SchoolClass[]): string {
  return items.length === 1 ? `${items[0].grade}ஆம் வகுப்புக்கு` : `${items.map((item) => item.grade).join(', ')} ஆகிய வகுப்புகளுக்கு`
}
/** The standard of a class id, such as 7. */
const gradeOf = (id: string) => classById(id)?.grade ?? id
/** "Class 7", or "No class" for a student whose class the school no longer has. */
const className = (id: string, tamil = false) => {
  const item = classById(id)
  return item ? classLabel(item, tamil) : tamil ? 'வகுப்பு இல்லை' : 'No class'
}

function duration(ms: number, tamil = false): string {
  const minutes = Math.round(ms / 60000)
  const unit = tamil ? ' நிமிடம்' : ' min'
  if (ms <= 0) return '0' + unit
  if (minutes < 1) return tamil ? '1 நிமிடத்துக்குள்' : 'under 1 min'
  if (minutes < 60) return minutes + unit
  return Math.floor(minutes / 60) + (tamil ? ' மணி ' : ' h ') + (minutes % 60) + unit
}

const relativeFormats = { en: new Intl.RelativeTimeFormat('en', { numeric: 'auto' }), ta: new Intl.RelativeTimeFormat('ta', { numeric: 'auto' }) }
const dateFormats = {
  en: new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
  ta: new Intl.DateTimeFormat('ta-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
}
function ago(iso: string | undefined, now: number, tamil = false): string {
  if (!iso) return tamil ? 'இதுவரை இல்லை' : 'Never'
  const relativeFormat = relativeFormats[tamil ? 'ta' : 'en']
  const elapsed = Date.parse(iso) - now
  const hours = Math.round(elapsed / (60 * 60 * 1000))
  if (Math.abs(hours) < 1) return tamil ? 'இப்போது' : 'Just now'
  if (Math.abs(hours) < 24) return relativeFormat.format(hours, 'hour')
  return relativeFormat.format(Math.round(elapsed / day), 'day')
}

function latest(records: LessonActivity[]): string | undefined {
  return records.reduce<string | undefined>((found, record) => (!found || record.lastAt > found ? record.lastAt : found), undefined)
}

function Avatar({ person }: { person: Account }) {
  return <span className="sd-avatar" style={{ background: person.color }} aria-hidden="true">{initials(person)}</span>
}

function Progress({ value }: { value: number }) {
  return <span className="sd-progress"><span className="sd-bar" aria-hidden="true"><i style={{ width: percent(value) }} /></span>{percent(value)}</span>
}

/** The principal adds a teacher or a student, or changes one. There is one class for each standard from 1 to 10. */
function PersonForm({ role, person, teachers, close, onSaved }: {
  role: 'teacher' | 'student'
  /** The teacher or student to change. Without one, the form adds a new person. */
  person?: Teacher | Student
  teachers: Teacher[]
  close: () => void
  /** With the new person's sign-in PIN when the form added them. */
  onSaved: (person: Account, pin?: string) => void
}) {
  const { t, tamil } = useWords()
  const teacher = role === 'teacher'
  const own = person?.role === 'teacher' ? person : undefined
  const [name, setName] = useState(person?.name ?? '')
  // Someone added without a Tamil name has their name saved in both places.
  const [nameTa, setNameTa] = useState(person && person.nameTa !== person.name ? person.nameTa : '')
  const [phone, setPhone] = useState(person ? formatPhone(person.phone) : '')
  const [language, setLanguage] = useState<Language>(person?.language ?? 'en')
  const [classId, setClassId] = useState(person?.role === 'student' && classById(person.classId) ? person.classId : '')
  const [subjects, setSubjects] = useState<SubjectId[]>(own?.subjects ?? [])
  const [classIds, setClassIds] = useState<string[]>(own?.classIds.filter((id) => classById(id)) ?? [])
  const [lead, setLead] = useState(own?.classTeacherOf ?? '')
  const [parentPhone, setParentPhone] = useState(person?.role === 'student' && person.parentPhone ? formatPhone(person.parentPhone) : '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const toDigits = (text: string) => text.replace(/\D/g, '').replace(/^(?:91|0)(?=\d{10}$)/, '')
  const digits = toDigits(phone)
  const validPhone = /^[6-9]\d{9}$/.test(digits)
  const parentDigits = toDigits(parentPhone)
  const currentLead = lead ? teachers.find((item) => item.classTeacherOf === lead && item.id !== person?.id) : undefined
  const untaught = !teacher && classId && !teachers.some((item) => item.classIds.includes(classId)) ? classById(classId) : undefined
  const toggle = <T,>(list: T[], value: T, on: boolean) => (on ? [...list, value] : list.filter((item) => item !== value))

  async function submit(event: FormEvent) {
    event.preventDefault()
    const problem = name.trim().length < 2 ? t('Enter the full name.', 'முழுப் பெயரை உள்ளிடுங்கள்.')
      : !validPhone ? t('Enter a 10-digit mobile number that starts with 6, 7, 8 or 9.', '6, 7, 8 அல்லது 9-இல் தொடங்கும் 10 இலக்கக் கைபேசி எண்ணை உள்ளிடுங்கள்.')
        : teacher && !subjects.length ? t('Choose at least one subject.', 'குறைந்தது ஒரு பாடப்பிரிவைத் தேர்ந்தெடுங்கள்.')
          : teacher && !classIds.length ? t('Choose at least one class.', 'குறைந்தது ஒரு வகுப்பைத் தேர்ந்தெடுங்கள்.')
            : !teacher && !classId ? t('Choose the student’s class.', 'மாணவரின் வகுப்பைத் தேர்ந்தெடுங்கள்.')
              : !teacher && parentDigits && !/^[6-9]\d{9}$/.test(parentDigits) ? t('Enter the parent’s 10-digit mobile number, or leave it empty.', 'பெற்றோரின் 10 இலக்கக் கைபேசி எண்ணை உள்ளிடுங்கள், அல்லது காலியாக விடுங்கள்.') : ''
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError('')
    const details: NewPerson = teacher
      ? { role: 'teacher', name, nameTa, phone: digits, language, subjects, classIds, ...(lead ? { classTeacherOf: lead } : {}) }
      : { role: 'student', name, nameTa, phone: digits, language, classId, parentPhone: parentDigits }
    try {
      if (person) onSaved(await updatePerson(person.id, details))
      else {
        const issued = await addPerson(details)
        onSaved(issued.person, issued.pin)
      }
    } catch (problem) {
      setError(problemText(problem, person ? t('The changes could not be saved.', 'மாற்றங்களைச் சேமிக்க முடியவில்லை.') : t('This person could not be added.', 'இவரைச் சேர்க்க முடியவில்லை.'), tamil))
      setBusy(false)
    }
  }

  const title = person ? t(`Edit ${person.name}`, `${person.nameTa}: விவரங்களைத் திருத்து`) : teacher ? t('Add a teacher', 'ஆசிரியரைச் சேர்') : t('Add a student', 'மாணவரைச் சேர்')
  const subtitle = person
    ? teacher ? t('Change their details, subjects and classes. Their lessons stay theirs.', 'விவரங்கள், பாடப்பிரிவுகள், வகுப்புகளை மாற்றுங்கள். அவரது பாடங்கள் அவருடையவையாகவே இருக்கும்.')
      : t('Change their details or class. Their study history and questions stay with them.', 'விவரங்களையோ வகுப்பையோ மாற்றுங்கள். அவரது படிப்பு வரலாறும் கேள்விகளும் அவரிடமே இருக்கும்.')
    : teacher ? t('They sign in with their mobile number and a PIN from you, and teach the subjects and classes you choose.', 'கைபேசி எண்ணையும் நீங்கள் தரும் PIN-ஐயும் கொண்டு உள்நுழைந்து, நீங்கள் தேர்ந்தெடுக்கும் பாடப்பிரிவுகளையும் வகுப்புகளையும் கற்பிப்பார்.')
      : t('They sign in with their mobile number and a PIN from you, and see the published lessons for their class.', 'கைபேசி எண்ணையும் நீங்கள் தரும் PIN-ஐயும் கொண்டு உள்நுழைந்து, தம் வகுப்புக்கு வெளியிட்ட பாடங்களைப் பார்ப்பார்.')
  return (
    <Sheet form title={title} subtitle={subtitle} close={close}>
      <form className="sd-form" onSubmit={submit} noValidate>
        <div className="sd-form-grid">
          <label>{t('Full name', 'முழுப் பெயர்')}<input value={name} maxLength={60} autoFocus autoComplete="off" onChange={(event) => setName(event.target.value)} /></label>
          <label><span>{t('Name in Tamil', 'தமிழில் பெயர்')} <span className="sd-optional">{t('(optional)', '(விருப்பம்)')}</span></span><input lang="ta" value={nameTa} maxLength={60} autoComplete="off" onChange={(event) => setNameTa(event.target.value)} /></label>
          <label>{t('Mobile number', 'கைபேசி எண்')}
            <span className="sd-phone"><span aria-hidden="true">+91</span><input inputMode="numeric" autoComplete="off" value={phone} maxLength={14} placeholder="98765 43210" onChange={(event) => setPhone(event.target.value)} /></span>
          </label>
          <label>{teacher ? t('Teaches in', 'கற்பிக்கும் மொழி') : t('Learns in', 'கற்கும் மொழி')}
            <select value={language} onChange={(event) => setLanguage(event.target.value as Language)}>
              <option value="en">{t('English', 'ஆங்கிலம்')}</option>
              <option value="ta">{t('Tamil · தமிழ்', 'தமிழ்')}</option>
            </select>
          </label>
          {!teacher && (
            <label>{t('Class', 'வகுப்பு')}
              <select value={classId} onChange={(event) => setClassId(event.target.value)}>
                <option value="" disabled>{t('Choose a class', 'வகுப்பைத் தேர்ந்தெடுங்கள்')}</option>
                {allClasses.map((item) => <option key={item.id} value={item.id}>{classLabel(item, tamil)}</option>)}
              </select>
            </label>
          )}
          {!teacher && (
            <label><span>{t('Parent’s mobile', 'பெற்றோரின் கைபேசி')} <span className="sd-optional">{t('(optional)', '(விருப்பம்)')}</span></span>
              <span className="sd-phone"><span aria-hidden="true">+91</span><input inputMode="numeric" autoComplete="off" value={parentPhone} maxLength={14} aria-describedby="sd-parent-hint" onChange={(event) => setParentPhone(event.target.value)} /></span>
              <small id="sd-parent-hint" className="sd-field-hint">{t('Weekly reports go here. Leave it empty when the student’s number is a parent’s phone.', 'வார அறிக்கைகள் இந்த எண்ணுக்குச் செல்லும். மாணவரின் எண் பெற்றோரின் கைபேசியாக இருந்தால் காலியாக விடுங்கள்.')}</small>
            </label>
          )}
        </div>
        {teacher && (
          <>
            <fieldset className="sd-choices">
              <legend>{t('Subjects', 'பாடப்பிரிவுகள்')}</legend>
              {subjectIds.map((id) => (
                <label key={id} className="sd-check"><input type="checkbox" checked={subjects.includes(id)}
                  onChange={(event) => setSubjects(toggle(subjects, id, event.target.checked))} />{subjectName(id, tamil)}</label>
              ))}
            </fieldset>
            <fieldset className="sd-choices">
              <legend>{t('Classes', 'வகுப்புகள்')}</legend>
              {allClasses.map((item) => (
                <label key={item.id} className="sd-check"><input type="checkbox" checked={classIds.includes(item.id)} onChange={(event) => {
                  setClassIds(toggle(classIds, item.id, event.target.checked))
                  if (!event.target.checked && lead === item.id) setLead('')
                }} />{classLabel(item, tamil)}</label>
              ))}
            </fieldset>
            <label className="sd-lead">{t('Class teacher of', 'வகுப்பாசிரியர் பொறுப்பு')}
              <select value={lead} disabled={!classIds.length} onChange={(event) => setLead(event.target.value)}>
                <option value="">{t('None', 'இல்லை')}</option>
                {allClasses.filter((item) => classIds.includes(item.id)).map((item) => <option key={item.id} value={item.id}>{classLabel(item, tamil)}</option>)}
              </select>
            </label>
            {currentLead && (
              <p className="sd-form-note"><Info size={15} />
                {t(`${currentLead.name} is the class teacher of ${className(lead)} now. ${person ? person.name : 'The new teacher'} takes over.`,
                  `இப்போது ${gradeOf(lead)}ஆம் வகுப்பின் வகுப்பாசிரியர் ${currentLead.nameTa}. ${person ? person.nameTa : 'புதிய ஆசிரியர்'} அந்தப் பொறுப்பை ஏற்பார்.`)}
              </p>
            )}
          </>
        )}
        {untaught && (
          <p className="sd-form-note"><Info size={15} />
            {t(`No teacher teaches ${classLabel(untaught)} yet. Add its teachers on the Teachers tab too, so that its students get lessons and answers to their questions.`,
              `${untaught.grade}ஆம் வகுப்புக்கு இன்னும் ஆசிரியர் இல்லை. அந்த வகுப்பின் மாணவர்களுக்குப் பாடங்களும் கேள்விகளுக்குப் பதில்களும் கிடைக்க, ‘ஆசிரியர்கள்’ பகுதியில் அதன் ஆசிரியர்களையும் சேருங்கள்.`)}
          </p>
        )}
        {person && validPhone && digits !== person.phone && (
          <p className="sd-form-note"><Info size={15} />
            {t(`From now on, ${person.name} signs in with +91 ${formatPhone(digits)} and ${person.pinIssuedAt ? 'the same PIN' : `the demo PIN ${demoPin}`}.`,
              `இனி ${person.nameTa} +91 ${formatPhone(digits)} எண்ணையும் ${person.pinIssuedAt ? 'அதே PIN-ஐயும்' : `மாதிரி PIN ${demoPin}-ஐயும்`} கொண்டு உள்நுழைவார்.`)}
          </p>
        )}
        {!person && (
          <p className="sd-form-note"><Info size={15} />
            {t(`When you add them, KuralVizhi makes their sign-in PIN and shows it to you once, to give to them${teacher ? '' : ' or a parent'}. No SMS is needed.`,
              `சேர்த்ததும், குரல்விழி உள்நுழைவு PIN-ஐ உருவாக்கி உங்களுக்கு ஒருமுறை மட்டும் காட்டும்; அதை ${teacher ? 'அவரிடம்' : 'மாணவரிடமோ பெற்றோரிடமோ'} கொடுங்கள். குறுஞ்செய்தி தேவையில்லை.`)}
          </p>
        )}
        {error && <p className="sd-error" role="alert">{error}</p>}
        <div className="sd-form-actions">
          <button type="button" className="sd-button" onClick={close} disabled={busy}>{t('Cancel', 'ரத்துசெய்')}</button>
          <button className="sd-button sd-primary" disabled={busy}>
            {busy ? <LoaderCircle size={15} className="sd-spin" /> : person ? <Save size={15} /> : <UserPlus size={15} />}
            {person ? t('Save changes', 'மாற்றங்களைச் சேமி') : teacher ? t('Add teacher', 'ஆசிரியரைச் சேர்') : t('Add student', 'மாணவரைச் சேர்')}
          </button>
        </div>
      </form>
    </Sheet>
  )
}

/** Confirms removing a teacher or a student, and says what happens to their work. */
function ConfirmRemove({ person, close, onRemoved }: { person: Teacher | Student; close: () => void; onRemoved: (person: Account) => void }) {
  const { t, tamil } = useWords()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lead = person.role === 'teacher' && person.classTeacherOf ? classById(person.classTeacherOf) : undefined
  return (
    <Sheet form title={t(`Remove ${person.name}?`, `${person.nameTa}: பள்ளியிலிருந்து நீக்கலாமா?`)} subtitle={describeAccount(person, tamil)} close={() => { if (!busy) close() }}>
      <div className="sd-confirm">
        <p>{t(`${person.name} will no longer be able to sign in. If they are signed in now, they are signed out.`, `${person.nameTa} இனி உள்நுழைய முடியாது. இப்போது உள்நுழைந்திருந்தால், வெளியேற்றப்படுவார்.`)}</p>
        {person.role === 'student'
          ? <p>{t('Their study history and their questions to teachers are deleted. This cannot be undone.', 'அவரது படிப்பு வரலாறும் ஆசிரியர்களுக்கு அனுப்பிய கேள்விகளும் நீக்கப்படும். இதைத் திரும்பப் பெற முடியாது.')}</p>
          : <p>{t(`Their lessons and class videos stay with the school, and other teachers of ${person.subjects.map((id) => subjectName(id)).join(', ')} can still change them.`,
            `அவரது பாடங்களும் வகுப்பு வீடியோக்களும் பள்ளியிலேயே இருக்கும்; ${person.subjects.map((id) => subjectName(id, true)).join(', ')} கற்பிக்கும் மற்ற ஆசிரியர்கள் அவற்றை மாற்றலாம்.`)}
            {lead ? t(` ${classLabel(lead)} will need a new class teacher.`, ` ${lead.grade}ஆம் வகுப்புக்குப் புதிய வகுப்பாசிரியர் தேவைப்படும்.`) : ''}</p>}
        {error && <p className="sd-error" role="alert">{error}</p>}
        <div className="sd-form-actions">
          <button type="button" className="sd-button" onClick={close} disabled={busy}>{t('Cancel', 'ரத்துசெய்')}</button>
          <button type="button" className="sd-button sd-danger" disabled={busy} onClick={async () => {
            setBusy(true)
            setError('')
            try {
              await removePerson(person.id)
              onRemoved(person)
            } catch (problem) {
              setError(problemText(problem, t('This person could not be removed.', 'இவரை நீக்க முடியவில்லை.'), tamil))
              setBusy(false)
            }
          }}>{busy ? <LoaderCircle size={15} className="sd-spin" /> : <Trash2 size={15} />}{t(`Remove ${person.role}`, person.role === 'student' ? 'மாணவரை நீக்கு' : 'ஆசிரியரை நீக்கு')}</button>
        </div>
      </div>
    </Sheet>
  )
}

/** A new PIN, shown once, to give to the person on a printed slip or in a message. */
function PinSlip({ issued, added, close }: { issued: IssuedPin; added: boolean; close: () => void }) {
  const { t, tamil } = useWords()
  const { person, pin } = issued
  const slipTamil = person.language === 'ta'
  const [copied, setCopied] = useState<'' | 'done' | 'failed'>('')
  const message = pinMessage(person, pin)
  async function copy() {
    try {
      await navigator.clipboard.writeText(message)
      setCopied('done')
    } catch {
      // Without clipboard access, for example on a plain-HTTP address, the message is shown to copy by hand.
      setCopied('failed')
    }
  }
  return (
    <Sheet form title={added ? t(`${person.name} can sign in now`, `${person.nameTa} இப்போது உள்நுழையலாம்`) : t(`New PIN for ${person.name}`, `${person.nameTa}: புதிய PIN`)}
      subtitle={`${describeAccount(person, tamil)} · +91 ${formatPhone(person.phone)}`} close={close}>
      <SignInSlip person={person} pin={pin} />
      <p className="sd-form-note"><Info size={15} />
        {t(`This PIN is shown only now. Give it to ${person.name}${person.role === 'student' ? ' or a parent' : ''} on paper or in a message. If it is lost, select Reset PIN in their panel for a new one.`,
          `இந்த PIN இப்போது மட்டுமே காட்டப்படும். அதைத் தாளிலோ செய்தியிலோ ${person.role === 'student' ? 'மாணவரிடமோ பெற்றோரிடமோ' : 'அவரிடம்'} கொடுங்கள். தொலைந்தால், அவரது பகுதியில் ‘PIN-ஐ மாற்று’ என்பதைத் தேர்ந்தெடுத்துப் புதியதைப் பெறுங்கள்.`)}
      </p>
      {copied === 'failed' && (
        <label className="sd-copy-fallback">{t('This browser cannot copy here. Select the message and copy it:', 'இந்த உலாவியால் இங்கே நகலெடுக்க முடியாது. செய்தியைத் தேர்ந்தெடுத்து நகலெடுங்கள்:')}
          <textarea readOnly rows={4} value={message} autoFocus onFocus={(event) => event.currentTarget.select()} />
        </label>
      )}
      <div className="sd-form-actions">
        <button type="button" className="sd-button" onClick={() => void copy()}>
          {copied === 'done' ? <Check size={15} /> : <Copy size={15} />}{copied === 'done' ? t('Message copied', 'செய்தி நகலெடுக்கப்பட்டது')
            : t(`Copy as a message${slipTamil ? ' in Tamil' : ''}`, `${slipTamil ? '' : 'ஆங்கிலத்தில் '}செய்தியாக நகலெடு`)}
        </button>
        <button type="button" className="sd-button" onClick={() => window.print()}><Printer size={15} />{t('Print slip', 'சீட்டை அச்சிடு')}</button>
        <button type="button" className="sd-button sd-primary" onClick={close}>{t('Done', 'முடிந்தது')}</button>
      </div>
    </Sheet>
  )
}

/** Confirms giving a teacher or student a new PIN, which signs them out everywhere. */
function ConfirmPin({ person, close, onIssued }: { person: Teacher | Student; close: () => void; onIssued: (issued: IssuedPin) => void }) {
  const { t, tamil } = useWords()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const own = Boolean(person.pinIssuedAt)
  return (
    <Sheet form title={own ? t(`Reset ${person.name}’s PIN?`, `${person.nameTa}: PIN-ஐ மாற்றலாமா?`) : t(`Give ${person.name} their own PIN?`, `${person.nameTa}: தனி PIN தரலாமா?`)}
      subtitle={describeAccount(person, tamil)} close={() => { if (!busy) close() }}>
      <div className="sd-confirm">
        <p>{own
          ? t('KuralVizhi makes a new six-digit PIN and shows it to you once. The old PIN stops working.', 'குரல்விழி புதிய ஆறு இலக்க PIN-ஐ உருவாக்கி உங்களுக்கு ஒருமுறை காட்டும். பழைய PIN இனி வேலை செய்யாது.')
          : t(`${person.name} signs in with the demo PIN ${demoPin} now. KuralVizhi makes a PIN of their own and shows it to you once, and the demo PIN stops working for them.${person.featured ? ' They are no longer offered as a demo account on the sign-in page.' : ''}`,
            `${person.nameTa} இப்போது மாதிரி PIN ${demoPin} கொண்டு உள்நுழைகிறார். குரல்விழி அவருக்கென்று தனி PIN-ஐ உருவாக்கி உங்களுக்கு ஒருமுறை காட்டும்; அதன் பிறகு அவருக்கு மாதிரி PIN வேலை செய்யாது.${person.featured ? ' உள்நுழைவுப் பக்கத்தில் இனி அவர் மாதிரிக் கணக்காகக் காட்டப்பட மாட்டார்.' : ''}`)}</p>
        <p>{t(`If ${person.name} is signed in anywhere, they are signed out, and sign in again with the new PIN.`, `${person.nameTa} எங்காவது உள்நுழைந்திருந்தால் வெளியேற்றப்படுவார்; புதிய PIN கொண்டு மீண்டும் உள்நுழைய வேண்டும்.`)}</p>
        {error && <p className="sd-error" role="alert">{error}</p>}
        <div className="sd-form-actions">
          <button type="button" className="sd-button" onClick={close} disabled={busy}>{t('Cancel', 'ரத்துசெய்')}</button>
          <button type="button" className="sd-button sd-primary" disabled={busy} onClick={async () => {
            setBusy(true)
            setError('')
            try {
              onIssued(await resetPin(person.id))
            } catch (problem) {
              setError(problemText(problem, t('A new PIN could not be made.', 'புதிய PIN-ஐ உருவாக்க முடியவில்லை.'), tamil))
              setBusy(false)
            }
          }}>{busy ? <LoaderCircle size={15} className="sd-spin" /> : <KeyRound size={15} />}{own ? t('Reset PIN', 'PIN-ஐ மாற்று') : t('Give their own PIN', 'தனி PIN தா')}</button>
        </div>
      </div>
    </Sheet>
  )
}

/** How a teacher or student signs in, at the foot of their panel. */
function PinState({ person, onReset }: { person: Teacher | Student; onReset: () => void }) {
  const { t, tamil } = useWords()
  const given = person.pinIssuedAt ? dateFormats[tamil ? 'ta' : 'en'].format(new Date(person.pinIssuedAt)) : ''
  return (
    <>
      <p className="sd-pin-state"><KeyRound size={15} />
        {person.pinIssuedAt ? t(`Own PIN, given ${given}`, `தனி PIN, ${given} அன்று தரப்பட்டது`) : t(`Demo PIN ${demoPin}`, `மாதிரி PIN ${demoPin}`)}
      </p>
      <button type="button" className="sd-button" onClick={onReset}><KeyRound size={15} />{person.pinIssuedAt ? t('Reset PIN', 'PIN-ஐ மாற்று') : t('Give their own PIN', 'தனி PIN தா')}</button>
    </>
  )
}

/** The principal's view of the school: classes, teachers, students, and who has watched each lesson. */
export default function SchoolDashboard({ account, onOpenLesson }: { account: Principal; onOpenLesson: (id: string) => void }) {
  const { t, tamil } = useWords()
  const [report, setReport] = useState<SchoolReport | null>(null)
  const [people, setPeople] = useState<Account[] | null>(null)
  const [doubts, setDoubts] = useState<DoubtView[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<Tab>('classes')
  const [classFilter, setClassFilter] = useState('all')
  const [gradeFilter, setGradeFilter] = useState<number | 'all'>('all')
  const [subjectFilter, setSubjectFilter] = useState<SubjectId | 'all'>('all')
  const [search, setSearch] = useState('')
  const [lessonOpen, setLessonOpen] = useState<string | null>(null)
  const [studentOpen, setStudentOpen] = useState<string | null>(null)
  const [teacherOpen, setTeacherOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState<'teacher' | 'student' | null>(null)
  const [removing, setRemoving] = useState<Teacher | Student | null>(null)
  const [editing, setEditing] = useState<Teacher | Student | null>(null)
  const [pinFor, setPinFor] = useState<Teacher | Student | null>(null)
  const [issued, setIssued] = useState<{ issued: IssuedPin; added: boolean } | null>(null)
  const [importing, setImporting] = useState<'teacher' | 'student' | null>(null)
  const [pinSheet, setPinSheet] = useState<{ title: string; subtitle: string; issued: IssuedPin[] } | null>(null)
  const [classPins, setClassPins] = useState<string | null>(null)
  const [notice, setNotice] = useState('')

  function load() {
    setLoading(true)
    setError('')
    Promise.all([schoolReport(), listPeople(), listDoubts().catch(() => [] as DoubtView[])])
      .then(([nextReport, nextPeople, nextDoubts]) => {
        setReport(nextReport)
        setPeople(nextPeople)
        setDoubts(nextDoubts)
      })
      .catch((problem) => setError(problemText(problem, t('The school report could not be loaded.', 'பள்ளி அறிக்கையை ஏற்ற முடியவில்லை.'), tamil)))
      .finally(() => setLoading(false))
  }
  useEffect(load, [])

  const teachers = useMemo(() => (people ?? []).filter(isTeacher), [people])
  const studentList = useMemo(() => (people ?? []).filter(isStudent), [people])
  // A class is part of the school while a student is in it or a teacher teaches it.
  const classes = useMemo(() => classesIn(people ?? []), [people])
  const personById = (id: string) => people?.find((person) => person.id === id)
  /** A person's name in the workspace language. */
  const nameOf = (person: Account) => (tamil ? person.nameTa : person.name)

  const view = useMemo(() => {
    if (!report || !people) return null
    const now = Date.parse(report.generatedAt)
    const lessons = report.lessons
    // Students see published lessons that are filed under a subject and their class.
    const live = lessons.filter((lesson) => lesson.published && lesson.subjectId && lesson.grade !== undefined && (lesson.kind === 'board' || lesson.status === 'ready'))
    const records = new Map<string, LessonActivity>(report.activity.map((record) => [record.studentId + ' ' + record.lessonId, record]))
    const recordOf = (studentId: string, lessonId: string) => records.get(studentId + ' ' + lessonId)
    const forGrade = (grade: number | undefined) => live.filter((lesson) => lesson.grade === grade)
    const classmates = (grade: number | undefined) => studentList.filter((student) => studentGrade(student) === grade)
    const waiting = doubts.filter((doubt) => doubt.status === 'open')

    function student(person: Student) {
      const available = forGrade(studentGrade(person))
      const own = available.map((lesson) => recordOf(person.id, lesson.id)).filter((record): record is LessonActivity => Boolean(record))
      return {
        available, records: own, opened: own.length,
        progress: mean(available.map((lesson) => completion(recordOf(person.id, lesson.id), lesson.durationMs))),
        timeMs: sum(own.map((record) => record.timeMs)), questions: sum(own.map((record) => record.questions)), lastAt: latest(own),
        activeThisWeek: own.some((record) => now - Date.parse(record.lastAt) < 7 * day),
      }
    }
    function lesson(item: LessonSummary) {
      const students = classmates(item.grade)
      const viewers = students.map((person) => recordOf(person.id, item.id)).filter((record): record is LessonActivity => Boolean(record))
      return {
        students, viewers,
        progress: mean(students.map((person) => completion(recordOf(person.id, item.id), item.durationMs))),
        questions: sum(viewers.map((record) => record.questions)),
        notStarted: students.filter((person) => !recordOf(person.id, item.id)),
      }
    }
    const studentStats = new Map(studentList.map((person) => [person.id, student(person)]))
    const classStats = (item: SchoolClass) => {
      const members = studentList.filter((person) => person.classId === item.id)
      return {
        members, lessons: forGrade(item.grade),
        active: members.filter((person) => studentStats.get(person.id)!.activeThisWeek).length,
        progress: mean(members.map((person) => studentStats.get(person.id)!.progress)),
        classTeacher: teachers.find((teacher) => teacher.classTeacherOf === item.id),
        subjects: subjectIds.map((id) => ({
          id, teachers: teachers.filter((teacher) => teacher.subjects.includes(id) && teacher.classIds.includes(item.id)),
          lessons: forGrade(item.grade).filter((lessonItem) => lessonItem.subjectId === id).length,
        })).filter((entry) => entry.teachers.length || entry.lessons),
      }
    }
    const teacherStats = (teacher: Teacher) => {
      const own = lessons.filter((item) => item.teacherId === teacher.id)
      const ownIds = new Set(own.map((item) => item.id))
      const uploads = own.filter((item) => !item.isDemo).map((item) => item.createdAt).sort()
      return {
        published: own.filter((item) => item.published).length, drafts: own.filter((item) => !item.published).length,
        reached: new Set(report.activity.filter((record) => ownIds.has(record.lessonId)).map((record) => record.studentId)).size,
        questions: sum(report.activity.filter((record) => ownIds.has(record.lessonId)).map((record) => record.questions)),
        waiting: waiting.filter((doubt) => doubt.teachers.some((item) => item.id === teacher.id)).length,
        lastUpload: uploads[uploads.length - 1],
      }
    }
    // One teacher's work in one class and subject: the class's students, the teacher's lessons there, and who watched them.
    const teaching = (teacher: Teacher, item: SchoolClass, subjectId: SubjectId) => {
      const members = studentList.filter((person) => person.classId === item.id)
      const own = live.filter((lessonItem) => lessonItem.teacherId === teacher.id && lessonItem.grade === item.grade && lessonItem.subjectId === subjectId)
      const records = members.flatMap((person) => own.map((lessonItem) => recordOf(person.id, lessonItem.id)))
        .filter((record): record is LessonActivity => Boolean(record))
      return {
        members, lessons: own,
        watched: new Set(records.map((record) => record.studentId)).size,
        questions: sum(records.map((record) => record.questions)),
      }
    }
    // Plain-language notes on where the school needs attention.
    const insights: { tone: 'warn' | 'good' | 'info'; text: string }[] = []
    const withoutLessons = classes.filter((item) => !forGrade(item.grade).length)
    if (withoutLessons.length) {
      insights.push({ tone: 'warn', text: tamil ? `${classesFor(withoutLessons)} இன்னும் வெளியிட்ட பாடங்கள் இல்லை.`
        : `${classList(withoutLessons)} ${withoutLessons.length === 1 ? 'has' : 'have'} no published lessons yet.` })
    }
    const withoutTeachers = classes.filter((item) => !teachers.some((teacher) => teacher.classIds.includes(item.id)))
    if (withoutTeachers.length) {
      insights.push({ tone: 'warn', text: tamil ? `${classesFor(withoutTeachers)} இன்னும் ஆசிரியர் இல்லை, அதனால் அந்த மாணவர்களின் கேள்விகள் எந்த ஆசிரியரையும் சென்றடையாது.`
        : `${classList(withoutTeachers)} ${withoutTeachers.length === 1 ? 'has' : 'have'} no teachers yet, so ${withoutTeachers.length === 1 ? 'its' : 'their'} students’ questions cannot reach a teacher.` })
    }
    const unassigned = waiting.filter((doubt) => !doubt.teachers.length).length
    if (waiting.length) insights.push({ tone: 'info', text: tamil ? `${waiting.length} மாணவர் கேள்விகள் ஆசிரியரின் பதிலுக்காகக் காத்திருக்கின்றன.`
      : `${plural(waiting.length, 'student question is', 'student questions are')} waiting for a teacher’s answer.` })
    if (unassigned) insights.push({ tone: 'warn', text: tamil ? `${unassigned} கேள்விகளுக்குப் பதில் சொல்ல ஆசிரியர் இல்லை; மாணவரின் வகுப்பில் அந்தப் பாடப்பிரிவை யாரும் கற்பிக்கவில்லை.`
      : `${plural(unassigned, 'question has', 'questions have')} no teacher to answer, because nobody teaches that subject in the student’s class.` })
    const gaps = live.map((item) => ({ item, stats: lesson(item) })).filter(({ stats }) => stats.notStarted.length)
      .sort((a, b) => b.stats.notStarted.length / b.stats.students.length - a.stats.notStarted.length / a.stats.students.length)
    for (const { item, stats } of gaps.slice(0, 2)) {
      insights.push({ tone: 'warn', text: tamil ? `${gradeName(item.grade!, true)} மாணவர்கள் ${stats.students.length} பேரில் ${stats.notStarted.length} பேர் “${demoTitle(item, true)}” பாடத்தை இன்னும் திறக்கவில்லை.`
        : `${stats.notStarted.length} of ${stats.students.length} students in ${gradeName(item.grade!)} have not opened “${item.title}”.` })
    }
    const unfiled = lessons.filter((item) => !item.isDemo && (!item.subjectId || item.grade === undefined)).length
    if (unfiled) insights.push({ tone: 'info', text: tamil ? `${unfiled} பாடங்களுக்கு இன்னும் வகுப்போ பாடப்பிரிவோ இல்லை, அதனால் மாணவர்களுக்கு அவை தெரியாது.`
      : `${unfiled} ${unfiled === 1 ? 'lesson has' : 'lessons have'} no class or subject yet, so students cannot see ${unfiled === 1 ? 'it' : 'them'}.` })
    // The part of a lesson where students asked the most, across the school: where a class got lost.
    const hardest = (report.maps ?? []).flatMap((map) => {
      const item = live.find((lessonItem) => lessonItem.id === map.lessonId)
      return item ? [{ item, map, part: map.parts[map.busiest] }] : []
    }).sort((a, b) => b.part.questions - a.part.questions || b.part.students - a.part.students)[0]
    if (hardest && hardest.part.questions >= 3) {
      const where = partName(hardest.part, hardest.map.busiest, hardest.item, tamil)
      insights.push({ tone: 'info', text: tamil
        ? `${gradeName(hardest.item.grade!, true)} மாணவர்கள் “${demoTitle(hardest.item, true)}” பாடத்தின் “${where}” பகுதியில் மிக அதிகமாகக் கேள்வி கேட்டனர்: ${hardest.part.students} பேர், ${hardest.part.questions} கேள்விகள். அதை மீண்டும் கற்பிக்கலாம்.`
        : `Students in ${gradeName(hardest.item.grade!)} asked the most at “${where}” in “${hardest.item.title}”: ${hardest.part.questions} questions from ${hardest.part.students} students. It may need re-teaching.` })
    }
    const best = classes.map((item) => ({ item, progress: classStats(item).progress })).sort((a, b) => b.progress - a.progress)[0]
    if (best && best.progress > 0) insights.push({ tone: 'good', text: tamil ? `சராசரி முன்னேற்றத்தில் ${classLabel(best.item, true)} முதலிடத்தில் உள்ளது: ${percent(best.progress)}.`
      : `${classLabel(best.item)} has the highest average progress: ${percent(best.progress)}.` })
    return {
      now, lessons, live, recordOf, studentStats, lesson, classStats, teacherStats, teaching, insights, waiting: waiting.length,
      sample: report.activity.some((record) => record.sample),
      active: studentList.filter((person) => studentStats.get(person.id)!.activeThisWeek).length,
      questions: sum(report.activity.filter((record) => live.some((item) => item.id === record.lessonId)).map((record) => record.questions)),
      progress: mean(studentList.map((person) => studentStats.get(person.id)!.progress)),
    }
  }, [report, people, doubts, teachers, studentList, classes, tamil])

  if (loading && !view) return <div className="sd-state" role="status"><LoaderCircle size={22} className="sd-spin" />{t('Loading the school report…', 'பள்ளி அறிக்கையை ஏற்றுகிறது…')}</div>
  if (error && !view) {
    return (
      <div className="sd-state" role="alert">
        <AlertTriangle size={22} />{error}
        <button type="button" className="sd-button" onClick={load}><RefreshCw size={15} />{t('Try again', 'மீண்டும் முயல்')}</button>
      </div>
    )
  }
  if (!view) return null

  const term = search.trim().toLocaleLowerCase()
  // A filter falls back to everything when its class or standard has left the school.
  const shownClass = classes.some((item) => item.id === classFilter) ? classFilter : 'all'
  const grades = [...new Set([...classes.map((item) => item.grade), ...view.lessons.map((item) => item.grade).filter(isGrade)])].sort((a, b) => a - b)
  const shownGrade = gradeFilter !== 'all' && grades.includes(gradeFilter) ? gradeFilter : 'all'
  const shownStudents = studentList.filter((person) => (shownClass === 'all' || person.classId === shownClass)
    && (!term || [person.name, person.nameTa, person.phone].some((text) => text.toLocaleLowerCase().includes(term))))
  const shownLessons = view.lessons.filter((item) => (shownGrade === 'all' || item.grade === shownGrade)
    && (subjectFilter === 'all' || item.subjectId === subjectFilter)
    && (!term || [item.title, demoTitle(item, true)].some((text) => text.toLocaleLowerCase().includes(term))))
    .sort((a, b) => (a.grade ?? 99) - (b.grade ?? 99) || a.title.localeCompare(b.title))
  const tabs: { id: Tab; label: string; Icon: typeof School; count: number }[] = [
    { id: 'classes', label: t('Classes', 'வகுப்புகள்'), Icon: School, count: classes.length },
    { id: 'teachers', label: t('Teachers', 'ஆசிரியர்கள்'), Icon: Presentation, count: teachers.length },
    { id: 'students', label: t('Students', 'மாணவர்கள்'), Icon: GraduationCap, count: studentList.length },
    { id: 'lessons', label: t('Lessons', 'பாடங்கள்'), Icon: BookOpen, count: view.lessons.length },
  ]
  const openStudent = studentOpen ? studentList.find((person) => person.id === studentOpen) : undefined
  const openTeacher = teacherOpen ? teachers.find((teacher) => teacher.id === teacherOpen) : undefined
  const openLesson = lessonOpen ? view.lessons.find((item) => item.id === lessonOpen) : undefined
  const showClass = (id: string) => { setClassFilter(id); setSearch(''); setTab('students') }
  const showGrade = (grade: number) => { setGradeFilter(grade); setSubjectFilter('all'); setSearch(''); setTab('lessons') }
  const firstName = nameOf(account).split(' ')[0]
  const teacherName = (id: string | undefined) => {
    if (!id) return undefined
    const teacher = personById(id)
    return teacher ? nameOf(teacher) : t('Former teacher', 'முன்னாள் ஆசிரியர்')
  }
  /** A lesson's title in the workspace language: the demonstration lessons have Tamil titles. */
  const titleOf = (item: LessonSummary) => demoTitle(item, tamil) || t('Untitled', 'தலைப்பில்லை')

  function added(person: Account, pin?: string) {
    setAdding(null)
    setSearch('')
    if (person.role === 'student') setClassFilter('all')
    setNotice(t(`Added ${person.name}${person.role === 'student' ? ' to ' + className(person.classId) : ''}. They sign in with +91 ${formatPhone(person.phone)} and the PIN you were shown.`,
      `${person.nameTa}${person.role === 'student' ? ` ${gradeOf(person.classId)}ஆம் வகுப்பில்` : ''} சேர்க்கப்பட்டார். அவர் +91 ${formatPhone(person.phone)} எண்ணையும் உங்களுக்குக் காட்டிய PIN-ஐயும் கொண்டு உள்நுழைவார்.`))
    if (pin) setIssued({ issued: { person, pin }, added: true })
    load()
  }

  function pinIssued(next: IssuedPin) {
    setPinFor(null)
    setIssued({ issued: next, added: false })
    setNotice(t(`${next.person.name} has a new PIN. The old one no longer works.`, `புதிய PIN தரப்பட்டது: ${next.person.nameTa}. பழைய PIN இனி வேலை செய்யாது.`))
    load()
  }

  function saved(person: Account) {
    setEditing(null)
    setNotice(t(`Saved the changes to ${person.name}.`, `${person.nameTa}: மாற்றங்கள் சேமிக்கப்பட்டன.`))
    load()
  }

  function removed(person: Account) {
    setRemoving(null)
    setStudentOpen(null)
    setTeacherOpen(null)
    setNotice(t(`Removed ${person.name} from the school.`, `${person.nameTa} பள்ளியிலிருந்து நீக்கப்பட்டார்.`))
    load()
  }

  return (
    <section className="sd-page" aria-labelledby="sd-title">
      <header className="sd-head">
        <div>
          <span className="sd-kicker"><School size={14} />{tamil ? demoSchool.nameTa : demoSchool.name}</span>
          <h1 id="sd-title">{t('School dashboard', 'பள்ளிப் பார்வைப் பலகை')}</h1>
          <p>{t(`Welcome, ${firstName}. Every class, teacher and student, and who has watched each lesson.`,
            `வணக்கம், ${firstName}. ஒவ்வொரு வகுப்பும் ஆசிரியரும் மாணவரும், ஒவ்வொரு பாடத்தையும் யார் பார்த்தார்கள் என்பதும் இங்கே உள்ளன.`)}</p>
        </div>
        <button type="button" className="sd-button" onClick={load} disabled={loading}><RefreshCw size={15} className={loading ? 'sd-spin' : ''} />{t('Refresh', 'புதுப்பி')}</button>
      </header>
      {view.sample && (
        <p className="sd-note"><Info size={16} />{t('The demo school starts with sample viewing history for its sample lessons. Real use by students replaces it.',
          'மாதிரிப் பள்ளி, அதன் மாதிரிப் பாடங்களுக்கான மாதிரிப் பார்வை வரலாற்றுடன் தொடங்குகிறது. மாணவர்கள் உண்மையில் பயன்படுத்தும்போது அது மாறும்.')}</p>
      )}
      {notice && (
        <p className="sd-notice" role="status"><CheckCircle2 size={16} /><span>{notice}</span>
          <button type="button" className="sd-icon" aria-label={t('Dismiss', 'மூடு')} onClick={() => setNotice('')}><X size={16} /></button>
        </p>
      )}

      <div className="sd-tiles">
        <div className="sd-tile"><Users size={18} /><strong>{studentList.length}</strong><span>{t('Students', 'மாணவர்கள்')}</span><small>{t(`${view.active} active in the last 7 days`, `கடந்த 7 நாட்களில் ${view.active} பேர் பயன்படுத்தினர்`)}</small></div>
        <div className="sd-tile"><Presentation size={18} /><strong>{teachers.length}</strong><span>{t('Teachers', 'ஆசிரியர்கள்')}</span><small>{t(`${new Set(teachers.flatMap((teacher) => teacher.subjects)).size} subjects`, `${new Set(teachers.flatMap((teacher) => teacher.subjects)).size} பாடப்பிரிவுகள்`)}</small></div>
        <div className="sd-tile"><School size={18} /><strong>{classes.length}</strong><span>{t('Classes', 'வகுப்புகள்')}</span>
          <small>{classes.length ? classes.map((item) => item.grade).join(', ') : t('None yet', 'இன்னும் இல்லை')}</small></div>
        <div className="sd-tile"><BookOpen size={18} /><strong>{view.live.length}</strong><span>{t('Lessons students can see', 'மாணவர்கள் பார்க்கும் பாடங்கள்')}</span><small>{t(`${view.lessons.length - view.live.length} drafts or unfiled`, `${view.lessons.length - view.live.length} வரைவுகள் அல்லது வகைப்படுத்தாதவை`)}</small></div>
        <div className="sd-tile"><TrendingUp size={18} /><strong>{percent(view.progress)}</strong><span>{t('Average progress', 'சராசரி முன்னேற்றம்')}</span><small>{t('Share of each class’s lessons reached', 'ஒவ்வொரு வகுப்பின் பாடங்களில் எட்டிய பங்கு')}</small></div>
        <div className="sd-tile"><MessageCircleQuestion size={18} /><strong>{view.questions}</strong><span>{t('Questions asked', 'கேட்ட கேள்விகள்')}</span><small>{view.waiting ? t(`${view.waiting} waiting for a teacher`, `${view.waiting} ஆசிரியருக்காகக் காத்திருக்கின்றன`) : t('By voice or typing', 'குரலிலோ தட்டச்சிலோ')}</small></div>
      </div>
      {report?.saved && <TimeSavedBand saved={report.saved} audience="principal" />}

      {view.insights.length > 0 && (
        <section className="sd-insights" aria-labelledby="sd-insights-title">
          <h2 id="sd-insights-title">{t('Needs attention', 'கவனிக்க வேண்டியவை')}</h2>
          <ul>
            {view.insights.map((insight) => (
              <li key={insight.text} data-tone={insight.tone}>
                {insight.tone === 'good' ? <CheckCircle2 size={16} /> : insight.tone === 'warn' ? <AlertTriangle size={16} /> : <Info size={16} />}
                {insight.text}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="sd-tabs" role="tablist" aria-label={t('School report', 'பள்ளி அறிக்கை')}>
        {tabs.map(({ id, label, Icon, count }) => (
          <button key={id} type="button" role="tab" id={'sd-tab-' + id} aria-selected={tab === id} aria-controls="sd-panel"
            onClick={() => { setTab(id); setSearch('') }}>
            <Icon size={16} />{label}<span>{count}</span>
          </button>
        ))}
      </div>

      <div className="sd-panel" id="sd-panel" role="tabpanel" aria-labelledby={'sd-tab-' + tab}>
        {tab === 'classes' && (
          <div className="sd-classes">
            {!classes.length && <p className="sd-empty">{t('No classes yet. A class appears when you add a student to it or a teacher who teaches it.',
              'இன்னும் வகுப்புகள் இல்லை. ஒரு வகுப்பில் மாணவரையோ, அதைக் கற்பிக்கும் ஆசிரியரையோ சேர்க்கும்போது அந்த வகுப்பு தோன்றும்.')}</p>}
            {classes.map((item) => {
              const stats = view.classStats(item)
              return (
                <article key={item.id} className="sd-class">
                  <header>
                    <h3>{classLabel(item, tamil)}</h3>
                    <span>{stats.classTeacher ? t('Class teacher: ', 'வகுப்பாசிரியர்: ') + nameOf(stats.classTeacher) : t('No class teacher', 'வகுப்பாசிரியர் இல்லை')}</span>
                  </header>
                  <dl>
                    <div><dt>{t('Students', 'மாணவர்கள்')}</dt><dd>{stats.members.length}</dd></div>
                    <div><dt>{t('Lessons', 'பாடங்கள்')}</dt><dd>{stats.lessons.length}</dd></div>
                    <div><dt>{t('Active this week', 'இந்த வாரம் பயன்படுத்தியவர்கள்')}</dt><dd>{t(`${stats.active} of ${stats.members.length}`, `${stats.members.length} பேரில் ${stats.active}`)}</dd></div>
                    <div><dt>{t('Average progress', 'சராசரி முன்னேற்றம்')}</dt><dd><Progress value={stats.progress} /></dd></div>
                  </dl>
                  <ul className="sd-subject-list">
                    {stats.subjects.map((entry) => (
                      <li key={entry.id}>
                        <strong>{subjectName(entry.id, tamil)}</strong>
                        <span>{entry.teachers.length ? entry.teachers.map((teacher, index) => (
                          <Fragment key={teacher.id}>{index ? ', ' : ''}
                            <button type="button" className="sd-link" onClick={() => setTeacherOpen(teacher.id)}><strong>{nameOf(teacher)}</strong></button>
                          </Fragment>
                        )) : t('No teacher', 'ஆசிரியர் இல்லை')}</span>
                        <span className={entry.lessons ? '' : 'sd-muted'}>{t(`${entry.lessons} ${entry.lessons === 1 ? 'lesson' : 'lessons'}`, `${entry.lessons} பாடங்கள்`)}</span>
                      </li>
                    ))}
                  </ul>
                  <footer>
                    <button type="button" className="sd-button" onClick={() => showClass(item.id)}>{t('Students', 'மாணவர்கள்')}<ChevronRight size={15} /></button>
                    <button type="button" className="sd-button" onClick={() => showGrade(item.grade)}>{t('Lessons', 'பாடங்கள்')}<ChevronRight size={15} /></button>
                  </footer>
                </article>
              )
            })}
          </div>
        )}

        {tab === 'teachers' && (
          <>
            <div className="sd-toolbar">
              <p>{t('Add a teacher, or select one to see their classes and lessons. Remove a teacher who has left the school.',
                'ஆசிரியரைச் சேருங்கள், அல்லது ஒருவரைத் தேர்ந்தெடுத்து அவரது வகுப்புகளையும் பாடங்களையும் பாருங்கள். பள்ளியை விட்டுச் சென்ற ஆசிரியரை நீக்குங்கள்.')}</p>
              <span className="sd-filter-actions">
                <button type="button" className="sd-button" onClick={() => setImporting('teacher')}><FileUp size={15} />{t('Add from a file', 'கோப்பிலிருந்து சேர்')}</button>
                <button type="button" className="sd-button sd-primary" onClick={() => setAdding('teacher')}><UserPlus size={15} />{t('Add teacher', 'ஆசிரியரைச் சேர்')}</button>
              </span>
            </div>
            <section className="sd-assign" aria-labelledby="sd-assign-title">
              <div className="sd-assign-head">
                <h3 id="sd-assign-title">{t('Who teaches each class', 'ஒவ்வொரு வகுப்புக்கும் யார் கற்பிக்கிறார்கள்')}</h3>
                <p>{t('Each class, its class teacher, and the teacher of every subject. Select a teacher to see their classes and lessons.',
                  'ஒவ்வொரு வகுப்பும், அதன் வகுப்பாசிரியரும், ஒவ்வொரு பாடப்பிரிவின் ஆசிரியரும். ஒரு ஆசிரியரைத் தேர்ந்தெடுத்து அவரது வகுப்புகளையும் பாடங்களையும் பாருங்கள்.')}</p>
              </div>
              <div className="sd-table-wrap">
                <table className="sd-table sd-grid">
                  <caption className="sd-hidden">{t('Teachers by class and subject', 'வகுப்பு, பாடப்பிரிவு வாரியாக ஆசிரியர்கள்')}</caption>
                  <thead><tr><th scope="col">{t('Class', 'வகுப்பு')}</th>{subjectIds.map((id) => <th key={id} scope="col">{subjectName(id, tamil)}</th>)}</tr></thead>
                  <tbody>
                    {classes.map((item) => {
                      const lead = teachers.find((teacher) => teacher.classTeacherOf === item.id)
                      return (
                        <tr key={item.id}>
                          <th scope="row"><strong>{classLabel(item, tamil)}</strong><small>{lead ? t('Class teacher: ', 'வகுப்பாசிரியர்: ') + nameOf(lead) : t('No class teacher', 'வகுப்பாசிரியர் இல்லை')}</small></th>
                          {subjectIds.map((id) => {
                            const assigned = teachers.filter((teacher) => teacher.subjects.includes(id) && teacher.classIds.includes(item.id))
                            return (
                              <td key={id}>
                                {assigned.length ? assigned.map((teacher) => (
                                  <button key={teacher.id} type="button" className="sd-link" onClick={() => setTeacherOpen(teacher.id)}><strong>{nameOf(teacher)}</strong></button>
                                )) : <span className="sd-muted">{t('Not assigned', 'யாரும் இல்லை')}</span>}
                              </td>
                            )
                          })}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>
            <div className="sd-table-wrap">
              <table className="sd-table sd-clickable sd-teachers">
                <caption className="sd-hidden">{t('Teachers', 'ஆசிரியர்கள்')}</caption>
                <thead><tr><th scope="col">{t('Teacher', 'ஆசிரியர்')}</th><th scope="col">{t('Subjects', 'பாடப்பிரிவுகள்')}</th><th scope="col">{t('Classes', 'வகுப்புகள்')}</th><th scope="col">{t('Lessons', 'பாடங்கள்')}</th><th scope="col">{t('Students reached', 'சென்றடைந்த மாணவர்கள்')}</th><th scope="col">{t('Questions', 'கேள்விகள்')}</th><th scope="col">{t('Last upload', 'கடைசிப் பதிவேற்றம்')}</th><th scope="col"><span className="sd-hidden">{t('Edit or remove', 'திருத்து அல்லது நீக்கு')}</span></th></tr></thead>
                <tbody>
                  {teachers.map((teacher) => {
                    const stats = view.teacherStats(teacher)
                    return (
                      <tr key={teacher.id}>
                        <th scope="row">
                          <button type="button" className="sd-person sd-link" onClick={() => setTeacherOpen(teacher.id)} aria-label={t(`${teacher.name}, details`, `${teacher.nameTa}, விவரங்கள்`)}>
                            <Avatar person={teacher} /><span><strong>{nameOf(teacher)}</strong><small>+91 {formatPhone(teacher.phone)}</small></span>
                          </button>
                        </th>
                        <td>{teacher.subjects.map((id) => subjectName(id, tamil)).join(', ')}</td>
                        <td>
                          <span className="sd-tags">
                            {teacher.classIds.map((id) => (
                              <span key={id} className={'sd-tag' + (teacher.classTeacherOf === id ? ' sd-tag-lead' : '')}>
                                {classById(id)?.grade ?? id}{teacher.classTeacherOf === id ? t(' · class teacher', ' · வகுப்பாசிரியர்') : ''}
                              </span>
                            ))}
                          </span>
                        </td>
                        <td>{t(`${stats.published} published`, `${stats.published} வெளியிட்டவை`)}{stats.drafts ? t(` · ${stats.drafts} ${stats.drafts === 1 ? 'draft' : 'drafts'}`, ` · ${stats.drafts} வரைவுகள்`) : ''}</td>
                        <td>{stats.reached}</td>
                        <td>{stats.questions}{stats.waiting > 0 && <small className="sd-waiting-count">{t(`${stats.waiting} waiting`, `${stats.waiting} காத்திருப்பு`)}</small>}</td>
                        <td className="sd-wrap">{stats.lastUpload ? ago(stats.lastUpload, view.now, tamil) : <span className="sd-muted">{t('Sample lessons only', 'மாதிரிப் பாடங்கள் மட்டும்')}</span>}</td>
                        <td><span className="sd-row-actions">
                          <button type="button" className="sd-icon" aria-label={t(`Edit ${teacher.name}`, `${teacher.nameTa}: திருத்து`)} title={t('Edit details', 'விவரங்களைத் திருத்து')} onClick={() => setEditing(teacher)}><Pencil size={16} /></button>
                          <button type="button" className="sd-icon sd-remove" aria-label={t(`Remove ${teacher.name}`, `${teacher.nameTa}: நீக்கு`)} title={t('Remove from school', 'பள்ளியிலிருந்து நீக்கு')} onClick={() => setRemoving(teacher)}><Trash2 size={16} /></button>
                        </span></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {!teachers.length && <p className="sd-empty">{t('No teachers yet. Add one to get started.', 'இன்னும் ஆசிரியர்கள் இல்லை. தொடங்க ஒருவரைச் சேருங்கள்.')}</p>}
            </div>
          </>
        )}

        {tab === 'students' && (
          <>
            <div className="sd-filters">
              <div className="sd-chips" role="group" aria-label={t('Class', 'வகுப்பு')}>
                {['all', ...classes.map((item) => item.id)].map((id) => (
                  <button key={id} type="button" aria-pressed={shownClass === id} onClick={() => setClassFilter(id)}>
                    {id === 'all' ? t('All classes', 'எல்லா வகுப்புகளும்') : classLabel(classById(id)!, tamil)}
                  </button>
                ))}
              </div>
              <label className="sd-search"><Search size={16} /><input type="search" value={search} placeholder={t('Search students', 'மாணவர்களைத் தேடுங்கள்')} aria-label={t('Search students', 'மாணவர்களைத் தேடுங்கள்')} onChange={(event) => setSearch(event.target.value)} /></label>
              <span className="sd-filter-actions">
                {shownClass !== 'all' && studentList.some((person) => person.classId === shownClass) && (
                  <button type="button" className="sd-button" onClick={() => setClassPins(shownClass)}><KeyRound size={15} />
                    {t(`New PINs for ${className(shownClass)}`, `${className(shownClass, true)}: புதிய PIN-கள்`)}</button>
                )}
                <button type="button" className="sd-button" onClick={() => setImporting('student')}><FileUp size={15} />{t('Add from a file', 'கோப்பிலிருந்து சேர்')}</button>
                <button type="button" className="sd-button sd-primary" onClick={() => setAdding('student')}><UserPlus size={15} />{t('Add student', 'மாணவரைச் சேர்')}</button>
              </span>
            </div>
            <div className="sd-table-wrap">
              <table className="sd-table sd-clickable sd-students">
                <caption className="sd-hidden">{t('Students', 'மாணவர்கள்')}</caption>
                <thead><tr><th scope="col">{t('Student', 'மாணவர்')}</th><th scope="col">{t('Class', 'வகுப்பு')}</th><th scope="col">{t('Lessons opened', 'திறந்த பாடங்கள்')}</th><th scope="col">{t('Progress', 'முன்னேற்றம்')}</th><th scope="col">{t('Study time', 'படித்த நேரம்')}</th><th scope="col">{t('Questions', 'கேள்விகள்')}</th><th scope="col">{t('Last active', 'கடைசிப் பயன்பாடு')}</th><th scope="col"><span className="sd-hidden">{t('Edit or remove', 'திருத்து அல்லது நீக்கு')}</span></th></tr></thead>
                <tbody>
                  {shownStudents.map((person) => {
                    const stats = view.studentStats.get(person.id)!
                    return (
                      <tr key={person.id}>
                        <th scope="row">
                          <button type="button" className="sd-person sd-link" onClick={() => setStudentOpen(person.id)} aria-label={t(`${person.name}, details`, `${person.nameTa}, விவரங்கள்`)}>
                            <Avatar person={person} /><span><strong>{nameOf(person)}</strong><small>{person.language === 'ta' ? t('Learns in Tamil', 'தமிழில் கற்கிறார்') : t('Learns in English', 'ஆங்கிலத்தில் கற்கிறார்')}</small></span>
                          </button>
                        </th>
                        <td>{className(person.classId, tamil)}</td>
                        <td>{t(`${stats.opened} of ${stats.available.length}`, `${stats.available.length}-இல் ${stats.opened}`)}</td>
                        <td><Progress value={stats.progress} /></td>
                        <td>{duration(stats.timeMs, tamil)}</td>
                        <td>{stats.questions}</td>
                        <td>{ago(stats.lastAt, view.now, tamil)}</td>
                        <td><span className="sd-row-actions">
                          <button type="button" className="sd-icon" aria-label={t(`Edit ${person.name}`, `${person.nameTa}: திருத்து`)} title={t('Edit details', 'விவரங்களைத் திருத்து')} onClick={() => setEditing(person)}><Pencil size={16} /></button>
                          <button type="button" className="sd-icon sd-remove" aria-label={t(`Remove ${person.name}`, `${person.nameTa}: நீக்கு`)} title={t('Remove from school', 'பள்ளியிலிருந்து நீக்கு')} onClick={() => setRemoving(person)}><Trash2 size={16} /></button>
                        </span></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {!shownStudents.length && <p className="sd-empty">{t('No students match.', 'பொருந்தும் மாணவர்கள் இல்லை.')}</p>}
            </div>
          </>
        )}

        {tab === 'lessons' && (
          <>
            <div className="sd-filters">
              <label className="sd-select">{t('Class', 'வகுப்பு')}
                <select value={shownGrade} onChange={(event) => setGradeFilter(event.target.value === 'all' ? 'all' : Number(event.target.value))}>
                  <option value="all">{t('All classes', 'எல்லா வகுப்புகளும்')}</option>
                  {grades.map((grade) => <option key={grade} value={grade}>{gradeName(grade, tamil)}</option>)}
                </select>
              </label>
              <label className="sd-select">{t('Subject', 'பாடப்பிரிவு')}
                <select value={subjectFilter} onChange={(event) => setSubjectFilter(event.target.value as SubjectId | 'all')}>
                  <option value="all">{t('All subjects', 'எல்லாப் பாடப்பிரிவுகளும்')}</option>
                  {subjectIds.map((id) => <option key={id} value={id}>{subjectName(id, tamil)}</option>)}
                </select>
              </label>
              <label className="sd-search"><Search size={16} /><input type="search" value={search} placeholder={t('Search lessons', 'பாடங்களைத் தேடுங்கள்')} aria-label={t('Search lessons', 'பாடங்களைத் தேடுங்கள்')} onChange={(event) => setSearch(event.target.value)} /></label>
            </div>
            <div className="sd-table-wrap">
              <table className="sd-table sd-clickable">
                <caption className="sd-hidden">{t('Lessons', 'பாடங்கள்')}</caption>
                <thead><tr><th scope="col">{t('Lesson', 'பாடம்')}</th><th scope="col">{t('Class', 'வகுப்பு')}</th><th scope="col">{t('Subject', 'பாடப்பிரிவு')}</th><th scope="col">{t('Teacher', 'ஆசிரியர்')}</th><th scope="col">{t('Watched by', 'பார்த்தவர்கள்')}</th><th scope="col">{t('Progress', 'முன்னேற்றம்')}</th><th scope="col">{t('Questions', 'கேள்விகள்')}</th></tr></thead>
                <tbody>
                  {shownLessons.map((item) => {
                    const stats = view.lesson(item)
                    const visible = view.live.includes(item)
                    return (
                      <tr key={item.id}>
                        <th scope="row">
                          <button type="button" className="sd-lesson sd-link" onClick={() => setLessonOpen(item.id)} aria-label={t(`${item.title}, who watched`, `${titleOf(item)}, யார் பார்த்தார்கள்`)}>
                            {item.kind === 'video' ? <Video size={16} /> : <BookOpen size={16} />}
                            <span><strong>{titleOf(item)}</strong>
                              <small>{item.isDemo ? t('Sample lesson', 'மாதிரிப் பாடம்') : item.kind === 'video' ? t('Class video', 'வகுப்பு வீடியோ') : t('Board lesson', 'பலகைப் பாடம்')}{visible ? '' : item.published ? t(' · needs a class and subject', ' · வகுப்பும் பாடப்பிரிவும் தேவை') : t(' · draft', ' · வரைவு')}{item.status && item.status !== 'ready' ? ' · ' + (tamil ? (item.status === 'failed' ? 'தோல்வி' : 'தயாராகிறது') : item.status) : ''}</small></span>
                          </button>
                        </th>
                        <td>{item.grade ? gradeName(item.grade, tamil) : <span className="sd-muted">{t('None', 'இல்லை')}</span>}</td>
                        <td>{item.subjectId ? subjectName(item.subjectId, tamil) : <span className="sd-muted">{t('None', 'இல்லை')}</span>}</td>
                        <td>{teacherName(item.teacherId) ?? <span className="sd-muted">{t('Unknown', 'தெரியவில்லை')}</span>}</td>
                        <td>{visible ? t(`${stats.viewers.length} of ${stats.students.length}`, `${stats.students.length}-இல் ${stats.viewers.length}`) : <span className="sd-muted">{t('Not visible', 'தெரியாது')}</span>}</td>
                        <td>{visible ? <Progress value={stats.progress} /> : '—'}</td>
                        <td>{visible ? stats.questions : '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {!shownLessons.length && <p className="sd-empty">{t('No lessons match.', 'பொருந்தும் பாடங்கள் இல்லை.')}</p>}
            </div>
          </>
        )}
      </div>

      {openStudent && (() => {
        const stats = view.studentStats.get(openStudent.id)!
        const questions = stats.records.flatMap((record) => record.recent.map((entry) => ({ ...entry, lessonId: record.lessonId })))
          .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8)
        return (
          <Sheet title={nameOf(openStudent)} close={() => setStudentOpen(null)}
            subtitle={`${describeAccount(openStudent, tamil)} · +91 ${formatPhone(openStudent.phone)}${openStudent.parentPhone ? ` · ${t('parent', 'பெற்றோர்')} +91 ${formatPhone(openStudent.parentPhone)}` : ''} · ${openStudent.language === 'ta' ? t('learns in Tamil', 'தமிழில் கற்கிறார்') : t('learns in English', 'ஆங்கிலத்தில் கற்கிறார்')}`}>
            <div className="sd-sheet-stats">
              <span><strong>{t(`${stats.opened} of ${stats.available.length}`, `${stats.available.length}-இல் ${stats.opened}`)}</strong>{t('lessons opened', 'திறந்த பாடங்கள்')}</span>
              <span><strong>{percent(stats.progress)}</strong>{t('average progress', 'சராசரி முன்னேற்றம்')}</span>
              <span><strong>{duration(stats.timeMs, tamil)}</strong>{t('study time', 'படித்த நேரம்')}</span>
              <span><strong>{stats.questions}</strong>{t('questions', 'கேள்விகள்')}</span>
            </div>
            <div className="sd-table-wrap">
              <table className="sd-table">
                <caption className="sd-hidden">{t(`Lessons for ${openStudent.name}`, `${openStudent.nameTa}: பாடங்கள்`)}</caption>
                <thead><tr><th scope="col">{t('Lesson', 'பாடம்')}</th><th scope="col">{t('Progress', 'முன்னேற்றம்')}</th><th scope="col">{t('Time', 'நேரம்')}</th><th scope="col">{t('Questions', 'கேள்விகள்')}</th><th scope="col">{t('Last opened', 'கடைசியாகத் திறந்தது')}</th></tr></thead>
                <tbody>
                  {stats.available.map((item) => {
                    const record = view.recordOf(openStudent.id, item.id)
                    return (
                      <tr key={item.id}>
                        <th scope="row"><span className="sd-lesson"><span><strong>{titleOf(item)}</strong><small>{item.subjectId ? subjectName(item.subjectId, tamil) : ''}</small></span></span></th>
                        <td>{record ? <Progress value={completion(record, item.durationMs)} /> : <span className="sd-muted">{t('Not opened', 'திறக்கவில்லை')}</span>}</td>
                        <td>{record ? duration(record.timeMs, tamil) : '—'}</td>
                        <td>{record?.questions ?? 0}</td>
                        <td>{ago(record?.lastAt, view.now, tamil)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <h3 className="sd-sheet-heading">{t('Recent questions', 'சமீபத்திய கேள்விகள்')}</h3>
            {questions.length ? (
              <ul className="sd-questions">
                {questions.map((entry, index) => {
                  const lessonItem = view.lessons.find((item) => item.id === entry.lessonId)
                  return <li key={index}><span lang={/[஀-௿]/u.test(entry.text) ? 'ta' : 'en'}>“{entry.text}”</span><small>{lessonItem ? titleOf(lessonItem) : ''} · {ago(entry.at, view.now, tamil)}</small></li>
                })}
              </ul>
            ) : <p className="sd-muted">{t('No questions yet.', 'இன்னும் கேள்விகள் இல்லை.')}</p>}
            <footer className="sd-sheet-foot">
              <PinState person={openStudent} onReset={() => setPinFor(openStudent)} />
              <button type="button" className="sd-button" onClick={() => setEditing(openStudent)}><Pencil size={15} />{t('Edit details', 'விவரங்களைத் திருத்து')}</button>
              <button type="button" className="sd-button sd-danger-quiet" onClick={() => setRemoving(openStudent)}><Trash2 size={15} />{t('Remove from school', 'பள்ளியிலிருந்து நீக்கு')}</button>
            </footer>
          </Sheet>
        )
      })()}

      {openTeacher && (() => {
        const stats = view.teacherStats(openTeacher)
        const lead = openTeacher.classTeacherOf ? classById(openTeacher.classTeacherOf) : undefined
        const rows = openTeacher.classIds.map((id) => classById(id)).filter((item): item is SchoolClass => Boolean(item))
          .flatMap((item) => openTeacher.subjects.map((subjectId) => ({ item, subjectId, ...view.teaching(openTeacher, item, subjectId) })))
        const own = view.lessons.filter((item) => item.teacherId === openTeacher.id)
          .sort((a, b) => (a.grade ?? 99) - (b.grade ?? 99) || a.title.localeCompare(b.title))
        return (
          <Sheet title={nameOf(openTeacher)} subtitle={`${describeAccount(openTeacher, tamil)} · +91 ${formatPhone(openTeacher.phone)}`} close={() => setTeacherOpen(null)}>
            <div className="sd-sheet-stats">
              <span><strong>{openTeacher.classIds.length}</strong>{openTeacher.classIds.length === 1 ? t('class', 'வகுப்பு') : t('classes', 'வகுப்புகள்')}</span>
              <span><strong>{stats.published}</strong>{t('lessons published', 'வெளியிட்ட பாடங்கள்')}</span>
              <span><strong>{stats.reached}</strong>{t('students reached', 'சென்றடைந்த மாணவர்கள்')}</span>
              <span><strong>{stats.waiting}</strong>{t('questions waiting', 'காத்திருக்கும் கேள்விகள்')}</span>
            </div>
            {lead && <p className="sd-note"><School size={16} />{t(`Class teacher of ${classLabel(lead)}.`, `${lead.grade}ஆம் வகுப்பின் வகுப்பாசிரியர்.`)}</p>}
            <h3 className="sd-sheet-heading">{t('Classes and subjects', 'வகுப்புகளும் பாடப்பிரிவுகளும்')}</h3>
            <div className="sd-table-wrap">
              <table className="sd-table">
                <caption className="sd-hidden">{t(`Classes ${openTeacher.name} teaches`, `${openTeacher.nameTa} கற்பிக்கும் வகுப்புகள்`)}</caption>
                <thead><tr><th scope="col">{t('Class', 'வகுப்பு')}</th><th scope="col">{t('Subject', 'பாடப்பிரிவு')}</th><th scope="col">{t('Students', 'மாணவர்கள்')}</th><th scope="col">{t('Lessons', 'பாடங்கள்')}</th><th scope="col">{t('Watched by', 'பார்த்தவர்கள்')}</th><th scope="col">{t('Questions', 'கேள்விகள்')}</th></tr></thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.item.id + ' ' + row.subjectId}>
                      <th scope="row">{classLabel(row.item, tamil)}</th>
                      <td>{subjectName(row.subjectId, tamil)}</td>
                      <td>{row.members.length}</td>
                      <td>{row.lessons.length}</td>
                      <td>{row.lessons.length ? t(`${row.watched} of ${row.members.length}`, `${row.members.length}-இல் ${row.watched}`) : <span className="sd-muted">{t('No lessons yet', 'இன்னும் பாடங்கள் இல்லை')}</span>}</td>
                      <td>{row.questions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h3 className="sd-sheet-heading">{t('Lessons', 'பாடங்கள்')}</h3>
            {own.length ? (
              <ul className="sd-lesson-list">
                {own.map((item) => (
                  <li key={item.id}>
                    <span>{titleOf(item)}</span>
                    <small>{[item.grade ? gradeName(item.grade, tamil) : t('No class', 'வகுப்பு இல்லை'), item.subjectId ? subjectName(item.subjectId, tamil) : t('No subject', 'பாடப்பிரிவு இல்லை'),
                      view.live.includes(item) ? t('Students can see it', 'மாணவர்களுக்குத் தெரியும்') : item.published ? t('Needs a class and subject', 'வகுப்பும் பாடப்பிரிவும் தேவை') : t('Draft', 'வரைவு')].join(' · ')}</small>
                  </li>
                ))}
              </ul>
            ) : <p className="sd-muted">{t('No lessons yet.', 'இன்னும் பாடங்கள் இல்லை.')}</p>}
            <footer className="sd-sheet-foot">
              <PinState person={openTeacher} onReset={() => setPinFor(openTeacher)} />
              <button type="button" className="sd-button" onClick={() => setEditing(openTeacher)}><Pencil size={15} />{t('Edit details', 'விவரங்களைத் திருத்து')}</button>
              <button type="button" className="sd-button sd-danger-quiet" onClick={() => setRemoving(openTeacher)}><Trash2 size={15} />{t('Remove from school', 'பள்ளியிலிருந்து நீக்கு')}</button>
            </footer>
          </Sheet>
        )
      })()}

      {openLesson && (() => {
        const stats = view.lesson(openLesson)
        const visible = view.live.includes(openLesson)
        const map = report?.maps?.find((item) => item.lessonId === openLesson.id)
        const questions = stats.viewers.flatMap((record) => record.recent.map((entry) => ({ ...entry, studentId: record.studentId })))
          .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8)
        const teacher = teacherName(openLesson.teacherId)
        return (
          <Sheet title={titleOf(openLesson)} close={() => setLessonOpen(null)}
            subtitle={[openLesson.subjectId ? subjectName(openLesson.subjectId, tamil) : t('No subject', 'பாடப்பிரிவு இல்லை'), openLesson.grade ? gradeName(openLesson.grade, tamil) : t('No class', 'வகுப்பு இல்லை'), teacher].filter(Boolean).join(' · ')}>
            {!visible ? (
              <p className="sd-note"><Info size={16} />{t('Students cannot see this lesson yet. ', 'மாணவர்களுக்கு இந்தப் பாடம் இன்னும் தெரியாது. ')}{openLesson.published
                ? t('Its teacher needs to choose a class and a subject.', 'அதன் ஆசிரியர் வகுப்பையும் பாடப்பிரிவையும் தேர்ந்தெடுக்க வேண்டும்.') : t('It is still a draft.', 'இது இன்னும் வரைவாகவே உள்ளது.')}</p>
            ) : (
              <>
                <div className="sd-sheet-stats">
                  <span><strong>{t(`${stats.viewers.length} of ${stats.students.length}`, `${stats.students.length}-இல் ${stats.viewers.length}`)}</strong>{t('students watched', 'பார்த்த மாணவர்கள்')}</span>
                  <span><strong>{percent(stats.progress)}</strong>{t('average progress', 'சராசரி முன்னேற்றம்')}</span>
                  <span><strong>{stats.questions}</strong>{t('questions', 'கேள்விகள்')}</span>
                  <span><strong>{stats.notStarted.length}</strong>{t('not started', 'தொடங்காதவர்கள்')}</span>
                </div>
                {stats.notStarted.length > 0 && (
                  <p className="sd-waiting"><Clock3 size={15} />{t('Not started yet: ', 'இன்னும் தொடங்காதவர்கள்: ')}{stats.notStarted.map((person) => nameOf(person)).join(', ')}</p>
                )}
                {map && (
                  <>
                    <h3 className="sd-sheet-heading">{t('Where the class got lost', 'வகுப்பு எங்கே தடுமாறியது')}</h3>
                    <QuestionMapView key={map.placed} map={map} lesson={openLesson} title={titleOf(openLesson)} audience="principal" />
                  </>
                )}
                <div className="sd-table-wrap">
                  <table className="sd-table">
                    <caption className="sd-hidden">{t(`Who watched ${openLesson.title}`, `${titleOf(openLesson)}: யார் பார்த்தார்கள்`)}</caption>
                    <thead><tr><th scope="col">{t('Student', 'மாணவர்')}</th><th scope="col">{t('Class', 'வகுப்பு')}</th><th scope="col">{t('Progress', 'முன்னேற்றம்')}</th><th scope="col">{t('Time', 'நேரம்')}</th><th scope="col">{t('Questions', 'கேள்விகள்')}</th><th scope="col">{t('Last opened', 'கடைசியாகத் திறந்தது')}</th></tr></thead>
                    <tbody>
                      {stats.students.map((person) => {
                        const record = view.recordOf(person.id, openLesson.id)
                        return (
                          <tr key={person.id}>
                            <th scope="row"><span className="sd-person"><Avatar person={person} /><strong>{nameOf(person)}</strong></span></th>
                            <td>{className(person.classId, tamil)}</td>
                            <td>{record ? <Progress value={completion(record, openLesson.durationMs)} /> : <span className="sd-muted">{t('Not started', 'தொடங்கவில்லை')}</span>}</td>
                            <td>{record ? duration(record.timeMs, tamil) : '—'}</td>
                            <td>{record?.questions ?? 0}</td>
                            <td>{ago(record?.lastAt, view.now, tamil)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <h3 className="sd-sheet-heading">{t('What students asked', 'மாணவர்கள் கேட்டவை')}</h3>
                {questions.length ? (
                  <ul className="sd-questions">
                    {questions.map((entry, index) => {
                      const asker = personById(entry.studentId)
                      return <li key={index}><span lang={/[஀-௿]/u.test(entry.text) ? 'ta' : 'en'}>“{entry.text}”</span><small>{asker ? nameOf(asker) : ''} · {ago(entry.at, view.now, tamil)}</small></li>
                    })}
                  </ul>
                ) : <p className="sd-muted">{t('No questions yet.', 'இன்னும் கேள்விகள் இல்லை.')}</p>}
                <button type="button" className="sd-button" onClick={() => onOpenLesson(openLesson.id)}><Eye size={15} />{t('Open the lesson', 'பாடத்தைத் திற')}</button>
              </>
            )}
          </Sheet>
        )
      })()}

      {adding && <PersonForm role={adding} teachers={teachers} close={() => setAdding(null)} onSaved={added} />}
      {editing && <PersonForm key={editing.id} role={editing.role} person={editing} teachers={teachers} close={() => setEditing(null)} onSaved={saved} />}
      {removing && <ConfirmRemove person={removing} close={() => setRemoving(null)} onRemoved={removed} />}
      {pinFor && <ConfirmPin key={pinFor.id} person={pinFor} close={() => setPinFor(null)} onIssued={pinIssued} />}
      {issued && <PinSlip key={issued.issued.person.id + issued.issued.pin} issued={issued.issued} added={issued.added} close={() => setIssued(null)} />}
      {importing && (
        <ImportPeople role={importing} close={() => setImporting(null)} onAdded={(added, left) => {
          const students = importing === 'student'
          setImporting(null)
          setSearch('')
          if (students) setClassFilter('all')
          setPinSheet({
            title: students ? t(`${added.length} ${added.length === 1 ? 'student' : 'students'} added`, `${added.length} மாணவர்கள் சேர்க்கப்பட்டனர்`)
              : t(`${added.length} ${added.length === 1 ? 'teacher' : 'teachers'} added`, `${added.length} ஆசிரியர்கள் சேர்க்கப்பட்டனர்`),
            subtitle: left ? t(`${left} ${left === 1 ? 'row was' : 'rows were'} not added.`, `${left} வரிசைகள் சேர்க்கப்படவில்லை.`) : t('Everyone in the file was added.', 'கோப்பில் இருந்த அனைவரும் சேர்க்கப்பட்டனர்.'),
            issued: added,
          })
          setNotice(students ? t(`Added ${added.length} ${added.length === 1 ? 'student' : 'students'} from the file.`, `கோப்பிலிருந்து ${added.length} மாணவர்கள் சேர்க்கப்பட்டனர்.`)
            : t(`Added ${added.length} ${added.length === 1 ? 'teacher' : 'teachers'} from the file.`, `கோப்பிலிருந்து ${added.length} ஆசிரியர்கள் சேர்க்கப்பட்டனர்.`))
          load()
        }} />
      )}
      {classPins && (
        <ConfirmClassPins classId={classPins} students={studentList.filter((person) => person.classId === classPins)} close={() => setClassPins(null)} onIssued={(next) => {
          setPinSheet({
            title: t(`New PINs for ${className(classPins)}`, `${className(classPins, true)}: புதிய PIN-கள்`),
            subtitle: t('The old PINs no longer work.', 'பழைய PIN-கள் இனி வேலை செய்யாது.'),
            issued: next,
          })
          setNotice(t(`Every student in ${className(classPins)} has a new PIN.`, `${className(classPins, true)} மாணவர்கள் அனைவருக்கும் புதிய PIN தரப்பட்டது.`))
          setClassPins(null)
          load()
        }} />
      )}
      {pinSheet && <PinSheet title={pinSheet.title} subtitle={pinSheet.subtitle} issued={pinSheet.issued} close={() => setPinSheet(null)} />}
    </section>
  )
}
