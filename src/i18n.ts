import { createContext, useContext } from 'react'
import type { Language } from './core'

// The workspace language. Everyone can choose English or Tamil, and the teachers' and principal's pages read the
// choice here. Messages from the server and from the browser's camera, microphone and storage are written in English,
// and known ones are shown in Tamil by localMessage.

export const LanguageContext = createContext<Language>('en')

/** The workspace language, and `t(english, tamil)`, which picks the words for it. */
export function useWords() {
  const language = useContext(LanguageContext)
  const tamil = language === 'ta'
  return { language, tamil, t: (en: string, ta: string) => (tamil ? ta : en) }
}

const tamilMessages: Record<string, string> = {
  // The server.
  'The workspace could not complete this request.': 'இந்தக் கோரிக்கையை முடிக்க முடியவில்லை.',
  'Sign in to continue.': 'தொடர உள்நுழையுங்கள்.',
  'Your account cannot do this.': 'உங்கள் கணக்கால் இதைச் செய்ய முடியாது.',
  'Choose a class from 1 to 10.': '1 முதல் 10 வரையுள்ள ஒரு வகுப்பைத் தேர்ந்தெடுங்கள்.',
  'Enter a name of at least two letters.': 'குறைந்தது இரண்டு எழுத்துகள் உள்ள பெயரை உள்ளிடுங்கள்.',
  'Names can be up to 60 characters.': 'பெயர் 60 எழுத்துகள் வரை இருக்கலாம்.',
  'Enter a 10-digit mobile number that starts with 6, 7, 8 or 9.': '6, 7, 8 அல்லது 9-இல் தொடங்கும் 10 இலக்கக் கைபேசி எண்ணை உள்ளிடுங்கள்.',
  'Choose at least one subject.': 'குறைந்தது ஒரு பாடப்பிரிவைத் தேர்ந்தெடுங்கள்.',
  'Choose at least one class.': 'குறைந்தது ஒரு வகுப்பைத் தேர்ந்தெடுங்கள்.',
  'Choose whether to add a teacher or a student.': 'ஆசிரியரைச் சேர்க்கிறீர்களா, மாணவரைச் சேர்க்கிறீர்களா என்பதைத் தேர்ந்தெடுங்கள்.',
  'A class teacher must also teach that class.': 'வகுப்பாசிரியர் அந்த வகுப்புக்கும் கற்பிக்க வேண்டும்.',
  'The school list is full. Remove someone to add another person.': 'பள்ளிப் பட்டியல் நிரம்பிவிட்டது. இன்னொருவரைச் சேர்க்க, ஒருவரை நீக்குங்கள்.',
  'This person is not on the school list.': 'இவர் பள்ளிப் பட்டியலில் இல்லை.',
  'The principal’s account cannot be changed here.': 'தலைமை ஆசிரியரின் கணக்கை இங்கே மாற்ற முடியாது.',
  'The principal’s account cannot be removed.': 'தலைமை ஆசிரியரின் கணக்கை நீக்க முடியாது.',
  'Someone with this number also signs in with the demo PIN. Give one of them their own PIN first.': 'இந்த எண்ணைக் கொண்ட இன்னொருவரும் மாதிரி PIN கொண்டு உள்நுழைகிறார். முதலில் அவர்களில் ஒருவருக்குத் தனி PIN கொடுங்கள்.',
  'Many people are signing in at once. Try again in a minute.': 'ஒரே நேரத்தில் பலர் உள்நுழைகின்றனர். ஒரு நிமிடம் கழித்து மீண்டும் முயலுங்கள்.',
  'Some of these students heard a different explanation. Reload the questions to read each one.': 'இவர்களில் சிலர் வேறொரு விளக்கத்தைக் கேட்டனர். ஒவ்வொன்றையும் படிக்க, கேள்விகளைப் புதுப்பியுங்கள்.',
  'The server’s disk is almost full. Delete old videos, or ask whoever runs the server to free some space.': 'சர்வரின் வட்டு கிட்டத்தட்ட நிரம்பிவிட்டது. பழைய வீடியோக்களை நீக்குங்கள், அல்லது சர்வரை நடத்துபவரிடம் இடத்தை விடுவிக்கச் சொல்லுங்கள்.',
  'This is too large to send.': 'இது அனுப்ப முடியாத அளவுக்குப் பெரியது.',
  'Enter the parent’s 10-digit mobile number, or leave it empty.': 'பெற்றோரின் 10 இலக்கக் கைபேசி எண்ணை உள்ளிடுங்கள், அல்லது காலியாக விடுங்கள்.',
  'Another row has the same mobile number.': 'இன்னொரு வரிசையிலும் இதே கைபேசி எண் உள்ளது.',
  'Another row makes someone class teacher of the same class.': 'இன்னொரு வரிசையும் இதே வகுப்புக்கு வகுப்பாசிரியரைத் தருகிறது.',
  'This row could not be added.': 'இந்த வரிசையைச் சேர்க்க முடியவில்லை.',
  'The file has no rows to add.': 'கோப்பில் சேர்க்க வரிசைகள் இல்லை.',
  'This class is not in the school.': 'இந்த வகுப்பு பள்ளியில் இல்லை.',
  'This class has no students.': 'இந்த வகுப்பில் மாணவர்கள் இல்லை.',
  'Parent reports are for the class teacher and the principal.': 'பெற்றோர் அறிக்கைகள் வகுப்பாசிரியருக்கும் தலைமை ஆசிரியருக்கும் மட்டுமே.',
  'Choose one of your own subjects and classes for this lesson.': 'இந்தப் பாடத்துக்கு நீங்கள் கற்பிக்கும் பாடப்பிரிவையும் வகுப்பையும் தேர்ந்தெடுங்கள்.',
  'Choose one of your own subjects and classes for this video.': 'இந்த வீடியோவுக்கு நீங்கள் கற்பிக்கும் பாடப்பிரிவையும் வகுப்பையும் தேர்ந்தெடுங்கள்.',
  'This lesson belongs to a subject you do not teach.': 'இந்தப் பாடம் நீங்கள் கற்பிக்காத பாடப்பிரிவைச் சேர்ந்தது.',
  'Demonstration lessons are read-only.': 'மாதிரிப் பாடங்களை மாற்ற முடியாது.',
  'Lesson could not be found.': 'பாடம் கிடைக்கவில்லை.',
  'Lesson exceeds the 12 MiB size limit.': 'பாடம் 12 MiB அளவு வரம்பைத் தாண்டுகிறது.',
  'The lesson library is full. Delete a lesson to make room.': 'பாட நூலகம் நிரம்பிவிட்டது. இடம் தர ஒரு பாடத்தை நீக்குங்கள்.',
  'This lesson changed in another session. Reload before editing it again.': 'இந்தப் பாடம் வேறோர் இடத்தில் மாற்றப்பட்டுள்ளது. மீண்டும் திருத்தும் முன் பக்கத்தைப் புதுப்பியுங்கள்.',
  'Existing board history is preserved. Add a new board state to change the board.': 'முந்தைய பலகை வரலாறு மாறாது. பலகையை மாற்ற, புதிய பலகைப் பதிவைச் சேருங்கள்.',
  'Class video could not be found.': 'வகுப்பு வீடியோ கிடைக்கவில்லை.',
  'Only a teacher of this subject can change this video.': 'இந்தப் பாடப்பிரிவின் ஆசிரியர் மட்டுமே இந்த வீடியோவை மாற்ற முடியும்.',
  'A video can be published when processing has finished.': 'செயலாக்கம் முடிந்த பிறகுதான் வீடியோவை வெளியிட முடியும்.',
  'This video is already being processed.': 'இந்த வீடியோ ஏற்கெனவே செயலாக்கப்படுகிறது.',
  'This video is still being processed.': 'இந்த வீடியோ இன்னும் செயலாக்கப்படுகிறது.',
  'The video library is full. Delete a video to make room.': 'வீடியோ நூலகம் நிரம்பிவிட்டது. இடம் தர ஒரு வீடியோவை நீக்குங்கள்.',
  'The uploaded file is empty.': 'பதிவேற்றிய கோப்பு காலியாக உள்ளது.',
  'Upload an MP4, WebM, MOV or MKV video, or an audio recording.': 'MP4, WebM, MOV அல்லது MKV வீடியோவையோ ஒலிப்பதிவையோ பதிவேற்றுங்கள்.',
  'Some of these questions could not be found.': 'இவற்றில் சில கேள்விகள் கிடைக்கவில்லை.',
  'This question could not be found.': 'இந்தக் கேள்வி கிடைக்கவில்லை.',
  'Your teacher has already replied to this question.': 'உங்கள் ஆசிரியர் இந்தக் கேள்விக்கு ஏற்கெனவே பதில் அளித்துவிட்டார்.',
  'Wait for your teacher to reply before asking a follow-up.': 'தொடர் கேள்வி கேட்கும் முன், உங்கள் ஆசிரியரின் பதிலுக்காகக் காத்திருங்கள்.',
  'This conversation already has a newer question. Reload your questions.': 'இந்த உரையாடலில் ஏற்கெனவே புதிய கேள்வி உள்ளது. உங்கள் கேள்விகளை மீண்டும் ஏற்றுங்கள்.',
  'Write an answer.': 'பதிலை எழுதுங்கள்.',
  'Answers can be up to 4000 characters.': 'பதில் 4000 எழுத்துகள் வரை இருக்கலாம்.',
  // The browser: uploads, the camera, the microphone and saving lessons.
  'Class videos could not be loaded.': 'வகுப்பு வீடியோக்களை ஏற்ற முடியவில்லை.',
  'The upload failed. Check the connection and try again.': 'பதிவேற்றம் தோல்வியடைந்தது. இணைப்பைச் சரிபார்த்து மீண்டும் முயலுங்கள்.',
  'The upload was cancelled.': 'பதிவேற்றம் ரத்துசெய்யப்பட்டது.',
  'Could not load saved lessons. Check the connection and reload to retrieve them.': 'சேமித்த பாடங்களை ஏற்ற முடியவில்லை. இணைப்பைச் சரிபார்த்து, பக்கத்தைப் புதுப்பித்து மீண்டும் பெறுங்கள்.',
  'Could not save this lesson. Try saving again.': 'இந்தப் பாடத்தைச் சேமிக்க முடியவில்லை. மீண்டும் சேமித்துப் பாருங்கள்.',
  'Could not read the recording.': 'ஒலிப்பதிவைப் படிக்க முடியவில்லை.',
  'Microphone request cancelled.': 'மைக்ரோஃபோன் கோரிக்கை ரத்துசெய்யப்பட்டது.',
  'Live transcription is unavailable. Type the explanation before saving.': 'நேரடி எழுத்தாக்கம் இங்கே இல்லை. சேமிக்கும் முன் விளக்கத்தைத் தட்டச்சு செய்யுங்கள்.',
  'The browser could not save this audio clip. You can still save its transcript.': 'இந்த ஒலித் துண்டை உலாவியால் சேமிக்க முடியவில்லை. அதன் எழுத்து வடிவத்தைச் சேமிக்கலாம்.',
  'Audio could not be saved.': 'ஒலியைச் சேமிக்க முடியவில்லை.',
  'Voice input is unavailable. Type the explanation below.': 'குரல் உள்ளீடு இங்கே இல்லை. கீழே விளக்கத்தைத் தட்டச்சு செய்யுங்கள்.',
  'Audio capture is available. Type the transcript for this recording.': 'ஒலிப்பதிவு செய்யலாம். இந்தப் பதிவுக்கான எழுத்து வடிவத்தைத் தட்டச்சு செய்யுங்கள்.',
  'Microphone access was declined. You can type your explanation below.': 'மைக்ரோஃபோன் அனுமதி மறுக்கப்பட்டது. கீழே உங்கள் விளக்கத்தைத் தட்டச்சு செய்யலாம்.',
  'The microphone could not start. You can type your explanation below.': 'மைக்ரோஃபோனைத் தொடங்க முடியவில்லை. கீழே உங்கள் விளக்கத்தைத் தட்டச்சு செய்யலாம்.',
  'Choose a video between 1 byte and 20 MiB.': '1 பைட் முதல் 20 MiB வரையுள்ள வீடியோவைத் தேர்ந்தெடுங்கள்.',
  'Choose an MP4 or WebM video.': 'MP4 அல்லது WebM வீடியோவைத் தேர்ந்தெடுங்கள்.',
  'The file contents do not match the selected video format.': 'கோப்பின் உள்ளடக்கம் தேர்ந்தெடுத்த வீடியோ வடிவத்துடன் பொருந்தவில்லை.',
  'This browser could not decode a frame from the selected video.': 'தேர்ந்தெடுத்த வீடியோவிலிருந்து ஒரு படத்தை இந்த உலாவியால் பெற முடியவில்லை.',
  'Wait for the video image to appear, then try again.': 'வீடியோ படம் தோன்றும் வரை காத்திருந்து மீண்டும் முயலுங்கள்.',
  'This browser cannot capture a board image.': 'இந்த உலாவியால் பலகைப் படம் எடுக்க முடியாது.',
  'This image exceeds the 160 KiB frame limit. Choose another moment.': 'இந்தப் படம் 160 KiB வரம்பைத் தாண்டுகிறது. வேறொரு தருணத்தைத் தேர்ந்தெடுங்கள்.',
  'This browser cannot record WebM or MP4. You can still capture camera images.': 'இந்த உலாவியால் WebM அல்லது MP4 பதிவு செய்ய முடியாது. கேமரா படங்களை எடுக்கலாம்.',
  'Remove an image to save another.': 'இன்னொரு படத்தைச் சேமிக்க, ஒரு படத்தை நீக்குங்கள்.',
  'This image would exceed the 12 MiB lesson limit.': 'இந்தப் படத்தைச் சேர்த்தால் பாடம் 12 MiB வரம்பைத் தாண்டும்.',
  'The microphone could not be used. Type your answer instead.': 'மைக்ரோஃபோனைப் பயன்படுத்த முடியவில்லை. உங்கள் பதிலைத் தட்டச்சு செய்யுங்கள்.',
  'Questions could not be loaded.': 'கேள்விகளை ஏற்ற முடியவில்லை.',
}

const stepsTa: Record<string, string> = {
  'reading the video': 'வீடியோவைப் படிக்கும்',
  'capturing the board': 'பலகையைப் படமெடுக்கும்',
  'transcribing the speech': 'பேச்சை எழுத்தாக்கும்',
  'understanding the lesson': 'பாடத்தைப் புரிந்துகொள்ளும்',
}

const roleTa: Record<string, string> = { teacher: 'ஆசிரியர்', student: 'மாணவர்' }

const tamilPatterns: [RegExp, (...parts: string[]) => string][] = [
  [/^This mobile number already belongs to (.+)\.$/u, (name) => `இந்தக் கைபேசி எண் ஏற்கெனவே ${name} அவர்களுடையது.`],
  [/^A (teacher|student) cannot become a (teacher|student)\. Remove them and add them again\.$/u,
    (from, to) => `${roleTa[from]} ${roleTa[to]} ஆக மாற முடியாது. அவரை நீக்கிவிட்டு மீண்டும் சேருங்கள்.`],
  [/^Videos can be up to (\d+) MB\.$/u, (size) => `வீடியோ ${size} MB வரை இருக்கலாம்.`],
  [/^Add up to (\d+) people at a time\.$/u, (count) => `ஒரே நேரத்தில் ${count} பேர் வரை சேர்க்கலாம்.`],
  [/^(\d+) students already share this mobile number\.$/u, (count) => `ஏற்கெனவே ${count} மாணவர்கள் இந்தக் கைபேசி எண்ணைப் பகிர்ந்துகொள்கின்றனர்.`],
  [/^Too many sign-in tries from this device\. Try again in (\d+) minutes?\.$/u, (minutes) => `இந்தச் சாதனத்திலிருந்து பலமுறை உள்நுழைய முயன்றுவிட்டீர்கள். ${minutes} நிமிடம் கழித்து மீண்டும் முயலுங்கள்.`],
  [/^You have (\d+) videos waiting to be processed\. Upload more when they are ready\.$/u,
    (count) => `உங்கள் ${count} வீடியோக்கள் செயலாக்கத்துக்காகக் காத்திருக்கின்றன. அவை தயாரானதும் மேலும் பதிவேற்றுங்கள்.`],
  [/^This is too large to send\. The limit is (.+)\.$/u, (size) => `இது அனுப்ப முடியாத அளவுக்குப் பெரியது. வரம்பு ${size}.`],
  [/^Processing stopped while (reading the video|capturing the board|transcribing the speech|understanding the lesson)\. ?(.*)$/su,
    (step, detail) => `${stepsTa[step]}போது செயலாக்கம் நின்றுவிட்டது. ${detail}`.trim()],
  [/^The AI notes could not be created\. Students can still ask about what the teacher said\. ?(.*)$/su,
    (detail) => `AI பாடக் குறிப்புகளை உருவாக்க முடியவில்லை. ஆசிரியர் சொன்னதைப் பற்றி மாணவர்கள் இப்போதும் கேட்கலாம். ${detail}`.trim()],
]

/** A message in the workspace language. Known English messages are shown in Tamil; others are shown as they are. */
export function localMessage(message: string, tamil: boolean): string {
  if (!tamil) return message
  const known = tamilMessages[message]
  if (known) return known
  for (const [pattern, translate] of tamilPatterns) {
    const found = pattern.exec(message)
    if (found) return translate(...found.slice(1))
  }
  return message
}

const boardStepsTa: Record<string, string> = {
  'Empty board': 'வெற்றுப் பலகை',
  'Cleared board': 'பலகை அழிக்கப்பட்டது',
  'Cleared board by voice': 'குரல் மூலம் பலகை அழிக்கப்பட்டது',
}
const boardVerbsTa: Record<string, string> = {
  Wrote: 'எழுதப்பட்டது', Added: 'சேர்க்கப்பட்டது', Edited: 'திருத்தப்பட்டது', Moved: 'நகர்த்தப்பட்டது', Removed: 'நீக்கப்பட்டது',
}

/** A step in a board's history, such as "Wrote 3x", in the workspace language. Teacher Studio saves the steps in English. */
export function boardStepLabel(label: string, tamil: boolean): string {
  if (!tamil) return label
  if (boardStepsTa[label]) return boardStepsTa[label]
  const step = /^(Wrote|Added|Edited|Moved|Removed) (.+)$/su.exec(label)
  return step ? `${step[2]} ${boardVerbsTa[step[1]]}` : label
}

/** A lesson's title in the workspace language. A new lesson is saved as "Untitled lesson" until the teacher names it. */
export function lessonTitle(title: string, tamil: boolean): string {
  return tamil && title === 'Untitled lesson' ? 'பெயரிடப்படாத பாடம்' : title
}

/** What went wrong, in the workspace language: the error's own message when it has one, or the fallback. */
export function problemText(problem: unknown, fallback: string, tamil: boolean): string {
  return problem instanceof Error && problem.message ? localMessage(problem.message, tamil) : fallback
}
