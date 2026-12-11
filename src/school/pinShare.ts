import { describeAccount, formatPhone, type Account } from '../auth/accounts'
import type { Site } from '../core'
import { siteAddress } from '../site'

// Giving people their sign-in PINs without SMS: on a printed slip, in a message the principal copies, or in WhatsApp
// on the principal's own phone or computer.

/** The sign-in page for the person's role: at the school's public address when the server has one, or at this page's. */
export const signInAddress = (person: Account, site: Site) => `${siteAddress(site)}/#/login/${person.role === 'admin' ? 'principal' : person.role}`

/** The message that goes with a new PIN, in the language the person uses. */
export function pinMessage(person: Account, pin: string, site: Site): string {
  const address = signInAddress(person, site)
  return person.language === 'ta'
    ? `${site.school.nameTa}\n${person.nameTa} (${describeAccount(person, true)}) குரல்விழியில் உள்நுழைய: ${address} திறந்து, கைபேசி எண் ${formatPhone(person.phone)}, PIN ${pin} உள்ளிடுங்கள்.\n`
      + 'இந்த PIN-ஐ யாரிடமும் பகிர வேண்டாம். மறந்துவிட்டால், தலைமை ஆசிரியரிடம் புதிய PIN கேளுங்கள்.'
    : `${site.school.name}\nTo sign in to KuralVizhi, ${person.name} (${describeAccount(person)}) opens ${address} and enters the mobile number ${formatPhone(person.phone)} and the PIN ${pin}.\n`
      + 'Keep this PIN private. If it is forgotten, ask the principal for a new one.'
}

/** A link that opens WhatsApp with the message ready to send to an Indian mobile number. Nothing is sent until the sender presses Send. */
export const whatsAppLink = (phone: string, message: string) => `https://wa.me/91${phone}?text=${encodeURIComponent(message)}`

/** Copies text. False when the browser blocks the clipboard, for example on a plain-HTTP address. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
