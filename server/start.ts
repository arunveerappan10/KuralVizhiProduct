import path from 'node:path'
import { createApp, settings } from './app'
import { stopGracefully } from './shutdown'

const { port, host, dataDirectory } = settings()
const app = await createApp(dataDirectory, path.resolve('dist'))
const server = app.listen(port, host, () => {
  console.log(`KuralVizhi AI is listening on http://${host.includes(':') ? `[${host}]` : host}:${port}`)
})
stopGracefully(server, app)
