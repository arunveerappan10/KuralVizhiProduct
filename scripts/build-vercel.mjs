// Writes a Vercel Build Output API (v3) directory after `vite build`.
// Static files come from dist/. The Express API runs as one bundled function.
import { build } from 'esbuild'
import { randomBytes } from 'node:crypto'
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'

const output = '.vercel/output'
const fn = output + '/functions/api.func'

await rm(output, { recursive: true, force: true })
await cp('dist', output + '/static', { recursive: true })
await mkdir(fn, { recursive: true })

await build({
  entryPoints: ['server/vercel.ts'],
  outfile: fn + '/index.cjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  logLevel: 'warning',
  // Class-video processing is off on Vercel. Its native packages load only when a video is processed.
  external: ['@huggingface/transformers', 'ffmpeg-static'],
  // Serverless instances share no disk, so each deployment gets one session secret in its function code.
  // SESSION_SECRET in the project settings takes precedence.
  define: { __SESSION_SECRET__: JSON.stringify(randomBytes(32).toString('hex')) },
})

await writeFile(fn + '/.vc-config.json', JSON.stringify({
  runtime: 'nodejs22.x',
  handler: 'index.cjs',
  launcherType: 'Nodejs',
  shouldAddHelpers: false,
}, null, 2))

// The same headers and content security policy as server/app.ts gives the pages it serves.
const headers = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
}
await writeFile(output + '/config.json', JSON.stringify({
  version: 3,
  routes: [
    { src: '/(.*)', headers, continue: true },
    { handle: 'filesystem' },
    { src: '/api/(.*)', dest: '/api?__path=$1' },
  ],
}, null, 2))

console.log('Vercel build output written to ' + output)
