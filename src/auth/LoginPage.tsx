import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowLeft, ArrowRight, AudioLines, Eye, EyeOff, GraduationCap, Languages, LoaderCircle, PlayCircle, Presentation, School, UploadCloud,
} from 'lucide-react'
import type { Language } from '../core'
import { demoPin, describeAccount, formatPhone, initials, roleName, type Account, type Role } from './accounts'
import { SignInError, type SignInRequest } from './session'
import { isDemoSchool, schoolName, useSite } from '../site'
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

/**
 * Sign-in for students, teachers and the principal: a mobile number and the PIN the principal gave them, or a sample
 * account of the demo school. The server finds the person by their number, so the role only chooses the samples shown.
 */
export default function LoginPage({ initialRole, language, onLanguage, signIn, onSignedIn, onBack }: {
  initialRole: Role
  language: Language
  onLanguage: (language: Language) => void
  signIn: (request: SignInRequest) => Promise<Account>
  onSignedIn: (account: Account) => void
  onBack: () => void
}) {
  const tamil = language === 'ta'
  const t = (en: string, ta: string) => (tamil ? ta : en)
  const [role, setRole] = useState<Role>(initialRole)
  const [phone, setPhone] = useState('')
  const [pin, setPin] = useState('')
  const [showPin, setShowPin] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // Sample accounts the server no longer offers, for example after the principal gave one its own PIN.
  const [gone, setGone] = useState<string[]>([])
  const pinField = useRef<HTMLInputElement>(null)
  const samples = useSampleAccounts()
  const site = useSite()
  // With demo accounts turned off, or every one given its own PIN, the page offers none.
  const demoAccounts = samples === null || samples.length > 0
  const featured = (samples ?? []).filter((account) => account.role === role && !gone.includes(account.id))

  function chooseRole(next: Role) {
    setRole(next)
    setError('')
  }

  const unreachable = () => t('Could not reach the KuralVizhi server. Check the connection and try again.', 'குரல்விழி சேவையகத்தை அணுக முடியவில்லை. இணைப்பைச் சரிபார்த்து மீண்டும் முயலுங்கள்.')

  function problemText(problem: unknown, request: SignInRequest): string {
    if (!(problem instanceof SignInError)) return unreachable()
    if (problem.status === 401) {
      return t('The mobile number and PIN do not match. Check both, or ask the principal for a new PIN.',
        'கைபேசி எண்ணும் PIN-உம் பொருந்தவில்லை. இரண்டையும் சரிபாருங்கள், அல்லது தலைமை ஆசிரியரிடம் புதிய PIN கேளுங்கள்.')
    }
    if (problem.status === 429) {
      const minutes = Math.max(1, Math.ceil((problem.retryAfter ?? 15 * 60) / 60))
      if (problem.message.startsWith('Too many sign-in tries from this device')) {
        return t(`Too many sign-in tries from this device. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
          `இந்தச் சாதனத்திலிருந்து பலமுறை உள்நுழைய முயன்றுவிட்டீர்கள். ${minutes} நிமிடம் கழித்து மீண்டும் முயலுங்கள்.`)
      }
      return t(`Too many wrong PINs for this number. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}, or ask the principal for a new PIN.`,
        `இந்த எண்ணுக்குப் பலமுறை தவறான PIN உள்ளிடப்பட்டது. ${minutes} நிமிடம் கழித்து மீண்டும் முயலுங்கள், அல்லது தலைமை ஆசிரியரிடம் புதிய PIN கேளுங்கள்.`)
    }
    if (problem.status === 503) {
      return t('Many people are signing in at once. Try again in a minute.', 'ஒரே நேரத்தில் பலர் உள்நுழைகின்றனர். ஒரு நிமிடம் கழித்து மீண்டும் முயலுங்கள்.')
    }
    if (problem.status === 404 && 'accountId' in request) {
      return t('This demo account is not offered any more. The principal may have removed it or given it its own PIN.',
        'இந்த மாதிரிக் கணக்கு இப்போது இல்லை. தலைமை ஆசிரியர் அதை நீக்கியிருக்கலாம், அல்லது அதற்குத் தனி PIN தந்திருக்கலாம்.')
    }
    if (problem.status === 400) return t('Enter a 10-digit mobile number and a 6-digit PIN.', '10 இலக்கக் கைபேசி எண்ணையும் 6 இலக்க PIN-ஐயும் உள்ளிடுங்கள்.')
    return unreachable()
  }

  async function finish(request: SignInRequest) {
    setBusy(true)
    setError('')
    try {
      onSignedIn(await signIn(request))
    } catch (problem) {
      setError(problemText(problem, request))
      if ('accountId' in request && problem instanceof SignInError && problem.status === 404) setGone((ids) => [...ids, request.accountId])
      if ('pin' in request) {
        setPin('')
        pinField.current?.focus()
      }
      setBusy(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const digits = phone.replace(/\D/g, '').slice(-10)
    setPhone(digits)
    if (digits.length !== 10) {
      setError(t('Enter a 10-digit mobile number.', '10 இலக்க கைபேசி எண்ணை உள்ளிடுங்கள்.'))
      return
    }
    if (!/^\d{6}$/.test(pin)) {
      setError(t('Enter your 6-digit PIN.', 'உங்கள் 6 இலக்க PIN-ஐ உள்ளிடுங்கள்.'))
      pinField.current?.focus()
      return
    }
    void finish({ phone: digits, pin })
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
          <p className="auth-school">{schoolName(site, tamil)}</p>
          <div className="auth-roles" role="radiogroup" aria-label={t('I am a', 'நான்')}>
            {roles.map(({ role: option, Icon }) => (
              <button key={option} type="button" role="radio" aria-checked={role === option} onClick={() => chooseRole(option)}>
                <Icon size={18} />{roleName(option, tamil)}
              </button>
            ))}
          </div>

          <form className="auth-form" onSubmit={submit} noValidate>
            <label htmlFor="auth-phone">{t('Mobile number', 'கைபேசி எண்')}</label>
            <div className="auth-phone"><span>+91</span><input id="auth-phone" inputMode="numeric" autoComplete="tel-national" maxLength={14}
              value={phone} placeholder="90000 00101" onChange={(event) => setPhone(event.target.value)} /></div>
            <label htmlFor="auth-pin">{t('PIN', 'PIN எண்')}</label>
            <div className="auth-pin">
              <input id="auth-pin" ref={pinField} className="auth-code" type={showPin ? 'text' : 'password'} inputMode="numeric"
                autoComplete="current-password" maxLength={6} aria-describedby="auth-pin-hint"
                value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} />
              <button type="button" className="auth-show" aria-label={t('Show PIN', 'PIN-ஐக் காட்டு')} aria-pressed={showPin}
                title={t('Show PIN', 'PIN-ஐக் காட்டு')} onClick={() => setShowPin(!showPin)}>
                {showPin ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
              </button>
            </div>
            <p className="auth-hint" id="auth-pin-hint">{t(`The 6-digit PIN from your school. Forgot it? Ask the principal for a new one.${demoAccounts ? ` Demo accounts use ${demoPin}.` : ''}`,
              `உங்கள் பள்ளி தந்த 6 இலக்க PIN. மறந்துவிட்டால், தலைமை ஆசிரியரிடம் புதியது கேளுங்கள்.${demoAccounts ? ` மாதிரிக் கணக்குகளின் PIN ${demoPin}.` : ''}`)}</p>
            <button className="auth-primary" disabled={busy}>{busy ? <LoaderCircle size={16} className="auth-spin" /> : null}{t('Sign in', 'உள்நுழை')}<ArrowRight size={16} /></button>
          </form>
          {error && <p className="auth-error" role="alert">{error}</p>}

          {demoAccounts && <div className="auth-demo">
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
          </div>}
          <p className="auth-note">{isDemoSchool(site)
            ? t('A fictional demo school. Everyone signs in with a PIN from the principal, so no SMS is needed. The server checks every request against the signed-in role.',
              'இது ஒரு கற்பனை மாதிரிப் பள்ளி. ஒவ்வொருவரும் தலைமை ஆசிரியர் தந்த PIN மூலம் உள்நுழைகிறார்கள், அதனால் குறுஞ்செய்தி தேவையில்லை. ஒவ்வொரு கோரிக்கையையும் உள்நுழைந்தவரின் பங்கிற்கு ஏற்ப சேவையகம் சரிபார்க்கிறது.')
            : t('Everyone signs in with a PIN from the principal, so no SMS is needed. The server checks every request against the signed-in role.',
              'ஒவ்வொருவரும் தலைமை ஆசிரியர் தந்த PIN மூலம் உள்நுழைகிறார்கள், அதனால் குறுஞ்செய்தி தேவையில்லை. ஒவ்வொரு கோரிக்கையையும் உள்நுழைந்தவரின் பங்கிற்கு ஏற்ப சேவையகம் சரிபார்க்கிறது.')}</p>
        </section>
      </main>
    </div>
  )
}
