import { buildApp } from "./app.js"
import { loadConfig } from "./config.js"
import { startServerAdvertisement } from "./discovery.js"

const config = loadConfig()
const app = await buildApp({ config, serveFrontend: true })
let closeAdvertisement: (() => Promise<void>) | undefined

try {
  await app.listen({ host: config.host, port: config.port })
  const listeningAddress = app.server.address()
  const listeningPort =
    listeningAddress && typeof listeningAddress !== "string"
      ? listeningAddress.port
      : config.port
  try {
    const advertisement = await startServerAdvertisement({
      host: config.host,
      port: listeningPort,
      publicOrigin: config.publicOrigin,
      dataDir: config.dataDir,
      logError: (error) =>
        app.log.warn(
          { err: error, source: "server.discovery" },
          "DNS-SD advertisement failed.",
        ),
    })
    if (advertisement) {
      closeAdvertisement = advertisement.close
      app.log.info(
        { source: "server.discovery", instanceId: advertisement.instanceId },
        "Central server advertised on the local network.",
      )
    }
  } catch (error) {
    app.log.warn(
      { err: error, source: "server.discovery" },
      "DNS-SD advertisement could not start.",
    )
  }
  app.log.info({ source: "server.lifecycle" }, "API démarrée et disponible.")
} catch (error) {
  app.log.error(error)
  process.exitCode = 1
}

let shutdownPromise: Promise<void> | undefined
const closeServer = () => {
  shutdownPromise ??= (async () => {
    try {
      await closeAdvertisement?.()
    } finally {
      await app.close()
    }
  })().catch((error) => {
    app.log.error(
      { err: error, source: "server.lifecycle" },
      "API shutdown failed.",
    )
    process.exitCode = 1
  })
}
process.once("SIGINT", closeServer)
process.once("SIGTERM", closeServer)
