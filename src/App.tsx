import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Accessibility,
  AudioLines,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Database,
  GraduationCap,
  HardDrive,
  House,
  Languages,
  Layers3,
  LogIn,
  LogOut,
  Menu,
  Mic,
  PanelLeft,
  Presentation,
  Sparkles,
  UploadCloud,
  Volume2,
  X,
} from 'lucide-react'
import Overview from './components/Overview'
import TeacherStudio from './teacher/TeacherStudio'
import StudentWorkspace from './student/StudentWorkspace'
import VideoUpload from './teacher/VideoUpload'
import { demoSchool, initials, type Role } from './auth/accounts'
import LoginPage from './auth/LoginPage'
import { useSession } from './auth/session'
import { tutorStatus, type TutorStatus } from './videoApi'

type Panel = 'navigation' | 'accessibility' | 'status' | 'language' | 'guide' | 'profile' | null
function hashRoute() {
  return window.location.hash.replace(/^#\/?/, '') || 'overview'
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
  const isReader = area === 'student' || area === 'library'
  const isUpload = area === 'upload'
  const isHome = area !== 'teacher' && !isUpload && !isReader
  const [ai, setAi] = useState<TutorStatus | null>(null)
  const session = useSession()
  const account = session.account
  const teacherArea = isUpload || area === 'teacher'
  // Lessons and teaching tools need a signed-in account. Teaching tools need a teacher.
  const showLogin = area === 'login' || (!account && (teacherArea || isReader))
  const teachersOnly = teacherArea && account?.role === 'student'
  const title = showLogin
    ? t('Sign in', 'உள்நுழைக')
    : isHome
    ? t('Overview', 'முகப்பு')
    : isUpload
      ? t('Class videos', 'வகுப்பு வீடியோக்கள்')
    : area === 'teacher'
      ? t('Teacher Studio', 'ஆசிரியர் அரங்கு')
      : area === 'library'
        ? t('Lesson library', 'பாட நூலகம்')
        : t('Student Workspace', 'மாணவர் பணியிடம்')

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
    document.title = title + ' · KuralVizhi AI'
  }, [title])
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
  const healthLabel =
    health === 'online'
      ? t('System online', 'இணைப்பில் உள்ளது')
      : health === 'offline'
        ? t('Server offline', 'இணைப்பு இல்லை')
        : t('Connecting', 'இணைக்கிறது')
  const statusLabel = t('System status', 'செயல்பாட்டு நிலை')
  const navLink = (path: string, label: string, icon: ReactNode, active: boolean, secondary = false) => (
    <a
      href={'#/' + path}
      onClick={() => setPanel(null)}
      aria-current={active ? 'page' : undefined}
      className={'nav-link' + (active ? ' active' : '') + (secondary ? ' small-link' : '')}
    >
      {icon}
      <span>{label}</span>
    </a>
  )
  function navigation() {
    return (
      <>
        <div className="nav-block">
          <p className="nav-label">{t('WORKSPACE', 'பணியிடம்')}</p>
          {navLink('overview', t('Overview', 'முகப்பு'), <House />, isHome)}
          {account?.role !== 'student' && navLink('upload', t('Upload class video', 'வீடியோ பதிவேற்று'), <UploadCloud />, isUpload)}
          {account?.role !== 'student' && navLink(
            'teacher',
            t('Teacher Studio', 'ஆசிரியர் அரங்கு'),
            <Presentation />,
            area === 'teacher',
          )}
          {navLink(
            'student',
            t('Student Workspace', 'மாணவர் பணியிடம்'),
            <GraduationCap />,
            area === 'student' && !lessonId,
          )}
        </div>
        <div className="nav-block">
          <p className="nav-label">{t('EXPLORE', 'கண்டறிக')}</p>
          {navLink('library', t('Lesson library', 'பாட நூலகம்'), <BookOpen />, area === 'library')}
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
      detail: health === 'online' ? 'Connected to local lesson storage' : 'Waiting for the local server',
      ready: health === 'online',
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
  if (showLogin) {
    const role: Role = area === 'login' ? (lessonId === 'teacher' ? 'teacher' : 'student') : teacherArea ? 'teacher' : 'student'
    return (
      <LoginPage
        key={role}
        initialRole={role}
        language={language}
        onLanguage={setLanguage}
        onBack={() => navigate('overview')}
        onSignedIn={(next) => {
          session.signIn(next)
          setLanguage(next.language)
          // From the sign-in page, go to each role's starting point. Otherwise stay on the requested page.
          if (area === 'login') navigate(next.role === 'teacher' ? 'upload' : 'library')
        }}
      />
    )
  }
  const roleLabel = account?.role === 'teacher' ? t('Teacher', 'ஆசிரியர்') : t('Student', 'மாணவர்')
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
        <a href="#/overview" className="brand" aria-label="KuralVizhi AI overview">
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
          {account ? (
            <button className="local-info account-info" onClick={() => setPanel('profile')}>
              <span className="profile-avatar" style={{ background: account.color }} aria-hidden="true">{initials(account)}</span>
              <span>
                <strong>{tamil ? account.nameTa : account.name}</strong>
                <small>{roleLabel}</small>
              </span>
            </button>
          ) : (
            <div className="local-info">
              <span className="local-icon">
                <HardDrive size={19} />
              </span>
              <span>
                <strong>{t('Local workspace', 'உள்ளூர் பணியிடம்')}</strong>
                <small>{t('Device storage', 'சாதனச் சேமிப்பு')}</small>
              </span>
            </div>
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
            <strong className={isHome ? 'home-crumb' : ''}>{title}</strong>
            {isHome && (
              <a className="mobile-brand" href="#/overview" aria-label="KuralVizhi AI overview">
                <img src="/mark.svg" alt="" />
                KuralVizhi AI
              </a>
            )}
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
            {account ? (
              <button className="profile-button" onClick={() => setPanel('profile')} aria-label={t('Your account', 'உங்கள் கணக்கு') + ', ' + account.name}>
                <span className="profile-avatar" style={{ background: account.color }} aria-hidden="true">{initials(account)}</span>
                <span className="profile-name">{(tamil ? account.nameTa : account.name).split(' ')[0]}</span>
              </button>
            ) : (
              <button className="signin-button" onClick={() => navigate('login')}>
                <LogIn size={16} />
                {t('Sign in', 'உள்நுழைக')}
              </button>
            )}
          </div>
        </header>
        <main id="workspace-main" ref={main} tabIndex={-1} className="workspace-main">
          {teachersOnly && account ? (
            <section className="teachers-only">
              <h1>{t('This page is for teachers', 'இந்தப் பக்கம் ஆசிரியர்களுக்கானது')}</h1>
              <p>
                {t(`You are signed in as ${account.name}, a student. Your lessons are in the library.`,
                  `நீங்கள் ${account.nameTa} என்ற மாணவராக உள்நுழைந்துள்ளீர்கள். உங்கள் பாடங்கள் நூலகத்தில் உள்ளன.`)}
              </p>
              <div>
                <button className="dialog-primary" onClick={() => navigate('library')}>{t('Go to my lessons', 'என் பாடங்களுக்குச் செல்')}</button>
                <button className="signin-button" onClick={() => { session.signOut(); navigate('login/teacher') }}>{t('Sign in as a teacher', 'ஆசிரியராக உள்நுழை')}</button>
              </div>
            </section>
          ) : isHome ? (
            <Overview navigate={navigate} tamil={tamil} />
          ) : isUpload ? (
            <div lang="en">
              <VideoUpload onOpenStudent={(id) => navigate('student/' + id)} />
            </div>
          ) : area === 'teacher' ? (
            <div lang="en">
              <TeacherStudio onOpenStudent={(id) => navigate('student/' + id)} />
            </div>
          ) : (
            <StudentWorkspace
              studentName={account ? (tamil ? account.nameTa : account.name).split(' ')[0] : undefined}
              language={language}
              onLanguageChange={setLanguage}
              lessonId={lessonId}
              onSelectLesson={(id) => navigate(id ? 'student/' + id : 'library')}
            />
          )}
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
                <small>{roleLabel} · {tamil ? account.detailTa : account.detail}</small>
                <small>{tamil ? demoSchool.nameTa : demoSchool.name}</small>
              </span>
            </div>
            <p>
              {t('This is a demonstration account. A real deployment verifies the mobile number by SMS and loads classes from school records.',
                'இது ஒரு மாதிரிக் கணக்கு. உண்மையான பயன்பாட்டில் கைபேசி எண் குறுஞ்செய்தி மூலம் சரிபார்க்கப்பட்டு, வகுப்புகள் பள்ளிப் பதிவுகளிலிருந்து எடுக்கப்படும்.')}
            </p>
            <button className="dialog-primary" onClick={() => { session.signOut(); navigate('overview') }}>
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
      {panel === 'guide' && (
        <Popup title={t('How it works', 'செயல்முறை')} close={() => setPanel(null)}>
          <div className="popup-body guide" lang="en">
            <p>
              A teacher uploads a class video once. Every student can then talk to it: ask in Tamil or English, hear a
              patient explanation, and jump to the moment the teacher explained it.
            </p>
            <div>
              <UploadCloud />
              <span>
                <strong>Upload the class</strong>
                <small>KuralVizhi captures each new board, transcribes the teacher offline, and builds study notes with AI.</small>
              </span>
            </div>
            <div>
              <Mic />
              <span>
                <strong>Pause and ask aloud</strong>
                <small>Pausing the video opens the microphone. Answers are spoken, and “play it” replays the teacher’s explanation.</small>
              </span>
            </div>
            <div>
              <Sparkles />
              <span>
                <strong>Beyond the video</strong>
                <small>
                  When the teacher skipped a step, the tutor explains it and says clearly that the explanation is its own.
                </small>
              </span>
            </div>
            <button className="dialog-primary" onClick={() => navigate('upload')}>
              Upload a class video
            </button>
            <button className="dialog-primary" onClick={() => navigate('student/demo-linear')}>
              Open demonstration lesson
            </button>
          </div>
        </Popup>
      )}
    </div>
  )
}
