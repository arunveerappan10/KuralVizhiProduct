import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Accessibility,
  BarChart3,
  BookOpen,
  ChartColumn,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  FileText,
  House,
  Languages,
  LoaderCircle,
  LogOut,
  Menu,
  MessageCircleQuestion,
  Mic,
  PanelLeft,
  Presentation,
  UploadCloud,
  X,
} from 'lucide-react'
import HomePage from './home/HomePage'
import TeacherStudio from './teacher/TeacherStudio'
import StudentWorkspace from './student/StudentWorkspace'
import VideoUpload from './teacher/VideoUpload'
import QuestionQueue from './teacher/QuestionQueue'
import ClassInsights from './teacher/ClassInsights'
import ParentReports from './school/ParentReports'
import SchoolDashboard from './school/SchoolDashboard'
import { describeAccount, homeRoute, initials, roleName, type Account, type Role } from './auth/accounts'
import { isDemoSchool, schoolName, useSite } from './site'
import LoginPage from './auth/LoginPage'
import { useSession } from './auth/session'
import { listDoubts, onDoubtsChanged } from './schoolApi'
import { LanguageContext } from './i18n'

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

type Panel = 'navigation' | 'accessibility' | 'language' | 'guide' | 'profile' | null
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
  closeLabel,
  children,
  drawer = false,
}: {
  title: string
  close: () => void
  /** The close button's name, in the page language. */
  closeLabel: string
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
        <button className="bare-icon" onClick={close} aria-label={closeLabel}>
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
  const site = useSite()
  const tamil = language === 'ta'
  const t = (en: string, ta: string) => (tamil ? ta : en)
  const [area, lessonId] = route.split('/')
  const isLogin = area === 'login'
  const isReader = area === 'student' || area === 'library'
  const isUpload = area === 'upload'
  const isStudio = area === 'teacher'
  const isQuestions = area === 'questions'
  const isInsights = area === 'insights'
  const isReports = area === 'reports'
  const isSchool = area === 'school'
  const isHome = !isLogin && !isReader && !isUpload && !isStudio && !isQuestions && !isInsights && !isReports && !isSchool
  const session = useSession()
  const account = session.account
  const doubtCount = useDoubtCount(account, route)
  // Teaching tools need a teacher and the school dashboard needs the principal. Lessons need any account.
  const requiredRole: Role | null = isUpload || isStudio || isQuestions || isInsights ? 'teacher' : isSchool ? 'admin' : null
  // Parent reports are for class teachers and the principal.
  const needsAccount = isReader || isReports || requiredRole !== null
  const checking = needsAccount && !account && !session.ready
  const showLogin = isLogin || (needsAccount && !account && session.ready)
  const forbidden = account && requiredRole && account.role !== requiredRole ? requiredRole
    : account && isReports && account.role === 'student' ? 'teacher' : null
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
          : isInsights
            ? t('Class insights', 'வகுப்பு நுண்ணறிவு')
          : isReports
            ? t('Parent reports', 'பெற்றோர் அறிக்கைகள்')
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
          {account?.role === 'admin' && navLink('reports', t('Parent reports', 'பெற்றோர் அறிக்கைகள்'), <FileText />, isReports)}
          {account?.role === 'teacher' && navLink('upload', t('Class videos', 'வகுப்பு வீடியோக்கள்'), <UploadCloud />, isUpload)}
          {account?.role === 'teacher' && navLink('teacher', t('Teacher Studio', 'ஆசிரியர் அரங்கு'), <Presentation />, isStudio)}
          {account?.role === 'teacher' && navLink('questions', t('Student questions', 'மாணவர் கேள்விகள்'), <MessageCircleQuestion />, isQuestions,
            { count: doubtCount, label: t(`${doubtCount} waiting`, `${doubtCount} காத்திருக்கின்றன`) })}
          {account?.role === 'teacher' && navLink('insights', t('Class insights', 'வகுப்பு நுண்ணறிவு'), <ChartColumn />, isInsights)}
          {account?.role === 'teacher' && account.classTeacherOf && navLink('reports', t('Parent reports', 'பெற்றோர் அறிக்கைகள்'), <FileText />, isReports)}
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
  const closeLabel = t('Close dialog', 'மூடு')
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
        {t('Skip to workspace', 'பணியிடத்துக்குச் செல்')}
      </a>
      <aside className="app-sidebar">
        <a href="#/" className="brand" aria-label={t('KuralVizhi AI home', 'குரல்விழி முகப்பு')}>
          <img alt="" src="/mark.svg" />
          <span>
            <strong>
              KuralVizhi <b>AI</b>
            </strong>
            <small lang="ta">குரல்விழி</small>
          </span>
        </a>
        <nav aria-label={t('Workspace navigation', 'பணியிட வழிசெலுத்தல்')}>{navigation()}</nav>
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
              aria-label={t('Open navigation', 'வழிசெலுத்தலைத் திற')}
            >
              <Menu size={21} />
            </button>
            <span className="crumb-workspace">{t('Workspace', 'பணியிடம்')}</span>
            <ChevronRight size={13} className="crumb-separator" />
            <strong>{title}</strong>
          </div>
          <div className="top-actions">
            {health === 'offline' && (
              <>
                <span className="system-button offline" role="status"
                  title={t('KuralVizhi cannot reach its server. Check the connection.', 'குரல்விழியால் சேவையகத்தை அணுக முடியவில்லை. இணைப்பைச் சரிபார்க்கவும்.')}>
                  <i />
                  {t('Server offline', 'இணைப்பு இல்லை')}
                </span>
                <span className="top-divider" />
              </>
            )}
            <button
              className="lang-button"
              aria-label={t('Choose workspace language', 'பணியிட மொழியைத் தேர்ந்தெடு')}
              onClick={() => setPanel('language')}
            >
              <Languages size={16} />
              {t('English', 'தமிழ்')}
              <ChevronDown size={13} />
            </button>
            <span className="top-divider" />
            {account && (
              <button className="profile-button" onClick={() => setPanel('profile')} aria-label={t('Your account', 'உங்கள் கணக்கு') + ', ' + (tamil ? account.nameTa : account.name)}>
                <span className="profile-avatar" style={{ background: account.color }} aria-hidden="true">{initials(account)}</span>
                <span className="profile-name">{(tamil ? account.nameTa : account.name).split(' ')[0]}</span>
              </button>
            )}
          </div>
        </header>
        <main id="workspace-main" ref={main} tabIndex={-1} className="workspace-main">
          <LanguageContext.Provider value={language}>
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
            <SchoolDashboard account={account} onOpenLesson={(id) => navigate('student/' + id)} />
          ) : isUpload && account?.role === 'teacher' ? (
            <VideoUpload account={account} onOpenStudent={(id) => navigate('student/' + id)} onOpenQuestions={() => navigate('questions')} />
          ) : isQuestions && account?.role === 'teacher' ? (
            <QuestionQueue account={account} onOpenLesson={(id) => navigate('student/' + id)} />
          ) : isReports && account && account.role !== 'student' ? (
            <ParentReports account={account} />
          ) : isInsights && account?.role === 'teacher' ? (
            <ClassInsights account={account} onOpenLesson={(id) => navigate('student/' + id)} onOpenQuestions={() => navigate('questions')} />
          ) : isStudio && account?.role === 'teacher' ? (
            <TeacherStudio account={account} onOpenStudent={(id) => navigate('student/' + id)} />
          ) : account ? (
            <StudentWorkspace
              account={account}
              language={language}
              onLanguageChange={setLanguage}
              lessonId={lessonId}
              onSelectLesson={(id) => navigate(id ? 'student/' + id : 'library')}
            />
          ) : null}
          </LanguageContext.Provider>
        </main>
      </div>
      {panel === 'navigation' && (
        <Popup title={t('KuralVizhi AI', 'குரல்விழி')} drawer close={() => setPanel(null)} closeLabel={closeLabel}>
          <nav aria-label={t('Mobile workspace navigation', 'பணியிட வழிசெலுத்தல்')}>
            {navigation()}
            <button className="nav-link" onClick={() => setPanel('accessibility')}>
              <Accessibility />
              {accessibilityTitle}
            </button>
          </nav>
        </Popup>
      )}
      {panel === 'profile' && account && (
        <Popup title={t('Your account', 'உங்கள் கணக்கு')} close={() => setPanel(null)} closeLabel={closeLabel}>
          <div className="popup-body profile-body">
            <div className="profile-card">
              <span className="profile-avatar large" style={{ background: account.color }} aria-hidden="true">{initials(account)}</span>
              <span>
                <strong>{tamil ? account.nameTa : account.name}</strong>
                <small>{account.role === 'admin' ? roleLabel : roleLabel + ' · ' + describeAccount(account, tamil)}</small>
                <small>{schoolName(site, tamil)}</small>
              </span>
            </div>
            <p>
              {isDemoSchool(site)
                ? t('This account belongs to a fictional demo school. The server checks every request against its role, subjects and class. People sign in with their mobile number and a PIN from the principal. A real deployment can also check the number by SMS and load classes from school records.',
                  'இந்தக் கணக்கு ஒரு கற்பனை மாதிரிப் பள்ளியைச் சேர்ந்தது. ஒவ்வொரு கோரிக்கையையும் இதன் பங்கு, பாடங்கள், வகுப்புக்கு ஏற்பச் சேவையகம் சரிபார்க்கிறது. ஒவ்வொருவரும் தம் கைபேசி எண்ணையும் தலைமை ஆசிரியர் தந்த PIN-ஐயும் கொண்டு உள்நுழைகிறார்கள். உண்மையான பயன்பாட்டில் கைபேசி எண்ணைக் குறுஞ்செய்தி மூலமும் சரிபார்க்கலாம், வகுப்புகளைப் பள்ளிப் பதிவுகளிலிருந்து எடுக்கலாம்.')
                : t('The server checks every request against this account’s role, subjects and class. People sign in with their mobile number and a PIN from the principal.',
                  'ஒவ்வொரு கோரிக்கையையும் இந்தக் கணக்கின் பங்கு, பாடங்கள், வகுப்புக்கு ஏற்பச் சேவையகம் சரிபார்க்கிறது. ஒவ்வொருவரும் தம் கைபேசி எண்ணையும் தலைமை ஆசிரியர் தந்த PIN-ஐயும் கொண்டு உள்நுழைகிறார்கள்.')}
            </p>
            <button className="dialog-primary" onClick={() => void signOut()}>
              <LogOut size={16} />
              {t('Sign out', 'வெளியேறு')}
            </button>
          </div>
        </Popup>
      )}
      {panel === 'language' && (
        <Popup title={t('Workspace language', 'பணியிட மொழி')} close={() => setPanel(null)} closeLabel={closeLabel}>
          <div className="popup-body">
            <p>
              {t(
                'Choose the language for the whole workspace: every page, lesson and spoken answer.',
                'முழுப் பணியிடத்துக்கும் மொழியைத் தேர்ந்தெடுங்கள்: ஒவ்வொரு பக்கமும், பாடமும், குரல் பதிலும் அந்த மொழியில் இருக்கும்.',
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
        <Popup title={accessibilityTitle} close={() => setPanel(null)} closeLabel={closeLabel}>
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
      {panel === 'guide' && account && (
        <Popup title={t('How it works', 'செயல்முறை')} close={() => setPanel(null)} closeLabel={closeLabel}>
          <div className="popup-body guide">
            <p>
              {t('A teacher brings a class into KuralVizhi in one of two ways. Every student in that class can then talk to it: ask in Tamil or English, hear a patient explanation, and go back to the moment the teacher explained it.',
                'ஆசிரியர் ஒரு வகுப்பைக் குரல்விழியில் இரண்டு வழிகளில் சேர்க்கலாம். பிறகு அந்த வகுப்பின் ஒவ்வொரு மாணவரும் அதனுடன் பேசலாம்: தமிழிலோ ஆங்கிலத்திலோ கேட்கலாம், பொறுமையான விளக்கத்தைக் கேட்கலாம், ஆசிரியர் அதை விளக்கிய தருணத்துக்கே திரும்பிச் செல்லலாம்.')}
            </p>
            <div>
              <UploadCloud />
              <span>
                <strong>{t('Upload a class video', 'வகுப்பு வீடியோவைப் பதிவேற்றுங்கள்')}</strong>
                <small>{t('Teachers file each video under one of their subjects and classes. KuralVizhi captures each new board, transcribes the teacher offline, and builds study notes with AI.',
                  'ஆசிரியர்கள் ஒவ்வொரு வீடியோவையும் தங்கள் பாடங்களில் ஒன்றின் கீழும் வகுப்புகளில் ஒன்றின் கீழும் சேர்க்கிறார்கள். குரல்விழி ஒவ்வொரு புதிய பலகையையும் படமாக வைத்துக்கொள்கிறது, ஆசிரியரின் பேச்சை இணையம் இல்லாமலே எழுத்தாக்குகிறது, AI மூலம் பாடக் குறிப்புகளை எழுதுகிறது.')}</small>
              </span>
            </div>
            <div>
              <Presentation />
              <span>
                <strong>{t('Or teach on the KuralVizhi board', 'அல்லது குரல்விழிப் பலகையில் கற்பியுங்கள்')}</strong>
                <small>{t('In Teacher Studio, press Voice and teach. Maths you say is written on the board, and each explanation is saved with your voice and linked to the board.',
                  'ஆசிரியர் அரங்கில் ‘குரல்’ பொத்தானை அழுத்திக் கற்பியுங்கள். நீங்கள் சொல்லும் கணக்கு பலகையில் எழுதப்படும். ஒவ்வொரு விளக்கமும் உங்கள் குரலுடன் சேமிக்கப்பட்டு, பலகையுடன் இணைக்கப்படும்.')}</small>
              </span>
            </div>
            <div>
              <Mic />
              <span>
                <strong>{t('Ask aloud', 'குரலில் கேளுங்கள்')}</strong>
                <small>{t('Students see their own class’s lessons by subject. Pausing a video opens the microphone, and “play it” replays the teacher’s explanation.',
                  'மாணவர்கள் தங்கள் வகுப்பின் பாடங்களைப் பாடவாரியாகப் பார்க்கிறார்கள். வீடியோவை நிறுத்தினால் மைக்ரோஃபோன் திறக்கும்; “காட்டு” என்று சொன்னால் ஆசிரியரின் விளக்கம் மீண்டும் ஓடும்.')}</small>
              </span>
            </div>
            <div>
              <MessageCircleQuestion />
              <span>
                <strong>{t('Nothing is left unexplained', 'எதுவும் விளக்கப்படாமல் விடுபடாது')}</strong>
                <small>{t('KuralVizhi explains the steps a teacher skipped and the questions a lesson does not answer, and says the explanation is its own. The question reaches the teacher, who can confirm it or answer in their own words.',
                  'ஆசிரியர் விட்ட படிகளையும், பாடம் பதில் சொல்லாத கேள்விகளையும் குரல்விழி விளக்கி, அது தன் சொந்த விளக்கம் என்றும் சொல்கிறது. கேள்வி ஆசிரியரையும் சென்றடைகிறது; அவர் அந்த விளக்கத்தை உறுதிசெய்யலாம், அல்லது தம் சொற்களில் பதில் சொல்லலாம்.')}</small>
              </span>
            </div>
            <div>
              <ChartColumn />
              <span>
                <strong>{t('See where the class got lost', 'வகுப்பு எங்கே தடுமாறியது என்று பாருங்கள்')}</strong>
                <small>{t('Each question is placed on the part of the lesson where it was asked, so teachers see which part to re-teach and how much of their time KuralVizhi saved.',
                  'ஒவ்வொரு கேள்வியும் அது கேட்கப்பட்ட பாடப் பகுதியில் குறிக்கப்படுகிறது. எந்தப் பகுதியை மீண்டும் கற்பிக்க வேண்டும், குரல்விழி தங்கள் நேரத்தை எவ்வளவு மிச்சப்படுத்தியது என்பதை ஆசிரியர்கள் பார்க்கிறார்கள்.')}</small>
              </span>
            </div>
            <div>
              <BarChart3 />
              <span>
                <strong>{t('See who is learning', 'யார் கற்கிறார்கள் என்று பாருங்கள்')}</strong>
                <small>{t('The principal sees every class, teacher and student, who has watched each lesson and what students asked, and adds people one at a time or a whole class from a file, with a printed sheet of PINs.',
                  'தலைமை ஆசிரியர் எல்லா வகுப்புகளையும் ஆசிரியர்களையும் மாணவர்களையும், ஒவ்வொரு பாடத்தையும் யார் பார்த்தார்கள், மாணவர்கள் என்ன கேட்டார்கள் என்பதையும் பார்க்கிறார்; ஒருவர் ஒருவராகவோ, கோப்பிலிருந்து முழு வகுப்பாகவோ ஆட்களைச் சேர்த்து, PIN-களைத் தாளில் அச்சிடலாம்.')}</small>
              </span>
            </div>
            <div>
              <FileText />
              <span>
                <strong>{t('Weekly reports for parents', 'பெற்றோருக்கான வார அறிக்கைகள்')}</strong>
                <small>{t('Each week the class teacher sends every family a short report in their language, on WhatsApp or on paper, and can play it aloud.',
                  'ஒவ்வொரு வாரமும் வகுப்பாசிரியர் ஒவ்வொரு குடும்பத்துக்கும் அதன் மொழியில் ஒரு சிறிய அறிக்கையை WhatsApp-இலோ தாளிலோ அனுப்புகிறார்; அதைக் குரலிலும் கேட்கலாம்.')}</small>
              </span>
            </div>
            <button className="dialog-primary" onClick={() => navigate(homeRoute(account))}>
              {t('Go to my workspace', 'என் பணியிடத்துக்குச் செல்')}
            </button>
          </div>
        </Popup>
      )}
    </div>
  )
}
