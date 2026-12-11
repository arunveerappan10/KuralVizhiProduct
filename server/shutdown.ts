import type { Server } from 'node:http'

/**
 * On Ctrl+C, or when Docker or a service manager asks the server to stop, it stops taking requests, writes the
 * viewing history that is waiting to be saved, and exits. A second request to stop, or ten seconds, ends it at once.
 */
export function stopGracefully(server: Server, app: { flush(): Promise<void> }) {
  let stopping = false
  const stop = (signal: NodeJS.Signals) => {
    if (stopping) process.exit(1)
    stopping = true
    console.log(`Stopping after ${signal}…`)
    setTimeout(() => process.exit(1), 10_000).unref()
    server.close()
    server.closeIdleConnections()
    app.flush().then(
      () => process.exit(0),
      (error: unknown) => {
        console.error('Viewing history could not be saved before stopping:', error instanceof Error ? error.message : error)
        process.exit(1)
      },
    )
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}
