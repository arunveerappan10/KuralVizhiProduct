import { createServer } from 'vite'
import { createApp, settings } from './app'
import { stopGracefully } from './shutdown'

const { port, host, dataDirectory } = settings()
const app = await createApp(dataDirectory)
const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' })
app.use(vite.middlewares)
const server = app.listen(port, host, () => console.log(`KuralVizhi AI development server is listening on http://${host}:${port}`))
stopGracefully(server, app)
