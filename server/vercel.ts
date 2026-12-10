import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { createApp } from './app'

// Vercel functions can write only under /tmp. Lessons saved there last while an
// instance stays warm. The built-in demonstration lessons are always available.
const dataDirectory = path.resolve(process.env.DATA_DIR || '/tmp/kuralvizhi-data')

const ready = createApp(dataDirectory, undefined, { videos: false }).then(app => {
  // HTTPS ends at Vercel's edge, so the same-origin check reads X-Forwarded-Proto.
  app.set('trust proxy', true)
  return app
})

export default async function handler(request: IncomingMessage, response: ServerResponse) {
  // The route in scripts/build-vercel.mjs forwards /api/<path> as ?__path=<path>.
  // Restore the original API path whether or not the platform already kept it.
  const url = new URL(request.url || '/', 'http://localhost')
  const forwarded = url.searchParams.get('__path')
  url.searchParams.delete('__path')
  if (forwarded !== null && !url.pathname.startsWith('/api/')) url.pathname = '/api/' + forwarded
  request.url = url.pathname + url.search
  const app = await ready
  app(request, response)
}
