import { loadConfig } from "../config.js"
import { createDataSource } from "./data-source.js"
import { baselineSynchronizedSqliteSchema } from "./migration-baseline.js"

const config = loadConfig()
const dataSource = createDataSource({
  ...config,
  db: { ...config.db, synchronize: false },
})
const command = process.argv[2]

function writeLog(level: number, message: string) {
  process.stderr.write(
    `${JSON.stringify({
      time: Date.now(),
      level,
      source: "server.migrations",
      msg: message,
    })}\n`,
  )
}

writeLog(30, "Initialisation de la connexion pour les migrations.")
try {
  await dataSource.initialize()
  writeLog(30, "Connexion prête; vérification de l’état des migrations.")

  if (command === "status") {
    const pending = await dataSource.showMigrations()
    writeLog(
      pending ? 40 : 30,
      pending
        ? "Des migrations sont en attente."
        : "Aucune migration en attente.",
    )
    process.stdout.write(JSON.stringify({ pending }, null, 2) + "\n")
  } else if (command === "revert") {
    writeLog(40, "Annulation de la dernière migration demandée.")
    await dataSource.undoLastMigration({ transaction: "all" })
    process.stdout.write("Dernière migration annulée.\n")
    writeLog(30, "Dernière migration annulée avec succès.")
  } else {
    const baselined = await baselineSynchronizedSqliteSchema(dataSource)
    if (baselined.length > 0) {
      writeLog(
        30,
        `Schéma SQLite existant reconnu; historique établi pour : ${baselined.join(", ")}.`,
      )
    }
    writeLog(30, "Application des migrations en transaction.")
    const migrations = await dataSource.runMigrations({ transaction: "all" })
    if (migrations.length === 0) {
      writeLog(30, "Aucune migration à appliquer.")
    } else {
      for (const migration of migrations) {
        writeLog(30, `Migration appliquée : ${migration.name}.`)
      }
    }
    process.stdout.write(
      JSON.stringify(
        { applied: migrations.map((item) => item.name) },
        null,
        2,
      ) + "\n",
    )
  }
} catch (error) {
  const message =
    error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  writeLog(50, `Échec du cycle de migrations : ${message}`)
  throw error
} finally {
  if (dataSource.isInitialized) await dataSource.destroy()
  writeLog(30, "Fin du cycle de migrations.")
}
