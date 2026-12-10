import { useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, AudioLines, GraduationCap, Languages, PlayCircle, Presentation, UploadCloud } from 'lucide-react'
import type { Language } from '../core'
import { accounts, demoOtp, demoSchool, formatPhone, initials, type Account, type Role } from './accounts'
import './auth.css'

/** Demonstration sign-in for teachers and students: a mobile number and one-time code, or a sample account. */
export default function LoginPage({ initialRole, language, onLanguage, onSignedIn, onBack }: {
  initialRole: Role
  language: Language
  onLanguage: (language: Language) => void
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
  const matching = accounts.find((account) => account.role === role && account.phone === phone)
  const roleName = role === 'teacher' ? t('teacher', 'ஆசிரியர்') : t('student', 'மாணவர்')

  function chooseRole(next: Role) {
    setRole(next)
    setStep('phone')
    setCode('')
    setError('')
  }

  function sendCode(event: FormEvent) {
    event.preventDefault()
    const digits = phone.replace(/\D/g, '').slice(-10)
    setPhone(digits)
    if (digits.length !== 10) {
      setError(t('Enter a 10-digit mobile number.', '10 இலக்க கைபேசி எண்ணை உள்ளிடுங்கள்.'))
      return
    }
    if (!accounts.some((account) => account.role === role && account.phone === digits)) {
      setError(t(`No ${roleName} demo account uses this number. Choose one of the demo accounts below.`,
        `இந்த எண்ணில் ${roleName} மாதிரிக் கணக்கு இல்லை. கீழே உள்ள மாதிரிக் கணக்குகளில் ஒன்றைத் தேர்ந்தெடுங்கள்.`))
      return
    }
    setError('')
    setStep('code')
  }

  function verify(event: FormEvent) {
    event.preventDefault()
    if (code.trim() !== demoOtp || !matching) {
      setError(t('That code is not right. In this demo the code is 123456.', 'குறியீடு தவறு. இந்த மாதிரியில் குறியீடு 123456.'))
      return
    }
    onSignedIn(matching)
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
        </ul>
      </aside>

      <main className="auth-main">
        <div className="auth-top">
          <button type="button" className="auth-back" onClick={onBack}><ArrowLeft size={16} />{t('Overview', 'முகப்பு')}</button>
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
            <button type="button" role="radio" aria-checked={role === 'teacher'} onClick={() => chooseRole('teacher')}><Presentation size={18} />{t('Teacher', 'ஆசிரியர்')}</button>
            <button type="button" role="radio" aria-checked={role === 'student'} onClick={() => chooseRole('student')}><GraduationCap size={18} />{t('Student', 'மாணவர்')}</button>
          </div>

          {step === 'phone' ? (
            <form className="auth-form" onSubmit={sendCode} noValidate>
              <label htmlFor="auth-phone">{t('Mobile number', 'கைபேசி எண்')}</label>
              <div className="auth-phone"><span>+91</span><input id="auth-phone" inputMode="numeric" autoComplete="tel-national" maxLength={14}
                value={phone} placeholder="90000 00101" onChange={(event) => setPhone(event.target.value)} /></div>
              <button className="auth-primary">{t('Send code', 'குறியீட்டை அனுப்பு')}<ArrowRight size={16} /></button>
            </form>
          ) : (
            <form className="auth-form" onSubmit={verify} noValidate>
              <p className="auth-sent">{t(`Enter the 6-digit code sent to +91 ${formatPhone(phone)}.`, `+91 ${formatPhone(phone)} எண்ணுக்கு அனுப்பிய 6 இலக்கக் குறியீட்டை உள்ளிடுங்கள்.`)}</p>
              <label htmlFor="auth-code">{t('One-time code', 'ஒருமுறைக் குறியீடு')}</label>
              <input id="auth-code" className="auth-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus
                value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} />
              <p className="auth-hint">{t('Demo: no SMS is sent. Use 123456.', 'மாதிரி: குறுஞ்செய்தி அனுப்பப்படாது. 123456 பயன்படுத்துங்கள்.')}</p>
              <button className="auth-primary">{t('Verify and sign in', 'சரிபார்த்து உள்நுழை')}<ArrowRight size={16} /></button>
              <button type="button" className="auth-link" onClick={() => { setStep('phone'); setCode(''); setError('') }}>{t('Change number', 'எண்ணை மாற்று')}</button>
            </form>
          )}
          {error && <p className="auth-error" role="alert">{error}</p>}

          <div className="auth-demo">
            <h3>{t('Or continue with a demo account', 'அல்லது மாதிரிக் கணக்கில் தொடருங்கள்')}</h3>
            <ul>
              {accounts.filter((account) => account.role === role).map((account) => (
                <li key={account.id}>
                  <button type="button" onClick={() => onSignedIn(account)} aria-label={t(`Continue as ${account.name}`, `${account.nameTa} ஆகத் தொடர்`)}>
                    <span className="auth-avatar" style={{ background: account.color }} aria-hidden="true">{initials(account)}</span>
                    <span className="auth-person"><strong>{tamil ? account.nameTa : account.name}</strong><small>{tamil ? account.detailTa : account.detail} · +91 {formatPhone(account.phone)}</small></span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <p className="auth-note">{t('A demonstration sign-in with fictional accounts. No SMS is sent and nothing leaves this browser.',
            'கற்பனைக் கணக்குகளுடன் கூடிய மாதிரி உள்நுழைவு. குறுஞ்செய்தி அனுப்பப்படாது, எதுவும் இந்த உலாவியை விட்டு வெளியேறாது.')}</p>
        </section>
      </main>
    </div>
  )
}
