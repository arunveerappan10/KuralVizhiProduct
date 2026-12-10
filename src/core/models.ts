import type { SubjectId } from './school.ts'

export type Language = 'en' | 'ta'
export type BoardObjectType =
  | 'text' | 'equation' | 'number' | 'angle' | 'line' | 'rectangle' | 'ellipse' | 'triangle'

/** Coordinates refer to the top-left of a bounding box on a 760 × 360 board. */
export interface BoardObject {
  id: string
  type: BoardObjectType
  label: string
  x: number
  y: number
  width: number
  height: number
  description?: string
  color?: string
  slope?: 'up' | 'down'
}

export interface BoardSnapshot {
  id: string
  at: number
  label: string
  objects: BoardObject[]
}

/** A physical-board photograph on the lesson clock. sourceTimeMs is the offset in a local video. */
export interface ClassroomFrame {
  id: string
  at: number
  imageUrl: string
  width: number
  height: number
  source: 'camera' | 'video'
  sourceTimeMs?: number
}

/** All numeric times in these models are milliseconds from the lesson start. */
export interface PointerEvent {
  id: string
  at: number
  x: number
  y: number
  kind: 'point' | 'select'
  objectId?: string
}

export interface SpeechSegment {
  id: string
  start: number
  end: number
  text: string
  language: Language
  translationTa?: string
  audioUrl?: string
}

export interface BindingCandidate {
  objectId: string
  score: number
}

export interface SemanticBinding {
  id: string
  segmentId: string
  snapshotId: string
  objectId: string | null
  at: number
  status: 'confirmed' | 'unresolved'
  confidence: number
  candidates: BindingCandidate[]
  reason: string
}

/** Synonyms and question patterns index teacher segments, never standalone answers. */
export interface LearningConcept {
  id: string
  label: string
  aliases: string[]
  segmentIds: string[]
}

export interface Lesson {
  id: string
  title: string
  subject: string
  /** The school subject. Lessons saved before subjects were chosen from a list have only the subject text. */
  subjectId?: SubjectId
  /** The class (standard) the lesson is for. Students see published lessons for their own class. */
  grade?: number
  /** The teacher who created the lesson. */
  teacherId?: string
  language: Language
  published: boolean
  isDemo: boolean
  createdAt: string
  snapshots: BoardSnapshot[]
  mediaFrames?: ClassroomFrame[]
  pointerEvents: PointerEvent[]
  segments: SpeechSegment[]
  bindings: SemanticBinding[]
  concepts: LearningConcept[]
}

export interface StudentQuestion {
  text: string
  language: Language
  snapshotId?: string
}

export interface EvidenceReference {
  snapshotId: string
  segmentId: string
  objectId: string
  at: number
  confidence: number
  status: 'confirmed'
  explanation: string
  originalText: string
}
