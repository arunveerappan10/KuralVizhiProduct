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

async function run(args: string[], limit = 64 * 1024 * 1024): Promise<{ code: number; stdout: Buffer; stderr: string }> {
  const binary = await ffmpegPath()
  return new Promise((resolve, reject) => {
    const child = spawn(binary, ['-hide_banner', '-nostdin', ...args], { windowsHide: true })
    const out: Buffer[] = []
    let size = 0
    let stderr = ''
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) child.kill()
      else out.push(chunk)
    })
    child.stderr.on('data', (chunk: Buffer) => { if (stderr.length < 200_000) stderr += chunk })
    child.on('error', reject)
    child.on('close', (code) => resolve({ code: code ?? 1, stdout: Buffer.concat(out), stderr }))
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

/** Mono 16 kHz samples, the format the speech recogniser expects. */
export async function readAudio(file: string, maximumSeconds: number): Promise<Float32Array> {
  const { code, stdout, stderr } = await run(['-i', file, '-vn', '-ac', '1', '-ar', '16000', '-t', String(maximumSeconds), '-f', 'f32le', 'pipe:1'],
    maximumSeconds * 16000 * 4 + 1024)
  if (code !== 0) throw new Error('Could not read the audio: ' + stderr.trim().split('\n').pop())
  const samples = new Float32Array(Math.floor(stdout.length / 4))
  for (let i = 0; i < samples.length; i++) samples[i] = stdout.readFloatLE(i * 4)
  return samples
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

export async function frameSize(jpeg: string): Promise<{ width: number; height: number }> {
  const info = parseMediaInfo((await run(['-i', jpeg])).stderr)
  return { width: info.width, height: info.height }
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
