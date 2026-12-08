import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  CircleHelp,
  Clock3,
  Download,
  FileImage,
  LayoutDashboard,
  LifeBuoy,
  Menu,
  Monitor,
  Moon,
  Search,
  Sun,
  Users,
  X,
} from "lucide-react"
import {
  assetsForPlatform,
  ChangelogLoadError,
  describeArtifact,
  detectPlatform,
  applyPublishedTagFallback,
  fetchPublishedChangelog,
  formatChangelogDate,
  isValidReleaseAsset,
  type ChangelogRelease,
  type Platform,
  type ReleaseAsset,
} from "./site-utils"

type Language = "fr" | "en"
type Theme = "dark" | "light"
type Contributor = { login: string; html_url: string; avatar_url: string }
type PublicRelease = {
  name: string
  tag_name: string
  html_url: string
  assets: ReleaseAsset[]
  published_at: string | null
}
type ChangelogState =
  | { status: "loading" }
  | { status: "loaded"; releases: ChangelogRelease[] }
  | { status: "error"; error: ChangelogLoadError }

const repository = "https://github.com/Stravaxx/Digital-Kiosk"
const releaseApi = "https://api.github.com/repos/Stravaxx/Digital-Kiosk/releases/latest"
const platformOrder: Platform[] = ["windows", "macos", "linux", "android", "ios"]
const easterEggSequence = ["arrowup", "arrowup", "arrowdown", "arrowdown", "arrowleft", "arrowright"]

const copy = {
  fr: {
    tagline: "L’affichage, au bon endroit",
    nav: ["Produit", "Fonctionnalités", "Téléchargements", "Documentation", "Journal"],
    github: "Voir sur GitHub",
    themeLabel: "Changer de thème",
    lightTheme: "Passer au thème clair",
    darkTheme: "Passer au thème sombre",
    menuOpen: "Ouvrir le menu de navigation",
    menuClose: "Fermer le menu de navigation",
    language: "Langue",
    eyebrow: "L’affichage dynamique, simplement piloté",
    heroTitle: ["L’affichage,", "au bon endroit."],
    heroBody:
      "Préparez vos contenus, organisez leur diffusion et gardez le fil de vos écrans depuis le panneau Digital Kiosk.",
    explore: "Explorer l’aperçu",
    docs: "Lire la documentation",
    search: "Rechercher…",
    help: "Aide",
    navItems: ["Vue d’ensemble", "Écrans", "Médias", "Calendrier", "Layouts"],
    overviewTitle: "Vue d’ensemble",
    previewCaption: "Aperçu du panneau d’administration",
    overviewSubtitle: "Un aperçu de votre espace Digital Kiosk.",
    screensTitle: "Écrans",
    screensSubtitle: "Appareils associés à votre espace.",
    stats: ["Écrans", "En ligne", "Salles", "Médias"],
    status: "Exemple local",
    activity: "Activité récente",
    recentNames: ["Écran — Accueil", "Playlist — Informations", "Layout — Hall"],
    recentDetails: ["Diffusion publiée", "Contenu mis à jour", "Modifications enregistrées"],
    schedule: "Programmation à venir",
    scheduleItems: ["Accueil · 09:00", "Informations · 12:30", "Événements · 16:00"],
    calendarTitle: "Calendrier",
    calendarSubtitle: "Programmations par salle et par date.",
    week: "Cette semaine",
    mediaTitle: "Médias",
    mediaSubtitle: "Bibliothèque de contenus de démonstration.",
    layoutTitle: "Layouts",
    layoutSubtitle: "Compositions prêtes à être affectées aux écrans.",
    sample: "Exemple",
    featuresKicker: "Une interface, des tâches concrètes",
    featuresTitle: ["De la préparation", "à la diffusion."],
    featuresBody:
      "Un même vocabulaire visuel que le panneau d’administration : navigation latérale, cartes, badges d’état et contrôles accessibles.",
    featureTitles: ["Organisez les contenus", "Programmez par salle", "Suivez vos Players"],
    featureBodies: [
      "Retrouvez médias, playlists et annonces dans les sections prévues à cet effet.",
      "Visualisez les réservations et créneaux depuis le calendrier de l’Admin.",
      "Associez un Player à votre instance et consultez son état remonté par le serveur.",
    ],
    featureTags: [
      ["Médias", "Playlists", "Annonces"],
      ["Calendrier", "Salles", "Événements"],
      ["Écrans", "Appairage", "État Player"],
    ],
    truthKicker: "Pensé pour les vrais déploiements",
    truthTitle: "Des rôles distincts. Des limites claires.",
    truthBody:
      "Le panneau d’administration, le Player et le client compagnon sont des applications séparées. ",
    facts: [
      ["Panneau d’administration", "Interface Web authentifiée pour gérer les écrans, contenus et programmations."],
      ["Lecteur Autonome", "Application séparée, associée à une instance et destinée aux écrans de diffusion."],
      ["API documentée", "Les intégrations s’appuient sur les routes et permissions documentées."],
    ],
    downloadsKicker: "Versions publiques",
    downloadsTitle: "Téléchargez une version publiée.",
    latestRelease: "Dernière release publique",
    loadingRelease: "Recherche des fichiers de release…",
    releaseError: "Les informations de release ne sont pas disponibles pour le moment.",
    releaseFallback: "Consulter les releases GitHub",
    choosePlatform: "Choisir une plateforme",
    autoDetected: "Détectée automatiquement",
    manualChoice: "Sélection manuelle",
    platforms: { windows: "Windows", macos: "macOS", linux: "Linux", android: "Android", ios: "iOS / iPadOS" },
    available: "Fichier disponible",
    unavailable: "Aucun fichier publié pour cette plateforme",
    unavailableHint:
      "Les releases publiques actuelles ne contiennent pas encore de fichier correspondant. Le statut changera dès qu’un asset compatible sera publié.",
    download: "Télécharger",
    installer: "Installateur",
    portable: "Portable",
    companion: "Application compagnon",
    generic: "Application",
    releaseNotes: "Notes de version",
    releaseNotesCta: "Lire le journal des versions",
    changelogTitle: "Journal des versions",
    changelogIntro: "Historique publié dans le dépôt Digital Kiosk.",
    changelogLoading: "Chargement du journal des versions…",
    changelogNetworkError: "Connexion au journal des versions impossible.",
    changelogHttpError: "Le dépôt a renvoyé une erreur HTTP.",
    changelogParseError: "Le journal des versions reçu n’est pas lisible.",
    close: "Fermer",
    releaseNotesSource: "Voir le dépôt source",
    releaseNotesOpen: "Ouvrir les notes de version",
    contributorsKicker: "Construit en public",
    contributorsTitle: "Les personnes derrière le projet.",
    contributorsBody: "Découvrez les contributions et le travail en cours sur GitHub.",
    contributorsLoading: "Chargement des contributeurs…",
    contributorsError: "La liste ne peut pas être chargée pour le moment.",
    contributorsLink: "Voir tous les contributeurs",
    ctaTitle: "Découvrez Digital Kiosk.",
    ctaBody: "Parcourez les guides, les prérequis et les fonctions réellement disponibles.",
    ctaButton: "Explorer la documentation",
    footerText: "L’affichage, au bon endroit.",
    footerProduct: "Produit",
    footerResources: "Ressources",
    footerCommunity: "Communauté",
    footerApi: "Référence API",
    footerRelease: "Releases publiques",
    footerMaintainer: "Maintenu par Stravaxx",
    copyright: "© {year} Digital Kiosk.",
    toastEgg: "Bien joué. Le bon écran était sous vos yeux.",
    artifactLabels: { installer: "Installateur", portable: "Portable", companion: "Compagnon", download: "Téléchargement" },
    artifactProducts: { Desktop: "Desktop", Player: "Player", "Digital Kiosk": "Digital Kiosk" },
  },
  en: {
    tagline: "Digital signage, right where it belongs",
    nav: ["Product", "Features", "Downloads", "Documentation", "Changelog"],
    github: "View on GitHub",
    themeLabel: "Change theme",
    lightTheme: "Switch to light theme",
    darkTheme: "Switch to dark theme",
    menuOpen: "Open navigation menu",
    menuClose: "Close navigation menu",
    language: "Language",
    eyebrow: "Digital signage, simply under control",
    heroTitle: ["Digital signage,", "right where it belongs."],
    heroBody:
      "Prepare content, organize playback and keep track of your screens from the Digital Kiosk administration panel.",
    explore: "Explore the preview",
    docs: "Read the documentation",
    search: "Search…",
    help: "Help",
    navItems: ["Overview", "Screens", "Media", "Calendar", "Layouts"],
    overviewTitle: "Overview",
    previewCaption: "Administration panel preview",
    overviewSubtitle: "A look at your Digital Kiosk workspace.",
    screensTitle: "Screens",
    screensSubtitle: "Devices paired with your workspace.",
    stats: ["Screens", "Online", "Rooms", "Media"],
    status: "Local example",
    activity: "Recent activity",
    recentNames: ["Screen — Lobby", "Playlist — Information", "Layout — Atrium"],
    recentDetails: ["Playback published", "Content updated", "Changes saved"],
    schedule: "Upcoming schedule",
    scheduleItems: ["Lobby · 09:00", "Information · 12:30", "Events · 16:00"],
    calendarTitle: "Calendar",
    calendarSubtitle: "Schedules by room and date.",
    week: "This week",
    mediaTitle: "Media",
    mediaSubtitle: "A sample content library.",
    layoutTitle: "Layouts",
    layoutSubtitle: "Compositions ready to assign to screens.",
    sample: "Sample",
    
    featuresKicker: "One interface, real tasks",
    featuresTitle: ["From preparation", "to playback."],
    featuresBody:
      "The same visual language as the administration panel: sidebar navigation, cards, status badges and accessible controls.",
    featureTitles: ["Organize content", "Schedule by room", "Check your Players"],
    featureBodies: [
      "Find media, playlists and announcements in their dedicated sections.",
      "Review bookings and time slots in the Admin calendar.",
      "Pair a Player with your instance and check its server-reported status.",
    ],
    featureTags: [
      ["Media", "Playlists", "Announcements"],
      ["Calendar", "Rooms", "Events"],
      ["Screens", "Pairing", "Player status"],
    ],
    truthKicker: "Built for real-world deployments",
    truthTitle: "Separate roles. Clear limits.",
    truthBody:
      "The administration panel, Player and companion client are separate applications. ",
    facts: [
      ["Administration panel", "Authenticated web interface for managing screens, content and schedules."],
      ["Standalone Player", "A separate application paired with an instance and intended for display screens."],
      ["Documented API", "Integrations use the documented routes and permissions."],
    ],
    downloadsKicker: "Public releases",
    downloadsTitle: "Download a published build.",
    latestRelease: "Latest public release",
    loadingRelease: "Looking for release files…",
    releaseError: "Release information is unavailable right now.",
    releaseFallback: "Browse GitHub releases",
    choosePlatform: "Choose a platform",
    autoDetected: "Auto-detected",
    manualChoice: "Manual selection",
    platforms: { windows: "Windows", macos: "macOS", linux: "Linux", android: "Android", ios: "iOS / iPadOS" },
    available: "Build available",
    unavailable: "No build published for this platform",
    unavailableHint:
      "Current public releases do not contain a matching file yet. This status will change when a compatible asset is published.",
    download: "Download",
    installer: "Installer",
    portable: "Portable",
    companion: "Companion app",
    generic: "Application",
    releaseNotes: "Release notes",
    releaseNotesCta: "Read the changelog",
    changelogTitle: "Changelog",
    changelogIntro: "Release history published in the Digital Kiosk repository.",
    changelogLoading: "Loading changelog…",
    changelogNetworkError: "Could not connect to the changelog.",
    changelogHttpError: "The repository returned an HTTP error.",
    changelogParseError: "The received changelog could not be read.",
    close: "Close",
    releaseNotesSource: "View source repository",
    releaseNotesOpen: "Open release notes",
    contributorsKicker: "Built in the open",
    contributorsTitle: "The people behind the project.",
    contributorsBody: "Explore contributions and ongoing work on GitHub.",
    contributorsLoading: "Loading contributors…",
    contributorsError: "The list is unavailable right now.",
    contributorsLink: "Meet all contributors",
    ctaTitle: "Discover Digital Kiosk.",
    ctaBody: "Explore guides, requirements and the features that are actually available.",
    ctaButton: "Explore the documentation",
    footerText: "Digital signage, right where it belongs.",
    footerProduct: "Product",
    footerResources: "Resources",
    footerCommunity: "Community",
    footerApi: "API reference",
    footerRelease: "Public releases",
    footerMaintainer: "Maintained by Stravaxx",
    copyright: "© {year} Digital Kiosk.",
    toastEgg: "Nice find. The right screen was right in front of you.",
    artifactLabels: { installer: "Installer", portable: "Portable", companion: "Companion", download: "Download" },
    artifactProducts: { Desktop: "Desktop", Player: "Player", "Digital Kiosk": "Digital Kiosk" },
  },
} as const

function Logo({ small = false, language = "fr", onSecret }: { small?: boolean; language?: Language; onSecret?: () => void }) {
  const taps = useRef(0)
  const timeout = useRef<number | undefined>(undefined)
  return (
    <a
      className={`brand${small ? " brand--small" : ""}`}
      href="#top"
      aria-label="Digital Kiosk"
      onClick={() => {
        taps.current += 1
        window.clearTimeout(timeout.current)
        timeout.current = window.setTimeout(() => {
          taps.current = 0
        }, 3000)
        if (taps.current >= 6) {
          taps.current = 0
          onSecret?.()
        }
      }}
    >
      <img src="/dk-icon.svg" alt="" width="42" height="42" />
      <span className="brand__words">
        <strong>Digital Kiosk</strong>
        <small>{copy[language].tagline}</small>
      </span>
    </a>
  )
}

function artifactDescription(name: string, language: Language) {
  const t = copy[language]
  const [product, kind] = describeArtifact(name).split(" · ")
  return `${t.artifactProducts[product as keyof typeof t.artifactProducts]} · ${t.artifactLabels[kind as keyof typeof t.artifactLabels]}`
}

function PlatformMark({ platform }: { platform: Platform }) {
  if (platform === "windows") {
    return (
      <svg className="platform-mark platform-mark--logo" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M2 5.1 10.2 4v7H2V5.1Zm10-1.4L22 2.3V11h-10V3.7ZM2 13h8.2v7L2 18.9V13Zm10 0h10v8.7l-10-1.4V13Z" />
      </svg>
    )
  }
  if (platform === "macos" || platform === "ios") {
    return (
      <svg className="platform-mark platform-mark--logo" viewBox="0 0 814 1000" fill="currentColor" aria-hidden="true">
        <path d="M788.1 340.9c-5.8 4.5-108.2 62.2-108.2 190.5 0 148.4 130.3 200.9 134.2 202.2-.6 3.2-20.7 71.9-68.7 141.9-42.8 61.6-87.5 123.1-155.5 123.1s-85.5-39.5-164-39.5c-76.5 0-103.7 40.8-165.9 40.8s-105.6-57-155.5-127C46.7 790.7 0 663 0 541.8c0-194.4 126.4-297.5 250.8-297.5 66.1 0 121.2 43.4 162.7 43.4 39.5 0 101.1-46 176.3-46 28.5 0 130.9 2.6 198.3 99.2zm-234-181.5c31.1-36.9 53.1-88.1 53.1-139.3 0-7.1-.6-14.3-1.9-20.1-50.6 1.9-110.8 33.7-147.1 75.8-28.5 32.4-55.1 83.6-55.1 135.5 0 7.8 1.3 15.6 1.9 18.1 3.2.6 8.4 1.3 13.6 1.3 45.4 0 102.5-30.4 135.5-71.3z" />
      </svg>
    )
  }
  if (platform === "android") {
    return (
      <svg className="platform-mark platform-mark--logo" viewBox="0 0 512 512" fill="currentColor" aria-hidden="true">
        <path d="M380.91,199l42.47-73.57a8.63,8.63,0,0,0-3.12-11.76,8.52,8.52,0,0,0-11.71,3.12l-43,74.52c-32.83-15-69.78-23.35-109.52-23.35s-76.69,8.36-109.52,23.35l-43-74.52a8.6,8.6,0,1,0-14.88,8.64L131,199C57.8,238.64,8.19,312.77,0,399.55H512C503.81,312.77,454.2,238.64,380.91,199ZM138.45,327.65a21.46,21.46,0,1,1,21.46-21.46A21.47,21.47,0,0,1,138.45,327.65Zm235,0A21.46,21.46,0,1,1,395,306.19,21.47,21.47,0,0,1,373.49,327.65Z" />
      </svg>
    )
  }
  if (platform === "linux") {
    return (
      <svg className="platform-mark platform-mark--logo" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12.503 0c-.155 0-.315.008-.479.021-4.227.333-3.106 4.807-3.17 6.298-.077 1.093-.3 1.954-1.051 3.021-.885 1.051-2.127 2.75-2.716 4.521-.278.832-.41 1.684-.287 2.489-.039.034-.076.068-.111.135-.26.268-.449.601-.662.839-.199.199-.485.267-.797.4-.313.136-.658.269-.864.681-.09.188-.136.393-.132.601 0 .199.027.401.055.536.058.399.116.729.039.97-.248.68-.279 1.146-.105 1.485.174.334.535.469.939.601.811.2 1.91.135 2.775.599.926.467 1.866.671 2.616.47.526-.115.97-.463 1.208-.945.587-.003 1.23-.269 2.26-.334.699-.058 1.574.267 2.578.199.025.135.063.199.114.334l.003.003c.391.778 1.113 1.132 1.884 1.071.771-.06 1.592-.536 2.257-1.306.631-.765 1.683-1.084 2.378-1.503.348-.199.629-.469.649-.853.023-.4-.199-.812-.714-1.377v-.097l-.003-.003c-.17-.2-.25-.535-.338-.926-.085-.401-.182-.786-.492-1.046h-.003c-.059-.054-.123-.067-.188-.135-.056-.038-.121-.062-.19-.064.431-1.278.264-2.55-.173-3.694-.533-1.41-1.465-2.638-2.175-3.483-.796-1.005-1.576-1.957-1.561-3.369.027-2.152.237-6.133-3.544-6.139zm.529 3.405h.013c.213 0 .396.062.584.198.191.135.33.332.439.533.105.259.158.459.166.724 0-.02.006-.04.006-.059v.104c-.002-.007-.004-.015-.004-.021l-.004-.024c-.002.243-.053.483-.15.706-.047.125-.119.24-.213.335-.029-.016-.057-.03-.088-.042-.105-.045-.199-.064-.285-.133-.071-.028-.145-.051-.219-.066.049-.059.145-.133.182-.198.053-.128.082-.264.088-.402v-.019c.002-.135-.018-.271-.061-.4-.045-.135-.101-.201-.183-.334-.084-.066-.167-.132-.267-.132h-.016c-.093 0-.176.03-.262.132-.095.094-.166.207-.205.334-.053.127-.084.264-.09.4v.019c.002.089.008.179.02.267-.193-.067-.438-.135-.607-.202-.01-.065-.016-.132-.018-.199v-.02c-.008-.264.043-.526.15-.769.082-.219.232-.406.43-.533.171-.129.379-.199.594-.199zm-2.962.059h.036c.142 0 .27.048.399.135.146.129.264.288.344.465.09.199.141.401.153.667v.004c.007.134.006.201-.002.266v.08c-.03.007-.056.018-.083.024-.152.055-.274.135-.393.2.012-.089.013-.179.003-.267v-.015c-.012-.133-.039-.199-.082-.333-.031-.102-.088-.193-.166-.267-.049-.045-.115-.068-.183-.064h-.021c-.071.006-.13.041-.186.132-.064.077-.105.171-.12.27-.027.108-.035.219-.023.331v.014c.012.135.037.201.081.334.045.134.097.2.165.268.011.009.021.018.034.024-.07.057-.117.07-.176.136-.037.028-.08.06-.131.068-.104-.125-.196-.26-.275-.402-.096-.21-.146-.438-.155-.667-.017-.226.011-.452.08-.668.055-.197.152-.379.283-.535.128-.133.26-.2.418-.2zm1.371 1.706c.331 0 .732.065 1.215.399.293.2.523.269 1.053.468h.003c.255.136.405.266.478.399v-.131c.073.147.078.318.016.47-.123.311-.516.644-1.064.843v.002c-.268.135-.501.333-.775.465-.276.135-.588.292-1.012.267-.152.008-.305-.015-.448-.067-.11-.06-.218-.126-.322-.198-.195-.135-.363-.332-.612-.465v-.005h-.005c-.4-.246-.616-.512-.686-.711-.069-.268-.005-.469.193-.6.224-.135.38-.271.483-.336.104-.074.143-.102.176-.131h.002v-.003c.169-.202.436-.469.839-.601.139-.036.294-.065.466-.065zm2.799 2.143c.359 1.417 1.197 3.475 1.736 4.473.286.534.855 1.659 1.102 3.024.156-.005.329.018.513.064.646-1.671-.546-3.467-1.089-3.966-.221-.201-.232-.335-.123-.335.589.534 1.365 1.572 1.646 2.757.129.535.159 1.104.021 1.67.067.028.135.061.205.067 1.032.534 1.413.938 1.23 1.537v-.043c-.061-.003-.12 0-.181 0h-.015c.151-.467-.182-.825-1.065-1.224-.915-.4-1.646-.336-1.771.465-.007.043-.012.066-.017.135-.068.023-.139.053-.209.064-.43.268-.662.669-.793 1.187-.13.533-.17 1.156-.205 1.869v.003c-.021.334-.171.838-.319 1.351-1.5 1.072-3.58 1.538-5.349.334-.111-.193-.246-.374-.402-.533-.074-.125-.168-.237-.275-.334.182 0 .338-.029.465-.067.145-.067.257-.188.314-.334.108-.267 0-.697-.345-1.163-.345-.467-.931-.995-1.788-1.521-.63-.399-.986-.87-1.15-1.396-.165-.534-.143-1.085-.015-1.645.245-1.07.873-2.11 1.274-2.763.107-.065.037.135-.408.974-.396.751-1.141 2.497-.122 3.854.038-.989.258-1.965.647-2.876.564-1.278 1.743-3.504 1.836-5.268.048.036.217.135.289.202.218.133.38.333.59.465.211.201.477.335.876.335.039.003.075.006.111.006.411 0 .729-.134.996-.268.29-.134.521-.334.74-.4h.005c.467-.135.836-.402 1.045-.7zm2.186 8.958c.037.601.343 1.245.882 1.377.588.134 1.434-.333 1.791-.765l.211-.009c.315-.008.577.01.847.267l.003.003c.208.199.305.531.391.876.085.401.154.78.409 1.066.486.527.645.906.636 1.14l.003-.006v.018l-.003-.012c-.015.262-.185.396-.498.595-.63.401-1.746.712-2.457 1.57-.618.737-1.371 1.139-2.036 1.191-.664.053-1.237-.2-1.574-.898l-.005-.003c-.21-.401-.12-1.025.056-1.69.176-.668.428-1.345.463-1.898.037-.714.076-1.335.195-1.814.12-.465.308-.797.641-.984l.045-.022zm-10.815.049h.01c.053 0 .105.005.157.014.376.055.706.333 1.023.752l.91 1.664.003.003c.243.533.754 1.064 1.189 1.638.434.598.77 1.131.729 1.57v.006c-.057.744-.479 1.148-1.125 1.294-.645.135-1.52.002-2.395-.464-.968-.536-2.118-.469-2.857-.602-.369-.066-.611-.201-.723-.401-.111-.199-.113-.601.123-1.23v-.003l.002-.003c.117-.334.03-.753-.027-1.119-.055-.401-.083-.709.043-.94.16-.334.396-.399.689-.533.295-.135.641-.202.916-.469h.002v-.003c.256-.268.445-.601.668-.838.19-.201.38-.336.663-.336zm7.159-9.074c-.435.201-.945.535-1.488.535-.542 0-.97-.267-1.279-.466-.155-.134-.28-.268-.374-.335-.164-.134-.144-.334-.074-.334.109.016.129.135.199.201.096.066.215.199.361.333.291.2.68.467 1.166.467.485 0 1.053-.267 1.398-.466.195-.135.445-.334.648-.467.156-.137.149-.268.279-.268.129.016.034.134-.147.333-.181.135-.461.335-.69.468v-.001zm-1.082-1.584V5.64c-.006-.019.013-.042.029-.05.074-.043.18-.027.26.004.063 0 .16.067.15.135-.006.049-.085.066-.135.066-.055 0-.092-.043-.141-.068-.052-.018-.146-.008-.163-.065zm-.551 0c-.02.058-.113.049-.166.066-.047.025-.086.068-.139.068-.051 0-.131-.019-.137-.068-.009-.066.088-.133.15-.133.081-.031.184-.047.259-.005.019.009.036.03.03.05v.021h.003z" />
      </svg>
    )
  }
  const Icon = Monitor
  return <Icon className="platform-mark" aria-hidden="true" />
}

function AdminPreview({
  language,
  view,
  onViewChange,
}: {
  language: Language
  view: number
  onViewChange: (view: number) => void
}) {
  const t = copy[language]
  const headings = [t.overviewTitle, t.screensTitle, t.calendarTitle, t.mediaTitle, t.layoutTitle]
  const sectionName = headings[view]
  const sideItems = t.navItems
  const activeByView = [0, 1, 3, 2, 4][view]

  return (
    <div className="admin-preview" aria-label={t.previewCaption}>
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <img src="/dk-icon.svg" alt="" />
          <span><strong>Digital Kiosk</strong></span>
        </div>
        <div className="sidebar-group-label">{language === "fr" ? "PILOTAGE" : "OPERATIONS"}</div>
        <nav className="preview-nav" aria-label={language === "fr" ? "Navigation de l’aperçu" : "Preview navigation"}>
          {sideItems.map((item, index) => {
            const Icon = [LayoutDashboard, Monitor, FileImage, CalendarDays, FileImage][index]
            return (
              <button
                type="button"
                key={item}
                className={`preview-nav-item${activeByView === index ? " is-active" : ""}`}
                aria-label={item}
                aria-current={activeByView === index ? "page" : undefined}
                onClick={() => {
                  const mapped = [0, 1, 3, 2, 4][index]
                  onViewChange(mapped)
                }}
              >
                <Icon size={16} aria-hidden="true" /><span>{item}</span>
              </button>
            )
          })}
        </nav>
        <div className="sidebar-spacer" />
        <div className="admin-user">
          <span className="user-avatar">DK</span>
          <span><strong>{language === "fr" ? "John Doe" : "John Doe"}</strong><small>{language === "fr" ? "Administrateur" : "Administrator"}</small></span>
        </div>
      </aside>
      <div className="admin-workspace">
        <header className="admin-topbar">
          <span className="topbar-context">{sectionName}</span>
          <label className="preview-search"><Search size={14} aria-hidden="true" /><span>{t.search}</span><kbd>⌘ K</kbd></label>
          <button type="button" className="icon-control" aria-label={t.help}><LifeBuoy size={16} /></button>
          <span className="topbar-avatar" aria-hidden="true">DK</span>
        </header>
        <div className="admin-content">
          <div className="preview-page-heading">
            <div>
              <h2>{headings[view]}</h2>
              <p>{view === 0 ? t.overviewSubtitle : view === 1 ? t.screensSubtitle : view === 2 ? t.calendarSubtitle : view === 3 ? t.mediaSubtitle : t.layoutSubtitle}</p>
            </div>
            <span className="badge badge--accent"><span className="status-dot" />{t.status}</span>
          </div>
          {view === 0 ? (
            <>
              <div className="preview-stats">
                {[["12", t.stats[0]], ["09", t.stats[1]], ["04", t.stats[2]], ["28", t.stats[3]]].map(([value, label], index) => (
                  <article className="admin-card stat-tile" key={label}>
                    <span className="stat-icon">{index === 0 ? <Monitor /> : index === 1 ? <Check /> : index === 2 ? <Users /> : <FileImage />}</span>
                    <span className="stat-label">{label}</span><strong>{value}</strong><small>{t.sample}</small>
                  </article>
                ))}
              </div>
              <div className="preview-panels">
                <section className="admin-card activity-card">
                  <header className="card-header"><h3>{t.activity}</h3><button type="button" className="subtle-button">{language === "fr" ? "Tout voir" : "View all"} <ArrowRight size={13} /></button></header>
                  <div className="activity-list">
                    {t.recentNames.map((name, index) => (
                      <div className="activity-row" key={name}>
                        <span className={`activity-icon activity-icon--${index}`}><Monitor size={14} /></span>
                        <span className="activity-copy"><strong>{name}</strong><small>{t.recentDetails[index]}</small></span>
                        <time>{index === 0 ? "09:42" : index === 1 ? "09:18" : "Hier"}</time>
                      </div>
                    ))}
                  </div>
                </section>
                <section className="admin-card schedule-card">
                  <header className="card-header"><h3>{t.schedule}</h3><CalendarDays size={16} aria-hidden="true" /></header>
                  <div className="schedule-list">
                    {t.scheduleItems.map((item, index) => <div className="schedule-row" key={item}><span className={`schedule-marker schedule-marker--${index}`} /><span>{item}</span></div>)}
                  </div>
                  <span className="schedule-footnote"><Clock3 size={12} />{language === "fr" ? "Planning de démonstration" : "Sample schedule"}</span>
                </section>
              </div>
            </>
          ) : view === 1 ? (
            <section className="admin-card screens-card">
              <header className="card-header"><h3>{language === "fr" ? "Parc d’écrans" : "Screen fleet"}</h3><span className="badge badge--neutral">03 {language === "fr" ? "exemples" : "samples"}</span></header>
              <div className="screen-list">{t.recentNames.map((name, index) => <div className="screen-row" key={name}><span className="screen-device"><Monitor size={15} /></span><span className="screen-name"><strong>{name.replace(/Écran|Screen|—/g, "").trim()}</strong><small>{index === 0 ? t.navItems[4] : index === 1 ? t.navItems[2] : t.navItems[3]}</small></span><span className="screen-state"><i />{language === "fr" ? "En ligne" : "Online"}</span></div>)}</div>
            </section>
          ) : view === 2 ? (
            <section className="admin-card calendar-card">
              <header className="card-header"><div><h3>{t.week}</h3><small>{language === "fr" ? "24 – 30 novembre · Aperçu" : "November 24 – 30 · Preview"}</small></div><div className="calendar-controls"><button type="button" aria-label={language === "fr" ? "Semaine précédente" : "Previous week"}>‹</button><button type="button" aria-label={language === "fr" ? "Semaine suivante" : "Next week"}>›</button></div></header>
              <div className="calendar-grid">
                {(language === "fr" ? ["Lun", "Mar", "Mer", "Jeu", "Ven"] : ["Mon", "Tue", "Wed", "Thu", "Fri"]).map((day, index) => <div className="calendar-day" key={day}><strong>{day}</strong><span>{24 + index}</span><div className={`calendar-event calendar-event--${index % 3}`}>{t.scheduleItems[index % 3]}</div>{index % 2 === 0 && <div className="calendar-event calendar-event--subtle">{language === "fr" ? "Salle Atlas" : "Atlas room"}</div>}</div>)}
              </div>
            </section>
          ) : view === 3 ? (
            <section className="admin-card media-card">
              <header className="card-header"><h3>{language === "fr" ? "Bibliothèque de médias" : "Media library"}</h3><button type="button" className="secondary-button"><FileImage size={14} />{language === "fr" ? "Ajouter un média" : "Add media"}</button></header>
              <div className="media-grid">
                {t.recentNames.map((name, index) => <article className="media-item" key={name}><div className={`media-art media-art--${index}`}><FileImage size={22} /></div><strong>{name.split("—")[1]?.trim() ?? name}</strong><span>{index === 0 ? "1920 × 1080" : index === 1 ? "1080 × 1080" : "16:9"}</span></article>)}
              </div>
            </section>
          ) : (
            <section className="admin-card layout-card">
              <header className="card-header"><h3>{language === "fr" ? "Catalogue des layouts" : "Layout catalogue"}</h3><span className="badge badge--neutral">03 {language === "fr" ? "exemples" : "samples"}</span></header>
              <div className="layout-grid">
                {t.recentNames.map((name, index) => <article className="layout-item" key={name}><div className={`layout-canvas layout-canvas--${index}`}><span /><span /><span /></div><strong>{name.split("—")[1]?.trim() ?? name}</strong><small>{index + 2} {language === "fr" ? "zones" : "regions"}</small></article>)}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

function AdminFeatureVisual({ index, language }: { index: number; language: Language }) {
  const t = copy[language]
  return (
    <div className={`feature-product feature-product--${index}`} aria-hidden="true">
      <div className="feature-mini-sidebar"><img src="/dk-icon.svg" alt="" /><span /><span /><span /></div>
      <div className="feature-mini-content">
        <div className="feature-mini-top"><i /><i /><i /></div>
        <div className="feature-mini-title"><b>{index === 0 ? t.mediaTitle : index === 1 ? t.calendarTitle : t.navItems[1]}</b><span>{t.sample}</span></div>
        {index === 0 ? (
          <div className="mini-media-grid"><i /><i /><i /><i /><i /><i /></div>
        ) : index === 1 ? (
          <div className="mini-calendar"><div /><div /><div /><div /><div /><div /><div /><div /><div /><div /></div>
        ) : (
          <div className="mini-device-list">{t.recentNames.map((name, item) => <div key={name}><Monitor size={13} /><span>{name}</span><i>{language === "fr" ? "En ligne" : "Online"}</i></div>)}</div>
        )}
      </div>
    </div>
  )
}

function safeHref(raw: string): string | undefined {
  if (raw.startsWith("#")) return raw
  try {
    const url = new URL(raw, `${repository}/blob/main/CHANGELOG.md`)
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined
    if (url.hostname === "github.com" || url.hostname === "githubusercontent.com") return url.href
    if (raw.startsWith("http://") || raw.startsWith("https://")) return url.href
    return undefined
  } catch {
    return undefined
  }
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const pattern = /(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*]+\*|_[^_]+_|~~[^~]+~~)/g
  const nodes: ReactNode[] = []
  let cursor = 0
  let match: RegExpExecArray | null
  let index = 0
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > cursor) nodes.push(text.slice(cursor, match.index))
    const token = match[0]
    const key = `${keyPrefix}-${index++}`
    if (token.startsWith("[")) {
      const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
      const href = link && safeHref(link[2].trim())
      nodes.push(href ? <a key={key} href={href} target={href.startsWith("#") ? undefined : "_blank"} rel={href.startsWith("#") ? undefined : "noreferrer"}>{link?.[1]}</a> : <span key={key}>{link?.[1] ?? token}</span>)
    } else if (token.startsWith("**") || token.startsWith("__")) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>)
    } else if (token.startsWith("`")) {
      nodes.push(<code key={key}>{token.slice(1, -1)}</code>)
    } else if (token.startsWith("~~")) {
      nodes.push(<del key={key}>{token.slice(2, -2)}</del>)
    } else {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>)
    }
    cursor = match.index + token.length
  }
  if (cursor < text.length) nodes.push(text.slice(cursor))
  return nodes
}

function MarkdownContent({ markdown }: { markdown: string }) {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n")
  const blocks: ReactNode[] = []
  let index = 0
  let key = 0

  while (index < lines.length) {
    const line = lines[index]
    if (!line.trim() || line.trim().startsWith("<!--")) {
      index += 1
      continue
    }
    if (line.trim().startsWith("```")) {
      const code: string[] = []
      index += 1
      while (index < lines.length && !lines[index].trim().startsWith("```")) code.push(lines[index++])
      index += 1
      blocks.push(<pre key={key++}><code>{code.join("\n")}</code></pre>)
      continue
    }
    const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*$/)
    if (heading) {
      const level = Math.min(heading[1].length + 2, 4)
      const Tag = `h${level}` as "h1" | "h2" | "h3" | "h4"
      blocks.push(<Tag key={key++}>{renderInline(heading[2], `h-${key}`)}</Tag>)
      index += 1
      continue
    }
    if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) {
      blocks.push(<hr key={key++} />)
      index += 1
      continue
    }
    if (/^\s*[-*+]\s+/.test(line) || /^\s*\d+[.)]\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line)
      const items: string[] = []
      while (index < lines.length && (ordered ? /^\s*\d+[.)]\s+/.test(lines[index]) : /^\s*[-*+]\s+/.test(lines[index]))) {
        items.push(lines[index].replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ""))
        index += 1
      }
      const List = ordered ? "ol" : "ul"
      blocks.push(<List key={key++}>{items.map((item, itemIndex) => <li key={itemIndex}>{renderInline(item, `list-${key}-${itemIndex}`)}</li>)}</List>)
      continue
    }
    if (/^\s*>\s?/.test(line)) {
      const quote: string[] = []
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) quote.push(lines[index++].replace(/^\s*>\s?/, ""))
      blocks.push(<blockquote key={key++}>{quote.map((text, quoteIndex) => <p key={quoteIndex}>{renderInline(text, `quote-${key}-${quoteIndex}`)}</p>)}</blockquote>)
      continue
    }
    const paragraph = [line.trim()]
    index += 1
    while (index < lines.length && lines[index].trim() && !/^(#{1,6}\s|```|\s*[-*+]\s+|\s*\d+[.)]\s+|\s*>|\s*(---+|\*\*\*+|___+)\s*$)/.test(lines[index])) {
      paragraph.push(lines[index].trim())
      index += 1
    }
    blocks.push(<p key={key++}>{renderInline(paragraph.join(" "), `p-${key}`)}</p>)
  }
  return <div className="markdown-content">{blocks}</div>
}

function ChangelogDialog({
  language,
  onClose,
  release,
  changelogState,
}: {
  language: Language
  onClose: () => void
  release: PublicRelease | null
  changelogState: ChangelogState
}) {
  const t = copy[language]
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)

  useEffect(() => {
    previousFocus.current = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    closeRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        onClose()
      }
      if (event.key !== "Tab" || !dialogRef.current) return
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      if (!focusable.length) return
      if (event.shiftKey && document.activeElement === focusable[0]) {
        event.preventDefault()
        focusable.at(-1)?.focus()
      } else if (!event.shiftKey && document.activeElement === focusable.at(-1)) {
        event.preventDefault()
        focusable[0].focus()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener("keydown", onKeyDown)
      previousFocus.current?.focus()
    }
  }, [onClose])

  const releases = changelogState.status === "loaded"
    ? applyPublishedTagFallback(
      changelogState.releases,
      release?.tag_name ?? null,
      release?.published_at ?? null,
    )
    : []

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <div className="changelog-dialog" role="dialog" aria-modal="true" aria-labelledby="changelog-title" aria-describedby="changelog-description" ref={dialogRef}>
        <header className="dialog-header">
          <div><span className="dialog-kicker">{t.releaseNotes}</span><h2 id="changelog-title">{t.changelogTitle}</h2><p id="changelog-description">{t.changelogIntro}</p></div>
          <button className="icon-control dialog-close" type="button" ref={closeRef} onClick={onClose} aria-label={t.close}><X size={19} /></button>
        </header>
        <div className="dialog-content">
          <div className="changelog-releases">
            {changelogState.status === "loading" && <p role="status">{t.changelogLoading}</p>}
            {changelogState.status === "error" && (
              <p role="alert">
                {changelogState.error.kind === "network"
                  ? t.changelogNetworkError
                  : changelogState.error.kind === "http"
                    ? `${t.changelogHttpError} (${changelogState.error.httpStatus})`
                    : t.changelogParseError}
              </p>
            )}
            {releases.map((release) => (
              <article className="changelog-release" key={release.version}>
                <header className="changelog-release-header">
                  <span className="changelog-version">{release.version}</span>
                  <time className={release.date ? "" : "changelog-date-pending"} dateTime={release.date ?? undefined}>
                    {release.date
                      ? formatChangelogDate(release.date, language) ?? release.date
                      : (language === "fr" ? "Date à venir" : "Date pending")}
                  </time>
                </header>
                <MarkdownContent markdown={release.content} />
              </article>
            ))}
          </div>
        </div>
        <footer className="dialog-footer"><a href={`${repository}/blob/main/CHANGELOG.md`} target="_blank" rel="noreferrer">{t.releaseNotesSource}<ArrowUpRight size={14} /></a><button type="button" className="secondary-button" onClick={onClose}>{t.close}</button></footer>
      </div>
    </div>
  )
}

function Website() {
  const [language, setLanguage] = useState<Language>("fr")
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const saved = localStorage.getItem("dk-site-theme")
      if (saved === "dark" || saved === "light") return saved
    } catch { /* Storage can be disabled by the browser. */ }
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"
  })
  const [previewView, setPreviewView] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const [platform, setPlatform] = useState<Platform>(() => detectPlatform(
    `${navigator.userAgent} ${navigator.maxTouchPoints > 1 ? "iPad" : ""}`,
  ))
  const [release, setRelease] = useState<PublicRelease | null>(null)
  const [releaseState, setReleaseState] = useState<"loading" | "loaded" | "error">("loading")
  const [changelogState, setChangelogState] = useState<ChangelogState>({ status: "loading" })
  const [contributors, setContributors] = useState<Contributor[]>([])
  const [contributorsState, setContributorsState] = useState<"loading" | "loaded" | "error">("loading")
  const [dialogOpen, setDialogOpen] = useState(false)
  const [toast, setToast] = useState("")
  const [detected, setDetected] = useState(true)
  const toastTimer = useRef<number | undefined>(undefined)
  const sequence = useRef<string[]>([])
  const t = copy[language]
  const selectedAssets = release ? assetsForPlatform(release.assets, platform) : []
  const closeDialog = useCallback(() => setDialogOpen(false), [])
  const showEgg = useCallback(() => {
    setToast(copy[language].toastEgg)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(""), 6000)
  }, [language])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
    const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    metaTheme?.setAttribute("content", theme === "dark" ? "#091421" : "#f3f7f9")
  }, [theme])

  useEffect(() => {
    document.documentElement.lang = language
    const title = language === "fr"
      ? "Digital Kiosk — L’affichage, au bon endroit"
      : "Digital Kiosk — Digital signage, right where it belongs"
    const description = language === "fr"
      ? "Organisez vos contenus, programmez leur diffusion et pilotez vos écrans avec Digital Kiosk."
      : "Organize content, schedule playback and manage your screens with Digital Kiosk."
    document.title = title
    for (const selector of ['meta[name="description"]', 'meta[property="og:description"]', 'meta[name="twitter:description"]']) {
      document.querySelector<HTMLMetaElement>(selector)?.setAttribute("content", description)
    }
    for (const selector of ['meta[property="og:title"]', 'meta[name="twitter:title"]']) {
      document.querySelector<HTMLMetaElement>(selector)?.setAttribute("content", title)
    }
  }, [language])

  useEffect(() => {
    const controller = new AbortController()
    const loadChangelog = async () => {
      try {
        const releases = await fetchPublishedChangelog(fetch, controller.signal)
        setChangelogState({ status: "loaded", releases })
      } catch (error) {
        if (controller.signal.aborted) return
        setChangelogState({
          status: "error",
          error: error instanceof ChangelogLoadError
            ? error
            : new ChangelogLoadError("parse"),
        })
      }
    }
    void loadChangelog()
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const loadRelease = async () => {
      try {
        const response = await fetch(releaseApi, {
          headers: { Accept: "application/vnd.github+json" },
          signal: controller.signal,
        })
        if (!response.ok) throw new Error("Release lookup failed")
        const data = await response.json() as Record<string, unknown>
        if (typeof data.tag_name !== "string" || typeof data.html_url !== "string" || !Array.isArray(data.assets)) throw new Error("Invalid release metadata")
        const releaseUrl = new URL(data.html_url)
        if (releaseUrl.hostname !== "github.com") throw new Error("Invalid release URL")
        const assets = data.assets.filter(isValidReleaseAsset)
        setRelease({
          name: typeof data.name === "string" ? data.name : data.tag_name,
          tag_name: data.tag_name,
          html_url: releaseUrl.href,
          assets,
          published_at: typeof data.published_at === "string" ? data.published_at : null,
        })
        setReleaseState("loaded")
      } catch {
        if (!controller.signal.aborted) setReleaseState("error")
      }
    }
    void loadRelease()
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const loadContributors = async () => {
      try {
        const url = new URL("https://api.github.com/repos/Stravaxx/Digital-Kiosk/contributors")
        url.searchParams.set("per_page", "30")
        url.searchParams.set("anon", "0")
        const response = await fetch(url, {
          headers: { Accept: "application/vnd.github+json" },
          signal: controller.signal,
        })
        if (!response.ok) throw new Error("Contributor list unavailable")
        const data: unknown = await response.json()
        if (!Array.isArray(data)) throw new Error("Invalid contributor response")
        const valid = data.filter((person): person is Contributor => {
          if (!person || typeof person !== "object") return false
          const item = person as Record<string, unknown>
          if (typeof item.login !== "string" || typeof item.html_url !== "string" || typeof item.avatar_url !== "string") return false
          try {
            return new URL(item.html_url).hostname === "github.com" && new URL(item.avatar_url).hostname === "avatars.githubusercontent.com"
          } catch { return false }
        })
        setContributors(valid.slice(0, 10))
        setContributorsState("loaded")
      } catch {
        if (!controller.signal.aborted) setContributorsState("error")
      }
    }
    void loadContributors()
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return
      if (
        event.target instanceof HTMLElement
        && (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || event.target.isContentEditable)
      ) return

      const key = event.key.toLowerCase()
      const expectedKey = easterEggSequence[sequence.current.length]
      if (key !== expectedKey) {
        sequence.current = key === easterEggSequence[0] ? [key] : []
        return
      }

      sequence.current.push(key)
      if (sequence.current.length === easterEggSequence.length) {
        sequence.current = []
        showEgg()
      }
    }
    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [showEgg])

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark"
    setTheme(next)
    try { localStorage.setItem("dk-site-theme", next) } catch { /* The preference remains active for this visit. */ }
  }

  function handleHeroPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const rect = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width - 0.5
    const y = (event.clientY - rect.top) / rect.height - 0.5
    event.currentTarget.style.setProperty("--hero-ry", `${x * 3.2}deg`)
    event.currentTarget.style.setProperty("--hero-rx", `${y * -2.8}deg`)
  }

  function resetHeroPointer(event: ReactPointerEvent<HTMLDivElement>) {
    event.currentTarget.style.setProperty("--hero-ry", "0deg")
    event.currentTarget.style.setProperty("--hero-rx", "0deg")
  }

  const docsRoot = language === "fr" ? "/docs/" : "/docs/en/"
  const apiRoot = language === "fr" ? "/docs/reference/api" : "/docs/en/reference/api"

  const nav = (
    <nav className={`main-nav${menuOpen ? " main-nav--open" : ""}`} id="primary-nav" aria-label={language === "fr" ? "Navigation principale" : "Main navigation"}>
      {t.nav.map((label, index) => <a key={label} href={["#product", "#features", "#downloads", "#docs", "#changelog"][index]} onClick={() => setMenuOpen(false)}>{label}</a>)}
      <a className="nav-github" href={repository} target="_blank" rel="noreferrer">GitHub <ArrowUpRight size={14} aria-hidden="true" /></a>
    </nav>
  )

  return (
    <>
      <a className="skip-link" href="#main">{language === "fr" ? "Aller au contenu" : "Skip to content"}</a>
      <header className="site-header" id="top">
        <div className="header-inner">
          <Logo language={language} onSecret={showEgg} />
          <button className="menu-toggle" type="button" aria-label={menuOpen ? t.menuClose : t.menuOpen} aria-expanded={menuOpen} aria-controls="primary-nav" onClick={() => setMenuOpen((open) => !open)}>{menuOpen ? <X size={20} /> : <Menu size={20} />}</button>
          {nav}
          <div className="header-actions">
            <button type="button" className="theme-toggle" aria-label={theme === "dark" ? t.lightTheme : t.darkTheme} aria-pressed={theme === "light"} title={t.themeLabel} onClick={toggleTheme}>{theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}</button>
            <div className="language-switch" role="group" aria-label={t.language}>
              {(["fr", "en"] as const).map((locale) => <button type="button" key={locale} aria-pressed={language === locale} onClick={() => { setLanguage(locale); setMenuOpen(false) }}>{locale.toUpperCase()}</button>)}
            </div>
            <a className="button button--nav" href={repository} target="_blank" rel="noreferrer">{t.github}<ArrowUpRight size={14} /></a>
          </div>
        </div>
      </header>

      <main id="main">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-inner section-wrap">
            <div className="hero-copy">
              <div className="eyebrow"><span className="eyebrow-mark" />{t.eyebrow}</div>
              <h1 id="hero-title">{t.heroTitle[0]}<br />{t.heroTitle[1]}</h1>
              <p>{t.heroBody}</p>
              <div className="hero-actions"><a className="button button--primary" href="#product">{t.explore}<ArrowRight size={16} /></a><a className="text-link" href={docsRoot}>{t.docs}<ArrowUpRight size={15} /></a></div>
            </div>
            <div className="hero-product" id="product" onPointerMove={handleHeroPointerMove} onPointerLeave={resetHeroPointer}>
              <div className="admin-preview-stage">
                <AdminPreview language={language} view={previewView} onViewChange={setPreviewView} />
                <figure className="flutter-phone" aria-label={language === "fr" ? "Capture authentique du compagnon Digital Kiosk" : "Authentic capture of the Digital Kiosk Companion"}>
                  <img
                    src={theme === "dark" ? "/DK-Compagnion-Dark.png" : "/DK-Compagnion-Light.png"}
                    alt={language === "fr"
                      ? `Gestionnaire compagnon Digital Kiosk, thème ${theme === "dark" ? "sombre" : "clair"}`
                      : `Digital Kiosk Companion manager, ${theme} theme`}
                  />
                </figure>
              </div>
            </div>
          </div>
          <a className="scroll-cue" href="#features"><span>{language === "fr" ? "Défiler pour découvrir" : "Scroll to discover"}</span><ArrowDown size={14} /></a>
        </section>

        <section className="features section-wrap" id="features" aria-labelledby="features-title">
          <header className="section-heading">
            <div><span className="section-kicker"><span>01</span>{t.featuresKicker}</span><h2 id="features-title">{t.featuresTitle[0]}<br />{t.featuresTitle[1]}</h2></div>
            <p>{t.featuresBody}</p>
          </header>
          <div className="feature-grid">
            {t.featureTitles.map((title, index) => {
              const Icon = [FileImage, CalendarDays, Monitor][index]
              return <article className="feature-card admin-card" key={title}>
                <AdminFeatureVisual index={index} language={language} />
                <div className="feature-card-copy"><span className="feature-index">0{index + 1} / {language === "fr" ? "ADMIN" : "ADMIN"}</span><span className="feature-icon"><Icon size={18} /></span><h3>{title}</h3><p>{t.featureBodies[index]}</p><div className="feature-tags">{t.featureTags[index].map((tag) => <span className="badge badge--neutral" key={tag}>{tag}</span>)}</div></div>
              </article>
            })}
          </div>
        </section>

        <section className="truth-section">
          <div className="truth-inner section-wrap">
            <div className="truth-heading"><span className="section-kicker"><span>02</span>{t.truthKicker}</span><h2>{t.truthTitle}</h2><p>{t.truthBody}</p></div>
            <div className="truth-facts">{t.facts.map(([title, detail], index) => <article className="truth-fact" key={title}><span className="fact-index">0{index + 1}</span><div><h3>{title}</h3><p>{detail}</p></div><ArrowUpRight size={16} aria-hidden="true" /></article>)}</div>
            <aside className="limitation"><span className="limitation-mark">i</span><p>{language === "fr" ? "Les builds mobiles iOS et Android sont des builds de validation non signés. " : "iOS and Android mobile builds are unsigned validation builds."}</p></aside>
          </div>
        </section>

        <section className="downloads-section section-wrap" id="downloads" aria-labelledby="downloads-title">
          <div className="downloads-intro"><span className="section-kicker"><span>03</span>{t.downloadsKicker}</span><h2 id="downloads-title">{t.downloadsTitle}</h2></div>
          <div className="download-panel admin-card">
            <div className="download-panel-head">
              <div><span className="release-badge"><Download size={14} />{t.latestRelease}</span><h3>{release?.name ?? (releaseState === "loading" ? t.loadingRelease : "Digital Kiosk")}</h3><p>{release ? release.tag_name : releaseState === "error" ? t.releaseError : t.loadingRelease}</p></div>
              {release ? <a className="text-link" href={release.html_url} target="_blank" rel="noreferrer">{t.releaseNotes}<ArrowUpRight size={14} /></a> : <a className="text-link" href={`${repository}/releases`} target="_blank" rel="noreferrer">{t.releaseFallback}<ArrowUpRight size={14} /></a>}
            </div>
            <div className="download-controls">
              <fieldset className="platform-picker">
                <legend>{t.choosePlatform}</legend>
                <p className="platform-picker__status" id="platform-selection-status">{detected ? t.autoDetected : t.manualChoice}</p>
                <div className="platform-picker__options">
                  {platformOrder.map((item) => (
                    <label className="platform-choice" key={item}>
                      <input
                        type="radio"
                        name="platform"
                        value={item}
                        checked={platform === item}
                        aria-describedby="platform-selection-status"
                        onChange={() => { setPlatform(item); setDetected(false) }}
                      />
                      <span className="platform-choice__visual">
                        <PlatformMark platform={item} />
                        <span>{t.platforms[item]}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
            <div className="download-result" aria-live="polite">
              {releaseState === "loading" ? <p className="release-message"><span className="loading-dot" />{t.loadingRelease}</p> : selectedAssets.length ? (
                <div className="asset-list">
                  <div className="asset-list-head"><span className="availability availability--yes"><span />{t.available}</span><span>{selectedAssets.length} {language === "fr" ? "fichier(s)" : "file(s)"}</span></div>
                  {selectedAssets.map((asset) => <div className="asset-row" key={asset.browser_download_url}><div className="asset-info"><span className="asset-icon"><Download size={15} /></span><span><strong>{asset.name}</strong><small>{artifactDescription(asset.name, language)}</small></span></div><a className="button button--download" href={asset.browser_download_url} download aria-label={`${t.download} ${asset.name}`}>{t.download}<ArrowDown size={14} /></a></div>)}
                </div>
              ) : <div className="unavailable-panel"><span className="availability availability--no"><span />{t.unavailable}</span><p>{releaseState === "error" ? t.releaseError : t.unavailableHint}</p>{release?.html_url && <a className="text-link" href={release.html_url} target="_blank" rel="noreferrer">{t.releaseFallback}<ArrowUpRight size={14} /></a>}</div>}
            </div>
          </div>
        </section>

        <section className="changelog-section section-wrap" id="changelog" aria-labelledby="changelog-section-title">
          <div className="changelog-card admin-card">
            <div className="changelog-mark"><span>DK</span><small>RELEASE NOTES</small></div>
            <div className="changelog-copy"><span className="section-kicker"><span>04</span>{t.releaseNotes}</span><h2 id="changelog-section-title">{t.releaseNotesCta}</h2><p>{language === "fr" ? "Consultez les changements depuis le journal du dépôt, sans quitter ce site." : "Browse the repository changelog without leaving this site."}</p><button className="text-link changelog-open" type="button" onClick={() => setDialogOpen(true)}>{t.releaseNotesOpen}<ArrowRight size={16} /></button></div>
          </div>
        </section>

        <section className="docs-section section-wrap" id="docs" aria-labelledby="docs-section-title">
          <div className="docs-heading">
            <span className="section-kicker"><span>05</span>{language === "fr" ? "Documentation bilingue" : "Bilingual documentation"}</span>
            <h2 id="docs-section-title">{language === "fr" ? "Le bon guide, au bon moment." : "The right guide, right when you need it."}</h2>
            <p>{language === "fr" ? "Guides opérateurs, guide développeur et référence API sont publiés ici, seulement en Français et en Anglais." : "Operator and developer guides and the API reference are published here, only in French and English."}</p>
          </div>
          <div className="docs-links">
            <a href={docsRoot}><span>{language === "fr" ? "Documentation" : "Documentation"}</span><small>{language === "fr" ? "Accueil français" : "English home"}</small><ArrowUpRight size={16} /></a>
            <a href={language === "fr" ? "/docs/guide/user-manual" : "/docs/en/guide/user-manual"}><span>{language === "fr" ? "Guide utilisateur" : "User guide"}</span><small>{language === "fr" ? "Opérations au quotidien" : "Day-to-day operations"}</small><ArrowUpRight size={16} /></a>
            <a href={language === "fr" ? "/docs/guide/developer-handbook" : "/docs/en/guide/developer-handbook"}><span>{language === "fr" ? "Guide développeur" : "Developer guide"}</span><small>{language === "fr" ? "Architecture & commandes" : "Architecture & commands"}</small><ArrowUpRight size={16} /></a>
            <a href={apiRoot}><span>{language === "fr" ? "Référence API" : "API reference"}</span><small>{language === "fr" ? "Routes & permissions" : "Routes & permissions"}</small><ArrowUpRight size={16} /></a>
            <a href={language === "fr" ? "/docs/guide/mobile-app" : "/docs/en/guide/mobile-app"}><span>{language === "fr" ? "Gestionnaire Flutter" : "Flutter manager"}</span><small>{language === "fr" ? "Client mobile et builds" : "Companion app and builds"}</small><ArrowUpRight size={16} /></a>
          </div>
        </section>

        <section className="contributors-section section-wrap" aria-labelledby="contributors-title">
          <div className="contributors-heading"><div><span className="section-kicker"><span>06</span>{t.contributorsKicker}</span><h2 id="contributors-title">{t.contributorsTitle}</h2></div><p>{t.contributorsBody}</p></div>
          <div className="contributor-strip">
            {contributorsState === "loading" && <p className="contributor-message">{t.contributorsLoading}</p>}
            {contributorsState === "error" && <p className="contributor-message">{t.contributorsError}</p>}
            {contributors.map((person) => <a className="contributor" href={person.html_url} key={person.login} target="_blank" rel="noreferrer"><img src={person.avatar_url} alt="" loading="lazy" width="32" height="32" /><span>{person.login}</span></a>)}
            <a className="contributor-all" href={`${repository}/graphs/contributors`} target="_blank" rel="noreferrer">{t.contributorsLink}<ArrowUpRight size={14} /></a>
          </div>
        </section>

        <section className="closing-cta">
          <div className="closing-inner section-wrap"><div><span className="cta-eyebrow"><span />{t.tagline}</span><h2>{t.ctaTitle}</h2><p>{t.ctaBody}</p></div><a className="button button--light" href={docsRoot}>{t.ctaButton}<ArrowRight size={15} /></a></div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="footer-main section-wrap">
          <div className="footer-brand"><Logo small language={language} onSecret={showEgg} /><p>{t.footerText}</p></div>
          <div className="footer-column"><strong>{t.footerProduct}</strong><a href="#product">{t.nav[0]}</a><a href="#features">{t.nav[1]}</a><a href="#downloads">{t.nav[2]}</a></div>
          <div className="footer-column"><strong>{t.footerResources}</strong><a href={docsRoot}>{t.docs}</a><a href={apiRoot}>{t.footerApi}</a><button type="button" onClick={() => setDialogOpen(true)}>{t.releaseNotes}</button><a href={`${repository}/releases`} target="_blank" rel="noreferrer">{t.footerRelease}</a></div>
          <div className="footer-column"><strong>{t.footerCommunity}</strong><a href={repository} target="_blank" rel="noreferrer">GitHub <ArrowUpRight size={13} /></a><a href={`${repository}/graphs/contributors`} target="_blank" rel="noreferrer">{t.contributorsLink}</a><span className="maintainer">{t.footerMaintainer}</span></div>
        </div>
        <div className="footer-bottom section-wrap"><span>{t.copyright.replace("{year}", String(new Date().getFullYear()))}</span><span className="footer-signoff"><i />{t.tagline}</span><a href="#top" aria-label={language === "fr" ? "Retour en haut" : "Back to top"}>↑</a></div>
      </footer>
      {dialogOpen && <ChangelogDialog language={language} onClose={closeDialog} release={release} changelogState={changelogState} />}
      {toast && <div className="easter-egg-toast" role="status">{toast}</div>}
    </>
  )
}

export default Website
