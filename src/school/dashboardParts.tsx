import type { LessonActivity } from '../core'
import { classById, classLabel, initials, type Account, type SchoolClass } from '../auth/accounts'

// Formatting and small pieces shared by the principal's dashboard and its dialogs.

export const day = 24 * 60 * 60 * 1000
export const percent = (value: number) => Math.round(value * 100) + '%'
export const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
export const mean = (values: number[]) => (values.length ? sum(values) / values.length : 0)
export const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`
/** "Class 7", or "Classes 7, 8 and 10". */
export function classList(items: SchoolClass[]): string {
  const names = items.map((item) => String(item.grade))
  if (names.length < 2) return items.length ? classLabel(items[0]) : ''
  return 'Classes ' + names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]
}
/** "7ஆம் வகுப்புக்கு", or "7, 10 ஆகிய வகுப்புகளுக்கு": classes as the subject of a Tamil sentence about what they have. */
export function classesFor(items: SchoolClass[]): string {
  return items.length === 1 ? `${items[0].grade}ஆம் வகுப்புக்கு` : `${items.map((item) => item.grade).join(', ')} ஆகிய வகுப்புகளுக்கு`
}
/** The standard of a class id, such as 7. */
export const gradeOf = (id: string) => classById(id)?.grade ?? id
/** "Class 7", or "No class" for a student whose class the school no longer has. */
export const className = (id: string, tamil = false) => {
  const item = classById(id)
  return item ? classLabel(item, tamil) : tamil ? 'வகுப்பு இல்லை' : 'No class'
}

export function duration(ms: number, tamil = false): string {
  const minutes = Math.round(ms / 60000)
  const unit = tamil ? ' நிமிடம்' : ' min'
  if (ms <= 0) return '0' + unit
  if (minutes < 1) return tamil ? '1 நிமிடத்துக்குள்' : 'under 1 min'
  if (minutes < 60) return minutes + unit
  return Math.floor(minutes / 60) + (tamil ? ' மணி ' : ' h ') + (minutes % 60) + unit
}

export const relativeFormats = { en: new Intl.RelativeTimeFormat('en', { numeric: 'auto' }), ta: new Intl.RelativeTimeFormat('ta', { numeric: 'auto' }) }
export const dateFormats = {
  en: new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
  ta: new Intl.DateTimeFormat('ta-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
}
export function ago(iso: string | undefined, now: number, tamil = false): string {
  if (!iso) return tamil ? 'இதுவரை இல்லை' : 'Never'
  const relativeFormat = relativeFormats[tamil ? 'ta' : 'en']
  const elapsed = Date.parse(iso) - now
  const hours = Math.round(elapsed / (60 * 60 * 1000))
  if (Math.abs(hours) < 1) return tamil ? 'இப்போது' : 'Just now'
  if (Math.abs(hours) < 24) return relativeFormat.format(hours, 'hour')
  return relativeFormat.format(Math.round(elapsed / day), 'day')
}

export function latest(records: LessonActivity[]): string | undefined {
  return records.reduce<string | undefined>((found, record) => (!found || record.lastAt > found ? record.lastAt : found), undefined)
}

export function Avatar({ person }: { person: Account }) {
  return <span className="sd-avatar" style={{ background: person.color }} aria-hidden="true">{initials(person)}</span>
}

export function Progress({ value }: { value: number }) {
  return <span className="sd-progress"><span className="sd-bar" aria-hidden="true"><i style={{ width: percent(value) }} /></span>{percent(value)}</span>
}
