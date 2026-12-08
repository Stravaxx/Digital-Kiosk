import { resolve } from "node:path"
import { loadConfig } from "../config.js"
import {
  createSqliteSnapshot,
  restoreSqliteSnapshot,
} from "./sqlite-snapshot.js"

function option(name: string) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

async function main() {
  const command = process.argv[2]
  const path = option("--path")
  if (command !== "backup" && command !== "restore") {
    throw new Error(
      "Usage: snapshot-cli.ts <backup|restore> --path <nouveau-fichier.sqlite>",
    )
  }
  if (!path || path.startsWith("--")) {
    throw new Error("Indiquez un chemin de destination avec --path.")
  }
  const config = loadConfig()
  if (config.db.driver !== "sqlite") {
    throw new Error(
      "Cet outil de snapshot est réservé à SQLite; utilisez pg_dump/pg_restore ou mysqldump pour les autres moteurs.",
    )
  }
  const target = resolve(path)
  if (command === "backup") {
    await createSqliteSnapshot(config.db.sqlitePath, target)
    process.stdout.write(`Sauvegarde SQLite validée : ${target}\n`)
  } else {
    const source = option("--source")
    if (!source || source.startsWith("--")) {
      throw new Error("La restauration exige --source <sauvegarde.sqlite>.")
    }
    await restoreSqliteSnapshot(resolve(source), target)
    process.stdout.write(
      `Restauration créée et validée (fichier neuf) : ${target}\n`,
    )
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${
      error instanceof Error ? error.message : "Échec de l’opération SQLite."
    }\n`,
  )
  process.exitCode = 1
})
