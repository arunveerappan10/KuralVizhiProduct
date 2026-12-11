import { Fragment, type ReactNode } from 'react'
import {
  Accessibility, ArrowRight, AudioLines, BarChart3, BookOpenCheck, GraduationCap, HardDrive, Languages, Lightbulb, LogIn, MessageCircleQuestion, Mic,
  PencilLine, PlayCircle, Presentation, School, ShieldCheck, Smartphone, Sparkles, Square, UploadCloud, Users, Video, Volume2,
} from 'lucide-react'
import { ChalkDiagram } from '../components/Artwork'
import type { Language } from '../core'
import { homeRoute, roleName, type Account, type Role } from '../auth/accounts'
import { useLessonVoice } from '../student/useLessonVoice'
import { isDemoSchool, schoolName, useSite } from '../site'
import './home.css'

/** The public front page: what KuralVizhi does, who it helps, and the way in for each role. */
export default function HomePage({ language, onLanguage, account, onNavigate }: {
  language: Language
  onLanguage: (language: Language) => void
  account: Account | null
  onNavigate: (route: string) => void
}) {
  const tamil = language === 'ta'
  const t = (en: string, ta: string) => (tamil ? ta : en)
  const site = useSite()
  const voice = useLessonVoice(language)
  const speaking = voice.voiceState === 'speaking'
  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  function listen() {
    if (speaking) {
      voice.stopVoice()
      return
    }
    voice.speak(t(
      'Welcome to KuralVizhi. A class happens once, but questions come later. A teacher uploads a recorded class, or teaches on the KuralVizhi board, and KuralVizhi understands the board and the teacher\'s voice. Students then ask questions aloud in Tamil or English, and hear a patient answer with the moment in class where the teacher explained it. When a lesson cannot answer, the question goes to the teacher. Teachers see their own subjects, students see their own class, and the principal sees who has watched each lesson. Press Sign in to try the demo school.',
      'குரல்விழிக்கு வரவேற்கிறோம். வகுப்பு ஒருமுறைதான் நடக்கிறது, ஆனால் கேள்விகள் பிறகுதான் எழுகின்றன. ஆசிரியர் பதிவு செய்த வகுப்பைப் பதிவேற்றுகிறார், அல்லது குரல்விழிப் பலகையில் கற்பிக்கிறார். குரல்விழி பலகையையும் ஆசிரியரின் குரலையும் புரிந்துகொள்கிறது. பிறகு மாணவர்கள் தமிழிலோ ஆங்கிலத்திலோ குரலில் கேள்வி கேட்டு, பொறுமையான விளக்கத்தையும், ஆசிரியர் அதை விளக்கிய வகுப்புத் தருணத்தையும் பெறுகிறார்கள். பாடத்தில் பதில் இல்லையென்றால், கேள்வி ஆசிரியரிடம் செல்கிறது. ஆசிரியர்கள் தங்கள் பாடங்களையும், மாணவர்கள் தங்கள் வகுப்புப் பாடங்களையும் பார்க்கிறார்கள். ஒவ்வொரு பாடத்தையும் யார் பார்த்தார்கள் என்பதைத் தலைமை ஆசிரியர் பார்க்கிறார். மாதிரிப் பள்ளியை முயற்சிக்க உள்நுழையுங்கள்.',
    ))
  }

  const roleEntries: { role: Role; Icon: typeof GraduationCap; text: string }[] = [
    { role: 'student', Icon: GraduationCap, text: t('Ask your class lessons by voice', 'உங்கள் வகுப்புப் பாடங்களைக் குரலில் கேளுங்கள்') },
    { role: 'teacher', Icon: Presentation, text: t('Upload or teach classes, and answer questions', 'வகுப்புகளைப் பதிவேற்றுங்கள் அல்லது கற்பியுங்கள், கேள்விகளுக்குப் பதில் சொல்லுங்கள்') },
    { role: 'admin', Icon: School, text: t('See every class and who watched', 'எல்லா வகுப்புகளையும், யார் பார்த்தார்கள் என்பதையும் பாருங்கள்') },
  ]

  // The two ways a class comes into KuralVizhi. Both lead to the same steps for students.
  const ways = [
    {
      Icon: UploadCloud, label: t('A class you recorded', 'பதிவு செய்த வகுப்பு'), title: t('Upload a class video', 'வகுப்பு வீடியோவைப் பதிவேற்றுங்கள்'),
      text: t('Upload the recording of a class for one of your subjects and classes. KuralVizhi keeps a photo of every new board, transcribes your voice on the school\'s own server, and writes study notes with AI.',
        'உங்கள் பாடத்துக்கும் வகுப்புக்கும் உரிய வகுப்புப் பதிவைப் பதிவேற்றுங்கள். குரல்விழி ஒவ்வொரு புதிய பலகையையும் படமாக வைத்துக்கொள்கிறது, உங்கள் பேச்சைப் பள்ளியின் சொந்த சேவையகத்திலேயே எழுத்தாக்குகிறது, AI மூலம் பாடக் குறிப்புகளை எழுதுகிறது.'),
    },
    {
      Icon: PencilLine, label: t('A class you teach live', 'நேரடியாகக் கற்பிக்கும் வகுப்பு'), title: t('Teach on the KuralVizhi board', 'குரல்விழிப் பலகையில் கற்பியுங்கள்'),
      text: t('In Teacher Studio, press Voice and teach. The maths you say is written on the board, and each explanation is saved with your voice, linked to what you wrote or pointed at. Photos of a classroom board can be added too.',
        'ஆசிரியர் அரங்கில் ‘குரல்’ பொத்தானை அழுத்திக் கற்பியுங்கள். நீங்கள் சொல்லும் கணக்கு பலகையில் எழுதப்படும். ஒவ்வொரு விளக்கமும் உங்கள் குரலுடன் சேமிக்கப்பட்டு, நீங்கள் எழுதியதுடனோ சுட்டிக்காட்டியதுடனோ இணைக்கப்படும். வகுப்பறைப் பலகையின் படங்களையும் சேர்க்கலாம்.'),
    },
  ]

  const steps = [
    {
      Icon: Mic, title: t('Students ask aloud', 'மாணவர்கள் குரலில் கேட்கிறார்கள்'),
      text: t('In Tamil or English, as often as they need. Pausing a class video raises a hand, and the answer jumps to the moment the teacher explained it. In a board lesson, the answer shows the board and plays the teacher\'s own words.',
        'தமிழிலோ ஆங்கிலத்திலோ, தேவையான அளவு கேட்கலாம். வகுப்பு வீடியோவை நிறுத்தினால் கை உயர்த்தியது போல; பதில், ஆசிரியர் அதை விளக்கிய தருணத்துக்கே செல்லும். பலகைப் பாடத்தில், பதில் பலகையைக் காட்டி ஆசிரியரின் சொந்தக் குரலை இயக்கும்.'),
    },
    {
      Icon: Lightbulb, title: t('KuralVizhi explains what the teacher skipped', 'ஆசிரியர் விட்டதைக் குரல்விழி விளக்குகிறது'),
      text: t('If the teacher skipped a step or a student needs more, KuralVizhi explains it and says the explanation is its own. The question also reaches the teacher, who can confirm the explanation or answer in their own words.',
        'ஆசிரியர் ஒரு படியை விட்டிருந்தாலோ, மாணவருக்குக் கூடுதல் விளக்கம் தேவைப்பட்டாலோ, குரல்விழி அதை விளக்கி, அது தன் சொந்த விளக்கம் என்றும் சொல்கிறது. கேள்வி ஆசிரியரையும் சென்றடைகிறது; அவர் அந்த விளக்கத்தை உறுதிசெய்யலாம், அல்லது தம் சொற்களில் பதில் சொல்லலாம்.'),
    },
    {
      Icon: BarChart3, title: t('The school sees who learned', 'யார் கற்றார்கள் என்பதைப் பள்ளி பார்க்கிறது'),
      text: t('Teachers see who watched their lessons and what was asked. The principal sees every class, teacher and student in one place, and adds or removes teachers and students.',
        'தங்கள் பாடங்களை யார் பார்த்தார்கள், என்ன கேட்டார்கள் என்பதை ஆசிரியர்கள் பார்க்கிறார்கள். தலைமை ஆசிரியர் எல்லா வகுப்புகளையும் ஆசிரியர்களையும் மாணவர்களையும் ஒரே இடத்தில் பார்க்கிறார்; ஆசிரியர்களையும் மாணவர்களையும் சேர்க்கவும் நீக்கவும் முடியும்.'),
    },
  ]

  const people = [
    {
      Icon: GraduationCap, title: t('Students', 'மாணவர்கள்'),
      text: t('Ask as many times as needed, in Tamil or English, without worrying about looking slow. Every answer shows where it came from in class.',
        'தயக்கமின்றி, தமிழிலோ ஆங்கிலத்திலோ, எத்தனை முறை வேண்டுமானாலும் கேளுங்கள். ஒவ்வொரு பதிலும் வகுப்பில் எங்கிருந்து வந்தது என்பதைக் காட்டுகிறது.'),
    },
    {
      Icon: Presentation, title: t('Teachers', 'ஆசிரியர்கள்'),
      text: t('Explain once and let the lesson answer the repeat questions. Say the maths and it appears on the board. What the lesson cannot answer comes to you, and one reply reaches every student who asked.',
        'ஒருமுறை விளக்குங்கள், மீண்டும் மீண்டும் வரும் கேள்விகளுக்குப் பாடமே பதில் சொல்லும். கணக்கைச் சொன்னால் அது பலகையில் தோன்றும். பாடத்தில் பதில் இல்லாத கேள்விகள் உங்களிடம் வரும்; உங்கள் ஒரு பதில் கேட்ட எல்லா மாணவர்களையும் சென்றடையும்.'),
    },
    {
      Icon: School, title: t('Principals', 'தலைமை ஆசிரியர்கள்'),
      text: t('See every class, teacher and student in one place: who watched each lesson, how far they got and what they asked. Add and remove teachers and students.',
        'எல்லா வகுப்புகளையும் ஆசிரியர்களையும் மாணவர்களையும் ஒரே இடத்தில் பாருங்கள்: ஒவ்வொரு பாடத்தையும் யார் பார்த்தார்கள், எவ்வளவு தூரம் பார்த்தார்கள், என்ன கேட்டார்கள். ஆசிரியர்களையும் மாணவர்களையும் சேர்க்கலாம், நீக்கலாம்.'),
    },
    {
      Icon: Users, title: t('Parents', 'பெற்றோர்'),
      text: t('Children can revise at home in the family\'s language, even when nobody at home knows the subject.',
        'வீட்டில் யாருக்கும் அந்தப் பாடம் தெரியாவிட்டாலும், குழந்தைகள் குடும்பத்தின் மொழியிலேயே வீட்டில் திரும்பப் படிக்கலாம்.'),
    },
  ]

  const features: { Icon: typeof Mic; title: string; text: string }[] = [
    {
      Icon: AudioLines, title: t('Voice first, in Tamil and English', 'குரலே முதன்மை, தமிழிலும் ஆங்கிலத்திலும்'),
      text: t('Students open lessons, ask questions and move through a class by speaking. Typing always works too.',
        'பாடங்களைத் திறப்பது, கேள்வி கேட்பது, வகுப்பில் முன்னும் பின்னும் செல்வது எல்லாம் பேசியே. தட்டச்சும் எப்போதும் வேலை செய்யும்.'),
    },
    {
      Icon: Video, title: t('Understands class videos', 'வகுப்பு வீடியோக்களைப் புரிந்துகொள்கிறது'),
      text: t('Board photos, a transcript and AI study notes are prepared after upload. Answers jump to the moment the teacher explained it.',
        'பதிவேற்றியதும் பலகைப் படங்கள், பேச்சின் எழுத்து வடிவம், AI பாடக் குறிப்புகள் தயாராகின்றன. பதில்கள், ஆசிரியர் விளக்கிய தருணத்துக்கே செல்கின்றன.'),
    },
    {
      Icon: PencilLine, title: t('Speak maths onto the board', 'பேசினால் பலகையில் எழுதும்'),
      text: t('In Teacher Studio, press Voice and say “one plus two equals three”: 1 + 2 = 3 appears on the board, and your explanation is saved with it.',
        'ஆசிரியர் அரங்கில் ‘குரல்’ பொத்தானை அழுத்தி “ஒன்று கூட்டல் இரண்டு சமம் மூன்று” என்று சொன்னால், பலகையில் 1 + 2 = 3 தோன்றும்; உங்கள் விளக்கமும் அதனுடன் சேமிக்கப்படும்.'),
    },
    {
      Icon: Sparkles, title: t('Explains beyond the class', 'வகுப்பைத் தாண்டியும் விளக்குகிறது'),
      text: t('KuralVizhi lists the steps the teacher skipped and explains them, in class videos and board lessons, saying clearly that the explanation is its own.',
        'ஆசிரியர் விட்ட படிகளைக் குரல்விழி பட்டியலிட்டு, வகுப்பு வீடியோவிலும் பலகைப் பாடத்திலும் விளக்குகிறது. அந்த விளக்கம் தன்னுடையது என்பதையும் தெளிவாகச் சொல்கிறது.'),
    },
    {
      Icon: MessageCircleQuestion, title: t('The teacher stays in charge', 'ஆசிரியரே பொறுப்பு'),
      text: t('Questions the lesson could not answer reach the teacher with KuralVizhi\'s explanation. The teacher confirms it or answers in their own words, and students hear the reply.',
        'பாடத்தில் பதில் இல்லாத கேள்விகள், குரல்விழியின் விளக்கத்துடன் ஆசிரியரைச் சென்றடைகின்றன. ஆசிரியர் அதை உறுதிசெய்கிறார், அல்லது தம் சொற்களில் பதில் சொல்கிறார்; மாணவர்கள் அதைக் குரலில் கேட்கிறார்கள்.'),
    },
    {
      Icon: ShieldCheck, title: t('The right lessons for each person', 'ஒவ்வொருவருக்கும் உரிய பாடங்கள்'),
      text: t('Teachers see their own subjects. Students see their own class\'s lessons, sorted by subject. The server checks every request.',
        'ஆசிரியர்கள் தங்கள் பாடங்களை மட்டும் பார்க்கிறார்கள். மாணவர்கள் தங்கள் வகுப்புப் பாடங்களைப் பாடவாரியாகப் பார்க்கிறார்கள். ஒவ்வொரு கோரிக்கையையும் சேவையகம் சரிபார்க்கிறது.'),
    },
    {
      Icon: BarChart3, title: t('A dashboard for the principal', 'தலைமை ஆசிரியருக்கான பார்வைப் பலகை'),
      text: t('Classes, teachers and students, who has watched each lesson, and who has not started yet. The principal adds and removes people.',
        'வகுப்புகள், ஆசிரியர்கள், மாணவர்கள், ஒவ்வொரு பாடத்தையும் யார் பார்த்தார்கள், யார் இன்னும் தொடங்கவில்லை. தலைமை ஆசிரியர் ஆட்களைச் சேர்க்கவும் நீக்கவும் முடியும்.'),
    },
    {
      Icon: Accessibility, title: t('Accessible by design', 'அனைவருக்குமான வடிவமைப்பு'),
      text: t('High contrast, larger text, full keyboard use and spoken descriptions of the board.',
        'அதிக நிற வேறுபாடு, பெரிய எழுத்து, முழு விசைப்பலகைப் பயன்பாடு, பலகையின் குரல் விளக்கம்.'),
    },
  ]

  const practical: { Icon: typeof Mic; text: ReactNode }[] = [
    { Icon: Sparkles, text: t('Free AI options: a free Gemini key, or a model that runs offline with Ollama.', 'இலவச AI வசதி: இலவச Gemini சாவி, அல்லது Ollama மூலம் இணையமின்றி இயங்கும் மாதிரி.') },
    { Icon: HardDrive, text: t('Speech recognition for class videos runs on the school\'s own server.', 'வகுப்பு வீடியோக்களுக்கான பேச்சு அறிதல் பள்ளியின் சொந்த சேவையகத்திலேயே இயங்குகிறது.') },
    { Icon: BookOpenCheck, text: t('Runs on a school laptop with Docker, or on any Node.js server.', 'Docker மூலம் பள்ளியின் மடிக்கணினியிலோ, எந்த Node.js சேவையகத்திலோ இயங்கும்.') },
    { Icon: Smartphone, text: t('Every page fits a phone screen.', 'ஒவ்வொரு பக்கமும் கைபேசித் திரைக்குப் பொருந்தும்.') },
  ]

  const signInLabel = account ? t('Open my workspace', 'என் பணியிடத்தைத் திற') : t('Sign in', 'உள்நுழைக')
  const enter = () => onNavigate(account ? homeRoute(account) : 'login')

  return (
    <div className="home-page" lang={language}>
      <header className="home-header">
        <div className="home-bar">
          <a className="home-logo" href="#/" aria-label={t('KuralVizhi AI home', 'குரல்விழி முகப்பு')}>
            <img src="/mark.svg" alt="" />
            <span><strong>KuralVizhi <b>AI</b></strong><small lang="ta">குரல்விழி</small></span>
          </a>
          <nav className="home-nav" aria-label={t('Sections', 'பகுதிகள்')}>
            <button type="button" onClick={() => scrollTo('home-how')}>{t('How it works', 'செயல்முறை')}</button>
            <button type="button" onClick={() => scrollTo('home-people')}>{t('Who it helps', 'யாருக்கு உதவும்')}</button>
            <button type="button" onClick={() => scrollTo('home-features')}>{t('Features', 'அம்சங்கள்')}</button>
          </nav>
          <div className="home-tools">
            <div className="home-language" role="group" aria-label={t('Language', 'மொழி')}>
              <Languages size={15} aria-hidden="true" />
              <button type="button" lang="en" aria-pressed={!tamil} onClick={() => onLanguage('en')}>English</button>
              <button type="button" lang="ta" aria-pressed={tamil} onClick={() => onLanguage('ta')}>தமிழ்</button>
            </div>
            {/* Phones have room for one button, which offers the other language. */}
            <button type="button" className="home-language-switch" lang={tamil ? 'en' : 'ta'} onClick={() => onLanguage(tamil ? 'en' : 'ta')}
              aria-label={tamil ? 'Switch to English' : 'தமிழுக்கு மாற்று'}>{tamil ? 'English' : 'தமிழ்'}</button>
            <button type="button" className="home-signin" onClick={enter}><LogIn size={16} />{account ? t('My workspace', 'என் பணியிடம்') : signInLabel}</button>
          </div>
        </div>
      </header>

      <main>
        <section className="home-hero" aria-labelledby="home-title">
          <div className="home-hero-copy">
            <p className="home-tag"><AudioLines size={16} />{t('VOICE-FIRST LEARNING · TAMIL AND ENGLISH', 'குரல்வழிக் கற்றல் · தமிழ், ஆங்கிலம்')}</p>
            <h1 id="home-title">{t('Hear the Knowledge.', 'அறிவைக் கேளுங்கள்.')}<br /><em>{t('See the Meaning.', 'பொருளைக் காணுங்கள்.')}</em></h1>
            <p className="home-lead">
              {t('A class happens once. Questions come later, at home, in the student\'s own language. KuralVizhi turns every class, recorded on video or taught on its board, into a patient voice tutor that students can ask in Tamil or English.',
                'வகுப்பு ஒருமுறைதான் நடக்கிறது. கேள்விகள் பிறகு, வீட்டில், மாணவரின் சொந்த மொழியில் எழுகின்றன. வீடியோவாகப் பதிவு செய்ததோ, அதன் பலகையில் கற்பித்ததோ, ஒவ்வொரு வகுப்பையும் மாணவர்கள் தமிழிலோ ஆங்கிலத்திலோ கேள்வி கேட்கக்கூடிய பொறுமையான குரல் ஆசிரியராகக் குரல்விழி மாற்றுகிறது.')}
            </p>
            <div className="home-actions">
              <button type="button" className="home-primary" onClick={enter}>{signInLabel}<ArrowRight size={17} /></button>
              {voice.canSpeak && (
                <button type="button" className="home-secondary" aria-pressed={speaking} onClick={listen}>
                  {speaking ? <Square size={15} /> : <Volume2 size={17} />}
                  {speaking ? t('Stop', 'நிறுத்து') : t('Listen to the introduction', 'அறிமுகத்தைக் கேளுங்கள்')}
                </button>
              )}
            </div>
            {voice.voiceMessage && <p className="home-voice-note" role="status">{voice.voiceMessage}</p>}
          </div>
          <div className="home-hero-visual" aria-hidden="true"><ChalkDiagram tamil={tamil} /></div>
        </section>

        {!account && (
          <section className="home-roles" aria-labelledby="home-roles-title">
            <h2 id="home-roles-title">{t('Sign in as', 'இவ்வாறு உள்நுழையுங்கள்')}</h2>
            <div className="home-role-grid">
              {roleEntries.map(({ role, Icon, text }) => (
                <button key={role} type="button" className="home-role" onClick={() => onNavigate('login/' + role)}>
                  <span className="home-role-icon"><Icon size={22} /></span>
                  <span><strong>{roleName(role, tamil)}</strong><small>{text}</small></span>
                  <ArrowRight size={17} aria-hidden="true" />
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="home-section home-dialogue" aria-labelledby="home-dialogue-title">
          <div className="home-section-head">
            <h2 id="home-dialogue-title">{t('A question, asked aloud', 'குரலில் கேட்ட ஒரு கேள்வி')}</h2>
            <p>{t('From the sample Linear Equations lesson. Students can ask in English or Tamil.',
              'மாதிரி நேரியல் சமன்பாடுகள் பாடத்திலிருந்து. மாணவர்கள் ஆங்கிலத்திலோ தமிழிலோ கேட்கலாம்.')}</p>
          </div>
          <ol className="home-chat">
            <li className="home-chat-student">
              <span className="home-chat-who"><Mic size={14} />{t('Student', 'மாணவர்')}</span>
              <p>{t('Why did the teacher subtract seven?', 'ஆசிரியர் ஏன் ஏழைக் கழித்தார்?')}</p>
            </li>
            <li className="home-chat-tutor">
              <span className="home-chat-who"><Volume2 size={14} />KuralVizhi</span>
              {/* Non-breaking spaces keep the equation on one line. */}
              <p>{t('To keep both sides of the equation equal, we subtract seven from both sides. That gives 3x = 22 − 7.',
                'சமன்பாட்டின் இரு பக்கங்களும் சமமாக இருக்க, இரு பக்கங்களிலிருந்தும் ஏழைக் கழிக்கிறோம். இதனால் 3x = 22 − 7 கிடைக்கிறது.')}</p>
              <small><PlayCircle size={14} />{t('Shows the board and replays the teacher at 0:14', 'பலகையைக் காட்டி, 0:14 இல் ஆசிரியர் சொன்னதை மீண்டும் இயக்குகிறது')}</small>
            </li>
          </ol>
        </section>

        <section id="home-how" className="home-section" aria-labelledby="home-how-title">
          <div className="home-section-head">
            <h2 id="home-how-title">{t('How it works', 'செயல்முறை')}</h2>
            <p>{t('A teacher brings a class into KuralVizhi in one of two ways. Either way, every student in that class can then ask it questions by voice.',
              'ஆசிரியர் ஒரு வகுப்பைக் குரல்விழியில் இரண்டு வழிகளில் சேர்க்கலாம். எந்த வழியானாலும், அந்த வகுப்பின் ஒவ்வொரு மாணவரும் அதனிடம் குரலில் கேள்வி கேட்கலாம்.')}</p>
          </div>
          <div className="home-ways">
            {ways.map(({ Icon, label, title, text }, index) => (
              <Fragment key={title}>
                {index > 0 && <span className="home-or" aria-hidden="true">{t('or', 'அல்லது')}</span>}
                <article className="home-way">
                  <span className="home-way-label"><Icon size={16} aria-hidden="true" />{label}</span>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </article>
              </Fragment>
            ))}
          </div>
          <h3 className="home-then">{t('Then, for every lesson', 'பிறகு, ஒவ்வொரு பாடத்துக்கும்')}</h3>
          <ol className="home-steps">
            {steps.map(({ Icon, title, text }, index) => (
              <li key={title}>
                <span className="home-step-number">{index + 1}</span>
                <Icon size={24} aria-hidden="true" />
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="home-people" className="home-section" aria-labelledby="home-people-title">
          <div className="home-section-head">
            <h2 id="home-people-title">{t('Who it helps', 'யாருக்கு உதவும்')}</h2>
            <p>{t('One class, recorded or taught on the board, serves the whole school community.', 'பதிவு செய்ததோ பலகையில் கற்பித்ததோ, ஒரு வகுப்பு முழுப் பள்ளிச் சமூகத்துக்கும் உதவுகிறது.')}</p>
          </div>
          <div className="home-people">
            {people.map(({ Icon, title, text }) => (
              <article key={title}>
                <span className="home-card-icon"><Icon size={21} /></span>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="home-features" className="home-section" aria-labelledby="home-features-title">
          <div className="home-section-head">
            <h2 id="home-features-title">{t('Features', 'அம்சங்கள்')}</h2>
            <p>{t('What this version includes. Explanations beyond the class need an AI key on the server.',
              'இந்தப் பதிப்பில் உள்ளவை. வகுப்பைத் தாண்டிய விளக்கங்களுக்குச் சேவையகத்தில் AI சாவி தேவை.')}</p>
          </div>
          <div className="home-features">
            {features.map(({ Icon, title, text }) => (
              <article key={title}>
                <Icon size={20} aria-hidden="true" />
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="home-section home-practical" aria-labelledby="home-practical-title">
          <div className="home-section-head">
            <h2 id="home-practical-title">{t('Built for Indian schools', 'இந்தியப் பள்ளிகளுக்காக உருவாக்கப்பட்டது')}</h2>
          </div>
          <ul>
            {practical.map(({ Icon, text }, index) => <li key={index}><Icon size={18} aria-hidden="true" />{text}</li>)}
          </ul>
        </section>

        <section className="home-cta" aria-labelledby="home-cta-title">
          <div>
            {isDemoSchool(site) ? <>
              <h2 id="home-cta-title">{t('Explore the demo school', 'மாதிரிப் பள்ளியைப் பாருங்கள்')}</h2>
              <p>{t(`${site.school.name} is fictional. Sign in as its principal, a teacher or a student. Its demo accounts use the PIN 123456.`,
                `${site.school.nameTa} ஒரு கற்பனைப் பள்ளி. அதன் தலைமை ஆசிரியராகவோ, ஆசிரியராகவோ, மாணவராகவோ உள்நுழையுங்கள். அதன் மாதிரிக் கணக்குகளின் PIN 123456.`)}</p>
            </> : <>
              <h2 id="home-cta-title">{schoolName(site, tamil)}</h2>
              <p>{t('Sign in with your mobile number and the PIN your principal gave you.', 'உங்கள் கைபேசி எண்ணையும் தலைமை ஆசிரியர் தந்த PIN-ஐயும் கொண்டு உள்நுழையுங்கள்.')}</p>
            </>}
          </div>
          <button type="button" className="home-primary" onClick={enter}>{signInLabel}<ArrowRight size={17} /></button>
        </section>
      </main>

      <footer className="home-footer">
        <span><img src="/mark.svg" alt="" /><strong>KuralVizhi AI</strong><span lang="ta">குரல்விழி</span></span>
        <small>{t('The school, people and phone numbers in this demo are fictional.', 'இந்த மாதிரியில் உள்ள பள்ளி, நபர்கள், கைபேசி எண்கள் அனைத்தும் கற்பனையானவை.')}</small>
      </footer>
    </div>
  )
}
