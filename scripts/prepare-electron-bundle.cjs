const fs = require("node:fs")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
const { rebuild } = require("@electron/rebuild")

const projectRoot = path.resolve(__dirname, "..")
const bundleRoot = path.join(projectRoot, "clients", "Manager", "app-bundle")
const packageManifest = JSON.parse(
  fs.readFileSync(path.join(projectRoot, "package.json"), "utf-8"),
)
const serverDependencies = [
  "@fastify/cookie",
  "@fastify/helmet",
  "@fastify/multipart",
  "@fastify/rate-limit",
  "@fastify/static",
  "@fastify/websocket",
  "argon2",
  "better-sqlite3",
  "bonjour-service",
  "fastify",
  "file-type",
  "markdown-it",
  "mysql2",
  "nodemailer",
  "openid-client",
  "pdfkit",
  "pg",
  "sanitize-html",
  "typeorm",
  "zod",
]
const electronVersion = JSON.parse(
  fs.readFileSync(
    path.join(projectRoot, "node_modules", "electron", "package.json"),
    "utf-8",
  ),
).version

function requiredPath(relativePath) {
  const source = path.join(projectRoot, relativePath)
  if (!fs.existsSync(source)) {
    throw new Error(
      `Artefact requis absent: ${relativePath}. Construisez l'application web/API avant le bundle Electron.`,
    )
  }
  return source
}

function runNpm(args) {
  const result = spawnSync("npm", args, {
    cwd: projectRoot,
    shell: process.platform === "win32",
    stdio: "inherit",
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`npm ${args.join(" ")} failed with exit code ${result.status}`)
  }
}

async function prepare() {
  const stagingRoot = fs.mkdtempSync(
    path.join(projectRoot, "clients", "Manager", "app-bundle.staging-"),
  )
  try {
    for (const relativePath of [
      "dist",
      "server-dist",
      "node_modules",
      "package-lock.json",
    ]) {
      const source = requiredPath(relativePath)
      const target = path.join(stagingRoot, relativePath)
      fs.mkdirSync(path.dirname(target), { recursive: true })
      const copyOptions = { recursive: true }
      if (relativePath === "node_modules") {
        copyOptions.filter = (entry) =>
          !path
            .relative(source, entry)
            .split(path.sep)
            .includes(".bin")
      }
      fs.cpSync(source, target, copyOptions)
    }

    const serverPackageManifest = {
      ...packageManifest,
      dependencies: Object.fromEntries(
        serverDependencies.map((dependency) => {
          const version = packageManifest.dependencies?.[dependency]
          if (!version) {
            throw new Error(
              `Server bundle dependency is missing from package.json: ${dependency}`,
            )
          }
          return [dependency, version]
        }),
      ),
    }
    delete serverPackageManifest.devDependencies
    fs.writeFileSync(
      path.join(stagingRoot, "package.json"),
      `${JSON.stringify(serverPackageManifest, null, 2)}\n`,
    )

    const serverLauncher = requiredPath(
      path.relative(projectRoot, path.join(__dirname, "start-server.cjs")),
    )
    const launcherTarget = path.join(stagingRoot, "scripts", "start-server.cjs")
    fs.mkdirSync(path.dirname(launcherTarget), { recursive: true })
    fs.copyFileSync(serverLauncher, launcherTarget)

    if (
      !fs.existsSync(path.join(stagingRoot, "dist", "index.html")) ||
      !fs.existsSync(path.join(stagingRoot, "server-dist", "server", "index.js"))
    ) {
      throw new Error("Les artefacts compilés V2 sont incomplets.")
    }

    fs.writeFileSync(
      path.join(stagingRoot, ".digital-kiosk-electron-bundle"),
      "Digital Kiosk V2 Electron bundle\n",
      { flag: "wx" },
    )
    runNpm([
      "install",
      "--prefix",
      stagingRoot,
      "--omit=dev",
      "--no-bin-links",
      "--no-audit",
      "--no-fund",
      "--ignore-scripts",
      "--legacy-peer-deps",
      "--package-lock=false",
    ])
    fs.writeFileSync(
      path.join(stagingRoot, "package.json"),
      `${JSON.stringify(serverPackageManifest, null, 2)}\n`,
    )
    const missingDependencies = serverDependencies.filter(
      (dependency) =>
        !fs.existsSync(
          path.join(stagingRoot, "node_modules", dependency, "package.json"),
        ),
    )
    if (missingDependencies.length > 0) {
      throw new Error(
        `Electron server bundle is missing production dependencies: ${missingDependencies.join(", ")}`,
      )
    }
    const zodImport = spawnSync(
      process.execPath,
      ["--input-type=module", "--eval", "await import('zod')"],
      {
        cwd: stagingRoot,
        encoding: "utf8",
        env: { ...process.env, NODE_PATH: "" },
      },
    )
    if (zodImport.error) throw zodImport.error
    if (zodImport.status !== 0) {
      throw new Error(
        `Electron server bundle cannot resolve Zod: ${zodImport.stderr || "unknown error"}`,
      )
    }

    await rebuild({
      buildPath: stagingRoot,
      electronVersion,
      arch: process.arch,
      onlyModules: ["argon2", "better-sqlite3"],
      force: true,
    })

    let previousBundle
    let previousBundleWasGenerated = false
    if (fs.existsSync(bundleRoot)) {
      const markerPath = path.join(
        bundleRoot,
        ".digital-kiosk-electron-bundle",
      )
      if (
        fs.existsSync(markerPath) &&
        fs.readFileSync(markerPath, "utf-8") ===
          "Digital Kiosk V2 Electron bundle\n"
      ) {
        previousBundleWasGenerated = true
      }
      previousBundle = `${bundleRoot}.previous-${Date.now()}-${process.pid}`
      fs.renameSync(bundleRoot, previousBundle)
    }

    try {
      fs.renameSync(stagingRoot, bundleRoot)
    } catch (error) {
      if (previousBundle && !fs.existsSync(bundleRoot)) {
        fs.renameSync(previousBundle, bundleRoot)
      }
      throw error
    }

    if (previousBundleWasGenerated) {
      try {
        fs.rmSync(previousBundle, {
          recursive: true,
          force: true,
          maxRetries: 5,
          retryDelay: 100,
        })
        previousBundle = undefined
      } catch (error) {
        console.warn(
          `Could not remove the previous generated bundle; preserving it at ${previousBundle}:`,
          error,
        )
      }
    }
    console.log(`Electron server bundle prepared in ${bundleRoot}`)
    if (previousBundle) {
      console.log(`Previous bundle preserved at ${previousBundle}`)
    }
  } catch (error) {
    console.error("Electron bundle preparation failed:", error)
    fs.rmSync(stagingRoot, { recursive: true, force: true })
    process.exitCode = 1
  }
}

prepare()
