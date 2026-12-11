import { spawn } from 'node:child_process'

let bundled: Promise<string> | undefined

/** FFMPEG_PATH when set, otherwise the bundled binary, loaded only when a video is processed. */
function ffmpegPath(): Promise<string> {
  if (process.env.FFMPEG_PATH) return Promise.resolve(process.env.FFMPEG_PATH)
  bundled ??= import('ffmpeg-static').then((module) => {
    const binary = (module.default ?? module) as unknown as string | null
    if (!binary) throw new Error('ffmpeg is unavailable on this platform. Set FFMPEG_PATH to an ffmpeg executable.')
    return binary
  })
  return bundled
}

/** ffmpeg stopped because it took far longer than its work should. */
export class MediaTimeout extends Error {
  constructor(seconds: number) { super(`ffmpeg did not finish within ${Math.max(1, Math.round(seconds / 60))} minutes, so it was stopped.`) }
}

interface RunOptions {
  /** The most output kept, in bytes. Beyond it, ffmpeg is stopped. */
  limit?: number
  /** How long ffmpeg may run. A damaged file can make it hang, and videos are processed one at a time. */
  timeoutMs?: number
  /** Takes the output as it arrives, instead of keeping it. */
  onData?: (chunk: Buffer) => void
}

async function run(args: string[], options: RunOptions = {}): Promise<{ code: number; stdout: Buffer; stderr: string }> {
  const { limit = 64 * 1024 * 1024, timeoutMs = 2 * 60 * 1000, onData } = options
  const binary = await ffmpegPath()
  return new Promise((resolve, reject) => {
    const child = spawn(binary, ['-hide_banner', '-nostdin', ...args], { windowsHide: true })
    const out: Buffer[] = []
    let size = 0
    let stderr = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeoutMs)
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) child.kill()
      else if (onData) onData(chunk)
      else out.push(chunk)
    })
    child.stderr.on('data', (chunk: Buffer) => { if (stderr.length < 200_000) stderr += chunk })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (timedOut) reject(new MediaTimeout(timeoutMs / 1000))
      else resolve({ code: code ?? 1, stdout: Buffer.concat(out), stderr })
    })
  })
}

export interface MediaInfo {
  durationMs: number
  hasVideo: boolean
  hasAudio: boolean
  width: number
  height: number
}

/** Reads the duration and streams from ffmpeg's description of the input. */
export function parseMediaInfo(description: string): MediaInfo {
  const duration = description.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/)
  const video = description.match(/Stream #[^\n]*Video:[^\n]*?\b(\d{2,5})x(\d{2,5})\b/)
  return {
    durationMs: duration ? Math.round(((+duration[1] * 60 + +duration[2]) * 60 + +duration[3]) * 1000) : 0,
    hasVideo: Boolean(video),
    hasAudio: /Stream #[^\n]*Audio:/.test(description),
    width: video ? +video[1] : 0,
    height: video ? +video[2] : 0,
  }
}

export async function probe(file: string): Promise<MediaInfo> {
  // Without an output file ffmpeg exits with an error after describing the input.
  const { stderr } = await run(['-i', file])
  return parseMediaInfo(stderr)
}

/**
 * Mono 16 kHz samples, the format the speech recogniser expects. They are written into one array as ffmpeg decodes
 * them, so a two-hour class needs about 460 MB rather than three copies of that.
 */
export async function readAudio(file: string, maximumSeconds: number): Promise<Float32Array> {
  const bytes = new Uint8Array(Math.ceil(maximumSeconds) * 16000 * 4)
  let filled = 0
  const { code, stderr } = await run(['-i', file, '-vn', '-ac', '1', '-ar', '16000', '-t', String(maximumSeconds), '-f', 'f32le', 'pipe:1'], {
    limit: bytes.length,
    // Decoding takes seconds for each hour of class, so a hang is stopped long before the class could play through.
    timeoutMs: 5 * 60 * 1000 + maximumSeconds * 500,
    onData: (chunk) => {
      bytes.set(chunk.subarray(0, bytes.length - filled), filled)
      filled = Math.min(bytes.length, filled + chunk.length)
    },
  })
  if (code !== 0) throw new Error('Could not read the audio: ' + stderr.trim().split('\n').pop())
  // ffmpeg writes little-endian samples, the byte order of every machine the server runs on.
  return new Float32Array(bytes.buffer, 0, Math.floor(filled / 4))
}

export const thumbnailSize = { width: 48, height: 27 }

/** A board photo at one moment, plus a tiny greyscale copy for comparing moments. */
export async function grabFrame(file: string, atMs: number, jpeg: string, width = 1280): Promise<Uint8Array | null> {
  const { code, stdout } = await run([
    '-ss', (atMs / 1000).toFixed(3), '-i', file, '-filter_complex',
    `[0:v:0]split=2[a][b];[a]scale='min(${width},iw)':-2[photo];[b]scale=${thumbnailSize.width}:${thumbnailSize.height},format=gray[thumb]`,
    '-map', '[photo]', '-frames:v', '1', '-q:v', '4', '-y', jpeg,
    '-map', '[thumb]', '-frames:v', '1', '-f', 'rawvideo', 'pipe:1',
  ])
  const pixels = thumbnailSize.width * thumbnailSize.height
  if (code !== 0 || stdout.length < pixels) return null
  return new Uint8Array(stdout.subarray(0, pixels))
}

/** Evenly spaced moments that cover the class, at most one every few seconds. */
export function sampleTimes(durationMs: number, maximum = 24, minimumGapMs = 4000): number[] {
  if (durationMs <= 0) return []
  const count = Math.max(1, Math.min(maximum, Math.floor(durationMs / minimumGapMs)))
  const gap = durationMs / count
  // The middle of each stretch avoids the black first frame and the cut-off last frame.
  return Array.from({ length: count }, (_, index) => Math.round(gap * (index + 0.5)))
}

/**
 * The share of thumbnail pixels that clearly changed. A new line of writing changes
 * a few pixels a lot, so this notices it where an average difference would not.
 */
export function difference(a: Uint8Array, b: Uint8Array): number {
  let changed = 0
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 24) changed++
  return changed / a.length
}

/**
 * Drops a moment when the next one looks the same. The later copy of a board is
 * kept because teachers add to a board before they erase it.
 */
export function distinctMoments(thumbnails: Uint8Array[], threshold = 0.004): number[] {
  return thumbnails.map((_, index) => index)
    .filter((index) => index === thumbnails.length - 1 || difference(thumbnails[index], thumbnails[index + 1]) >= threshold)
}

/**
 * Splits speech into pieces of at most maxSeconds, cutting at the quietest point
 * near each limit so that words are not cut in half. Returns sample ranges.
 */
export function splitAtPauses(samples: Float32Array, rate = 16000, maxSeconds = 28, searchSeconds = 6): { start: number; end: number }[] {
  const window = Math.round(rate * 0.05)
  const pieces: { start: number; end: number }[] = []
  const limit = Math.round(rate * maxSeconds)
  let start = 0
  while (samples.length - start > limit) {
    const searchStart = start + Math.round(rate * (maxSeconds - searchSeconds))
    let cut = start + limit
    let quietest = Infinity
    for (let at = searchStart; at + window <= start + limit; at += window) {
      let energy = 0
      for (let i = at; i < at + window; i++) energy += samples[i] * samples[i]
      if (energy < quietest) {
        quietest = energy
        cut = at + Math.round(window / 2)
      }
    }
    pieces.push({ start, end: cut })
    start = cut
  }
  if (samples.length > start) pieces.push({ start, end: samples.length })
  return pieces
}

/** Root-mean-square loudness of a stretch of samples. */
export function loudness(samples: Float32Array): number {
  let total = 0
  for (const sample of samples) total += sample * sample
  return samples.length ? Math.sqrt(total / samples.length) : 0
}
