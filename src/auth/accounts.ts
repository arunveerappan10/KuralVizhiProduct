import type { Language } from '../core'

// Sample accounts for the demonstration sign-in. Every person, school and phone number is fictional.
// A real deployment would load accounts from the school's records and verify the phone by SMS.

export type Role = 'teacher' | 'student'

export interface Account {
  id: string
  role: Role
  name: string
  nameTa: string
  /** Ten digits, shown after +91. */
  phone: string
  detail: string
  detailTa: string
  /** The language the interface switches to after sign-in. */
  language: Language
  color: string
}

export const demoOtp = '123456'

export const demoSchool = { name: 'Kalvi Demo Higher Secondary School', nameTa: 'கல்வி மாதிரி மேல்நிலைப் பள்ளி' }

export const accounts: Account[] = [
  {
    id: 'teacher-kavitha', role: 'teacher', name: 'Kavitha Raman', nameTa: 'கவிதா ராமன்', phone: '9000000101',
    detail: 'Mathematics · Classes 9 A and 10 B', detailTa: 'கணிதம் · 9 A, 10 B வகுப்புகள்', language: 'en', color: '#126c54',
  },
  {
    id: 'teacher-senthil', role: 'teacher', name: 'Senthil Kumar', nameTa: 'செந்தில் குமார்', phone: '9000000102',
    detail: 'Science · Class 9 A', detailTa: 'அறிவியல் · 9 A வகுப்பு', language: 'en', color: '#3b3f8f',
  },
  {
    id: 'student-priya', role: 'student', name: 'Priya S', nameTa: 'பிரியா எஸ்', phone: '9000000201',
    detail: 'Class 9 A · learns in Tamil', detailTa: '9 A வகுப்பு · தமிழில் கற்கிறார்', language: 'ta', color: '#8a4b0c',
  },
  {
    id: 'student-karthik', role: 'student', name: 'Karthik M', nameTa: 'கார்த்திக் எம்', phone: '9000000202',
    detail: 'Class 9 A', detailTa: '9 A வகுப்பு', language: 'en', color: '#9b3a31',
  },
  {
    id: 'student-divya', role: 'student', name: 'Divya P', nameTa: 'திவ்யா பி', phone: '9000000203',
    detail: 'Class 10 B', detailTa: '10 B வகுப்பு', language: 'en', color: '#245f55',
  },
]

export const accountById = (id: string) => accounts.find((account) => account.id === id)

export function initials(account: Account): string {
  return account.name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()
}

/** Formats ten digits as 90000 00101. */
export const formatPhone = (digits: string) => digits.replace(/^(\d{5})(\d{5})$/, '$1 $2')
