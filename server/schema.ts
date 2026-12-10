import { z } from 'zod'
import type { Lesson } from '../src/core/models'
import { subjectIds } from '../src/core/school'

export const identifier = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)
const timestamp = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
const label = (max: number) => z.string().min(1).max(max).refine(value => Boolean(value.trim()))
const language = z.enum(['en', 'ta'])
const xCoordinate = z.number().min(0).max(760)
const yCoordinate = z.number().min(0).max(360)
const probability = z.number().min(0).max(1)
const clipLimit = 1024 * 1024
const frameLimit = 160 * 1024
const jpegPrefix = 'data:image/jpeg;base64,'

function canonicalBytes(encoded: string, limit: number): Buffer | undefined {
  if (!encoded || encoded.length > 4 * Math.ceil(limit / 3) || encoded.length % 4 !== 0
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return
  const bytes = Buffer.from(encoded, 'base64')
  if (bytes.length <= limit && bytes.toString('base64') === encoded) return bytes
}

function validAudio(url: string): boolean {
  // Reject remote URLs, arbitrary files, mislabeled containers and malformed base64.
  const comma = url.indexOf(',')
  const mime = url.slice(0, comma)
  if (!['data:audio/webm;base64', 'data:audio/ogg;base64', 'data:audio/mp4;base64'].includes(mime)) return false
  const bytes = canonicalBytes(url.slice(comma + 1), clipLimit)
  if (!bytes || bytes.length < 8) return false
  if (mime.includes('webm')) return bytes.readUInt32BE(0) === 0x1a45dfa3
  if (mime.includes('ogg')) return bytes.toString('ascii', 0, 4) === 'OggS'
  return bytes.toString('ascii', 4, 8) === 'ftyp'
}

/** Find the next JPEG marker after a scan, skipping byte stuffing and restart markers. */
function endOfScan(bytes: Buffer, offset: number): number {
  let start = bytes.indexOf(0xff, offset)
  while (start !== -1) {
    let code = start + 1
    while (bytes[code] === 0xff) code++
    if (bytes[code] !== 0 && !(bytes[code] >= 0xd0 && bytes[code] <= 0xd7)) return start
    start = bytes.indexOf(0xff, code + 1)
  }
  return bytes.length
}

function validJpeg(frame: { imageUrl: string; width: number; height: number }): boolean {
  if (!frame.imageUrl.startsWith(jpegPrefix)) return false
  const bytes = canonicalBytes(frame.imageUrl.slice(jpegPrefix.length), frameLimit)
  if (!bytes || bytes.length < 12 || bytes.readUInt16BE(0) !== 0xffd8) return false
  let offset = 2
  let foundFrame = false
  let foundScan = false
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) return false
    while (bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    if (marker === 0xd9) return foundFrame && foundScan && offset === bytes.length
    if (offset + 2 > bytes.length) return false
    const size = bytes.readUInt16BE(offset)
    if (size < 2 || offset + size > bytes.length) return false
    if (marker === 0xc0 || marker === 0xc2) {
      // SOF0 and SOF2 describe baseline and progressive JPEGs independently of EXIF.
      if (foundFrame || size < 11 || size !== 8 + 3 * bytes[offset + 7]
        || bytes.readUInt16BE(offset + 3) !== frame.height || bytes.readUInt16BE(offset + 5) !== frame.width) return false
      foundFrame = true
    } else if (marker === 0xda) {
      if (!foundFrame || size < 8 || size !== 6 + 2 * bytes[offset + 2]) return false
      const next = endOfScan(bytes, offset + size)
      if (next <= offset + size) return false
      foundScan = true
      offset = next
      continue
    } else if (!(marker >= 0xe0 && marker <= 0xef) && ![0xfe, 0xc4, 0xdb, 0xdd].includes(marker)) {
      return false
    }
    offset += size
  }
  return false
}

const frameDimension = z.number().int().min(1).max(960)
const classroomFrame = z.object({
  id: identifier, at: timestamp, width: frameDimension, height: frameDimension,
  source: z.enum(['camera', 'video']), sourceTimeMs: timestamp.optional(),
  imageUrl: z.string().max(jpegPrefix.length + 4 * Math.ceil(frameLimit / 3)),
}).refine(validJpeg, 'Invalid board JPEG or pixel dimensions.')

const boardObject = z.object({
  id: identifier, type: z.enum(['text', 'equation', 'number', 'angle', 'line', 'rectangle', 'ellipse', 'triangle']),
  label: label(160), x: xCoordinate, y: yCoordinate, width: xCoordinate.positive(), height: yCoordinate.positive(),
  description: z.string().max(600).optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  slope: z.enum(['up', 'down']).optional(),
}).refine(o => o.x + o.width <= 760 && o.y + o.height <= 360, 'Object extends outside the board.')

const snapshot = z.object({ id: identifier, at: timestamp, label: label(240), objects: z.array(boardObject).max(200) })
const pointer = z.object({
  id: identifier, at: timestamp, kind: z.enum(['point', 'select']), objectId: identifier.optional(),
  x: xCoordinate, y: yCoordinate,
})
const segment = z.object({
  id: identifier, start: timestamp, end: timestamp, language, text: label(4000),
  translationTa: z.string().max(4000).optional(),
  audioUrl: z.string().max(4 * Math.ceil(clipLimit / 3) + 40).refine(validAudio, 'Invalid recorded audio.').optional(),
}).refine(s => s.end >= s.start, 'Invalid explanation interval.')
const candidate = z.object({ objectId: identifier, score: probability })
const binding = z.object({
  id: identifier, segmentId: identifier, snapshotId: identifier, objectId: identifier.nullable(),
  at: timestamp, status: z.enum(['confirmed', 'unresolved']), confidence: probability,
  candidates: z.array(candidate).max(200), reason: label(600),
})
const concept = z.object({
  id: identifier, label: label(240), aliases: z.array(label(240)).max(60), segmentIds: z.array(identifier).min(1).max(600),
})

const shape = z.object({
  id: identifier.regex(/^[a-z0-9_-]+$/), title: label(120), subject: label(80), language, createdAt: z.iso.datetime(),
  subjectId: z.enum(subjectIds).optional(), grade: z.number().int().min(1).max(12).optional(), teacherId: identifier.optional(),
  published: z.boolean(), isDemo: z.boolean(), snapshots: z.array(snapshot).min(1).max(1200),
  mediaFrames: z.array(classroomFrame).max(8).optional(),
  pointerEvents: z.array(pointer).max(12000), segments: z.array(segment).max(600),
  bindings: z.array(binding).max(600), concepts: z.array(concept).max(600),
  revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1).optional(),
})

export type StoredLesson = Lesson & { revision: number }
const uniqueIds = (items: { id: string }[]) => new Set(items.map(item => item.id)).size === items.length

function consistentGraph(lesson: Lesson): boolean {
  if (lesson.snapshots[0].at !== 0 || lesson.bindings.length !== lesson.segments.length) return false
  const frames = lesson.mediaFrames ?? []
  if (frames.some((frame, i) => i > 0 && frame.at < frames[i - 1].at)) return false
  if (![lesson.snapshots, lesson.pointerEvents, lesson.segments, lesson.bindings, lesson.concepts, frames]
    .every(items => uniqueIds(items))) return false
  const states = new Map<string, Set<string>>()
  let lastTime = -1
  for (const board of lesson.snapshots) {
    if (board.at < lastTime || !uniqueIds(board.objects)) return false
    states.set(board.id, new Set(board.objects.map(o => o.id)))
    lastTime = board.at
  }
  // Equal-time snapshots can arise when two changes share a millisecond; either
  // board may contain the target of an immediately adjacent pointer event.
  let stateIndex = 0
  for (const event of [...lesson.pointerEvents].sort((a, b) => a.at - b.at)) {
    while (stateIndex + 1 < lesson.snapshots.length && lesson.snapshots[stateIndex + 1].at <= event.at) stateIndex++
    if (!event.objectId) continue
    let found = false
    for (let i = stateIndex; i >= 0; i--) {
      if (states.get(lesson.snapshots[i].id)!.has(event.objectId)) { found = true; break }
      if (lesson.snapshots[i].at !== event.at) break
    }
    if (!found) return false
  }
  const segments = new Map(lesson.segments.map(item => [item.id, item]))
  const snapshotTimes = new Map(lesson.snapshots.map(item => [item.id, item.at]))
  const linked = new Set<string>()
  for (const link of lesson.bindings) {
    const objects = states.get(link.snapshotId)
    const segment = segments.get(link.segmentId)
    if (!objects || !segment || linked.has(link.segmentId) || segment.start !== link.at) return false
    if (snapshotTimes.get(link.snapshotId)! > segment.end) return false
    if (link.status === 'confirmed' ? !link.objectId || !objects.has(link.objectId) : link.objectId !== null) return false
    if (link.candidates.some(item => !objects.has(item.objectId))) return false
    linked.add(link.segmentId)
  }
  return lesson.concepts.every(item => item.segmentIds.every(id => segments.has(id)))
}

export const lessonSchema = shape.refine(consistentGraph, 'Lesson history contains an invalid reference.')
