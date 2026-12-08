import { createServer } from "node:http"
import middie from "@fastify/middie"
import { createServer as createViteServer } from "vite"
import { buildApp } from "./app.js"
import { loadConfig } from "./config.js"
import { createDataSource } from "./db/data-source.js"
import { baselineSynchronizedSqliteSchema } from "./db/migration-baseline.js"

const config = loadConfig()
const dataSource = createDataSource({
  ...config,
  db: { ...config.db, synchronize: false },
})
await dataSource.initialize()
try {
  await baselineSynchronizedSqliteSchema(dataSource)
  await dataSource.runMigrations({ transaction: "all" })
} finally {
  await dataSource.destroy()
}

const app = await buildApp({
  config: { ...config, db: { ...config.db, synchronize: false } },
})
const hmrServer = createServer()

await app.register(middie)
const vite = await createViteServer({
  server: {
    middlewareMode: { server: app.server },
    allowedHosts: true,
    hmr: {
      server: hmrServer,
      port: config.port + 1,
      path: "/__vite_hmr",
    },
  },
  appType: "spa",
})

await new Promise<void>((resolve, reject) => {
  hmrServer.once("error", reject)
  hmrServer.listen(config.port + 1, config.host, () => {
    hmrServer.off("error", reject)
    resolve()
  })
})

app.use((request, response, next) => {
  const path = request.url?.split("?")[0]
  if (
    path?.startsWith("/api") ||
    path?.startsWith("/ws") ||
    (path === "/mobile/connect/authorize" && request.method === "POST")
  )
    return next()
  vite.middlewares(request, response, next)
})

app.addHook("onClose", async () => {
  await vite.close()
  await new Promise<void>((resolve, reject) => {
    hmrServer.close((error) => (error ? reject(error) : resolve()))
  })
})

try {
  await app.listen({ host: config.host, port: config.port })
} catch (error) {
  app.log.error(error)
  process.exitCode = 1
}
