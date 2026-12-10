import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, AudioLines, GraduationCap, Languages, LoaderCircle, PlayCircle, Presentation, School, UploadCloud } from 'lucide-react'
import type { Language } from '../core'
import { demoSchool, describeAccount, formatPhone, initials, roleName, type Account, type Role } from './accounts'
import { SignInError, type SignInRequest } from './session'
import './auth.css'

/** The sample accounts the server offers for one-click sign-in. */
function useSampleAccounts() {
  const [samples, setSamples] = useState<Account[] | null>(null)
  useEffect(() => {
    let active = true
    fetch('/api/session/accounts', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() as Promise<{ accounts: Account[] }> : Promise.reject(new Error('Unavailable'))))
      .then((body) => { if (active) setSamples(body.accounts) })
      .catch(() => { if (active) setSamples([]) })
    return () => { active = false }
  }, [])
  return samples
}

const roles: { role: Role; Icon: typeof Presentation }[] = [
  { role: 'student', Icon: GraduationCap },
  { role: 'teacher', Icon: Presentation },
  { role: 'admin', Icon: School },
]

/** Sign-in for students, teachers and the principal: a mobile number and one-time code, or a sample account. */
export default function LoginPage({ initialRole, language, onLanguage, signIn, requestCode, onSignedIn, onBack }: {
  initialRole: Role
  language: Language
  onLanguage: (language: Language) => void
  signIn: (request: SignInRequest) => Promise<Account>
  requestCode: (role: Role, phone: string) => Promise<void>
  onSignedIn: (account: Account) => void
  onBack: () => void
}) {
  const tamil = language === 'ta'
  const t = (en: string, ta: string) => (tamil ? ta : en)
  const [role, setRole] = useState<Role>(initialRole)
  const [phone, setPhone] = useState('')
  const [step, setStep] = useState<'phone' | 'code'>('phone')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const name = roleName(role, tamil)
  const samples = useSampleAccounts()
  const featured = (samples ?? []).filter((account) => account.role === role)

  function chooseRole(next: Role) {
    setRole(next)
    setStep('phone')
    setCode('')
    setError('')
  }

  const unreachable = () => t('Could not reach the KuralVizhi server. Check the connection and try again.', 'குரல்விழி சேவையகத்தை அணுக முடியவில்லை. இணைப்பைச் சரிபார்த்து மீண்டும் முயலுங்கள்.')

  async function sendCode(event: FormEvent) {
    event.preventDefault()
    const digits = phone.replace(/\D/g, '').slice(-10)
    setPhone(digits)
    if (digits.length !== 10) {
      setError(t('Enter a 10-digit mobile number.', '10 இலக்க கைபேசி எண்ணை உள்ளிடுங்கள்.'))
      return
    }
    setBusy(true)
    setError('')
    try {
      await requestCode(role, digits)
      setStep('code')
    } catch (problem) {
      setError(problem instanceof SignInError && problem.status === 404
        ? t(`No ${name.toLowerCase()} demo account uses this number. Choose one of the demo accounts below.`,
          `இந்த எண்ணில் ${name} மாதிரிக் கணக்கு இல்லை. கீழே உள்ள மாதிரிக் கணக்குகளில் ஒன்றைத் தேர்ந்தெடுங்கள்.`)
        : unreachable())
    } finally {
      setBusy(false)
    }
  }

  async function finish(request: SignInRequest) {
    setBusy(true)
    setError('')
    try {
      onSignedIn(await signIn(request))
    } catch (problem) {
      setError(problem instanceof SignInError && problem.status === 401
        ? t('That code is not right. In this demo the code is 123456.', 'குறியீடு தவறு. இந்த மாதிரியில் குறியீடு 123456.')
        : problem instanceof SignInError && problem.status === 404
          ? t('This account could not be found. It may have been removed by the principal.', 'இந்தக் கணக்கு கிடைக்கவில்லை. தலைமை ஆசிரியர் அதை நீக்கியிருக்கலாம்.')
          : unreachable())
      setBusy(false)
    }
  }

  function verify(event: FormEvent) {
    event.preventDefault()
    if (!/^\d{6}$/.test(code.trim())) {
      setError(t('Enter the 6-digit code.', '6 இலக்கக் குறியீட்டை உள்ளிடுங்கள்.'))
      return
    }
    void finish({ role, phone, code: code.trim() })
  }

  return (
    <div className="auth-page" lang={language}>
      <aside className="auth-brand">
        <div className="auth-logo"><img src="/mark.svg" alt="" /><span><strong>KuralVizhi <b>AI</b></strong><small lang="ta">குரல்விழி</small></span></div>
        <h1>{t('Hear the Knowledge.', 'அறிவைக் கேளுங்கள்.')}<br /><em>{t('See the Meaning.', 'பொருளைக் காணுங்கள்.')}</em></h1>
        <ul>
          <li><UploadCloud size={18} />{t('Teachers upload a class once.', 'ஆசிரியர் வகுப்பை ஒருமுறை பதிவேற்றுகிறார்.')}</li>
          <li><AudioLines size={18} />{t('Students ask aloud in Tamil or English.', 'மாணவர்கள் தமிழிலோ ஆங்கிலத்திலோ குரலில் கேட்கிறார்கள்.')}</li>
          <li><PlayCircle size={18} />{t('Every answer points to the moment in class.', 'ஒவ்வொரு பதிலும் வகுப்பின் அந்தத் தருணத்தைக் காட்டுகிறது.')}</li>
          <li><School size={18} />{t('The principal sees which classes need help.', 'எந்த வகுப்புக்கு உதவி தேவை என்பதைத் தலைமை ஆசிரியர் பார்க்கிறார்.')}</li>
        </ul>
      </aside>

      <main className="auth-main">
        <div className="auth-top">
          <button type="button" className="auth-back" onClick={onBack}><ArrowLeft size={16} />{t('Home', 'முகப்பு')}</button>
          <div className="auth-language" role="group" aria-label={t('Language', 'மொழி')}>
            <Languages size={15} />
            <button type="button" lang="en" aria-pressed={language === 'en'} onClick={() => onLanguage('en')}>English</button>
            <button type="button" lang="ta" aria-pressed={language === 'ta'} onClick={() => onLanguage('ta')}>தமிழ்</button>
          </div>
        </div>

        <section className="auth-card" aria-labelledby="auth-title">
          <h2 id="auth-title">{t('Sign in', 'உள்நுழைக')}</h2>
          <p className="auth-school">{tamil ? demoSchool.nameTa : demoSchool.name}</p>
          <div className="auth-roles" role="radiogroup" aria-label={t('I am a', 'நான்')}>
            {roles.map(({ role: option, Icon }) => (
              <button key={option} type="button" role="radio" aria-checked={role === option} onClick={() => chooseRole(option)}>
                <Icon size={18} />{roleName(option, tamil)}
              </button>
            ))}
          </div>

          {step === 'phone' ? (
            <form className="auth-form" onSubmit={sendCode} noValidate>
              <label htmlFor="auth-phone">{t('Mobile number', 'கைபேசி எண்')}</label>
              <div className="auth-phone"><span>+91</span><input id="auth-phone" inputMode="numeric" autoComplete="tel-national" maxLength={14}
                value={phone} placeholder="90000 00101" onChange={(event) => setPhone(event.target.value)} /></div>
              <button className="auth-primary" disabled={busy}>{busy ? <LoaderCircle size={16} className="auth-spin" /> : null}{t('Send code', 'குறியீட்டை அனுப்பு')}<ArrowRight size={16} /></button>
            </form>
          ) : (
            <form className="auth-form" onSubmit={verify} noValidate>
              <p className="auth-sent">{t(`Enter the 6-digit code sent to +91 ${formatPhone(phone)}.`, `+91 ${formatPhone(phone)} எண்ணுக்கு அனுப்பிய 6 இலக்கக் குறியீட்டை உள்ளிடுங்கள்.`)}</p>
              <label htmlFor="auth-code">{t('One-time code', 'ஒருமுறைக் குறியீடு')}</label>
              <input id="auth-code" className="auth-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus
                value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} />
              <p className="auth-hint">{t('Demo: no SMS is sent. Use 123456.', 'மாதிரி: குறுஞ்செய்தி அனுப்பப்படாது. 123456 பயன்படுத்துங்கள்.')}</p>
              <button className="auth-primary" disabled={busy}>{busy ? <LoaderCircle size={16} className="auth-spin" /> : null}{t('Verify and sign in', 'சரிபார்த்து உள்நுழை')}<ArrowRight size={16} /></button>
              <button type="button" className="auth-link" onClick={() => { setStep('phone'); setCode(''); setError('') }}>{t('Change number', 'எண்ணை மாற்று')}</button>
            </form>
          )}
          {error && <p className="auth-error" role="alert">{error}</p>}

          <div className="auth-demo">
            <h3>{t('Or continue with a demo account', 'அல்லது மாதிரிக் கணக்கில் தொடருங்கள்')}</h3>
            {samples === null && <p className="auth-hint" role="status"><LoaderCircle size={14} className="auth-spin" />{t('Loading demo accounts…', 'மாதிரிக் கணக்குகள் ஏற்றப்படுகின்றன…')}</p>}
            <ul>
              {featured.map((account) => (
                <li key={account.id}>
                  <button type="button" disabled={busy} onClick={() => void finish({ accountId: account.id })}
                    aria-label={t(`Continue as ${account.name}`, `${account.nameTa} ஆகத் தொடர்`)}>
                    <span className="auth-avatar" style={{ background: account.color }} aria-hidden="true">{initials(account)}</span>
                    <span className="auth-person"><strong>{tamil ? account.nameTa : account.name}</strong><small>{describeAccount(account, tamil)} · +91 {formatPhone(account.phone)}</small></span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <p className="auth-note">{t('A demonstration sign-in with a fictional school. No SMS is sent. The server checks every request against the signed-in role.',
            'கற்பனைப் பள்ளியுடன் கூடிய மாதிரி உள்நுழைவு. குறுஞ்செய்தி அனுப்பப்படாது. ஒவ்வொரு கோரிக்கையையும் உள்நுழைந்தவரின் பங்கிற்கு ஏற்ப சேவையகம் சரிபார்க்கிறது.')}</p>
        </section>
      </main>
    </div>
  )
}
