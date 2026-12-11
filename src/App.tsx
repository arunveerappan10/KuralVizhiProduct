import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Accessibility,
  AudioLines,
  BarChart3,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Database,
  House,
  Languages,
  Layers3,
  LoaderCircle,
  LogOut,
  Menu,
  MessageCircleQuestion,
  Mic,
  PanelLeft,
  Presentation,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  Volume2,
  X,
} from 'lucide-react'
import HomePage from './home/HomePage'
import TeacherStudio from './teacher/TeacherStudio'
import StudentWorkspace from './student/StudentWorkspace'
import VideoUpload from './teacher/VideoUpload'
import QuestionQueue from './teacher/QuestionQueue'
import SchoolDashboard from './school/SchoolDashboard'
import { demoSchool, describeAccount, homeRoute, initials, roleName, type Account, type Role } from './auth/accounts'
import LoginPage from './auth/LoginPage'
import { useSession } from './auth/session'
import { listDoubts, onDoubtsChanged } from './schoolApi'
import { tutorStatus, type TutorStatus } from './videoApi'

/** Questions waiting for a teacher's answer, or answers a student has not seen yet. */
function useDoubtCount(account: Account | null, route: string): number {
  const [count, setCount] = useState(0)
  const role = account?.role
  useEffect(() => {
    if (role !== 'teacher' && role !== 'student') {
      setCount(0)
      return
    }
    let active = true
    const check = () => {
      listDoubts().then((doubts) => {
        if (active) setCount(doubts.filter((doubt) => role === 'teacher' ? doubt.status === 'open' : doubt.status !== 'open' && !doubt.seenAt).length)
      }).catch(() => undefined)
    }
    check()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') check() }, 30000)
    const stop = onDoubtsChanged(check)
    return () => {
      active = false
      window.clearInterval(timer)
      stop()
    }
  }, [account?.id, role, route])
  return count
}

type Panel = 'navigation' | 'accessibility' | 'status' | 'language' | 'guide' | 'profile' | null
function hashRoute() {
  return window.location.hash.replace(/^#\/?/, '')
}
function preference(key: string, fallback: string) {
  try {
    return localStorage.getItem('kuralvizhi.' + key) ?? fallback
  } catch {
    return fallback
  }
}
function setPreference(key: string, value: string) {
  try {
    localStorage.setItem('kuralvizhi.' + key, value)
  } catch {
    /* Preferences still apply in memory. */
  }
}

function Popup({
  title,
  close,
  children,
  drawer = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  drawer?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = ref.current
    element?.showModal()
    return () => element?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={'app-popup' + (drawer ? ' nav-drawer' : '')}
      aria-label={title}
      onCancel={close}
      onClick={(event) => {
        if (event.target === ref.current) {
          const r = ref.current!.getBoundingClientRect()
          if (
            event.clientX < r.left ||
            event.clientX > r.right ||
            event.clientY < r.top ||
            event.clientY > r.bottom
          )
            close()
        }
      }}
    >
      <header>
        <h2>{title}</h2>
        <button className="bare-icon" onClick={close} aria-label="Close dialog">
          <X size={20} />
        </button>
      </header>
      {children}
    </dialog>
  )
}

const loginRoles: Record<string, Role> = { student: 'student', teacher: 'teacher', admin: 'admin', principal: 'admin' }

export default function App() {
  const [route, setRoute] = useState(hashRoute)
  const [panel, setPanel] = useState<Panel>(null)
  const [language, setLanguage] = useState<'en' | 'ta'>(() =>
    preference('language', 'en') === 'ta' ? 'ta' : 'en',
  )
  const [contrast, setContrast] = useState(() => preference('contrast', 'normal') === 'high')
  const [size, setSize] = useState(() => preference('textSize', '100'))
  const [health, setHealth] = useState<'checking' | 'online' | 'offline'>('checking')
  const main = useRef<HTMLElement>(null)
  const tamil = language === 'ta'
  const t = (en: string, ta: string) => (tamil ? ta : en)
  const [area, lessonId] = route.split('/')
  const isLogin = area === 'login'
  const isReader = area === 'student' || area === 'library'
  const isUpload = area === 'upload'
  const isStudio = area === 'teacher'
  const isQuestions = area === 'questions'
  const isSchool = area === 'school'
  const isHome = !isLogin && !isReader && !isUpload && !isStudio && !isQuestions && !isSchool
  const [ai, setAi] = useState<TutorStatus | null>(null)
  const session = useSession()
  const account = session.account
  const doubtCount = useDoubtCount(account, route)
  // Teaching tools need a teacher and the school dashboard needs the principal. Lessons need any account.
  const requiredRole: Role | null = isUpload || isStudio || isQuestions ? 'teacher' : isSchool ? 'admin' : null
  const needsAccount = isReader || requiredRole !== null
  const checking = needsAccount && !account && !session.ready
  const showLogin = isLogin || (needsAccount && !account && session.ready)
  const forbidden = account && requiredRole && account.role !== requiredRole ? requiredRole : null
  const title = isHome
    ? t('Voice-first learning', 'குரல்வழிக் கற்றல்')
    : showLogin
      ? t('Sign in', 'உள்நுழைக')
      : isUpload
        ? t('Class videos', 'வகுப்பு வீடியோக்கள்')
        : isStudio
          ? t('Teacher Studio', 'ஆசிரியர் அரங்கு')
          : isQuestions
            ? t('Student questions', 'மாணவர் கேள்விகள்')
          : isSchool
            ? t('School dashboard', 'பள்ளிப் பார்வைப் பலகை')
            : lessonId
              ? t('Lesson', 'பாடம்')
              : account?.role === 'student'
                ? t('My lessons', 'என் பாடங்கள்')
                : t('Lesson library', 'பாட நூலகம்')

  useEffect(() => {
    const sync = () => {
      setRoute(hashRoute())
      setPanel(null)
      window.scrollTo(0, 0)
      main.current?.focus({ preventScroll: true })
    }
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  useEffect(() => {
    document.documentElement.dataset.contrast = contrast ? 'high' : 'normal'
    document.documentElement.style.fontSize = { 100: '100%', 112: '112.5%', 125: '125%' }[size] || '100%'
    document.documentElement.lang = language
    setPreference('contrast', contrast ? 'high' : 'normal')
    setPreference('textSize', size)
    setPreference('language', language)
  }, [contrast, size, language])
  useEffect(() => {
    document.title = isHome ? 'KuralVizhi AI · ' + title : title + ' · KuralVizhi AI'
  }, [title, isHome])
  useEffect(() => {
    const controller = new AbortController()
    const check = () =>
      fetch('/api/health', { signal: controller.signal, cache: 'no-store' })
        .then(async (r) => {
          const ok = r.ok && (await r.json()).status === 'ok'
          if (!controller.signal.aborted) setHealth(ok ? 'online' : 'offline')
        })
        .catch(() => {
          if (!controller.signal.aborted) setHealth('offline')
        })
    void check()
    tutorStatus().then(setAi).catch(() => setAi(null))
    const interval = window.setInterval(check, 30000)
    return () => {
      controller.abort()
      window.clearInterval(interval)
    }
  }, [])
  function navigate(path: string) {
    setPanel(null)
    window.location.hash = '/' + path
  }
  async function signOut(next = '') {
    await session.signOut()
    navigate(next)
  }
  const healthLabel =
    health === 'online'
      ? t('System online', 'இணைப்பில் உள்ளது')
      : health === 'offline'
        ? t('Server offline', 'இணைப்பு இல்லை')
        : t('Connecting', 'இணைக்கிறது')
  const statusLabel = t('System status', 'செயல்பாட்டு நிலை')
  const navLink = (path: string, label: string, icon: ReactNode, active: boolean, badge?: { count: number; label: string }) => (
    <a
      href={'#/' + path}
      onClick={() => setPanel(null)}
      aria-current={active ? 'page' : undefined}
      className={'nav-link' + (active ? ' active' : '')}
    >
      {icon}
      <span>{label}</span>
      {badge && badge.count > 0 && <b className="nav-badge"><span aria-hidden="true">{badge.count}</span><span className="visually-hidden">, {badge.label}</span></b>}
    </a>
  )
  const libraryLabel = account?.role === 'student' ? t('My lessons', 'என் பாடங்கள்') : t('Lesson library', 'பாட நூலகம்')
  function navigation() {
    return (
      <>
        <div className="nav-block">
          <p className="nav-label">{t('WORKSPACE', 'பணியிடம்')}</p>
          {account?.role === 'admin' && navLink('school', t('School dashboard', 'பள்ளிப் பார்வைப் பலகை'), <BarChart3 />, isSchool)}
          {account?.role === 'teacher' && navLink('upload', t('Class videos', 'வகுப்பு வீடியோக்கள்'), <UploadCloud />, isUpload)}
          {account?.role === 'teacher' && navLink('teacher', t('Teacher Studio', 'ஆசிரியர் அரங்கு'), <Presentation />, isStudio)}
          {account?.role === 'teacher' && navLink('questions', t('Student questions', 'மாணவர் கேள்விகள்'), <MessageCircleQuestion />, isQuestions,
            { count: doubtCount, label: t(`${doubtCount} waiting`, `${doubtCount} காத்திருக்கின்றன`) })}
          {navLink('library', libraryLabel, <BookOpen />, isReader, account?.role === 'student'
            ? { count: doubtCount, label: t(`${doubtCount} new ${doubtCount === 1 ? 'answer' : 'answers'} from your teachers`, `ஆசிரியர்களிடமிருந்து ${doubtCount} புதிய பதில்கள்`) } : undefined)}
        </div>
        <div className="nav-block">
          <p className="nav-label">{t('EXPLORE', 'கண்டறிக')}</p>
          {navLink('', t('KuralVizhi home', 'குரல்விழி முகப்பு'), <House />, false)}
          <button className="nav-link" onClick={() => setPanel('guide')}>
            <CircleHelp />
            <span>{t('How it works', 'செயல்முறை')}</span>
          </button>
        </div>
      </>
    )
  }
  const capabilities = [
    {
      Icon: Database,
      name: 'Lesson storage',
      detail: health === 'online' ? 'Connected to the lesson server' : 'Waiting for the lesson server',
      ready: health === 'online',
    },
    {
      Icon: ShieldCheck,
      name: 'Signed-in access',
      detail: account ? 'The server checks every request against ' + account.name + '’s role.' : 'Sign in to open lessons.',
      ready: Boolean(account),
    },
    {
      Icon: Sparkles,
      name: 'AI tutor',
      detail: ai?.ai ? ai.provider + ' explains class videos (' + ai.model + ').' : 'Add a free GEMINI_API_KEY, an ANTHROPIC_API_KEY or an Ollama model on the server.',
      ready: Boolean(ai?.ai),
    },
    {
      Icon: AudioLines,
      name: 'Class video transcription',
      detail: ai ? 'Offline speech recognition with ' + ai.speech.split('/').pop() + '.' : 'Needs the full server (Docker or Node.js).',
      ready: Boolean(ai),
    },
    {
      Icon: Layers3,
      name: 'Semantic binding',
      detail: 'Local rules match speech, gestures and board history.',
      ready: true,
    },
    {
      Icon: Mic,
      name: 'Voice input',
      detail: 'Typed questions and explanations are always available.',
      ready: 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window,
    },
    {
      Icon: AudioLines,
      name: 'Audio recording',
      detail: 'Microphone permission is requested in Teacher Studio.',
      ready: typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia,
    },
    {
      Icon: Camera,
      name: 'Classroom camera',
      detail: 'Teacher Studio requests camera permission when you enable a preview.',
      ready: !!navigator.mediaDevices?.getUserMedia,
    },
    {
      Icon: Volume2,
      name: 'Spoken responses',
      detail: 'English and Tamil voices depend on this device.',
      ready: 'speechSynthesis' in window,
    },
  ]
  const accessibilityTitle = t('Accessibility', 'அணுகல் வசதிகள்')

  if (isHome) {
    return <HomePage language={language} onLanguage={setLanguage} account={account} onNavigate={navigate} />
  }
  if (checking) {
    return <div className="app-checking" role="status"><LoaderCircle size={22} />{t('Checking your sign-in…', 'உள்நுழைவைச் சரிபார்க்கிறது…')}</div>
  }
  if (showLogin) {
    const role: Role = isLogin ? loginRoles[lessonId] ?? 'student' : requiredRole ?? 'student'
    return (
      <LoginPage
        key={role}
        initialRole={role}
        language={language}
        onLanguage={setLanguage}
        signIn={session.signIn}
        onBack={() => navigate('')}
        onSignedIn={(next) => {
          setLanguage(next.language)
          // From the sign-in page, go to each role's starting point. Otherwise stay on the requested page.
          if (isLogin) navigate(homeRoute(next))
        }}
      />
    )
  }
  const roleLabel = account ? roleName(account.role, tamil) : ''
  return (
    <div className="app-shell">
      <a
        href="#workspace-main"
        className="skip-link"
        onClick={(e) => {
          e.preventDefault()
          main.current?.focus()
        }}
      >
        Skip to workspace
      </a>
      <aside className="app-sidebar">
        <a href="#/" className="brand" aria-label="KuralVizhi AI home">
          <img alt="" src="/mark.svg" />
          <span>
            <strong>
              KuralVizhi <b>AI</b>
            </strong>
            <small lang="ta">குரல்விழி</small>
          </span>
        </a>
        <nav aria-label="Workspace navigation">{navigation()}</nav>
        <div className="side-bottom">
          <button className="nav-link" onClick={() => setPanel('accessibility')}>
            <Accessibility />
            <span>{accessibilityTitle}</span>
          </button>
          {account && (
            <button className="local-info account-info" onClick={() => setPanel('profile')}>
              <span className="profile-avatar" style={{ background: account.color }} aria-hidden="true">{initials(account)}</span>
              <span>
                <strong>{tamil ? account.nameTa : account.name}</strong>
                <small>{roleLabel}</small>
              </span>
            </button>
          )}
        </div>
      </aside>
      <div className="app-content">
        <header className="topbar">
          <div className="breadcrumb">
            <PanelLeft className="desktop-only" size={18} />
            <button
              className="bare-icon mobile-menu"
              onClick={() => setPanel('navigation')}
              aria-label="Open navigation"
            >
              <Menu size={21} />
            </button>
            <span className="crumb-workspace">{t('Workspace', 'பணியிடம்')}</span>
            <ChevronRight size={13} className="crumb-separator" />
            <strong>{title}</strong>
          </div>
          <div className="top-actions">
            <button
              className={'system-button ' + health}
              onClick={() => setPanel('status')}
              aria-label={statusLabel + ', ' + healthLabel}
            >
              <i />
              {healthLabel}
            </button>
            <span className="top-divider" />
            <button
              className="lang-button"
              aria-label="Choose workspace language"
              onClick={() => setPanel('language')}
            >
              <Languages size={16} />
              {t('English', 'தமிழ்')}
              <ChevronDown size={13} />
            </button>
            <span className="top-divider" />
            {account && (
              <button className="profile-button" onClick={() => setPanel('profile')} aria-label={t('Your account', 'உங்கள் கணக்கு') + ', ' + account.name}>
                <span className="profile-avatar" style={{ background: account.color }} aria-hidden="true">{initials(account)}</span>
                <span className="profile-name">{(tamil ? account.nameTa : account.name).split(' ')[0]}</span>
              </button>
            )}
          </div>
        </header>
        <main id="workspace-main" ref={main} tabIndex={-1} className="workspace-main">
          {forbidden && account ? (
            <section className="teachers-only">
              <h1>{forbidden === 'teacher' ? t('This page is for teachers', 'இந்தப் பக்கம் ஆசிரியர்களுக்கானது') : t('This page is for the principal', 'இந்தப் பக்கம் தலைமை ஆசிரியருக்கானது')}</h1>
              <p>
                {t(`You are signed in as ${account.name}, ${roleLabel.toLowerCase()}.`, `நீங்கள் உள்நுழைந்துள்ள கணக்கு: ${account.nameTa}, ${roleLabel}.`)}
              </p>
              <div>
                <button className="dialog-primary" onClick={() => navigate(homeRoute(account))}>{t('Go to my workspace', 'என் பணியிடத்துக்குச் செல்')}</button>
                <button className="signin-button" onClick={() => void signOut('login/' + forbidden)}>
                  {forbidden === 'teacher' ? t('Sign in as a teacher', 'ஆசிரியராக உள்நுழை') : t('Sign in as the principal', 'தலைமை ஆசிரியராக உள்நுழை')}
                </button>
              </div>
            </section>
          ) : isSchool && account?.role === 'admin' ? (
            <div lang="en">
              <SchoolDashboard account={account} onOpenLesson={(id) => navigate('student/' + id)} />
            </div>
          ) : isUpload && account?.role === 'teacher' ? (
            <div lang="en">
              <VideoUpload account={account} onOpenStudent={(id) => navigate('student/' + id)} onOpenQuestions={() => navigate('questions')} />
            </div>
          ) : isQuestions && account?.role === 'teacher' ? (
            <div lang="en">
              <QuestionQueue account={account} onOpenLesson={(id) => navigate('student/' + id)} />
            </div>
          ) : isStudio && account?.role === 'teacher' ? (
            <div lang="en">
              <TeacherStudio account={account} onOpenStudent={(id) => navigate('student/' + id)} />
            </div>
          ) : account ? (
            <StudentWorkspace
              account={account}
              language={language}
              onLanguageChange={setLanguage}
              lessonId={lessonId}
              onSelectLesson={(id) => navigate(id ? 'student/' + id : 'library')}
            />
          ) : null}
        </main>
      </div>
      {panel === 'navigation' && (
        <Popup title="KuralVizhi AI" drawer close={() => setPanel(null)}>
          <nav aria-label="Mobile workspace navigation">
            {navigation()}
            <button className="nav-link" onClick={() => setPanel('accessibility')}>
              <Accessibility />
              {accessibilityTitle}
            </button>
          </nav>
        </Popup>
      )}
      {panel === 'profile' && account && (
        <Popup title={t('Your account', 'உங்கள் கணக்கு')} close={() => setPanel(null)}>
          <div className="popup-body profile-body">
            <div className="profile-card">
              <span className="profile-avatar large" style={{ background: account.color }} aria-hidden="true">{initials(account)}</span>
              <span>
                <strong>{tamil ? account.nameTa : account.name}</strong>
                <small>{account.role === 'admin' ? roleLabel : roleLabel + ' · ' + describeAccount(account, tamil)}</small>
                <small>{tamil ? demoSchool.nameTa : demoSchool.name}</small>
              </span>
            </div>
            <p>
              {t('This account belongs to a fictional demo school. The server checks every request against its role, subjects and class. People sign in with their mobile number and a PIN from the principal. A real deployment can also check the number by SMS and load classes from school records.',
                'இந்தக் கணக்கு ஒரு கற்பனை மாதிரிப் பள்ளியைச் சேர்ந்தது. ஒவ்வொரு கோரிக்கையையும் இதன் பங்கு, பாடங்கள், வகுப்புக்கு ஏற்பச் சேவையகம் சரிபார்க்கிறது. ஒவ்வொருவரும் தம் கைபேசி எண்ணையும் தலைமை ஆசிரியர் தந்த PIN-ஐயும் கொண்டு உள்நுழைகிறார்கள். உண்மையான பயன்பாட்டில் கைபேசி எண்ணைக் குறுஞ்செய்தி மூலமும் சரிபார்க்கலாம், வகுப்புகளைப் பள்ளிப் பதிவுகளிலிருந்து எடுக்கலாம்.')}
            </p>
            <button className="dialog-primary" onClick={() => void signOut()}>
              <LogOut size={16} />
              {t('Sign out', 'வெளியேறு')}
            </button>
          </div>
        </Popup>
      )}
      {panel === 'language' && (
        <Popup title={t('Workspace language', 'பணியிட மொழி')} close={() => setPanel(null)}>
          <div className="popup-body">
            <p>
              {t(
                'Choose the language for navigation, demo questions and lesson playback.',
                'வழிசெலுத்தல், மாதிரிக் கேள்விகள் மற்றும் பாடங்களுக்கு மொழியைத் தேர்ந்தெடுக்கவும்.',
              )}
            </p>
            {(['en', 'ta'] as const).map((lang) => (
              <button
                key={lang}
                className="choice-row"
                aria-pressed={language === lang}
                onClick={() => {
                  setLanguage(lang)
                  setPanel(null)
                }}
              >
                <span lang={lang}>{lang === 'en' ? 'English' : 'தமிழ்'}</span>
                {language === lang && <Check size={18} />}
              </button>
            ))}
          </div>
        </Popup>
      )}
      {panel === 'accessibility' && (
        <Popup title={accessibilityTitle} close={() => setPanel(null)}>
          <div className="popup-body">
            <label className="setting-row">
              <span>
                <strong>{t('High contrast', 'அதிக நிற வேறுபாடு')}</strong>
                <small>
                  {t(
                    'Strengthen text and control outlines.',
                    'எழுத்துகள் மற்றும் விளிம்புகளைத் தெளிவாக்கும்.',
                  )}
                </small>
              </span>
              <input
                type="checkbox"
                checked={contrast}
                onChange={(e) => setContrast(e.target.checked)}
              />
            </label>
            <fieldset className="size-setting">
              <legend>{t('Text size', 'எழுத்து அளவு')}</legend>
              {['100', '112', '125'].map((s, i) => (
                <button
                  className="size-choice"
                  key={s}
                  aria-pressed={s === size}
                  onClick={() => setSize(s)}
                >
                  {[t('Standard', 'இயல்பு'), t('Large', 'பெரியது'), t('Larger', 'மிகப் பெரியது')][i]}
                </button>
              ))}
            </fieldset>
            <p>
              {t(
                'Use Tab to move between controls and Enter to activate them. In a lesson, use Describe board or Read aloud to hear the current evidence.',
                'Tab விசையால் நகரவும். Enter விசையால் தேர்ந்தெடுக்கவும். பாடத்தில் பலகை விளக்கம் அல்லது வாசிப்பு வசதியைப் பயன்படுத்தவும்.',
              )}
            </p>
          </div>
        </Popup>
      )}
      {panel === 'status' && (
        <Popup title={statusLabel} close={() => setPanel(null)}>
          <div className="popup-body capability-list" lang="en">
            {capabilities.map(({ Icon, name, detail, ready }) => (
              <div key={name} className="capability">
                <Icon size={20} />
                <span>
                  <strong>{name}</strong>
                  <small>{detail}</small>
                </span>
                <b className={ready ? 'ready' : ''}>{ready ? 'Available' : 'Unavailable'}</b>
              </div>
            ))}
          </div>
        </Popup>
      )}
      {panel === 'guide' && account && (
        <Popup title={t('How it works', 'செயல்முறை')} close={() => setPanel(null)}>
          <div className="popup-body guide" lang="en">
            <p>
              A teacher brings a class into KuralVizhi in one of two ways. Every student in that class can then talk to it: ask in
              Tamil or English, hear a patient explanation, and go back to the moment the teacher explained it.
            </p>
            <div>
              <UploadCloud />
              <span>
                <strong>Upload a class video</strong>
                <small>Teachers file each video under one of their subjects and classes. KuralVizhi captures each new board, transcribes the teacher offline, and builds study notes with AI.</small>
              </span>
            </div>
            <div>
              <Presentation />
              <span>
                <strong>Or teach on the KuralVizhi board</strong>
                <small>In Teacher Studio, press Voice and teach. Maths you say is written on the board, and each explanation is saved with your voice and linked to the board.</small>
              </span>
            </div>
            <div>
              <Mic />
              <span>
                <strong>Ask aloud</strong>
                <small>Students see their own class’s lessons by subject. Pausing a video opens the microphone, and “play it” replays the teacher’s explanation.</small>
              </span>
            </div>
            <div>
              <MessageCircleQuestion />
              <span>
                <strong>Nothing is left unexplained</strong>
                <small>KuralVizhi explains the steps a teacher skipped and the questions a lesson does not answer, and says the explanation is its own. The question reaches the teacher, who can confirm it or answer in their own words.</small>
              </span>
            </div>
            <div>
              <BarChart3 />
              <span>
                <strong>See who is learning</strong>
                <small>The principal sees every class, teacher and student, who has watched each lesson and what students asked, and adds or removes people.</small>
              </span>
            </div>
            <button className="dialog-primary" onClick={() => navigate(homeRoute(account))}>
              Go to my workspace
            </button>
          </div>
        </Popup>
      )}
    </div>
  )
}
