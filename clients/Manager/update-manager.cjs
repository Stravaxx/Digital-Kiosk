const supportedPlatforms = new Set(["win32", "darwin", "linux"])
const githubReleasesUrl =
  "https://api.github.com/repos/Stravaxx/Digital-Kiosk/releases?per_page=100"
const defaultFeed = {
  provider: "github",
  owner: "Stravaxx",
  repo: "Digital-Kiosk",
  releaseType: "release",
}

function parseStableVersion(value) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(value || ""))
  if (!match) return null
  return match.slice(1).map(Number)
}

function compareVersions(left, right) {
  const leftParts = parseStableVersion(left)
  const rightParts = parseStableVersion(right)
  if (!leftParts || !rightParts) return 0
  for (let index = 0; index < leftParts.length; index += 1) {
    if (leftParts[index] !== rightParts[index]) {
      return leftParts[index] - rightParts[index]
    }
  }
  return 0
}

function channelFileForPlatform(platform) {
  if (platform === "darwin") return "latest-mac.yml"
  if (platform === "linux") return "latest-linux.yml"
  return "latest.yml"
}

function getPlatformSupport({ app, platform, env }) {
  if (!app.isPackaged) {
    return {
      supported: false,
      message: "Les mises à jour sont disponibles uniquement dans l’application installée.",
    }
  }

  if (!supportedPlatforms.has(platform)) {
    return {
      supported: false,
      message: "Cette plateforme ne prend pas en charge la mise à jour intégrée.",
    }
  }

  if (platform === "darwin") {
    return {
      supported: false,
      message: "Le paquet macOS doit être signé et notarisé avant d’activer les mises à jour intégrées.",
    }
  }

  if (platform === "win32" && env.PORTABLE_EXECUTABLE_FILE) {
    return {
      supported: false,
      message: "Le paquet Windows portable doit être remplacé manuellement.",
    }
  }

  if (platform === "linux" && !env.APPIMAGE) {
    return {
      supported: false,
      message: "La mise à jour intégrée Linux est disponible avec le paquet AppImage.",
    }
  }

  return {
    supported: true,
    message: "Les releases publiques sont vérifiées par le canal GitHub et leur checksum SHA-512 avant installation.",
  }
}

function createUpdateManager({
  app,
  updater,
  platform = process.platform,
  env = process.env,
  fetchFn = globalThis.fetch,
  onStatusChanged = () => {},
  feedConfig = defaultFeed,
}) {
  const platformSupport = getPlatformSupport({ app, platform, env })
  let state = {
    supported: platformSupport.supported,
    platform,
    currentVersion: app.getVersion(),
    status: platformSupport.supported ? "idle" : "unsupported",
    availableVersion: null,
    progress: null,
    error: null,
    rollbackAvailable: false,
    operation: null,
    message: platformSupport.message,
  }
  let rollbackTarget = null
  let rollbackFeedActive = false
  let activeOperation = null

  const snapshot = () => ({ ...state })
  const publish = (next) => {
    state = { ...state, ...next }
    onStatusChanged(snapshot())
  }

  updater.autoDownload = false
  updater.autoInstallOnAppQuit = false

  updater.on("checking-for-update", () => {
    publish({
      status: "checking",
      availableVersion: null,
      progress: null,
      error: null,
      message: "Recherche d’une release GitHub…",
    })
  })
  updater.on("update-available", (info) => {
    publish({
      status: "available",
      availableVersion: info.version,
      progress: null,
      error: null,
      rollbackAvailable: rollbackTarget !== null,
      operation: rollbackTarget ? "rollback" : "update",
      message: rollbackTarget
        ? `Le retour à la version ${info.version} est prêt à être téléchargé.`
        : `La version ${info.version} est disponible.`,
    })
  })
  updater.on("update-not-available", () => {
    publish({
      status: "up-to-date",
      availableVersion: null,
      progress: null,
      error: null,
      rollbackAvailable: false,
      operation: null,
      message: "Cette installation utilise déjà la dernière version.",
    })
  })
  updater.on("download-progress", (progress) => {
    publish({
      status: "downloading",
      progress: Math.max(0, Math.min(100, Math.round(progress.percent))),
      message: "Téléchargement de la mise à jour…",
    })
  })
  updater.on("update-downloaded", (info) => {
    publish({
      status: "downloaded",
      availableVersion: info.version,
      progress: 100,
      message: rollbackTarget
        ? `La version ${info.version} est téléchargée et prête pour le retour arrière.`
        : `La version ${info.version} est téléchargée et prête à être installée.`,
    })
  })
  updater.on("error", (error) => {
    publish({
      status: "error",
      error: error instanceof Error ? error.message : String(error),
      message: "La mise à jour a échoué. Vérifiez la connexion puis réessayez.",
    })
  })

  function requireSupported() {
    if (!platformSupport.supported) {
      throw new Error(platformSupport.message)
    }
  }

  function requireNoActiveOperation() {
    if (activeOperation) {
      throw new Error("Une opération de mise à jour est déjà en cours.")
    }
  }

  function restoreDefaultFeed() {
    if (rollbackFeedActive) {
      updater.setFeedURL(feedConfig)
      rollbackFeedActive = false
    }
  }

  async function fetchReleases() {
    if (typeof fetchFn !== "function") {
      throw new Error("La liste des releases GitHub est indisponible.")
    }
    let response
    try {
      response = await fetchFn(githubReleasesUrl, {
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "Digital-Kiosk-Desktop",
        },
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
      })
    } catch (error) {
      throw new Error(
        `Impossible de charger les releases GitHub : ${error instanceof Error ? error.message : String(error)}`,
      )
    }
    if (!response.ok) {
      throw new Error(
        `L’API GitHub a répondu HTTP ${response.status} pour la liste des releases.`,
      )
    }
    let releases
    try {
      releases = await response.json()
    } catch {
      throw new Error("GitHub a renvoyé un historique de releases invalide.")
    }
    if (!Array.isArray(releases)) {
      throw new Error("GitHub a renvoyé un historique de releases invalide.")
    }
    return releases
  }

  function hasPlatformManifest(release) {
    const tag = typeof release?.tag_name === "string" ? release.tag_name : ""
    const metadataFile = channelFileForPlatform(platform)
    return (
      !release?.draft &&
      !release?.prerelease &&
      parseStableVersion(tag) !== null &&
      Array.isArray(release.assets) &&
      release.assets.some((asset) => asset?.name === metadataFile)
    )
  }

  function useReleaseFeed(tag) {
    updater.setFeedURL({
      provider: "generic",
      url: `https://github.com/Stravaxx/Digital-Kiosk/releases/download/${encodeURIComponent(tag)}/`,
      channel: "latest",
    })
    rollbackFeedActive = true
  }

  return {
    getStatus: snapshot,
    async check() {
      requireSupported()
      requireNoActiveOperation()
      activeOperation = "check"
      try {
        rollbackTarget = null
        updater.allowDowngrade = false
        publish({
          status: "checking",
          availableVersion: null,
          progress: null,
          error: null,
          message: "Recherche d’une release GitHub…",
        })
        const latestRelease = (await fetchReleases())
          .filter(hasPlatformManifest)
          .sort((left, right) =>
            compareVersions(right.tag_name, left.tag_name),
          )[0]
        if (!latestRelease) {
          throw new Error(
            `Aucune release GitHub publiée ne contient le manifeste ${channelFileForPlatform(platform)} requis pour ${platform}.`,
          )
        }
        useReleaseFeed(latestRelease.tag_name)
        await updater.checkForUpdates()
        return snapshot()
      } catch (error) {
        let reportedError = error
        try {
          restoreDefaultFeed()
        } catch (feedError) {
          reportedError = new AggregateError(
            [error, feedError],
            "La vérification GitHub a échoué et le canal de mise à jour n’a pas pu être restauré.",
          )
        }
        publish({
          status: "error",
          error:
            reportedError instanceof Error
              ? reportedError.message
              : String(reportedError),
          message: "La vérification des mises à jour a échoué.",
        })
        throw reportedError
      } finally {
        activeOperation = null
      }
    },
    async download() {
      requireSupported()
      requireNoActiveOperation()
      if (state.status !== "available") {
        throw new Error("Aucune mise à jour disponible à télécharger.")
      }
      activeOperation = "download"
      publish({
        status: "downloading",
        progress: 0,
        error: null,
        message: "Téléchargement de la mise à jour…",
      })
      try {
        await updater.downloadUpdate()
        return snapshot()
      } catch (error) {
        publish({
          status: "error",
          error: error instanceof Error ? error.message : String(error),
          message: "Le téléchargement ou la vérification de l’intégrité a échoué.",
        })
        throw error
      } finally {
        activeOperation = null
      }
    },
    install() {
      requireSupported()
      requireNoActiveOperation()
      if (state.status !== "downloaded") {
        throw new Error("Téléchargez et vérifiez la mise à jour avant de l’installer.")
      }
      activeOperation = "install"
      try {
        publish({
          status: "installing",
          message: "Fermeture de l’application et installation de la mise à jour…",
        })
        updater.quitAndInstall(false, true)
        return snapshot()
      } catch (error) {
        activeOperation = null
        publish({
          status: "error",
          error: error instanceof Error ? error.message : String(error),
          message: "L’installation de la mise à jour a échoué.",
        })
        throw error
      }
    },
    async listRollbackVersions() {
      requireSupported()
      return (await fetchReleases())
        .filter(
          (release) =>
            hasPlatformManifest(release) &&
            compareVersions(release.tag_name, state.currentVersion) < 0,
        )
        .map((release) => ({
          version: release.tag_name.replace(/^v/, ""),
          tag: release.tag_name,
          publishedAt:
            typeof release.published_at === "string" ? release.published_at : null,
          url:
            typeof release.html_url === "string"
              ? release.html_url
              : `https://github.com/Stravaxx/Digital-Kiosk/releases/tag/${encodeURIComponent(release.tag_name)}`,
        }))
        .sort((left, right) => compareVersions(right.version, left.version))
    },
    async rollback(version) {
      requireSupported()
      requireNoActiveOperation()
      if (state.status === "downloaded" || state.status === "installing") {
        throw new Error("Installez ou redémarrez d’abord la mise à jour déjà téléchargée.")
      }
      activeOperation = "rollback"
      try {
        publish({
          status: "checking",
          availableVersion: null,
          progress: null,
          error: null,
          rollbackAvailable: true,
          operation: "rollback",
          message: "Chargement des versions de retour arrière…",
        })
        const versions = await this.listRollbackVersions()
        const target = versions.find((item) => item.version === version)
        if (!target) {
          throw new Error("Cette version n’a pas de manifeste d’installation vérifiable pour cette plateforme.")
        }
        rollbackTarget = target
        updater.allowDowngrade = true
        updater.setFeedURL({
          provider: "generic",
          url: `https://github.com/Stravaxx/Digital-Kiosk/releases/download/${encodeURIComponent(target.tag)}/`,
          channel: "latest",
        })
        rollbackFeedActive = true
        publish({
          status: "checking",
          availableVersion: null,
          progress: null,
          error: null,
          rollbackAvailable: true,
          operation: "rollback",
          message: `Vérification du paquet de retour à la version ${target.version}…`,
        })
        const result = await updater.checkForUpdates()
        const candidateVersion = result?.updateInfo?.version
        if (candidateVersion !== target.version) {
          throw new Error(
            `Le manifeste GitHub ne correspond pas à la version demandée (${target.version}).`,
          )
        }
        publish({
          status: "available",
          availableVersion: target.version,
          rollbackAvailable: true,
          operation: "rollback",
          message: `La version ${target.version} est vérifiée et prête pour le retour arrière.`,
        })
        return snapshot()
      } catch (error) {
        rollbackTarget = null
        updater.allowDowngrade = false
        let reportedError = error
        try {
          restoreDefaultFeed()
        } catch (feedError) {
          reportedError = new AggregateError(
            [error, feedError],
            "Le retour arrière a échoué et le canal GitHub normal n’a pas pu être restauré.",
          )
        }
        publish({
          status: "error",
          error: reportedError instanceof Error ? reportedError.message : String(reportedError),
          rollbackAvailable: false,
          operation: null,
          message: "Le retour arrière n’a pas pu être vérifié.",
        })
        throw reportedError
      } finally {
        activeOperation = null
      }
    },
  }
}

module.exports = {
  channelFileForPlatform,
  compareVersions,
  createUpdateManager,
  getPlatformSupport,
  parseStableVersion,
}
