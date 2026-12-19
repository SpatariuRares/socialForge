import { fileURLToPath } from 'node:url'
import { createStudioServer } from './app'

const host = process.env.HOST ?? '127.0.0.1'
const port = Number(process.env.PORT ?? 4321)
const staticDir = fileURLToPath(new URL('../dist', import.meta.url))

const server = createStudioServer({ staticDir })

server.listen(port, host, () => {
  console.log(`Studio is running at http://${host}:${port}`)
})
