import { containsPhrase, isPreviousBoardQuestion, normalize } from './matching.ts'
import type { EvidenceReference, Lesson, SemanticBinding, SpeechSegment, StudentQuestion } from './models'

const commonWords = new Set(
  ('a an the how why what which where who did do does is was were are to by on ' +
   'this that at in of as from for and me show please tell teacher explain can you i my ' +
   'lesson about give happens happened happens எது என்ன எப்படி ஏன் எந்த எங்கே ஆசிரியர் கூறுங்கள் ' +
   // Spoken questions carry fillers and pronouns that never identify evidence.
   'so okay ok um umm uh hmm yeah actually basically just again there here now then really exactly kindly ' +
   'she he they we us our it its got get gets would could should will be been has have had ' +
   'mam ma am sir miss madam mean means meant know ' +
   'டீச்சர் மிஸ் சார் சொல்லுங்க சொல்லுங்கள் சொல்லு சொல்லவும் கொஞ்சம் தயவுசெய்து ப்ளீஸ் சரி ஓகே ' +
   'இந்த அந்த இது அது இங்கே அங்கே').split(' '),
)

function terms(normalized: string): Set<string> {
  return new Set(normalized.split(' ').filter(word => word && !commonWords.has(word))
    .map(word => {
      // Formal and spoken Tamil forms of "subtract" (கழித்தார், கழிச்சாங்க) share this stem.
      if (/subtract(?:ed|ing|ion)?$/.test(word) || /^கழி/u.test(word)) return 'subtract'
      if (/mov(?:e|ed|ing)$/.test(word)) return 'move'
      if (/divid(?:e|ed|ing)$/.test(word)) return 'divide'
      return word
    }))
}

function matchScore(query: string, words: Set<string>, expressions: string[], value: string): number {
  const normalized = normalize(value)
  if (query === normalized) return 1
  if (!words.size || expressions.some(expression => !containsPhrase(normalized, expression))) return 0
  const indexed = terms(normalized)
  for (const word of words) if (!indexed.has(word)) return 0
  return 0.76 + 0.24 * words.size / indexed.size
}

interface Captured {
  binding: SemanticBinding
  segment: SpeechSegment
  label: string
}

function capturedEvidence(lesson: Lesson): Captured[] {
  const segments = new Map(lesson.segments.map(item => [item.id, item]))
  const snapshots = new Map(lesson.snapshots.map(item => [item.id, item]))
  const records: Captured[] = []
  for (const binding of lesson.bindings) {
    if (binding.status !== 'confirmed' || !binding.objectId) continue
    const segment = segments.get(binding.segmentId)
    const object = snapshots.get(binding.snapshotId)?.objects.find(item => item.id === binding.objectId)
    if (segment && object) records.push({ binding, segment, label: object.label })
  }
  return records.sort((a, b) => a.segment.start - b.segment.start)
}

function reference(record: Captured | undefined, question: StudentQuestion): EvidenceReference | null {
  if (!record || !record.binding.objectId) return null
  const { segment, binding } = record
  return {
    snapshotId: binding.snapshotId, objectId: binding.objectId!, segmentId: segment.id, at: segment.start,
    confidence: binding.confidence, status: 'confirmed', originalText: segment.text,
    explanation: question.language === 'ta' && segment.translationTa ? segment.translationTa : segment.text,
  }
}

export function askQuestion(lesson: Lesson, question: StudentQuestion): EvidenceReference | null {
  // "Which one" is a spoken pronoun, not the number 1.
  const query = normalize(question.text.replace(/\b(which|this|that) one\b/giu, '$1'))
  if (!query) return null
  const records = capturedEvidence(lesson)
  if (isPreviousBoardQuestion(query)) {
    const index = question.snapshotId
      ? lesson.snapshots.findIndex(snapshot => snapshot.id === question.snapshotId)
      : lesson.snapshots.length - 1
    return reference(index > 0
      ? records.find(record => record.binding.snapshotId === lesson.snapshots[index - 1].id) : undefined, question)
  }
  if (/^(?:please )?(?:show(?: me)? |what (?:was|is) |recall |display )?(?:the )?(?:original|initial|first|starting) (?:equation|diagram|board|step)(?: please)?$/.test(query)
    || /^(?:அசல்|ஆரம்ப|முதல்|தொடக்கச்?) (?:சமன்பாடு|சமன்பாட்டைக்?|வரைபடம்|வரைபடத்தைக்?|பலகை|பலகையைக்?)(?: காட்டு| காட்டுங்கள்| என்ன)?$/u.test(query)) {
    const first = lesson.snapshots.find(snapshot => {
      if (/equation|சமன்பா/u.test(query)) return snapshot.objects.some(o => o.type === 'equation')
      if (/diagram|வரைபட/u.test(query)) return snapshot.objects.some(o => ['triangle', 'rectangle', 'ellipse', 'line', 'angle'].includes(o.type))
      return snapshot.objects.length > 0
    })
    return reference(records.find(record => record.binding.snapshotId === first?.id), question)
  }
  const title = normalize(lesson.title)
  if ([title, 'summarize ' + title, 'summarise ' + title, 'overview of ' + title, title + ' சுருக்கம்'].includes(query))
    return reference(records[0], question)

  const words = terms(query)
  // Preserve operand order when the learner types a symbolic expression.
  const expressionPattern = /(?:\d+(?:\.\d+)?[a-z]?|\b[a-z]\b)(?:\s*[=+−*/×÷^-]\s*(?:\d+(?:\.\d+)?[a-z]?|\b[a-z]\b))+/giu
  const expressions = (question.text.match(expressionPattern) ?? []).map(normalize)
  const conceptsBySegment = new Map<string, string[]>()
  for (const concept of lesson.concepts) {
    for (const id of concept.segmentIds) {
      const fields = conceptsBySegment.get(id) ?? []
      fields.push(concept.label, ...concept.aliases)
      conceptsBySegment.set(id, fields)
    }
  }
  let winners: Captured[] = []
  let best = 0
  for (const record of records) {
    const { segment, label } = record
    const fields = [segment.text, label, segment.text + ' ' + label, ...(conceptsBySegment.get(segment.id) ?? [])]
    if (segment.translationTa) fields.push(segment.translationTa, segment.translationTa + ' ' + label)
    const score = Math.max(...fields.map(field => matchScore(query, words, expressions, field)))
    if (score === 0) continue
    if (score > best) {
      best = score
      winners = [record]
    } else if (score === best) winners.push(record)
  }
  const onViewedBoard = winners.filter(record => record.binding.snapshotId === question.snapshotId)
  const candidates = onViewedBoard.length ? onViewedBoard : winners
  const first = candidates[0]
  if (!first || candidates.some(record => record.binding.objectId !== first.binding.objectId)) return null
  return reference(first, question)
}
