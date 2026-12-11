import { useState, type FormEvent } from 'react'
import { Check, Copy, Info, KeyRound, LoaderCircle, Printer, Save, Trash2, UserPlus } from 'lucide-react'
import { subjectIds, subjectName, type Language, type SubjectId } from '../core'
import {
  allClasses, classById, classLabel, demoPin, describeAccount, formatPhone, type Account, type NewPerson, type Student, type Teacher,
} from '../auth/accounts'
import { addPerson, removePerson, resetPin, updatePerson, type IssuedPin } from '../schoolApi'
import { problemText, useWords } from '../i18n'
import { Sheet } from './Sheet'
import { SignInSlip } from './BulkAdd'
import { pinMessage } from './pinShare'
import { useSite } from '../site'
import { gradeOf, className, dateFormats } from './dashboardParts'

// The principal's dialogs for people: adding or changing a teacher or student, removing them, and giving PINs.

/** The principal adds a teacher or a student, or changes one. There is one class for each standard from 1 to 10. */
export function PersonForm({ role, person, teachers, close, onSaved }: {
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
export function ConfirmRemove({ person, close, onRemoved }: { person: Teacher | Student; close: () => void; onRemoved: (person: Account) => void }) {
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
export function PinSlip({ issued, added, close }: { issued: IssuedPin; added: boolean; close: () => void }) {
  const { t, tamil } = useWords()
  const site = useSite()
  const { person, pin } = issued
  const slipTamil = person.language === 'ta'
  const [copied, setCopied] = useState<'' | 'done' | 'failed'>('')
  const message = pinMessage(person, pin, site)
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
        {person.role === 'admin'
          ? t('This is your PIN, shown only now. Keep it private and somewhere safe: nobody at school can reset the principal’s PIN. If it is lost, whoever runs the KuralVizhi server can clear it.',
            'இது உங்கள் PIN; இப்போது மட்டுமே காட்டப்படும். அதை யாரிடமும் பகிராமல் பாதுகாப்பாக வையுங்கள்: பள்ளியில் யாராலும் தலைமை ஆசிரியரின் PIN-ஐ மாற்ற முடியாது. தொலைந்தால், குரல்விழி சர்வரை நடத்துபவர் அதை நீக்கலாம்.')
          : t(`This PIN is shown only now. Give it to ${person.name}${person.role === 'student' ? ' or a parent' : ''} on paper or in a message. If it is lost, select Reset PIN in their panel for a new one.`,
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

/** Confirms giving a teacher or student a new PIN, which signs them out everywhere, or giving the principal their own. */
export function ConfirmPin({ person, close, onIssued }: { person: Account; close: () => void; onIssued: (issued: IssuedPin) => void }) {
  const { t, tamil } = useWords()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const own = Boolean(person.pinIssuedAt)
  const self = person.role === 'admin'
  return (
    <Sheet form title={self ? (own ? t('Reset your PIN?', 'உங்கள் PIN-ஐ மாற்றலாமா?') : t('Give yourself your own PIN?', 'உங்களுக்குத் தனி PIN தரலாமா?'))
      : own ? t(`Reset ${person.name}’s PIN?`, `${person.nameTa}: PIN-ஐ மாற்றலாமா?`) : t(`Give ${person.name} their own PIN?`, `${person.nameTa}: தனி PIN தரலாமா?`)}
      subtitle={describeAccount(person, tamil)} close={() => { if (!busy) close() }}>
      <div className="sd-confirm">
        {self ? <>
          <p>{own ? t('KuralVizhi makes a new six-digit PIN and shows it to you once. Your old PIN stops working, and you are signed out on your other devices.',
            'குரல்விழி புதிய ஆறு இலக்க PIN-ஐ உருவாக்கி உங்களுக்கு ஒருமுறை காட்டும். உங்கள் பழைய PIN இனி வேலை செய்யாது; உங்கள் மற்ற சாதனங்களிலிருந்து வெளியேற்றப்படுவீர்கள்.')
            : t(`Right now anyone can open the principal’s account with one click on the sign-in page, or with +91 ${formatPhone(person.phone)} and the demo PIN ${demoPin}. KuralVizhi makes a PIN of your own and shows it to you once. After that, only your PIN signs you in, and the principal is no longer offered as a demo account.`,
              `இப்போது உள்நுழைவுப் பக்கத்தில் ஒரே சொடுக்கில், அல்லது +91 ${formatPhone(person.phone)} எண்ணும் மாதிரி PIN ${demoPin}-உம் கொண்டு, யார் வேண்டுமானாலும் தலைமை ஆசிரியரின் கணக்கைத் திறக்கலாம். குரல்விழி உங்களுக்கென்று தனி PIN-ஐ உருவாக்கி ஒருமுறை காட்டும். அதன் பிறகு உங்கள் PIN மட்டுமே உங்களை உள்நுழையச் செய்யும்; தலைமை ஆசிரியர் மாதிரிக் கணக்காகக் காட்டப்பட மாட்டார்.`)}</p>
          <p>{t('You stay signed in on this page. Keep the PIN somewhere safe: nobody at school can reset the principal’s PIN.',
            'இந்தப் பக்கத்தில் நீங்கள் உள்நுழைந்தபடியே இருப்பீர்கள். PIN-ஐப் பாதுகாப்பாக வையுங்கள்: பள்ளியில் யாராலும் தலைமை ஆசிரியரின் PIN-ஐ மாற்ற முடியாது.')}</p>
        </> : <>
        <p>{own
          ? t('KuralVizhi makes a new six-digit PIN and shows it to you once. The old PIN stops working.', 'குரல்விழி புதிய ஆறு இலக்க PIN-ஐ உருவாக்கி உங்களுக்கு ஒருமுறை காட்டும். பழைய PIN இனி வேலை செய்யாது.')
          : t(`${person.name} signs in with the demo PIN ${demoPin} now. KuralVizhi makes a PIN of their own and shows it to you once, and the demo PIN stops working for them.${person.featured ? ' They are no longer offered as a demo account on the sign-in page.' : ''}`,
            `${person.nameTa} இப்போது மாதிரி PIN ${demoPin} கொண்டு உள்நுழைகிறார். குரல்விழி அவருக்கென்று தனி PIN-ஐ உருவாக்கி உங்களுக்கு ஒருமுறை காட்டும்; அதன் பிறகு அவருக்கு மாதிரி PIN வேலை செய்யாது.${person.featured ? ' உள்நுழைவுப் பக்கத்தில் இனி அவர் மாதிரிக் கணக்காகக் காட்டப்பட மாட்டார்.' : ''}`)}</p>
        <p>{t(`If ${person.name} is signed in anywhere, they are signed out, and sign in again with the new PIN.`, `${person.nameTa} எங்காவது உள்நுழைந்திருந்தால் வெளியேற்றப்படுவார்; புதிய PIN கொண்டு மீண்டும் உள்நுழைய வேண்டும்.`)}</p>
        </>}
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
          }}>{busy ? <LoaderCircle size={15} className="sd-spin" /> : <KeyRound size={15} />}{own ? t('Reset PIN', 'PIN-ஐ மாற்று') : self ? t('Make my PIN', 'என் PIN-ஐ உருவாக்கு') : t('Give their own PIN', 'தனி PIN தா')}</button>
        </div>
      </div>
    </Sheet>
  )
}

/** How a teacher or student signs in, at the foot of their panel. */
export function PinState({ person, onReset }: { person: Teacher | Student; onReset: () => void }) {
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
