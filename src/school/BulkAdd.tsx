import { useEffect, useMemo, useState, type ChangeEvent } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Check, CheckCircle2, Copy, Download, FileUp, Info, KeyRound, LoaderCircle, MessageCircle, Printer, UserPlus } from 'lucide-react'
import { subjectName } from '../core'
import { classById, classLabel, describeAccount, formatPhone, type Account, type Student } from '../auth/accounts'
import { importPeople, newClassPins, type IssuedPin } from '../schoolApi'
import { localMessage, problemText, useWords } from '../i18n'
import { peopleFromTable, readTable, templateCsv, type ReadRow } from './csv'
import { copyText, pinMessage, signInAddress, whatsAppLink } from './pinShare'
import { Sheet } from './Sheet'
import { onlyThisComputer, siteAddress, useSite } from '../site'

// Adding a class at a time: the principal reads a class list from a file, checks every row, adds the people, and
// gives each one their PIN on a printed sheet of slips or in WhatsApp. PINs are shown only in that sheet, once.

/** The most rows read from one file. The server adds at most this many at a time. */
const maximumRows = 500

/** One person's sign-in slip, in their own language. */
export function SignInSlip({ person, pin }: IssuedPin) {
  const site = useSite()
  const slipTamil = person.language === 'ta'
  const slip = (en: string, ta: string) => (slipTamil ? ta : en)
  return (
    <section className="sd-slip" aria-label={slip('Sign-in slip', 'உள்நுழைவுச் சீட்டு')} lang={person.language}>
      <p className="sd-slip-school">{slip(site.school.name, site.school.nameTa)}</p>
      <p className="sd-slip-name"><strong>{slip(person.name, person.nameTa)}</strong>{describeAccount(person, slipTamil)}</p>
      <dl>
        <div><dt>{slip('Mobile number', 'கைபேசி எண்')}</dt><dd>+91 {formatPhone(person.phone)}</dd></div>
        <div><dt>PIN</dt><dd className="sd-pin">{pin}</dd></div>
        <div><dt>{slip('Sign in at', 'உள்நுழையும் முகவரி')}</dt><dd>{signInAddress(person, site)}</dd></div>
      </dl>
      <p className="sd-slip-foot">{slip('Keep this PIN private. If it is forgotten, ask the principal for a new one.', 'இந்த PIN-ஐ யாரிடமும் பகிர வேண்டாம். மறந்துவிட்டால், தலைமை ஆசிரியரிடம் புதிய PIN கேளுங்கள்.')}</p>
    </section>
  )
}

/**
 * A warning when the sign-in address on slips and messages works only on this computer, such as localhost, so that
 * the principal does not print or send an address students' phones cannot open.
 */
export function AddressWarning() {
  const { t } = useWords()
  const address = siteAddress(useSite())
  if (!onlyThisComputer(address)) return null
  return (
    <p className="sd-form-note sd-warn-note" role="note"><AlertTriangle size={15} />
      {t(`Phones cannot open ${address}: it works only on this computer. Before you print or send these, open KuralVizhi at the address phones use, such as this computer’s Wi-Fi address, or ask whoever runs the server to set PUBLIC_URL.`,
        `${address} இந்தக் கணினியில் மட்டுமே திறக்கும்; கைபேசிகளில் திறக்காது. இவற்றை அச்சிடும் அல்லது அனுப்பும் முன், கைபேசிகள் பயன்படுத்தும் முகவரியில் (இந்தக் கணினியின் Wi-Fi முகவரி போன்றது) குரல்விழியைத் திறங்கள், அல்லது சர்வரை நடத்துபவரிடம் PUBLIC_URL அமைக்கச் சொல்லுங்கள்.`)}
    </p>
  )
}

/** Everyone's slips, eight to a page, for printing. Only this prints while the sheet of PINs is open. */
function PrintedSlips({ issued }: { issued: IssuedPin[] }) {
  return createPortal(
    <div className="print-sheet" aria-hidden="true">
      <div className="ps-grid">{issued.map((item) => <SignInSlip key={item.person.id} {...item} />)}</div>
    </div>,
    document.body,
  )
}

/** The new PINs, shown once: printed as slips, sent on WhatsApp one person at a time, or copied as a message. */
export function PinSheet({ title, subtitle, issued, close }: { title: string; subtitle: string; issued: IssuedPin[]; close: () => void }) {
  const { t, tamil } = useWords()
  const site = useSite()
  const [copied, setCopied] = useState('')
  const [handCopy, setHandCopy] = useState('')
  const [sent, setSent] = useState<Set<string>>(new Set())
  const nameOf = (person: Account) => (tamil ? person.nameTa : person.name)
  async function copy(item: IssuedPin) {
    const message = pinMessage(item.person, item.pin, site)
    if (await copyText(message)) {
      setCopied(item.person.id)
      setHandCopy('')
    } else setHandCopy(message)
  }
  return (
    <Sheet form wide title={title} subtitle={subtitle} close={close}>
      <p className="sd-form-note"><Info size={15} />
        {t('These PINs are shown only now. Print the slips, or send each person their PIN on WhatsApp, before you close this. WhatsApp opens on this device with the message ready; press Send there.',
          'இந்த PIN-கள் இப்போது மட்டுமே காட்டப்படும். இதை மூடும் முன், சீட்டுகளை அச்சிடுங்கள், அல்லது ஒவ்வொருவருக்கும் WhatsApp-இல் PIN-ஐ அனுப்புங்கள். இந்தச் சாதனத்தில் WhatsApp செய்தியுடன் திறக்கும்; அங்கே அனுப்பு என்பதை அழுத்துங்கள்.')}
      </p>
      <AddressWarning />
      <div className="sd-table-wrap">
        <table className="sd-table sd-pins">
          <caption className="sd-hidden">{t('New sign-in PINs', 'புதிய உள்நுழைவு PIN-கள்')}</caption>
          <thead><tr><th scope="col">{t('Name', 'பெயர்')}</th><th scope="col">{t('Mobile number', 'கைபேசி எண்')}</th><th scope="col">PIN</th><th scope="col">{t('Give it', 'கொடுங்கள்')}</th></tr></thead>
          <tbody>
            {issued.map((item) => (
              <tr key={item.person.id}>
                <th scope="row"><span className="sd-pin-name"><strong>{nameOf(item.person)}</strong><small>{describeAccount(item.person, tamil)}</small></span></th>
                <td className="sd-nowrap">+91 {formatPhone(item.person.phone)}</td>
                <td className="sd-pin-cell">{item.pin}</td>
                <td>
                  <span className="sd-row-actions">
                    <a className="sd-button sd-whatsapp" href={whatsAppLink(item.person.phone, pinMessage(item.person, item.pin, site))} target="_blank" rel="noopener noreferrer"
                      aria-label={t(`Send ${item.person.name} their PIN on WhatsApp`, `${item.person.nameTa}: PIN-ஐ WhatsApp-இல் அனுப்பு`)}
                      onClick={() => setSent((done) => new Set(done).add(item.person.id))}>
                      {sent.has(item.person.id) ? <Check size={15} /> : <MessageCircle size={15} />}WhatsApp
                    </a>
                    <button type="button" className="sd-button" aria-label={t(`Copy ${item.person.name}’s message`, `${item.person.nameTa}: செய்தியை நகலெடு`)} onClick={() => void copy(item)}>
                      {copied === item.person.id ? <Check size={15} /> : <Copy size={15} />}{copied === item.person.id ? t('Copied', 'நகலெடுத்தது') : t('Copy', 'நகலெடு')}
                    </button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {handCopy && (
        <label className="sd-copy-fallback">{t('This browser cannot copy here. Select the message and copy it:', 'இந்த உலாவியால் இங்கே நகலெடுக்க முடியாது. செய்தியைத் தேர்ந்தெடுத்து நகலெடுங்கள்:')}
          <textarea readOnly rows={4} value={handCopy} autoFocus onFocus={(event) => event.currentTarget.select()} />
        </label>
      )}
      <div className="sd-form-actions">
        <button type="button" className="sd-button" onClick={() => window.print()}><Printer size={15} />{t(`Print ${issued.length} ${issued.length === 1 ? 'slip' : 'slips'}`, `${issued.length} சீட்டுகளை அச்சிடு`)}</button>
        <button type="button" className="sd-button sd-primary" onClick={close}>{t('Done', 'முடிந்தது')}</button>
      </div>
      <PrintedSlips issued={issued} />
    </Sheet>
  )
}

/** Example rows for the file, in the workspace language. The reader accepts the headings in either language. */
function exampleRows(role: 'student' | 'teacher', tamil: boolean): string[][] {
  if (role === 'student') {
    return tamil
      ? [['பெயர்', 'தமிழில் பெயர்', 'கைபேசி', 'வகுப்பு', 'மொழி', 'பெற்றோர் கைபேசி'], ['காவ்யா ரா', '', '98765 43210', '7', 'தமிழ்', '98765 00001'], ['ராகுல் சே', '', '98765 43211', '7', 'ஆங்கிலம்', '']]
      : [['Name', 'Name in Tamil', 'Mobile', 'Class', 'Language', 'Parent mobile'], ['Kavya R', 'காவ்யா ரா', '98765 43210', '7', 'Tamil', '98765 00001'], ['Rahul S', '', '98765 43211', '7', 'English', '']]
  }
  return tamil
    ? [['பெயர்', 'தமிழில் பெயர்', 'கைபேசி', 'மொழி', 'பாடப்பிரிவுகள்', 'வகுப்புகள்', 'வகுப்பாசிரியர்'], ['லட்சுமி நா', '', '98765 43220', 'தமிழ்', 'தமிழ்', '6, 7', '7'], ['அருண் பா', '', '98765 43221', 'ஆங்கிலம்', 'கணிதம்; அறிவியல்', '6, 7, 8', '']]
    : [['Name', 'Name in Tamil', 'Mobile', 'Language', 'Subjects', 'Classes', 'Class teacher of'], ['Lakshmi N', 'லட்சுமி நா', '98765 43220', 'Tamil', 'Tamil', '6, 7', '7'], ['Arun P', '', '98765 43221', 'English', 'Mathematics; Science', '6, 7, 8', '']]
}

type CheckedRow = ReadRow & { ready: boolean }

/**
 * Adds teachers or students from a CSV file saved from Excel or Google Sheets, or from rows pasted from a spreadsheet.
 * Every row is checked by the server first, and the preview shows which rows are ready and what is wrong with the rest.
 */
export function ImportPeople({ role, close, onAdded }: { role: 'student' | 'teacher'; close: () => void; onAdded: (added: IssuedPin[], left: number) => void }) {
  const { t, tamil } = useWords()
  const student = role === 'student'
  const [rows, setRows] = useState<CheckedRow[] | null>(null)
  const [source, setSource] = useState('')
  const [pasted, setPasted] = useState('')
  const [busy, setBusy] = useState<'' | 'checking' | 'adding'>('')
  const [error, setError] = useState('')
  const template = useMemo(() => URL.createObjectURL(new Blob(['﻿' + templateCsv(role, tamil)], { type: 'text/csv;charset=utf-8' })), [role, tamil])
  useEffect(() => () => URL.revokeObjectURL(template), [template])
  const example = exampleRows(role, tamil)
  const ready = rows?.filter((row) => row.ready) ?? []

  async function check(text: string, name: string) {
    setError('')
    const read = peopleFromTable(readTable(text), role, t)
    if (!read.length) {
      setError(t('There are no rows to add. Each person needs a row with at least a name and a mobile number.', 'சேர்க்க வரிசைகள் இல்லை. ஒவ்வொருவருக்கும் குறைந்தது பெயரும் கைபேசி எண்ணும் உள்ள ஒரு வரிசை வேண்டும்.'))
      return
    }
    if (read.length > maximumRows) {
      setError(t(`This file has ${read.length} rows. Add up to ${maximumRows} people at a time, for example one class at a time.`, `இந்தக் கோப்பில் ${read.length} வரிசைகள் உள்ளன. ஒரே நேரத்தில் ${maximumRows} பேர் வரை சேர்க்கலாம்; எடுத்துக்காட்டாக, ஒரு நேரத்தில் ஒரு வகுப்பு.`))
      return
    }
    setBusy('checking')
    try {
      const people = read.flatMap((row) => (row.person ? [row.person] : []))
      const problems = new Map((people.length ? (await importPeople(people, true)).problems : []).map((item) => [item.row, item.message]))
      let place = 0
      setRows(read.map((row) => {
        if (!row.person) return { ...row, ready: false }
        const problem = problems.get(place++)
        return problem ? { ...row, problem: localMessage(problem, tamil), ready: false } : { ...row, ready: true }
      }))
      setSource(name)
    } catch (problem) {
      setError(problemText(problem, t('The rows could not be checked. Try again.', 'வரிசைகளைச் சரிபார்க்க முடியவில்லை. மீண்டும் முயலுங்கள்.'), tamil))
    } finally {
      setBusy('')
    }
  }

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > 1_000_000) {
      setError(t('Choose a file smaller than 1 MB.', '1 MB-க்குக் குறைவான கோப்பைத் தேர்ந்தெடுங்கள்.'))
      return
    }
    file.text().then((text) => check(text, file.name), () => setError(t('This file could not be read.', 'இந்தக் கோப்பைப் படிக்க முடியவில்லை.')))
  }

  async function add() {
    setBusy('adding')
    setError('')
    try {
      const result = await importPeople(ready.map((row) => row.person!))
      if (!result.added.length) {
        setError(t('No one could be added. Check the rows again.', 'யாரையும் சேர்க்க முடியவில்லை. வரிசைகளை மீண்டும் சரிபாருங்கள்.'))
        setBusy('')
        return
      }
      onAdded(result.added, rows!.length - result.added.length)
    } catch (problem) {
      setError(problemText(problem, t('These people could not be added.', 'இவர்களைச் சேர்க்க முடியவில்லை.'), tamil))
      setBusy('')
    }
  }

  const title = student ? t('Add students from a file', 'கோப்பிலிருந்து மாணவர்களைச் சேர்') : t('Add teachers from a file', 'கோப்பிலிருந்து ஆசிரியர்களைச் சேர்')
  const subtitle = t('A class list saved from Excel or Google Sheets as a CSV file, or rows copied from a spreadsheet.',
    'Excel அல்லது Google Sheets-இலிருந்து CSV கோப்பாகச் சேமித்த வகுப்புப் பட்டியல், அல்லது விரிதாளிலிருந்து நகலெடுத்த வரிசைகள்.')
  const busyClose = () => { if (!busy) close() }

  if (rows) {
    const left = rows.length - ready.length
    return (
      <Sheet form wide title={title} subtitle={source} close={busyClose}>
        <p className={'sd-import-summary' + (left ? ' sd-import-mixed' : '')} role="status">
          {left ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
          {t(`${ready.length} ready to add${left ? `, ${left} with a problem` : ''}.`, `${ready.length} பேர் சேர்க்கத் தயார்${left ? `; ${left} வரிசைகளில் சிக்கல் உள்ளது` : ''}.`)}
          {left > 0 && ' ' + t('Rows with a problem are not added. Correct them in the file and add them again later.', 'சிக்கல் உள்ள வரிசைகள் சேர்க்கப்படாது. கோப்பில் அவற்றைத் திருத்தி, பிறகு மீண்டும் சேருங்கள்.')}
        </p>
        <div className="sd-table-wrap">
          <table className="sd-table sd-import">
            <caption className="sd-hidden">{t('Rows in the file', 'கோப்பில் உள்ள வரிசைகள்')}</caption>
            <thead><tr>
              <th scope="col">{t('Row', 'வரிசை')}</th><th scope="col">{t('Name', 'பெயர்')}</th><th scope="col">{t('Mobile number', 'கைபேசி எண்')}</th>
              <th scope="col">{student ? t('Class', 'வகுப்பு') : t('Subjects and classes', 'பாடப்பிரிவுகளும் வகுப்புகளும்')}</th>
              <th scope="col">{t('Language', 'மொழி')}</th><th scope="col">{t('Status', 'நிலை')}</th>
            </tr></thead>
            <tbody>
              {rows.map((row) => {
                const person = row.person
                const placed = person?.role === 'student' ? classById(person.classId) : undefined
                const what = person?.role === 'student' ? (placed ? classLabel(placed, tamil) : row.shown.classes)
                  : person?.role === 'teacher' ? `${person.subjects.map((id) => subjectName(id, tamil)).join(', ')} · ${person.classIds.join(', ')}`
                    : [row.shown.subjects, row.shown.classes].filter(Boolean).join(' · ')
                return (
                  <tr key={row.line} data-ready={row.ready || undefined}>
                    <td>{row.line}</td>
                    <th scope="row"><span className="sd-pin-name"><strong>{row.shown.name || '—'}</strong>{row.shown.nameTa && <small lang="ta">{row.shown.nameTa}</small>}</span></th>
                    <td className="sd-nowrap">{row.shown.phone || '—'}{person?.role === 'student' && person.parentPhone && <small className="sd-cell-note">{t('Parent: ', 'பெற்றோர்: ')}{person.parentPhone}</small>}</td>
                    <td>{what || '—'}</td>
                    <td>{person ? (person.language === 'ta' ? t('Tamil', 'தமிழ்') : t('English', 'ஆங்கிலம்')) : row.shown.language || '—'}</td>
                    <td className="sd-import-status">{row.ready ? <span className="sd-ready"><Check size={14} />{t('Ready', 'தயார்')}</span> : <span className="sd-problem"><AlertTriangle size={14} />{row.problem}</span>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {error && <p className="sd-error" role="alert">{error}</p>}
        <div className="sd-form-actions">
          <button type="button" className="sd-button" disabled={Boolean(busy)} onClick={() => { setRows(null); setError('') }}>{t('Choose another file', 'வேறு கோப்பைத் தேர்ந்தெடு')}</button>
          <button type="button" className="sd-button sd-primary" disabled={!ready.length || Boolean(busy)} onClick={() => void add()}>
            {busy === 'adding' ? <LoaderCircle size={15} className="sd-spin" /> : <UserPlus size={15} />}
            {student ? t(`Add ${ready.length} ${ready.length === 1 ? 'student' : 'students'}`, `${ready.length} மாணவர்களைச் சேர்`)
              : t(`Add ${ready.length} ${ready.length === 1 ? 'teacher' : 'teachers'}`, `${ready.length} ஆசிரியர்களைச் சேர்`)}
          </button>
        </div>
      </Sheet>
    )
  }

  return (
    <Sheet form wide title={title} subtitle={subtitle} close={busyClose}>
      <p className="sd-import-intro">{student
        ? t('One row for each student, with a heading row like this. Columns can be in any order, and the headings can be in English or Tamil.',
          'ஒவ்வொரு மாணவருக்கும் ஒரு வரிசை, இது போன்ற தலைப்பு வரிசையுடன். நெடுவரிசைகள் எந்த வரிசையிலும் இருக்கலாம்; தலைப்புகள் ஆங்கிலத்திலோ தமிழிலோ இருக்கலாம்.')
        : t('One row for each teacher, with a heading row like this. Columns can be in any order, and the headings can be in English or Tamil.',
          'ஒவ்வொரு ஆசிரியருக்கும் ஒரு வரிசை, இது போன்ற தலைப்பு வரிசையுடன். நெடுவரிசைகள் எந்த வரிசையிலும் இருக்கலாம்; தலைப்புகள் ஆங்கிலத்திலோ தமிழிலோ இருக்கலாம்.')}</p>
      <div className="sd-table-wrap">
        <table className="sd-table sd-example">
          <caption className="sd-hidden">{t('An example file', 'எடுத்துக்காட்டுக் கோப்பு')}</caption>
          <thead><tr>{example[0].map((heading) => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
          <tbody>{example.slice(1).map((row) => <tr key={row[0]}>{row.map((cell, index) => <td key={index} lang={/[஀-௿]/u.test(cell) ? 'ta' : undefined}>{cell}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <ul className="sd-import-notes">
        {student
          ? <li>{t('Class is a standard from 1 to 10, such as 7, Class 7, VII or 7-A. Parent mobile is optional: weekly reports go there instead of to the student’s own number.',
            'வகுப்பு என்பது 1 முதல் 10 வரையுள்ள வகுப்பு: 7, 7ஆம் வகுப்பு அல்லது 7-A என்று எழுதலாம். பெற்றோர் கைபேசி விருப்பத்துக்குரியது: கொடுத்தால், வார அறிக்கைகள் மாணவரின் எண்ணுக்குப் பதிலாக அங்கே செல்லும்.')}</li>
          : <li>{t('Separate subjects and classes with commas or semicolons. Class teacher of is optional.', 'பாடப்பிரிவுகளையும் வகுப்புகளையும் காற்புள்ளி அல்லது அரைப்புள்ளியால் பிரியுங்கள். வகுப்பாசிரியர் நெடுவரிசை விருப்பத்துக்குரியது.')}</li>}
        <li>{t('Language is English or Tamil, and English when empty. Mobile numbers can have +91 and spaces.', 'மொழி: ஆங்கிலம் அல்லது தமிழ்; காலியாக இருந்தால் ஆங்கிலம். கைபேசி எண்களில் +91-உம் இடைவெளிகளும் இருக்கலாம்.')}</li>
        <li>{t('In Excel, choose Save As, then CSV UTF-8, so that Tamil names are kept.', 'Excel-இல் கோப்பை CSV UTF-8 வடிவில் சேமியுங்கள்; அப்போதுதான் தமிழ்ப் பெயர்கள் சரியாக இருக்கும்.')}</li>
        <li>{t(`Up to ${maximumRows} people at a time. Nobody is added until you have checked the rows.`, `ஒரே நேரத்தில் ${maximumRows} பேர் வரை. வரிசைகளை நீங்கள் சரிபார்க்கும் வரை யாரும் சேர்க்கப்பட மாட்டார்கள்.`)}</li>
      </ul>
      <div className="sd-import-choose">
        <label className="sd-button sd-primary sd-file">
          {busy === 'checking' ? <LoaderCircle size={15} className="sd-spin" /> : <FileUp size={15} />}{t('Choose a CSV file', 'CSV கோப்பைத் தேர்ந்தெடு')}
          <input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" disabled={Boolean(busy)} onChange={choose} />
        </label>
        <a className="sd-button" href={template} download={student ? 'kuralvizhi-students.csv' : 'kuralvizhi-teachers.csv'}><Download size={15} />{t('Download the template', 'மாதிரிக் கோப்பைப் பதிவிறக்கு')}</a>
      </div>
      <details className="sd-paste">
        <summary>{t('Or paste rows copied from a spreadsheet', 'அல்லது விரிதாளிலிருந்து நகலெடுத்த வரிசைகளை ஒட்டுங்கள்')}</summary>
        <label className="sd-hidden" htmlFor="sd-paste-rows">{t('Rows to add', 'சேர்க்க வேண்டிய வரிசைகள்')}</label>
        <textarea id="sd-paste-rows" rows={6} value={pasted} onChange={(event) => setPasted(event.target.value)} />
        <button type="button" className="sd-button" disabled={!pasted.trim() || Boolean(busy)} onClick={() => void check(pasted, t('Pasted rows', 'ஒட்டிய வரிசைகள்'))}>
          <Check size={15} />{t('Check the rows', 'வரிசைகளைச் சரிபார்')}
        </button>
      </details>
      {error && <p className="sd-error" role="alert">{error}</p>}
    </Sheet>
  )
}

/** Confirms new PINs for every student in a class, for example when the slips are lost. */
export function ConfirmClassPins({ classId, students, close, onIssued }: {
  classId: string
  students: Student[]
  close: () => void
  onIssued: (issued: IssuedPin[]) => void
}) {
  const { t, tamil } = useWords()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const item = classById(classId)
  const label = item ? classLabel(item, tamil) : classId
  const demo = students.filter((student) => student.featured && !student.pinIssuedAt)
  return (
    <Sheet form title={t(`New PINs for ${label}?`, `${label}: புதிய PIN-கள் தரலாமா?`)} subtitle={t(`${students.length} ${students.length === 1 ? 'student' : 'students'}`, `${students.length} மாணவர்கள்`)} close={() => { if (!busy) close() }}>
      <div className="sd-confirm">
        <p>{t(`Every student in ${label} gets a new PIN, shown to you once on a sheet of slips. Their old PINs, and the demo PIN, stop working, and anyone signed in is signed out.`,
          `${label} மாணவர்கள் ஒவ்வொருவருக்கும் புதிய PIN கிடைக்கும்; அவை சீட்டுகளாக உங்களுக்கு ஒருமுறை மட்டும் காட்டப்படும். பழைய PIN-களும் மாதிரி PIN-உம் இனி வேலை செய்யாது; உள்நுழைந்திருப்பவர்கள் வெளியேற்றப்படுவார்கள்.`)}</p>
        {demo.length > 0 && (
          <p>{t(`${demo.map((student) => student.name).join(', ')} ${demo.length === 1 ? 'is a demo account and is' : 'are demo accounts and are'} no longer offered with one click on the sign-in page after this.`,
            `${demo.map((student) => student.nameTa).join(', ')}: மாதிரிக் கணக்குகள்; இதன் பிறகு உள்நுழைவுப் பக்கத்தில் ஒரே சொடுக்கில் காட்டப்பட மாட்டார்கள்.`)}</p>
        )}
        {error && <p className="sd-error" role="alert">{error}</p>}
        <div className="sd-form-actions">
          <button type="button" className="sd-button" onClick={close} disabled={busy}>{t('Cancel', 'ரத்துசெய்')}</button>
          <button type="button" className="sd-button sd-primary" disabled={busy} onClick={async () => {
            setBusy(true)
            setError('')
            try {
              onIssued((await newClassPins(classId)).issued)
            } catch (problem) {
              setError(problemText(problem, t('New PINs could not be made.', 'புதிய PIN-களை உருவாக்க முடியவில்லை.'), tamil))
              setBusy(false)
            }
          }}>{busy ? <LoaderCircle size={15} className="sd-spin" /> : <KeyRound size={15} />}{t('Make new PINs', 'புதிய PIN-களை உருவாக்கு')}</button>
        </div>
      </div>
    </Sheet>
  )
}
