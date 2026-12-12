// A video processed while the server had no AI provider keeps the notice from then, in that version's words, such as
// "…has no ANTHROPIC_API_KEY…". Once an AI key is added the notice no longer holds, and the video needs Create AI notes.
const noAiNotice = /^AI explanations are off because the server has no /u

/**
 * What the teacher reads for a video's saved notice about missing AI, given whether the server has an AI tutor now
 * (null until it says). Null for any other notice.
 */
export function noAiNoticeText(notice: string, ai: boolean | null, tamil: boolean): string | null {
  if (!noAiNotice.test(notice)) return null
  if (ai === null) return ''
  if (ai) {
    return tamil ? 'AI இயக்கப்படுவதற்கு முன்பே இந்த வீடியோ செயலாக்கப்பட்டது. அதன் படிப்புக் குறிப்புகளைச் சேர்க்க ‘AI குறிப்புகளை உருவாக்கு’ என்பதைத் தேர்ந்தெடுங்கள்.'
      : 'This video was processed before AI was switched on. Select Create AI notes to add its study notes.'
  }
  return tamil ? 'சர்வரில் AI சேவை எதுவும் இல்லாததால் AI விளக்கங்கள் அணைக்கப்பட்டுள்ளன. இலவச GEMINI_API_KEY, ANTHROPIC_API_KEY அல்லது OLLAMA_MODEL ஒன்றைச் சேர்க்கவும். மாணவர்கள் ஆசிரியர் சொன்னதைப் பற்றி இன்னும் கேட்கலாம்.'
    : 'AI explanations are off because the server has no AI provider. Add a free GEMINI_API_KEY, an ANTHROPIC_API_KEY or an OLLAMA_MODEL. Students can still ask about what the teacher said.'
}
