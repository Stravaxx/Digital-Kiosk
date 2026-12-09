const fs = require("node:fs")
const path = require("node:path")

const projectRoot = path.resolve(__dirname, "..")
const stagingRoot = path.join(projectRoot, ".electron-build")
const rootPackage = JSON.parse(
  fs.readFileSync(path.join(projectRoot, "package.json"), "utf8"),
)
const rootLock = JSON.parse(
  fs.readFileSync(path.join(projectRoot, "package-lock.json"), "utf8"),
)

const applications = {
  admin: {
    directory: "admin",
    main: "clients/Manager/main.cjs",
    dependencies: ["electron-updater"],
    files: [
      "clients/Manager/main.cjs",
      "clients/Manager/server-network.cjs",
      "clients/Manager/update-manager.cjs",
      "clients/Manager/logging.cjs",
      "clients/Manager/navigation-security.cjs",
      "clients/Manager/server-secrets.cjs",
      "clients/Manager/window-options.cjs",
      "clients/Manager/monitoring-api.cjs",
      "clients/Manager/preload.cjs",
      "clients/Manager/preload-player.cjs",
      "clients/Manager/dist",
      "public/branding",
      "public/brandiing",
    ],
  },
  player: {
    directory: "player",
    main: "clients/Manager/player-main.cjs",
    dependencies: ["bonjour-service"],
    files: [
      "clients/Manager/player-main.cjs",
      "clients/Manager/player-origin.cjs",
      "clients/Manager/player-window-startup.cjs",
      "clients/Manager/player-shortcuts.cjs",
      "clients/Manager/logging.cjs",
      "clients/Manager/navigation-security.cjs",
      "clients/Manager/preload-player.cjs",
      "clients/player/server/player-backend.mjs",
      "clients/player/server/server-discovery.mjs",
      "clients/player/dist",
      "public/branding",
    ],
  },
}

function requiredPath(relativePath) {
  const resolvedPath = path.join(projectRoot, relativePath)
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(
      `Required Electron packaging input is missing: ${relativePath}`,
    )
  }
  return resolvedPath
}

function resolveLockedDependency(fromPackagePath, dependencyName) {
  let packagePath = fromPackagePath
  while (true) {
    const nestedModulesIndex = packagePath.lastIndexOf("/node_modules/")
    const parentPackagePath =
      nestedModulesIndex === -1 ? "" : packagePath.slice(0, nestedModulesIndex)
    const candidate = parentPackagePath
      ? `${parentPackagePath}/node_modules/${dependencyName}`
      : `node_modules/${dependencyName}`
    if (rootLock.packages[candidate]) return candidate
    if (!parentPackagePath) return null
    packagePath = parentPackagePath
  }
}

function createApplicationLock(
  applicationRoot,
  packageName,
  version,
  dependencies,
) {
  const packagePaths = new Set([""])
  const pending = Object.entries(dependencies).map(([name]) => ["", name])

  while (pending.length > 0) {
    const [fromPackagePath, dependencyName] = pending.pop()
    const dependencyPath = resolveLockedDependency(
      fromPackagePath,
      dependencyName,
    )
    if (!dependencyPath) {
      throw new Error(
        `Could not resolve ${dependencyName} from the root package lock`,
      )
    }
    if (packagePaths.has(dependencyPath)) continue
    packagePaths.add(dependencyPath)

    const lockedPackage = rootLock.packages[dependencyPath]
    for (const dependency of [
      lockedPackage.dependencies,
      lockedPackage.optionalDependencies,
    ]) {
      for (const name of Object.keys(dependency ?? {})) {
        pending.push([dependencyPath, name])
      }
    }
  }

  const packages = {}
  for (const packagePath of packagePaths) {
    if (packagePath === "") continue

    packages[packagePath] = rootLock.packages[packagePath]
    const packageRelativePath = packagePath.slice("node_modules/".length)
    const sourcePath = path.join(
      projectRoot,
      "node_modules",
      packageRelativePath,
    )
    const targetPath = path.join(
      applicationRoot,
      "node_modules",
      packageRelativePath,
    )
    if (!fs.existsSync(sourcePath)) {
      throw new Error(
        `Required installed dependency is missing: ${packageRelativePath}`,
      )
    }
    fs.mkdirSync(path.dirname(targetPath), { recursive: true })
    fs.cpSync(sourcePath, targetPath, {
      recursive: true,
      dereference: true,
      filter: (source) =>
        path.basename(source) !== "node_modules" &&
        path.basename(source) !== ".bin",
    })
  }
  packages[""] = {
    name: packageName,
    version,
    dependencies,
  }

  return {
    name: packageName,
    version,
    lockfileVersion: rootLock.lockfileVersion,
    requires: true,
    packages,
  }
}

function stageApplication(name) {
  const application = applications[name]
  if (!application) {
    throw new Error(`Unknown Electron application: ${name}`)
  }

  const applicationRoot = path.join(stagingRoot, application.directory)
  fs.rmSync(applicationRoot, { recursive: true, force: true })
  fs.mkdirSync(applicationRoot, { recursive: true })

  for (const relativePath of application.files) {
    const sourcePath = path.join(projectRoot, relativePath)
    if (!fs.existsSync(sourcePath) && relativePath === "public/brandiing") {
      continue
    }
    requiredPath(relativePath)
    const targetPath = path.join(applicationRoot, relativePath)
    fs.mkdirSync(path.dirname(targetPath), { recursive: true })
    fs.cpSync(sourcePath, targetPath, { recursive: true })
  }

  const dependencies = Object.fromEntries(
    application.dependencies.map((dependency) => {
      const version = rootPackage.dependencies?.[dependency]
      if (!version) {
        throw new Error(
          `Missing root dependency for Electron app: ${dependency}`,
        )
      }
      return [dependency, version]
    }),
  )

  const packageName = `digital-kiosk-${name}`
  const manifest = {
    name: packageName,
    version: rootPackage.version,
    description: rootPackage.description,
    author: rootPackage.author,
    license: rootPackage.license,
    main: application.main,
    dependencies,
  }
  fs.writeFileSync(
    path.join(applicationRoot, "package.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  )
  fs.writeFileSync(
    path.join(applicationRoot, "package-lock.json"),
    `${JSON.stringify(
      createApplicationLock(
        applicationRoot,
        packageName,
        rootPackage.version,
        dependencies,
      ),
      null,
      2,
    )}\n`,
  )
  console.log(`Prepared isolated Electron ${name} app in ${applicationRoot}`)
}

try {
  stageApplication(process.argv[2])
} catch (error) {
  console.error("Could not prepare isolated Electron app:", error)
  process.exitCode = 1
}
