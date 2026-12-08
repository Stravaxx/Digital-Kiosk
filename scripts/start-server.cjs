const path = require("node:path")
const { pathToFileURL } = require("node:url")

const appRoot = path.resolve(__dirname, "..")
process.chdir(appRoot)

async function start() {
  await import(
    pathToFileURL(
      path.join(appRoot, "server-dist", "server", "db", "migrate-cli.js"),
    ).href
  )
  await import(
    pathToFileURL(path.join(appRoot, "server-dist", "server", "index.js")).href
  )
}

start().catch((error) => {
  console.error("Impossible de démarrer le serveur:", error)
  process.exitCode = 1
})
