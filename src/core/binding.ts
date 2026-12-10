import { getSnapshotAt } from './history.ts'
import { containsPhrase, normalize, previousStep } from './matching.ts'
import type { BoardObject, BoardObjectType, BoardSnapshot, Lesson, PointerEvent, SemanticBinding, SpeechSegment } from './models'

const leadIn = 2200
const followThrough = 450
const maximumDistance = 75
const minimumSupport = 0.62
const minimumLead = 0.12

function requestedType(text: string): BoardObjectType | undefined {
  if (/எண்|எண்ணை|number|constant|மாறிலி/u.test(text)) return 'number'
  if (/சமன்பா|equation|expression/u.test(text)) return 'equation'
  if (/முக்கோண|triangle/u.test(text) && !/right angle\b|செங்கோண/u.test(text)) return 'triangle'
  if (/கோண|\bangle\b/u.test(text)) return 'angle'
  if (/hypotenuse|side\b|கர்ண|செம்பக்க/u.test(text)) return 'line'
  if (/செவ்வக|rectangle/u.test(text)) return 'rectangle'
  if (/வட்ட|circle|ellipse/u.test(text)) return 'ellipse'
  return undefined
}

function lineDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const projection = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(px - ax - projection * dx, py - ay - projection * dy)
}

function distanceFromObject(event: PointerEvent, object: BoardObject): number {
  const { x, y, width, height } = object
  const right = x + width
  const bottom = y + height
  if (object.type === 'line') {
    return object.slope === 'down'
      ? lineDistance(event.x, event.y, x, y, right, bottom)
      : lineDistance(event.x, event.y, x, bottom, right, y)
  }
  if (object.type === 'triangle') {
    return Math.min(
      lineDistance(event.x, event.y, x, y, x, bottom),
      lineDistance(event.x, event.y, x, bottom, right, bottom),
      lineDistance(event.x, event.y, x, y, right, bottom),
    )
  }
  return Math.hypot(Math.max(x - event.x, event.x - right, 0), Math.max(y - event.y, event.y - bottom, 0))
}

function pointerScore(event: PointerEvent, object: BoardObject, segment: SpeechSegment): number {
  const gap = Math.max(segment.start - event.at, event.at - segment.end, 0)
  const recency = 1 - 0.48 * (gap / leadIn)
  if (event.objectId) {
    if (event.objectId !== object.id) return 0
    return (event.kind === 'select' ? 1 : 0.90) * recency
  }
  const distance = distanceFromObject(event, object)
  return Math.max(0, 1 - distance / maximumDistance) * 0.85 * recency
}

interface ScoredTarget {
  objectId: string
  snapshot: BoardSnapshot
  score: number
  pointer: number
  named: boolean
}

function rankObjects(lesson: Lesson, segment: SpeechSegment): { targets: ScoredTarget[]; initial: BoardSnapshot } {
  const text = normalize(segment.text)
  const type = requestedType(text)
  const contextual = /\b(?:this|that|these|those|here|it)\b|இந்த|அந்த|இதை|அதை|இது|அது|இங்கே|இங்கு/u.test(text)
  const active = getSnapshotAt(lesson, segment.start)
  const prior = previousStep(text)
  const previousIndex = lesson.snapshots.indexOf(active) - 1
  const initial = prior && previousIndex >= 0 ? lesson.snapshots[previousIndex] : active
  if (prior && previousIndex < 0) return { targets: [], initial }
  const states = new Map<BoardSnapshot, PointerEvent[]>([[initial, []]])
  for (const event of lesson.pointerEvents) {
    if (event.at < segment.start - leadIn || event.at > segment.end + followThrough) continue
    const snapshot = getSnapshotAt(lesson, event.at)
    // A gesture immediately before speech only counts if that board is still visible.
    if (prior && snapshot.id !== initial.id) continue
    if (!prior && event.at < segment.start && snapshot.id !== active.id) continue
    // A change after the utterance must never retroactively become its evidence.
    if (event.at > segment.end && snapshot.id !== getSnapshotAt(lesson, segment.end).id) continue
    if (!states.has(snapshot)) states.set(snapshot, [])
    states.get(snapshot)!.push(event)
  }

  const bestByObject = new Map<string, ScoredTarget>()
  for (const [snapshot, events] of states) {
    for (const object of snapshot.objects) {
      const label = normalize(object.label)
      // The article "a" and pronoun "I" are also common labels on diagrams.
      // Require naming context before treating either one as explicit evidence.
      const ambiguousWord = label === 'a' || label === 'i'
      const named = ambiguousWord
        ? text === label || ['vertex', 'point', 'angle', 'variable', 'letter', 'label'].some(
          prefix => containsPhrase(text, prefix + ' ' + label)) || containsPhrase(text, label + ' முனை')
        : containsPhrase(text, label)
      const typeScore = type && type === object.type ? 0.22 : 0
      // "Previous step" can identify a single equation on a historical board.
      const stepScore = prior && snapshot.objects.length === 1 ? 0.67 : 0
      let pointer = 0
      if (contextual || named || type || prior) {
        for (const event of events) pointer = Math.max(pointer, pointerScore(event, object, segment))
      }
      const score = pointer + (named ? 0.77 : 0) + typeScore + stepScore
      const existing = bestByObject.get(object.id)
      if (!existing || score > existing.score)
        bestByObject.set(object.id, { objectId: object.id, snapshot, score, pointer, named })
    }
  }
  const targets = [...bestByObject.values()].sort((a, b) => b.score - a.score)
  return { targets, initial }
}

const rounded = (score: number) => Math.round(Math.min(1, score) * 100) / 100

export function bindSegment(lesson: Lesson, segment: SpeechSegment): SemanticBinding {
  const { targets, initial } = rankObjects(lesson, segment)
  const first = targets[0]
  const snapshot = first?.snapshot ?? initial
  const sufficient = first && first.score >= minimumSupport
  const competing = targets.length > 1 && targets[1].score >= minimumSupport - minimumLead
    && first.score - targets[1].score < minimumLead
  const resolved = sufficient && !competing
  let reason = 'Select the referenced object to confirm this explanation.'
  if (competing) reason = 'Several objects have comparable support. Select the intended object.'
  else if (resolved && first.pointer > 0) reason = 'Matched a nearby classroom gesture to the saved board.'
  else if (resolved && first.named) reason = 'The explanation names this object on the saved board.'
  else if (resolved) reason = 'The previous board step contains a single referenced object.'
  return {
    id: 'binding-' + segment.id, at: segment.start, segmentId: segment.id, snapshotId: snapshot.id,
    objectId: resolved ? first.objectId : null, status: resolved ? 'confirmed' : 'unresolved',
    confidence: rounded(first?.score ?? 0), reason,
    candidates: targets.filter(target => target.snapshot.id === snapshot.id)
      .map(target => ({ objectId: target.objectId, score: rounded(target.score) })),
  }
}

export function addSegment(lesson: Lesson, segment: SpeechSegment): Lesson {
  if (!segment.text.trim() || !Number.isFinite(segment.start) || !Number.isFinite(segment.end)
    || segment.start < 0 || segment.end < segment.start)
    throw new Error('An explanation needs text and a valid time interval.')
  if (lesson.segments.some(item => item.id === segment.id)) return lesson
  return {
    ...lesson, segments: [...lesson.segments, { ...segment }],
    bindings: [...lesson.bindings, bindSegment(lesson, segment)],
  }
}

export function confirmBinding(lesson: Lesson, bindingId: string, objectId: string): Lesson {
  const binding = lesson.bindings.find(item => item.id === bindingId)
  const snapshot = lesson.snapshots.find(item => item.id === binding?.snapshotId)
  if (!binding || !snapshot?.objects.some(object => object.id === objectId))
    throw new Error('Choose an object that existed on the referenced board.')
  return {
    ...lesson, bindings: lesson.bindings.map(item => item.id !== bindingId ? item : {
      ...item, objectId, status: 'confirmed', confidence: 1, reason: 'Confirmed by the teacher.',
    }),
  }
}

/**
 * Adds an explanation spoken while the teacher wrote on the board by voice. When gestures and
 * words alone leave the reference unresolved, the explanation is about that writing.
 */
export function addWrittenSegment(lesson: Lesson, segment: SpeechSegment, objectId: string): Lesson {
  const next = addSegment(lesson, segment)
  const snapshot = [...next.snapshots].reverse()
    .find(item => item.at <= segment.end && item.objects.some(object => object.id === objectId))
  if (!snapshot) return next
  return {
    ...next,
    bindings: next.bindings.map(binding => binding.segmentId !== segment.id || binding.status === 'confirmed' ? binding : {
      ...binding, snapshotId: snapshot.id, objectId, status: 'confirmed', confidence: 1,
      candidates: [{ objectId, score: 1 }], reason: 'The teacher wrote this on the board by voice while explaining it.',
    }),
  }
}
