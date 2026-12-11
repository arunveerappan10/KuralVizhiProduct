import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  AlertTriangle, BookOpen, Check, CheckCircle2, ChevronRight, Clock3, Copy, Eye, GraduationCap, Info, KeyRound, LoaderCircle,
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
/** "Class 7", or "No class" for a student whose class the school no longer has. */
const className = (id: string) => {
  const item = classById(id)
  return item ? classLabel(item) : 'No class'
}

function duration(ms: number): string {
  const minutes = Math.round(ms / 60000)
  if (ms <= 0) return '0 min'
  if (minutes < 1) return 'under 1 min'
  if (minutes < 60) return minutes + ' min'
  return Math.floor(minutes / 60) + ' h ' + (minutes % 60) + ' min'
}

const relativeFormat = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const dateFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
function ago(iso: string | undefined, now: number): string {
  if (!iso) return 'Never'
  const elapsed = Date.parse(iso) - now
  const hours = Math.round(elapsed / (60 * 60 * 1000))
  if (Math.abs(hours) < 1) return 'Just now'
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

/** A modal panel. A form keeps it open when the backdrop is clicked, so typing is never lost. */
function Sheet({ title, subtitle, close, children, form = false }: { title: string; subtitle: string; close: () => void; children: ReactNode; form?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = ref.current
    element?.showModal()
    return () => element?.close()
  }, [])
  return (
    <dialog ref={ref} className={'sd-sheet' + (form ? ' sd-sheet-form' : '')} aria-label={title} onCancel={(event) => { event.preventDefault(); close() }}
      onClick={(event) => { if (!form && event.target === ref.current) close() }}>
      <div className="sd-sheet-inner">
        <header>
          <div><h2>{title}</h2><p>{subtitle}</p></div>
          <button type="button" className="sd-icon" onClick={close} aria-label="Close"><X size={19} /></button>
        </header>
        {children}
      </div>
    </dialog>
  )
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
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const digits = phone.replace(/\D/g, '').replace(/^(?:91|0)(?=\d{10}$)/, '')
  const validPhone = /^[6-9]\d{9}$/.test(digits)
  const currentLead = lead ? teachers.find((item) => item.classTeacherOf === lead && item.id !== person?.id) : undefined
  const untaught = !teacher && classId && !teachers.some((item) => item.classIds.includes(classId)) ? classById(classId) : undefined
  const toggle = <T,>(list: T[], value: T, on: boolean) => (on ? [...list, value] : list.filter((item) => item !== value))

  async function submit(event: FormEvent) {
    event.preventDefault()
    const problem = name.trim().length < 2 ? 'Enter the full name.'
      : !validPhone ? 'Enter a 10-digit mobile number that starts with 6, 7, 8 or 9.'
        : teacher && !subjects.length ? 'Choose at least one subject.'
          : teacher && !classIds.length ? 'Choose at least one class.'
            : !teacher && !classId ? 'Choose the student’s class.' : ''
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError('')
    const details: NewPerson = teacher
      ? { role: 'teacher', name, nameTa, phone: digits, language, subjects, classIds, ...(lead ? { classTeacherOf: lead } : {}) }
      : { role: 'student', name, nameTa, phone: digits, language, classId }
    try {
      if (person) onSaved(await updatePerson(person.id, details))
      else {
        const issued = await addPerson(details)
        onSaved(issued.person, issued.pin)
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : person ? 'The changes could not be saved.' : 'This person could not be added.')
      setBusy(false)
    }
  }

  const title = person ? `Edit ${person.name}` : teacher ? 'Add a teacher' : 'Add a student'
  const subtitle = person
    ? teacher ? 'Change their details, subjects and classes. Their lessons stay theirs.' : 'Change their details or class. Their study history and questions stay with them.'
    : teacher ? 'They sign in with their mobile number and a PIN from you, and teach the subjects and classes you choose.'
      : 'They sign in with their mobile number and a PIN from you, and see the published lessons for their class.'
  return (
    <Sheet form title={title} subtitle={subtitle} close={close}>
      <form className="sd-form" onSubmit={submit} noValidate>
        <div className="sd-form-grid">
          <label>Full name<input value={name} maxLength={60} autoFocus autoComplete="off" onChange={(event) => setName(event.target.value)} /></label>
          <label><span>Name in Tamil <span className="sd-optional">(optional)</span></span><input lang="ta" value={nameTa} maxLength={60} autoComplete="off" onChange={(event) => setNameTa(event.target.value)} /></label>
          <label>Mobile number
            <span className="sd-phone"><span aria-hidden="true">+91</span><input inputMode="numeric" autoComplete="off" value={phone} maxLength={14} placeholder="98765 43210" onChange={(event) => setPhone(event.target.value)} /></span>
          </label>
          <label>{teacher ? 'Teaches in' : 'Learns in'}
            <select value={language} onChange={(event) => setLanguage(event.target.value as Language)}>
              <option value="en">English</option>
              <option value="ta">Tamil · தமிழ்</option>
            </select>
          </label>
          {!teacher && (
            <label>Class
              <select value={classId} onChange={(event) => setClassId(event.target.value)}>
                <option value="" disabled>Choose a class</option>
                {allClasses.map((item) => <option key={item.id} value={item.id}>{classLabel(item)}</option>)}
              </select>
            </label>
          )}
        </div>
        {teacher && (
          <>
            <fieldset className="sd-choices">
              <legend>Subjects</legend>
              {subjectIds.map((id) => (
                <label key={id} className="sd-check"><input type="checkbox" checked={subjects.includes(id)}
                  onChange={(event) => setSubjects(toggle(subjects, id, event.target.checked))} />{subjectName(id)}</label>
              ))}
            </fieldset>
            <fieldset className="sd-choices">
              <legend>Classes</legend>
              {allClasses.map((item) => (
                <label key={item.id} className="sd-check"><input type="checkbox" checked={classIds.includes(item.id)} onChange={(event) => {
                  setClassIds(toggle(classIds, item.id, event.target.checked))
                  if (!event.target.checked && lead === item.id) setLead('')
                }} />{classLabel(item)}</label>
              ))}
            </fieldset>
            <label className="sd-lead">Class teacher of
              <select value={lead} disabled={!classIds.length} onChange={(event) => setLead(event.target.value)}>
                <option value="">None</option>
                {allClasses.filter((item) => classIds.includes(item.id)).map((item) => <option key={item.id} value={item.id}>{classLabel(item)}</option>)}
              </select>
            </label>
            {currentLead && (
              <p className="sd-form-note"><Info size={15} />
                {currentLead.name} is the class teacher of {className(lead)} now. {person ? person.name : 'The new teacher'} takes over.
              </p>
            )}
          </>
        )}
        {untaught && (
          <p className="sd-form-note"><Info size={15} />
            No teacher teaches {classLabel(untaught)} yet. Add its teachers on the Teachers tab too, so that its students get lessons and answers to their questions.
          </p>
        )}
        {person && validPhone && digits !== person.phone && (
          <p className="sd-form-note"><Info size={15} />
            From now on, {person.name} signs in with +91 {formatPhone(digits)} and {person.pinIssuedAt ? 'the same PIN' : `the demo PIN ${demoPin}`}.
          </p>
        )}
        {!person && (
          <p className="sd-form-note"><Info size={15} />
            When you add them, KuralVizhi makes their sign-in PIN and shows it to you once, to give to them{teacher ? '' : ' or a parent'}. No SMS is needed.
          </p>
        )}
        {error && <p className="sd-error" role="alert">{error}</p>}
        <div className="sd-form-actions">
          <button type="button" className="sd-button" onClick={close} disabled={busy}>Cancel</button>
          <button className="sd-button sd-primary" disabled={busy}>
            {busy ? <LoaderCircle size={15} className="sd-spin" /> : person ? <Save size={15} /> : <UserPlus size={15} />}
            {person ? 'Save changes' : teacher ? 'Add teacher' : 'Add student'}
          </button>
        </div>
      </form>
    </Sheet>
  )
}

/** Confirms removing a teacher or a student, and says what happens to their work. */
function ConfirmRemove({ person, close, onRemoved }: { person: Teacher | Student; close: () => void; onRemoved: (person: Account) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lead = person.role === 'teacher' && person.classTeacherOf ? classById(person.classTeacherOf) : undefined
  return (
    <Sheet form title={`Remove ${person.name}?`} subtitle={describeAccount(person)} close={() => { if (!busy) close() }}>
      <div className="sd-confirm">
        <p>{person.name} will no longer be able to sign in. If they are signed in now, they are signed out.</p>
        {person.role === 'student'
          ? <p>Their study history and their questions to teachers are deleted. This cannot be undone.</p>
          : <p>Their lessons and class videos stay with the school, and other teachers of {person.subjects.map((id) => subjectName(id)).join(', ')} can still change them.
            {lead ? ` ${classLabel(lead)} will need a new class teacher.` : ''}</p>}
        {error && <p className="sd-error" role="alert">{error}</p>}
        <div className="sd-form-actions">
          <button type="button" className="sd-button" onClick={close} disabled={busy}>Cancel</button>
          <button type="button" className="sd-button sd-danger" disabled={busy} onClick={async () => {
            setBusy(true)
            setError('')
            try {
              await removePerson(person.id)
              onRemoved(person)
            } catch (problem) {
              setError(problem instanceof Error ? problem.message : 'This person could not be removed.')
              setBusy(false)
            }
          }}>{busy ? <LoaderCircle size={15} className="sd-spin" /> : <Trash2 size={15} />}Remove {person.role}</button>
        </div>
      </div>
    </Sheet>
  )
}

/** The sign-in page for the person's role on this site. */
const signInAddress = (person: Account) => `${window.location.origin}/#/login/${person.role === 'admin' ? 'principal' : person.role}`

/** The message that goes with a new PIN, in the language the person uses. */
function pinMessage(person: Account, pin: string): string {
  const address = signInAddress(person)
  return person.language === 'ta'
    ? `${demoSchool.nameTa}\n${person.nameTa} (${describeAccount(person, true)}) குரல்விழியில் உள்நுழைய: ${address} திறந்து, கைபேசி எண் ${formatPhone(person.phone)}, PIN ${pin} உள்ளிடுங்கள்.\n`
      + 'இந்த PIN-ஐ யாரிடமும் பகிர வேண்டாம். மறந்துவிட்டால், தலைமை ஆசிரியரிடம் புதிய PIN கேளுங்கள்.'
    : `${demoSchool.name}\nTo sign in to KuralVizhi, ${person.name} (${describeAccount(person)}) opens ${address} and enters the mobile number ${formatPhone(person.phone)} and the PIN ${pin}.\n`
      + 'Keep this PIN private. If it is forgotten, ask the principal for a new one.'
}

/** A new PIN, shown once, to give to the person on a printed slip or in a message. */
function PinSlip({ issued, added, close }: { issued: IssuedPin; added: boolean; close: () => void }) {
  const { person, pin } = issued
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
    <Sheet form title={added ? `${person.name} can sign in now` : `New PIN for ${person.name}`} subtitle={`${describeAccount(person)} · +91 ${formatPhone(person.phone)}`} close={close}>
      <section className="sd-slip" aria-label="Sign-in slip">
        <p className="sd-slip-school">{demoSchool.name}</p>
        <p className="sd-slip-name"><strong>{person.name}</strong>{describeAccount(person)}</p>
        <dl>
          <div><dt>Mobile number</dt><dd>+91 {formatPhone(person.phone)}</dd></div>
          <div><dt>PIN</dt><dd className="sd-pin">{pin}</dd></div>
          <div><dt>Sign in at</dt><dd>{signInAddress(person)}</dd></div>
        </dl>
        <p className="sd-slip-foot">Keep this PIN private. If it is forgotten, ask the principal for a new one.</p>
      </section>
      <p className="sd-form-note"><Info size={15} />
        This PIN is shown only now. Give it to {person.name}{person.role === 'student' ? ' or a parent' : ''} on paper or in a message.
        If it is lost, select Reset PIN in their panel for a new one.
      </p>
      {copied === 'failed' && (
        <label className="sd-copy-fallback">This browser cannot copy here. Select the message and copy it:
          <textarea readOnly rows={4} value={message} autoFocus onFocus={(event) => event.currentTarget.select()} />
        </label>
      )}
      <div className="sd-form-actions">
        <button type="button" className="sd-button" onClick={() => void copy()}>
          {copied === 'done' ? <Check size={15} /> : <Copy size={15} />}{copied === 'done' ? 'Message copied' : `Copy as a message${person.language === 'ta' ? ' in Tamil' : ''}`}
        </button>
        <button type="button" className="sd-button" onClick={() => window.print()}><Printer size={15} />Print slip</button>
        <button type="button" className="sd-button sd-primary" onClick={close}>Done</button>
      </div>
    </Sheet>
  )
}

/** Confirms giving a teacher or student a new PIN, which signs them out everywhere. */
function ConfirmPin({ person, close, onIssued }: { person: Teacher | Student; close: () => void; onIssued: (issued: IssuedPin) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const own = Boolean(person.pinIssuedAt)
  return (
    <Sheet form title={own ? `Reset ${person.name}’s PIN?` : `Give ${person.name} their own PIN?`} subtitle={describeAccount(person)} close={() => { if (!busy) close() }}>
      <div className="sd-confirm">
        <p>{own
          ? 'KuralVizhi makes a new six-digit PIN and shows it to you once. The old PIN stops working.'
          : `${person.name} signs in with the demo PIN ${demoPin} now. KuralVizhi makes a PIN of their own and shows it to you once, and the demo PIN stops working for them.${person.featured ? ' They are no longer offered as a demo account on the sign-in page.' : ''}`}</p>
        <p>If {person.name} is signed in anywhere, they are signed out, and sign in again with the new PIN.</p>
        {error && <p className="sd-error" role="alert">{error}</p>}
        <div className="sd-form-actions">
          <button type="button" className="sd-button" onClick={close} disabled={busy}>Cancel</button>
          <button type="button" className="sd-button sd-primary" disabled={busy} onClick={async () => {
            setBusy(true)
            setError('')
            try {
              onIssued(await resetPin(person.id))
            } catch (problem) {
              setError(problem instanceof Error ? problem.message : 'A new PIN could not be made.')
              setBusy(false)
            }
          }}>{busy ? <LoaderCircle size={15} className="sd-spin" /> : <KeyRound size={15} />}{own ? 'Reset PIN' : 'Give their own PIN'}</button>
        </div>
      </div>
    </Sheet>
  )
}

/** How a teacher or student signs in, at the foot of their panel. */
function PinState({ person, onReset }: { person: Teacher | Student; onReset: () => void }) {
  return (
    <>
      <p className="sd-pin-state"><KeyRound size={15} />
        {person.pinIssuedAt ? `Own PIN, given ${dateFormat.format(new Date(person.pinIssuedAt))}` : `Demo PIN ${demoPin}`}
      </p>
      <button type="button" className="sd-button" onClick={onReset}><KeyRound size={15} />{person.pinIssuedAt ? 'Reset PIN' : 'Give their own PIN'}</button>
    </>
  )
}

/** The principal's view of the school: classes, teachers, students, and who has watched each lesson. */
export default function SchoolDashboard({ account, onOpenLesson }: { account: Principal; onOpenLesson: (id: string) => void }) {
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
      .catch((problem) => setError(problem instanceof Error ? problem.message : 'The school report could not be loaded.'))
      .finally(() => setLoading(false))
  }
  useEffect(load, [])

  const teachers = useMemo(() => (people ?? []).filter(isTeacher), [people])
  const studentList = useMemo(() => (people ?? []).filter(isStudent), [people])
  // A class is part of the school while a student is in it or a teacher teaches it.
  const classes = useMemo(() => classesIn(people ?? []), [people])
  const personById = (id: string) => people?.find((person) => person.id === id)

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
      insights.push({ tone: 'warn', text: `${classList(withoutLessons)} ${withoutLessons.length === 1 ? 'has' : 'have'} no published lessons yet.` })
    }
    const withoutTeachers = classes.filter((item) => !teachers.some((teacher) => teacher.classIds.includes(item.id)))
    if (withoutTeachers.length) {
      insights.push({ tone: 'warn', text: `${classList(withoutTeachers)} ${withoutTeachers.length === 1 ? 'has' : 'have'} no teachers yet, so ${withoutTeachers.length === 1 ? 'its' : 'their'} students’ questions cannot reach a teacher.` })
    }
    const unassigned = waiting.filter((doubt) => !doubt.teachers.length).length
    if (waiting.length) insights.push({ tone: 'info', text: `${plural(waiting.length, 'student question is', 'student questions are')} waiting for a teacher’s answer.` })
    if (unassigned) insights.push({ tone: 'warn', text: `${plural(unassigned, 'question has', 'questions have')} no teacher to answer, because nobody teaches that subject in the student’s class.` })
    const gaps = live.map((item) => ({ item, stats: lesson(item) })).filter(({ stats }) => stats.notStarted.length)
      .sort((a, b) => b.stats.notStarted.length / b.stats.students.length - a.stats.notStarted.length / a.stats.students.length)
    for (const { item, stats } of gaps.slice(0, 2)) {
      insights.push({ tone: 'warn', text: `${stats.notStarted.length} of ${stats.students.length} students in ${gradeName(item.grade!)} have not opened “${item.title}”.` })
    }
    const unfiled = lessons.filter((item) => !item.isDemo && (!item.subjectId || item.grade === undefined)).length
    if (unfiled) insights.push({ tone: 'info', text: `${unfiled} ${unfiled === 1 ? 'lesson has' : 'lessons have'} no class or subject yet, so students cannot see ${unfiled === 1 ? 'it' : 'them'}.` })
    const best = classes.map((item) => ({ item, progress: classStats(item).progress })).sort((a, b) => b.progress - a.progress)[0]
    if (best && best.progress > 0) insights.push({ tone: 'good', text: `${classLabel(best.item)} has the highest average progress: ${percent(best.progress)}.` })
    return {
      now, lessons, live, recordOf, studentStats, lesson, classStats, teacherStats, teaching, insights, waiting: waiting.length,
      sample: report.activity.some((record) => record.sample),
      active: studentList.filter((person) => studentStats.get(person.id)!.activeThisWeek).length,
      questions: sum(report.activity.filter((record) => live.some((item) => item.id === record.lessonId)).map((record) => record.questions)),
      progress: mean(studentList.map((person) => studentStats.get(person.id)!.progress)),
    }
  }, [report, people, doubts, teachers, studentList, classes])

  if (loading && !view) return <div className="sd-state" role="status"><LoaderCircle size={22} className="sd-spin" />Loading the school report…</div>
  if (error && !view) {
    return (
      <div className="sd-state" role="alert">
        <AlertTriangle size={22} />{error}
        <button type="button" className="sd-button" onClick={load}><RefreshCw size={15} />Try again</button>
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
    && (!term || item.title.toLocaleLowerCase().includes(term)))
    .sort((a, b) => (a.grade ?? 99) - (b.grade ?? 99) || a.title.localeCompare(b.title))
  const tabs: { id: Tab; label: string; Icon: typeof School; count: number }[] = [
    { id: 'classes', label: 'Classes', Icon: School, count: classes.length },
    { id: 'teachers', label: 'Teachers', Icon: Presentation, count: teachers.length },
    { id: 'students', label: 'Students', Icon: GraduationCap, count: studentList.length },
    { id: 'lessons', label: 'Lessons', Icon: BookOpen, count: view.lessons.length },
  ]
  const openStudent = studentOpen ? studentList.find((person) => person.id === studentOpen) : undefined
  const openTeacher = teacherOpen ? teachers.find((teacher) => teacher.id === teacherOpen) : undefined
  const openLesson = lessonOpen ? view.lessons.find((item) => item.id === lessonOpen) : undefined
  const showClass = (id: string) => { setClassFilter(id); setSearch(''); setTab('students') }
  const showGrade = (grade: number) => { setGradeFilter(grade); setSubjectFilter('all'); setSearch(''); setTab('lessons') }
  const firstName = account.name.split(' ')[0]
  const teacherName = (id: string | undefined) => (id ? personById(id)?.name ?? 'Former teacher' : undefined)

  function added(person: Account, pin?: string) {
    setAdding(null)
    setSearch('')
    if (person.role === 'student') setClassFilter('all')
    setNotice(`Added ${person.name}${person.role === 'student' ? ' to ' + className(person.classId) : ''}. They sign in with +91 ${formatPhone(person.phone)} and the PIN you were shown.`)
    if (pin) setIssued({ issued: { person, pin }, added: true })
    load()
  }

  function pinIssued(next: IssuedPin) {
    setPinFor(null)
    setIssued({ issued: next, added: false })
    setNotice(`${next.person.name} has a new PIN. The old one no longer works.`)
    load()
  }

  function saved(person: Account) {
    setEditing(null)
    setNotice(`Saved the changes to ${person.name}.`)
    load()
  }

  function removed(person: Account) {
    setRemoving(null)
    setStudentOpen(null)
    setTeacherOpen(null)
    setNotice(`Removed ${person.name} from the school.`)
    load()
  }

  return (
    <section className="sd-page" aria-labelledby="sd-title">
      <header className="sd-head">
        <div>
          <span className="sd-kicker"><School size={14} />{demoSchool.name}</span>
          <h1 id="sd-title">School dashboard</h1>
          <p>Welcome, {firstName}. Every class, teacher and student, and who has watched each lesson.</p>
        </div>
        <button type="button" className="sd-button" onClick={load} disabled={loading}><RefreshCw size={15} className={loading ? 'sd-spin' : ''} />Refresh</button>
      </header>
      {view.sample && (
        <p className="sd-note"><Info size={16} />The demo school starts with sample viewing history for its sample lessons. Real use by students replaces it.</p>
      )}
      {notice && (
        <p className="sd-notice" role="status"><CheckCircle2 size={16} /><span>{notice}</span>
          <button type="button" className="sd-icon" aria-label="Dismiss" onClick={() => setNotice('')}><X size={16} /></button>
        </p>
      )}

      <div className="sd-tiles">
        <div className="sd-tile"><Users size={18} /><strong>{studentList.length}</strong><span>Students</span><small>{view.active} active in the last 7 days</small></div>
        <div className="sd-tile"><Presentation size={18} /><strong>{teachers.length}</strong><span>Teachers</span><small>{new Set(teachers.flatMap((teacher) => teacher.subjects)).size} subjects</small></div>
        <div className="sd-tile"><School size={18} /><strong>{classes.length}</strong><span>Classes</span>
          <small>{classes.length ? classes.map((item) => item.grade).join(', ') : 'None yet'}</small></div>
        <div className="sd-tile"><BookOpen size={18} /><strong>{view.live.length}</strong><span>Lessons students can see</span><small>{view.lessons.length - view.live.length} drafts or unfiled</small></div>
        <div className="sd-tile"><TrendingUp size={18} /><strong>{percent(view.progress)}</strong><span>Average progress</span><small>Share of each class’s lessons reached</small></div>
        <div className="sd-tile"><MessageCircleQuestion size={18} /><strong>{view.questions}</strong><span>Questions asked</span><small>{view.waiting ? `${view.waiting} waiting for a teacher` : 'By voice or typing'}</small></div>
      </div>

      {view.insights.length > 0 && (
        <section className="sd-insights" aria-labelledby="sd-insights-title">
          <h2 id="sd-insights-title">Needs attention</h2>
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

      <div className="sd-tabs" role="tablist" aria-label="School report">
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
            {!classes.length && <p className="sd-empty">No classes yet. A class appears when you add a student to it or a teacher who teaches it.</p>}
            {classes.map((item) => {
              const stats = view.classStats(item)
              return (
                <article key={item.id} className="sd-class">
                  <header>
                    <h3>{classLabel(item)}</h3>
                    <span>{stats.classTeacher ? 'Class teacher: ' + stats.classTeacher.name : 'No class teacher'}</span>
                  </header>
                  <dl>
                    <div><dt>Students</dt><dd>{stats.members.length}</dd></div>
                    <div><dt>Lessons</dt><dd>{stats.lessons.length}</dd></div>
                    <div><dt>Active this week</dt><dd>{stats.active} of {stats.members.length}</dd></div>
                    <div><dt>Average progress</dt><dd><Progress value={stats.progress} /></dd></div>
                  </dl>
                  <ul className="sd-subject-list">
                    {stats.subjects.map((entry) => (
                      <li key={entry.id}>
                        <strong>{subjectName(entry.id)}</strong>
                        <span>{entry.teachers.length ? entry.teachers.map((teacher, index) => (
                          <Fragment key={teacher.id}>{index ? ', ' : ''}
                            <button type="button" className="sd-link" onClick={() => setTeacherOpen(teacher.id)}><strong>{teacher.name}</strong></button>
                          </Fragment>
                        )) : 'No teacher'}</span>
                        <span className={entry.lessons ? '' : 'sd-muted'}>{entry.lessons} {entry.lessons === 1 ? 'lesson' : 'lessons'}</span>
                      </li>
                    ))}
                  </ul>
                  <footer>
                    <button type="button" className="sd-button" onClick={() => showClass(item.id)}>Students<ChevronRight size={15} /></button>
                    <button type="button" className="sd-button" onClick={() => showGrade(item.grade)}>Lessons<ChevronRight size={15} /></button>
                  </footer>
                </article>
              )
            })}
          </div>
        )}

        {tab === 'teachers' && (
          <>
            <div className="sd-toolbar">
              <p>Add a teacher, or select one to see their classes and lessons. Remove a teacher who has left the school.</p>
              <button type="button" className="sd-button sd-primary" onClick={() => setAdding('teacher')}><UserPlus size={15} />Add teacher</button>
            </div>
            <section className="sd-assign" aria-labelledby="sd-assign-title">
              <div className="sd-assign-head">
                <h3 id="sd-assign-title">Who teaches each class</h3>
                <p>Each class, its class teacher, and the teacher of every subject. Select a teacher to see their classes and lessons.</p>
              </div>
              <div className="sd-table-wrap">
                <table className="sd-table sd-grid">
                  <caption className="sd-hidden">Teachers by class and subject</caption>
                  <thead><tr><th scope="col">Class</th>{subjectIds.map((id) => <th key={id} scope="col">{subjectName(id)}</th>)}</tr></thead>
                  <tbody>
                    {classes.map((item) => {
                      const lead = teachers.find((teacher) => teacher.classTeacherOf === item.id)
                      return (
                        <tr key={item.id}>
                          <th scope="row"><strong>{classLabel(item)}</strong><small>{lead ? 'Class teacher: ' + lead.name : 'No class teacher'}</small></th>
                          {subjectIds.map((id) => {
                            const assigned = teachers.filter((teacher) => teacher.subjects.includes(id) && teacher.classIds.includes(item.id))
                            return (
                              <td key={id}>
                                {assigned.length ? assigned.map((teacher) => (
                                  <button key={teacher.id} type="button" className="sd-link" onClick={() => setTeacherOpen(teacher.id)}><strong>{teacher.name}</strong></button>
                                )) : <span className="sd-muted">Not assigned</span>}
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
                <caption className="sd-hidden">Teachers</caption>
                <thead><tr><th scope="col">Teacher</th><th scope="col">Subjects</th><th scope="col">Classes</th><th scope="col">Lessons</th><th scope="col">Students reached</th><th scope="col">Questions</th><th scope="col">Last upload</th><th scope="col"><span className="sd-hidden">Edit or remove</span></th></tr></thead>
                <tbody>
                  {teachers.map((teacher) => {
                    const stats = view.teacherStats(teacher)
                    return (
                      <tr key={teacher.id}>
                        <th scope="row">
                          <button type="button" className="sd-person sd-link" onClick={() => setTeacherOpen(teacher.id)} aria-label={`${teacher.name}, details`}>
                            <Avatar person={teacher} /><span><strong>{teacher.name}</strong><small>+91 {formatPhone(teacher.phone)}</small></span>
                          </button>
                        </th>
                        <td>{teacher.subjects.map((id) => subjectName(id)).join(', ')}</td>
                        <td>
                          <span className="sd-tags">
                            {teacher.classIds.map((id) => (
                              <span key={id} className={'sd-tag' + (teacher.classTeacherOf === id ? ' sd-tag-lead' : '')}>
                                {classById(id)?.grade ?? id}{teacher.classTeacherOf === id ? ' · class teacher' : ''}
                              </span>
                            ))}
                          </span>
                        </td>
                        <td>{stats.published} published{stats.drafts ? ` · ${stats.drafts} ${stats.drafts === 1 ? 'draft' : 'drafts'}` : ''}</td>
                        <td>{stats.reached}</td>
                        <td>{stats.questions}{stats.waiting > 0 && <small className="sd-waiting-count">{stats.waiting} waiting</small>}</td>
                        <td className="sd-wrap">{stats.lastUpload ? ago(stats.lastUpload, view.now) : <span className="sd-muted">Sample lessons only</span>}</td>
                        <td><span className="sd-row-actions">
                          <button type="button" className="sd-icon" aria-label={`Edit ${teacher.name}`} title="Edit details" onClick={() => setEditing(teacher)}><Pencil size={16} /></button>
                          <button type="button" className="sd-icon sd-remove" aria-label={`Remove ${teacher.name}`} title="Remove from school" onClick={() => setRemoving(teacher)}><Trash2 size={16} /></button>
                        </span></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {!teachers.length && <p className="sd-empty">No teachers yet. Add one to get started.</p>}
            </div>
          </>
        )}

        {tab === 'students' && (
          <>
            <div className="sd-filters">
              <div className="sd-chips" role="group" aria-label="Class">
                {['all', ...classes.map((item) => item.id)].map((id) => (
                  <button key={id} type="button" aria-pressed={shownClass === id} onClick={() => setClassFilter(id)}>
                    {id === 'all' ? 'All classes' : classLabel(classById(id)!)}
                  </button>
                ))}
              </div>
              <label className="sd-search"><Search size={16} /><input type="search" value={search} placeholder="Search students" aria-label="Search students" onChange={(event) => setSearch(event.target.value)} /></label>
              <button type="button" className="sd-button sd-primary" onClick={() => setAdding('student')}><UserPlus size={15} />Add student</button>
            </div>
            <div className="sd-table-wrap">
              <table className="sd-table sd-clickable sd-students">
                <caption className="sd-hidden">Students</caption>
                <thead><tr><th scope="col">Student</th><th scope="col">Class</th><th scope="col">Lessons opened</th><th scope="col">Progress</th><th scope="col">Study time</th><th scope="col">Questions</th><th scope="col">Last active</th><th scope="col"><span className="sd-hidden">Edit or remove</span></th></tr></thead>
                <tbody>
                  {shownStudents.map((person) => {
                    const stats = view.studentStats.get(person.id)!
                    return (
                      <tr key={person.id}>
                        <th scope="row">
                          <button type="button" className="sd-person sd-link" onClick={() => setStudentOpen(person.id)} aria-label={`${person.name}, details`}>
                            <Avatar person={person} /><span><strong>{person.name}</strong><small>{person.language === 'ta' ? 'Learns in Tamil' : 'Learns in English'}</small></span>
                          </button>
                        </th>
                        <td>{className(person.classId)}</td>
                        <td>{stats.opened} of {stats.available.length}</td>
                        <td><Progress value={stats.progress} /></td>
                        <td>{duration(stats.timeMs)}</td>
                        <td>{stats.questions}</td>
                        <td>{ago(stats.lastAt, view.now)}</td>
                        <td><span className="sd-row-actions">
                          <button type="button" className="sd-icon" aria-label={`Edit ${person.name}`} title="Edit details" onClick={() => setEditing(person)}><Pencil size={16} /></button>
                          <button type="button" className="sd-icon sd-remove" aria-label={`Remove ${person.name}`} title="Remove from school" onClick={() => setRemoving(person)}><Trash2 size={16} /></button>
                        </span></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {!shownStudents.length && <p className="sd-empty">No students match.</p>}
            </div>
          </>
        )}

        {tab === 'lessons' && (
          <>
            <div className="sd-filters">
              <label className="sd-select">Class
                <select value={shownGrade} onChange={(event) => setGradeFilter(event.target.value === 'all' ? 'all' : Number(event.target.value))}>
                  <option value="all">All classes</option>
                  {grades.map((grade) => <option key={grade} value={grade}>{gradeName(grade)}</option>)}
                </select>
              </label>
              <label className="sd-select">Subject
                <select value={subjectFilter} onChange={(event) => setSubjectFilter(event.target.value as SubjectId | 'all')}>
                  <option value="all">All subjects</option>
                  {subjectIds.map((id) => <option key={id} value={id}>{subjectName(id)}</option>)}
                </select>
              </label>
              <label className="sd-search"><Search size={16} /><input type="search" value={search} placeholder="Search lessons" aria-label="Search lessons" onChange={(event) => setSearch(event.target.value)} /></label>
            </div>
            <div className="sd-table-wrap">
              <table className="sd-table sd-clickable">
                <caption className="sd-hidden">Lessons</caption>
                <thead><tr><th scope="col">Lesson</th><th scope="col">Class</th><th scope="col">Subject</th><th scope="col">Teacher</th><th scope="col">Watched by</th><th scope="col">Progress</th><th scope="col">Questions</th></tr></thead>
                <tbody>
                  {shownLessons.map((item) => {
                    const stats = view.lesson(item)
                    const visible = view.live.includes(item)
                    return (
                      <tr key={item.id}>
                        <th scope="row">
                          <button type="button" className="sd-lesson sd-link" onClick={() => setLessonOpen(item.id)} aria-label={`${item.title}, who watched`}>
                            {item.kind === 'video' ? <Video size={16} /> : <BookOpen size={16} />}
                            <span><strong>{item.title || 'Untitled'}</strong>
                              <small>{item.isDemo ? 'Sample lesson' : item.kind === 'video' ? 'Class video' : 'Board lesson'}{visible ? '' : item.published ? ' · needs a class and subject' : ' · draft'}{item.status && item.status !== 'ready' ? ' · ' + item.status : ''}</small></span>
                          </button>
                        </th>
                        <td>{item.grade ? gradeName(item.grade) : <span className="sd-muted">None</span>}</td>
                        <td>{item.subjectId ? subjectName(item.subjectId) : <span className="sd-muted">None</span>}</td>
                        <td>{teacherName(item.teacherId) ?? <span className="sd-muted">Unknown</span>}</td>
                        <td>{visible ? `${stats.viewers.length} of ${stats.students.length}` : <span className="sd-muted">Not visible</span>}</td>
                        <td>{visible ? <Progress value={stats.progress} /> : '—'}</td>
                        <td>{visible ? stats.questions : '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {!shownLessons.length && <p className="sd-empty">No lessons match.</p>}
            </div>
          </>
        )}
      </div>

      {openStudent && (() => {
        const stats = view.studentStats.get(openStudent.id)!
        const questions = stats.records.flatMap((record) => record.recent.map((entry) => ({ ...entry, lessonId: record.lessonId })))
          .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8)
        return (
          <Sheet title={openStudent.name} subtitle={`${describeAccount(openStudent)} · +91 ${formatPhone(openStudent.phone)} · learns in ${openStudent.language === 'ta' ? 'Tamil' : 'English'}`} close={() => setStudentOpen(null)}>
            <div className="sd-sheet-stats">
              <span><strong>{stats.opened} of {stats.available.length}</strong>lessons opened</span>
              <span><strong>{percent(stats.progress)}</strong>average progress</span>
              <span><strong>{duration(stats.timeMs)}</strong>study time</span>
              <span><strong>{stats.questions}</strong>questions</span>
            </div>
            <div className="sd-table-wrap">
              <table className="sd-table">
                <caption className="sd-hidden">Lessons for {openStudent.name}</caption>
                <thead><tr><th scope="col">Lesson</th><th scope="col">Progress</th><th scope="col">Time</th><th scope="col">Questions</th><th scope="col">Last opened</th></tr></thead>
                <tbody>
                  {stats.available.map((item) => {
                    const record = view.recordOf(openStudent.id, item.id)
                    return (
                      <tr key={item.id}>
                        <th scope="row"><span className="sd-lesson"><span><strong>{item.title}</strong><small>{item.subjectId ? subjectName(item.subjectId) : ''}</small></span></span></th>
                        <td>{record ? <Progress value={completion(record, item.durationMs)} /> : <span className="sd-muted">Not opened</span>}</td>
                        <td>{record ? duration(record.timeMs) : '—'}</td>
                        <td>{record?.questions ?? 0}</td>
                        <td>{ago(record?.lastAt, view.now)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <h3 className="sd-sheet-heading">Recent questions</h3>
            {questions.length ? (
              <ul className="sd-questions">
                {questions.map((entry, index) => (
                  <li key={index}><span lang={/[஀-௿]/u.test(entry.text) ? 'ta' : 'en'}>“{entry.text}”</span><small>{view.lessons.find((item) => item.id === entry.lessonId)?.title} · {ago(entry.at, view.now)}</small></li>
                ))}
              </ul>
            ) : <p className="sd-muted">No questions yet.</p>}
            <footer className="sd-sheet-foot">
              <PinState person={openStudent} onReset={() => setPinFor(openStudent)} />
              <button type="button" className="sd-button" onClick={() => setEditing(openStudent)}><Pencil size={15} />Edit details</button>
              <button type="button" className="sd-button sd-danger-quiet" onClick={() => setRemoving(openStudent)}><Trash2 size={15} />Remove from school</button>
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
          <Sheet title={openTeacher.name} subtitle={`${describeAccount(openTeacher)} · +91 ${formatPhone(openTeacher.phone)}`} close={() => setTeacherOpen(null)}>
            <div className="sd-sheet-stats">
              <span><strong>{openTeacher.classIds.length}</strong>{openTeacher.classIds.length === 1 ? 'class' : 'classes'}</span>
              <span><strong>{stats.published}</strong>lessons published</span>
              <span><strong>{stats.reached}</strong>students reached</span>
              <span><strong>{stats.waiting}</strong>questions waiting</span>
            </div>
            {lead && <p className="sd-note"><School size={16} />Class teacher of {classLabel(lead)}.</p>}
            <h3 className="sd-sheet-heading">Classes and subjects</h3>
            <div className="sd-table-wrap">
              <table className="sd-table">
                <caption className="sd-hidden">Classes {openTeacher.name} teaches</caption>
                <thead><tr><th scope="col">Class</th><th scope="col">Subject</th><th scope="col">Students</th><th scope="col">Lessons</th><th scope="col">Watched by</th><th scope="col">Questions</th></tr></thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.item.id + ' ' + row.subjectId}>
                      <th scope="row">{classLabel(row.item)}</th>
                      <td>{subjectName(row.subjectId)}</td>
                      <td>{row.members.length}</td>
                      <td>{row.lessons.length}</td>
                      <td>{row.lessons.length ? `${row.watched} of ${row.members.length}` : <span className="sd-muted">No lessons yet</span>}</td>
                      <td>{row.questions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h3 className="sd-sheet-heading">Lessons</h3>
            {own.length ? (
              <ul className="sd-lesson-list">
                {own.map((item) => (
                  <li key={item.id}>
                    <span>{item.title || 'Untitled'}</span>
                    <small>{[item.grade ? gradeName(item.grade) : 'No class', item.subjectId ? subjectName(item.subjectId) : 'No subject',
                      view.live.includes(item) ? 'Students can see it' : item.published ? 'Needs a class and subject' : 'Draft'].join(' · ')}</small>
                  </li>
                ))}
              </ul>
            ) : <p className="sd-muted">No lessons yet.</p>}
            <footer className="sd-sheet-foot">
              <PinState person={openTeacher} onReset={() => setPinFor(openTeacher)} />
              <button type="button" className="sd-button" onClick={() => setEditing(openTeacher)}><Pencil size={15} />Edit details</button>
              <button type="button" className="sd-button sd-danger-quiet" onClick={() => setRemoving(openTeacher)}><Trash2 size={15} />Remove from school</button>
            </footer>
          </Sheet>
        )
      })()}

      {openLesson && (() => {
        const stats = view.lesson(openLesson)
        const visible = view.live.includes(openLesson)
        const questions = stats.viewers.flatMap((record) => record.recent.map((entry) => ({ ...entry, studentId: record.studentId })))
          .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8)
        const teacher = teacherName(openLesson.teacherId)
        return (
          <Sheet title={openLesson.title || 'Untitled'} close={() => setLessonOpen(null)}
            subtitle={[openLesson.subjectId ? subjectName(openLesson.subjectId) : 'No subject', openLesson.grade ? gradeName(openLesson.grade) : 'No class', teacher].filter(Boolean).join(' · ')}>
            {!visible ? (
              <p className="sd-note"><Info size={16} />Students cannot see this lesson yet. {openLesson.published ? 'Its teacher needs to choose a class and a subject.' : 'It is still a draft.'}</p>
            ) : (
              <>
                <div className="sd-sheet-stats">
                  <span><strong>{stats.viewers.length} of {stats.students.length}</strong>students watched</span>
                  <span><strong>{percent(stats.progress)}</strong>average progress</span>
                  <span><strong>{stats.questions}</strong>questions</span>
                  <span><strong>{stats.notStarted.length}</strong>not started</span>
                </div>
                {stats.notStarted.length > 0 && (
                  <p className="sd-waiting"><Clock3 size={15} />Not started yet: {stats.notStarted.map((person) => person.name).join(', ')}</p>
                )}
                <div className="sd-table-wrap">
                  <table className="sd-table">
                    <caption className="sd-hidden">Who watched {openLesson.title}</caption>
                    <thead><tr><th scope="col">Student</th><th scope="col">Class</th><th scope="col">Progress</th><th scope="col">Time</th><th scope="col">Questions</th><th scope="col">Last opened</th></tr></thead>
                    <tbody>
                      {stats.students.map((person) => {
                        const record = view.recordOf(person.id, openLesson.id)
                        return (
                          <tr key={person.id}>
                            <th scope="row"><span className="sd-person"><Avatar person={person} /><strong>{person.name}</strong></span></th>
                            <td>{className(person.classId)}</td>
                            <td>{record ? <Progress value={completion(record, openLesson.durationMs)} /> : <span className="sd-muted">Not started</span>}</td>
                            <td>{record ? duration(record.timeMs) : '—'}</td>
                            <td>{record?.questions ?? 0}</td>
                            <td>{ago(record?.lastAt, view.now)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <h3 className="sd-sheet-heading">What students asked</h3>
                {questions.length ? (
                  <ul className="sd-questions">
                    {questions.map((entry, index) => (
                      <li key={index}><span lang={/[஀-௿]/u.test(entry.text) ? 'ta' : 'en'}>“{entry.text}”</span><small>{personById(entry.studentId)?.name} · {ago(entry.at, view.now)}</small></li>
                    ))}
                  </ul>
                ) : <p className="sd-muted">No questions yet.</p>}
                <button type="button" className="sd-button" onClick={() => onOpenLesson(openLesson.id)}><Eye size={15} />Open the lesson</button>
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
    </section>
  )
}
