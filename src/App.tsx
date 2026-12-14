import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react"
import {
  Activity,
  AlertTriangle,
  Ban,
  Bell,
  CalendarDays,
  Check,
  ChevronRight,
  CircleHelp,
  Copy,
  FileText,
  Grid2X2,
  HardDrive,
  Image,
  LayoutDashboard,
  Laptop,
  ListVideo,
  LogOut,
  Megaphone,
  Menu,
  Monitor,
  Moon,
  MoreHorizontal,
  Newspaper,
  PanelLeftClose,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Smartphone,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Tablet,
  Trash2,
  Users,
  UserRound,
  WandSparkles,
  X,
} from "lucide-react"
import {
  createBrowserRouter,
  createRoutesFromElements,
  NavLink,
  Navigate,
  Outlet,
  Route,
  RouterProvider,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom"
import {
  calendarWeekdaysFromRecurrence,
  localDateTimeWeekday,
  recurrenceWeekdaysFromCalendar,
} from "./calendar-weekdays"
import {
  addDaysToDateTimeInput,
  addHoursToDateTimeInput,
  calendarEventStartDate,
  dateRangeInTimeZone,
  dateTimeInputInTimeZone,
  dateTimeInputToIso,
  ensureEndAfterStartInput,
  formatDateTimeInput,
  nextWholeHourInput,
  startOfDateInTimeZone,
} from "./calendar-timezone"
import { exportCalendarIcs, parseCalendarIcs } from "./calendar-ical"
import {
  calendarNotificationSnapshot,
  changedCalendarEvents,
  upcomingCalendarReminders,
} from "./calendar-notifications"
import {
  ApiError,
  ApiProvider,
  useAdminApi,
  type AboutResponse,
  type AdminApi,
  type ApiRecord,
  type ConnectedDevice,
} from "./api/adminApi"
import { randomUuid } from "./utils/randomUuid"
import {
  Badge,
  Button,
  Card,
  DialogProvider,
  EmptyState,
  Field,
  IconButton,
  Input,
  Modal,
  Notice,
  Segmented,
  Select,
  Text,
  Textarea,
  useDialogs,
} from "./components/ui"
import { formatHumanBytes, parseHumanBytes } from "./components/settingsUtils"
import { classifyExternalMediaUrl } from "../packages/contracts/src/media-source.js"
import { isNewerVersion } from "../packages/contracts/src/semver.js"
import {
  AboutPage,
  ReleaseMarkdown,
  ReleaseNotice,
  TutorialNotice,
} from "./components/AboutPage"
import { LogoBannerSettings } from "./components/LogoBannerSettings"
import { WeatherCityPicker } from "./components/WeatherCityPicker"
import type { WeatherCity } from "./components/weatherLocations"
import { MediaUploadManager } from "./components/MediaUploadManager"
import { LocaleProvider, useLocale } from "../localization/react"
import {
  formatNumber,
  getLocaleMetadata,
  plural,
} from "../localization/runtime"
import { RoomUsageReport } from "./components/RoomUsageReport"
import { PlatformMark } from "./components/PlatformMark"
import { LayoutCatalogue } from "./components/LayoutCatalogue"
import { AnnouncementsPage } from "./components/AnnouncementsPage"
import { NewsPage } from "./components/NewsPage"
import {
  assignConcurrentColumns,
  dayEventPercent,
  monthEventSegments,
  monthEventVisualLayout,
} from "./components/canvasGeometry"
import { hasRoutePermission, requiredPermissionForPath } from "./routeAccess"
import { formatDashboardCount } from "./dashboardMetrics"
import { VideoPreview } from "./components/VideoPreview"
import { MonthCalendarBands } from "./components/MonthCalendarBands"
import { ScreenRowActions } from "./components/ScreenRowActions"
import {
  ScreenDeleteDialog,
  ScreenTransferDialog,
} from "./components/ScreenActionDialogs"
import {
  deleteScreenFromInstance,
  transferScreenToInstance,
} from "./components/screenActions"
import {
  prepareMeetingEditRecord,
  readMeetingVersionConflict,
  saveMeetingVersion,
  type MeetingVersionConflict,
} from "./components/meetingVersionActions"

const logo = "/assets/kiosk-icon.svg"

function platformLabel(
  platform: string,
  t: (key: string) => string,
) {
  const value = platform.trim().toLowerCase()
  if (value === "web") return t("admin.platforms.web")
  const key =
    /macos|mac os|darwin|osx|ios|ipados/.test(value)
      ? "apple"
      : /windows|win32|win64|^win(?:-|$)/.test(value)
        ? "windows"
        : /android/.test(value)
          ? "android"
          : /linux|ubuntu|fedora|debian|arch|manjaro|opensuse|red hat/.test(value)
            ? "linux"
            : ""
  return key ? t(`admin.platforms.${key}`) : platform || t("admin.platforms.unknown")
}

type NavItem = {
  label: string
  labelKey: string
  path: string
  icon: typeof LayoutDashboard
  permission: string
}

type NavGroup = {
  label: string
  labelKey: string
  items: NavItem[]
}

const navigation: NavGroup[] = [
  {
    label: "Pilotage",
    labelKey: "admin.nav.operations",
    items: [
      {
        label: "Vue d’ensemble",
        labelKey: "admin.nav.overview",
        path: "/",
        icon: LayoutDashboard,
        permission: "dashboard:read",
      },
    ],
  },
  {
    label: "Parc",
    labelKey: "admin.nav.fleet",
    items: [
      {
        label: "Écrans",
        labelKey: "admin.nav.screens",
        path: "/screens",
        icon: Monitor,
        permission: "screens:read",
      },
    ],
  },
  {
    label: "Contenus",
    labelKey: "admin.nav.content",
    items: [
      {
        label: "Médias",
        labelKey: "admin.nav.media",
        path: "/media",
        icon: Image,
        permission: "assets:read",
      },
      {
        label: "Playlists",
        labelKey: "admin.nav.playlists",
        path: "/playlists",
        icon: ListVideo,
        permission: "playlists:read",
      },
      {
        label: "Annonces",
        labelKey: "admin.nav.announcements",
        path: "/announcements",
        icon: Megaphone,
        permission: "assets:read",
      },
      {
        label: "Actualités",
        labelKey: "admin.nav.news",
        path: "/news",
        icon: Newspaper,
        permission: "assets:read",
      },
    ],
  },
  {
    label: "Programmation",
    labelKey: "admin.nav.scheduling",
    items: [
      {
        label: "Calendrier",
        labelKey: "admin.nav.calendar",
        path: "/calendar",
        icon: CalendarDays,
        permission: "meetings:read",
      },
      {
        label: "Salles",
        labelKey: "admin.nav.rooms",
        path: "/rooms",
        icon: Grid2X2,
        permission: "rooms:read",
      },
      {
        label: "Utilisation",
        labelKey: "admin.nav.usage",
        path: "/room-usage",
        icon: Activity,
        permission: "meetings:read",
      },
    ],
  },
  {
    label: "Création",
    labelKey: "admin.nav.creation",
    items: [
      {
        label: "Layouts",
        labelKey: "admin.nav.layouts",
        path: "/layouts",
        icon: WandSparkles,
        permission: "layouts:read",
      },
    ],
  },
  {
    label: "Exploitation",
    labelKey: "admin.nav.operationsManagement",
    items: [
      {
        label: "Alertes",
        labelKey: "admin.nav.alerts",
        path: "/alerts",
        icon: Bell,
        permission: "alerts:read",
      },
      {
        label: "Journaux",
        labelKey: "admin.nav.logs",
        path: "/logs",
        icon: FileText,
        permission: "logs:read",
      },
    ],
  },
  {
    label: "Administration",
    labelKey: "admin.nav.administration",
    items: [
      {
        label: "Paramètres",
        labelKey: "admin.nav.settings",
        path: "/settings/general",
        icon: Settings,
        permission: "security:read",
      },
      {
        label: "À propos",
        labelKey: "admin.nav.about",
        path: "/about",
        icon: CircleHelp,
        permission: "dashboard:read",
      },
      {
        label: "Mise à jour",
        labelKey: "admin.nav.update",
        path: "/update",
        icon: RefreshCw,
        permission: "update:read",
      },
    ],
  },
]

const routePermissions = [
  ...navigation.flatMap((group) => group.items),
  { path: "/templates", permission: "layouts:read" },
  { path: "/content", permission: "assets:read" },
  { path: "/ops", permission: "operations:read" },
  { path: "/storage", permission: "operations:read" },
  { path: "/mobile/connect/enroll", permission: "security:write" },
  { path: "/mobile/connect/approve", permission: "security:write" },
]

type PageDefinition = {
  domain: string
  futureCount?: number
}

const pageDefinitions: Record<string, PageDefinition> = {
  "/content": { domain: "content" },
  "/media": { domain: "media" },
  "/playlists": { domain: "playlists", futureCount: 2 },
  "/room-usage": { domain: "room-usage" },
  "/templates": { domain: "templates" },
  "/ops": { domain: "operations" },
  "/alerts": { domain: "alerts" },
  "/logs": { domain: "logs" },
  "/storage": { domain: "storage" },
  "/about": { domain: "about" },
  "/update": { domain: "updates" },
}

type Theme = "dark" | "light"
type ShellMode = "desktop" | "rail" | "drawer"

type AuthActions = {
  markAuthenticated: () => void
  markUnauthenticated: () => void
}

const AuthActionsContext = createContext<AuthActions | null>(null)
const EffectivePermissionsContext = createContext<string[] | null>(null)
const ActiveInstanceNameContext = createContext<{
  name: string
  setName: (name: string) => void
} | null>(null)
const InstanceOptionsContext = createContext<{
  instances: ApiRecord[]
  activeInstanceId: string
  loadError: string
} | null>(null)

function useAuthActions() {
  const actions = useContext(AuthActionsContext)
  if (!actions) throw new Error("Le contexte d’authentification est absent.")
  return actions
}

function usePermission(permission: string) {
  const permissions = useContext(EffectivePermissionsContext)
  return hasRoutePermission(permissions, permission)
}

function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => {
    const stored = localStorage.getItem("digital-kiosk-theme")
    if (stored === "dark" || stored === "light") return stored
    return window.matchMedia("(prefers-color-scheme: light)").matches
      ? "light"
      : "dark"
  })

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem("digital-kiosk-theme", theme)
  }, [theme])

  return { theme, setTheme }
}

function getShellMode(): ShellMode {
  if (window.matchMedia("(min-width: 1280px)").matches) return "desktop"
  if (window.matchMedia("(min-width: 841px)").matches) return "rail"
  return "drawer"
}

function useShellMode() {
  const [mode, setMode] = useState<ShellMode>(getShellMode)

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1280px)")
    const rail = window.matchMedia("(min-width: 841px) and (max-width: 1279px)")
    const update = () =>
      setMode(desktop.matches ? "desktop" : rail.matches ? "rail" : "drawer")
    desktop.addEventListener("change", update)
    rail.addEventListener("change", update)
    window.addEventListener("resize", update)
    return () => {
      desktop.removeEventListener("change", update)
      rail.removeEventListener("change", update)
      window.removeEventListener("resize", update)
    }
  }, [])

  return mode
}

function Brand({ compact = false }: { compact?: boolean }) {
  const { t } = useLocale()
  return (
    <div className={`brand ${compact ? "brand--compact" : ""}`}>
      <img src={logo} alt="" />
      <div>
        <Text as="span" className="brand__name">
          Digital Kiosk
        </Text>
        {!compact ? <Text as="span">{t("admin.brand.tagline")}</Text> : null}
      </div>
    </div>
  )
}

type UpdateNotification = {
  id: string
  version: string
  href: string
}

function Shell({ children }: { children: ReactNode }) {
  const { t, locale } = useLocale()
  const { theme, setTheme } = useTheme()
  const api = useAdminApi()
  const authActions = useAuthActions()
  const navigate = useNavigate()
  const mode = useShellMode()
  const [navigationOpen, setNavigationOpen] = useState(false)
  const [informationOpen, setInformationOpen] = useState(false)
  const [drawerAlerts, setDrawerAlerts] = useState<{
    status: "idle" | "loading" | "loaded" | "error"
    records: ApiRecord[]
    total: number
    pageSize: number
    error: string
  }>({
    status: "idle",
    records: [],
    total: 0,
    pageSize: 0,
    error: "",
  })
  const [updateNotifications, setUpdateNotifications] = useState<
    UpdateNotification[]
  >([])
  const [activeUpdateNotification, setActiveUpdateNotification] =
    useState<UpdateNotification | null>(null)
  const [updateNotificationHovered, setUpdateNotificationHovered] =
    useState(false)
  const informationCloseRef = useRef<HTMLButtonElement>(null)
  const informationTriggerRef = useRef<HTMLButtonElement>(null)
  const [desktopCollapsed, setDesktopCollapsed] = useState(
    () => localStorage.getItem("digital-kiosk-sidebar-collapsed") === "true",
  )
  const [apiConnected, setApiConnected] = useState<boolean | null>(null)
  const [effectivePermissions, setEffectivePermissions] =
    useState<string[] | null>(null)
  const [instances, setInstances] = useState<ApiRecord[]>([])
  const [instanceLoadError, setInstanceLoadError] = useState("")
  const [configuredInstanceName, setConfiguredInstanceName] = useState("")
  const [logoutError, setLogoutError] = useState("")
  const location = useLocation()
  const currentKey = navigation
    .flatMap((group) => group.items)
    .find((item) =>
      item.path === "/"
        ? location.pathname === "/"
        : location.pathname.startsWith(item.path),
    )?.labelKey
  const current = currentKey ? t(currentKey) : "Digital Kiosk"
  const requiredRoutePermission = requiredPermissionForPath(
    location.pathname,
    routePermissions,
    { "/screens/pair": "screens:write" },
  )
  const routeAuthorized = hasRoutePermission(
    effectivePermissions,
    requiredRoutePermission,
  )

  const sidebarExpanded =
    mode === "desktop" ? !desktopCollapsed : navigationOpen
  const activeInstance = instances.find((instance) => instance.active === true)
  const activeInstanceId =
    activeInstance?.id === undefined || activeInstance?.id === null
      ? ""
      : String(activeInstance.id)
  const activeInstanceName =
    configuredInstanceName ||
    (typeof activeInstance?.name === "string" ? activeInstance.name : "")
  const showInstanceSwitcher =
    sidebarExpanded && (instances.length > 0 || activeInstanceName.length > 0)

  const handleUpdateDetected = useCallback((candidate: ApiRecord) => {
    const version =
      typeof candidate.version === "string" ? candidate.version.trim() : ""
    if (!version) return
    const notification = {
      id: `update-${version}`,
      version,
      href: "/update",
    }
    setUpdateNotifications((current) =>
      current.some((item) => item.id === notification.id)
        ? current
        : [notification, ...current].slice(0, 10),
    )
    setActiveUpdateNotification(notification)
  }, [])

  useEffect(() => {
    if (mode !== "desktop") setNavigationOpen(false)
  }, [mode])
  useEffect(() => {
    if (mode !== "desktop") setNavigationOpen(false)
  }, [location.pathname, mode])
  useEffect(() => {
    localStorage.setItem(
      "digital-kiosk-sidebar-collapsed",
      String(desktopCollapsed),
    )
  }, [desktopCollapsed])
  useEffect(() => {
    if (mode !== "drawer" || !navigationOpen) return
    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = previous
    }
  }, [mode, navigationOpen])
  useEffect(() => {
    if (!navigationOpen) return
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setNavigationOpen(false)
    }
    window.addEventListener("keydown", close)
    return () => window.removeEventListener("keydown", close)
  }, [navigationOpen])
  useEffect(() => {
    if (!informationOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    informationCloseRef.current?.focus()
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        setInformationOpen(false)
        return
      }
      if (event.key !== "Tab") return
      const dialog = document.getElementById("shell-information-drawer")
      const focusable = dialog?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], [tabindex="0"]',
      )
      if (!focusable?.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener("keydown", close)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener("keydown", close)
      informationTriggerRef.current?.focus()
    }
  }, [informationOpen])
  useEffect(() => {
    if (!informationOpen) return
    if (apiConnected === null) {
      setDrawerAlerts((current) => ({ ...current, status: "loading" }))
      return
    }
    if (!apiConnected) {
      setDrawerAlerts({
        status: "error",
        records: [],
        total: 0,
        pageSize: 0,
        error: t("admin.shell.alertsApiUnavailable"),
      })
      return
    }
    if (
      !effectivePermissions?.includes("*") &&
      !effectivePermissions?.includes("alerts:read")
    ) {
      setDrawerAlerts({
        status: "error",
        records: [],
        total: 0,
        pageSize: 0,
        error: t("admin.shell.alertsPermissionDenied"),
      })
      return
    }
    const controller = new AbortController()
    setDrawerAlerts((current) => ({
      ...current,
      status: "loading",
      error: "",
    }))
    void api
      .query("alerts", { page: 1, signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return
        setDrawerAlerts({
          status: "loaded",
          records: result.items,
          total: result.total,
          pageSize: result.pageSize,
          error: "",
        })
      })
      .catch((cause) => {
        if (controller.signal.aborted) return
        setDrawerAlerts({
          status: "error",
          records: [],
          total: 0,
          pageSize: 0,
          error:
            cause instanceof Error
              ? cause.message
              : t("admin.shell.alertsLoadFailed"),
        })
      })
    return () => controller.abort()
  }, [api, apiConnected, effectivePermissions, informationOpen, t])
  useEffect(() => {
    if (!activeUpdateNotification || updateNotificationHovered) return
    const timeout = window.setTimeout(
      () => setActiveUpdateNotification(null),
      5_000,
    )
    return () => window.clearTimeout(timeout)
  }, [activeUpdateNotification, updateNotificationHovered])
  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      api.capabilities({ signal: controller.signal }),
      api.session({ signal: controller.signal }),
    ])
      .then(async ([settings, session]) => {
        const user = objectRecord(session.user)
        const availableInstances = await api.instances({
          signal: controller.signal,
        })
        if (controller.signal.aborted) return
        setConfiguredInstanceName(
          typeof settings.instanceName === "string"
            ? settings.instanceName.trim()
            : "",
        )
        setInstances(availableInstances)
        setInstanceLoadError("")
        setEffectivePermissions(
          Array.isArray(user.permissions)
            ? user.permissions.filter(
                (permission): permission is string =>
                  typeof permission === "string",
              )
            : [],
        )
        setApiConnected(true)
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setInstanceLoadError(t("admin.shell.instancesLoadFailed"))
          setEffectivePermissions([])
          setApiConnected(false)
        }
      })
    return () => controller.abort()
  }, [api, t])

  return (
    <div
      className={`app-shell shell--${mode} ${
        mode === "desktop" && desktopCollapsed ? "app-shell--collapsed" : ""
      }`}
    >
      <div
        className={`mobile-scrim ${
          mode !== "desktop" && navigationOpen ? "is-visible" : ""
        }`}
        onClick={() => setNavigationOpen(false)}
      />
      <aside
        id="primary-navigation"
        className={`sidebar sidebar--${mode} ${
          mode !== "desktop" && navigationOpen ? "is-open" : ""
        }`}
        aria-label={t("admin.shell.adminNavigation")}
      >
        <div className="sidebar__brand">
          <Brand compact={!sidebarExpanded} />
          {mode !== "desktop" && navigationOpen ? (
            <IconButton
              label={t("admin.shell.closeMenu")}
              onClick={() => setNavigationOpen(false)}
            >
              <X aria-hidden="true" />
            </IconButton>
          ) : null}
        </div>
        {showInstanceSwitcher ? (
          <Button
            variant="secondary"
            className="instance-current"
            aria-label={t("admin.shell.currentInstanceSwitch", {
              name: activeInstanceName || t("admin.shell.activeInstance"),
            })}
            title={activeInstanceName || t("admin.shell.changeInstance")}
            disabled={instances.length <= 1}
            onClick={() => navigate("/instance/change")}
          >
            <span className="instance-current__name">
              {activeInstanceName || t("admin.shell.activeInstance")}
            </span>
          </Button>
        ) : null}
        <nav
          className="sidebar__nav"
          aria-label={t("admin.shell.primaryNavigation")}
        >
          {navigation.map((group) => {
            const items = group.items.filter(
              (item) =>
                effectivePermissions?.includes("*") ||
                effectivePermissions?.includes(item.permission),
            )
            if (!items.length) return null
            return (
              <div className="nav-group" key={group.label}>
                {sidebarExpanded ? (
                  <Text as="span" className="nav-group__label">
                    {t(group.labelKey)}
                  </Text>
                ) : null}
                {items.map((item) => {
                  const Icon = item.icon
                  return (
                    <NavLink
                      key={item.path}
                      to={item.path}
                      end={item.path === "/"}
                      data-tour={`navigation-${
                        item.path === "/"
                          ? "dashboard"
                          : item.path.slice(1).replace(/\//g, "-")
                      }`}
                      className={({ isActive }) =>
                        `nav-item ${isActive ? "is-active" : ""}`
                      }
                      title={!sidebarExpanded ? t(item.labelKey) : undefined}
                    >
                      <Icon aria-hidden="true" />
                      {sidebarExpanded ? <span>{t(item.labelKey)}</span> : null}
                    </NavLink>
                  )
                })}
              </div>
            )
          })}
        </nav>
        <div className="sidebar__footer">
          {mode === "desktop" ? (
            <IconButton
              label={
                desktopCollapsed
                  ? t("admin.shell.expandNavigation")
                  : t("admin.shell.collapseNavigation")
              }
              onClick={() => setDesktopCollapsed(!desktopCollapsed)}
            >
              {desktopCollapsed ? (
                <ChevronRight aria-hidden="true" />
              ) : (
                <PanelLeftClose aria-hidden="true" />
              )}
            </IconButton>
          ) : null}
          {sidebarExpanded ? (
            <Text>{t("admin.shell.diagnosticsHint")}</Text>
          ) : null}
        </div>
      </aside>
      <div className="shell-main">
        <header className="topbar">
          <div className="topbar__context">
            {mode !== "desktop" ? (
              <IconButton
                label={t("admin.shell.openMenu")}
                aria-expanded={navigationOpen}
                aria-controls="primary-navigation"
                data-tour="navigation-menu"
                onClick={() => setNavigationOpen(true)}
              >
                <Menu aria-hidden="true" />
              </IconButton>
            ) : null}
            <Text as="span">{current}</Text>
          </div>
          <div className="topbar__actions">
            <button
              ref={informationTriggerRef}
              className="icon-button topbar__notification-trigger"
              type="button"
              aria-label={t("admin.shell.openInformationAndAlerts")}
              aria-haspopup="dialog"
              aria-expanded={informationOpen}
              aria-controls="shell-information-drawer"
              title={t("admin.shell.informationAndAlerts")}
              onClick={() => setInformationOpen(true)}
            >
              <Bell aria-hidden="true" />
            </button>
            <IconButton
              label={
                theme === "dark"
                  ? t("admin.shell.enableLightTheme")
                  : t("admin.shell.enableDarkTheme")
              }
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? (
                <Sun aria-hidden="true" />
              ) : (
                <Moon aria-hidden="true" />
              )}
            </IconButton>
            <Button
              variant="ghost"
              icon={<LogOut aria-hidden="true" />}
              aria-label={t("admin.shell.signOut")}
              title={t("admin.shell.signOut")}
              onClick={() => {
                void api
                  .logout()
                  .then((response) => {
                    authActions.markUnauthenticated()
                    const federatedLogoutUrl = recordText(
                      response.federatedLogoutUrl,
                      "",
                    )
                    if (federatedLogoutUrl) {
                      window.location.assign(federatedLogoutUrl)
                    } else {
                      navigate("/login")
                    }
                  })
                  .catch((caught) => {
                    setLogoutError(
                      caught instanceof Error
                        ? caught.message
                        : t("admin.shell.signOutFailed"),
                    )
                  })
              }}
            >
              <span className="desktop-only">{t("admin.shell.signOut")}</span>
            </Button>
            <NavLink
              className="icon-button"
              aria-label={t("admin.shell.profile")}
              title={t("admin.shell.profile")}
              to="/profile"
            >
              <UserRound aria-hidden="true" />
            </NavLink>
          </div>
        </header>
        {logoutError ? (
          <Notice tone="danger" title={t("admin.shell.signOutFailed")}>
            {logoutError}
          </Notice>
        ) : null}
        {activeUpdateNotification ? (
          <aside
            className="update-toast"
            role="status"
            aria-live="polite"
            onMouseEnter={() => setUpdateNotificationHovered(true)}
            onMouseLeave={() => setUpdateNotificationHovered(false)}
          >
            <div className="update-toast__content">
              <strong className="update-toast__title">
                {t("admin.updateAnnouncement.available")}
              </strong>
              <Text className="update-toast__message">
                {t("admin.shell.updateAvailableVersion", {
                  version: activeUpdateNotification.version,
                })}
              </Text>
              <NavLink
                className="update-toast__link"
                to={activeUpdateNotification.href}
                onClick={() => setActiveUpdateNotification(null)}
              >
                {t("admin.shell.openUpdate")}
              </NavLink>
            </div>
            <button
              className="icon-button update-toast__close"
              type="button"
              aria-label={t("common.close")}
              title={t("common.close")}
              onClick={() => setActiveUpdateNotification(null)}
            >
              <X aria-hidden="true" />
            </button>
          </aside>
        ) : null}
        {informationOpen ? (
          <>
            <button
              className="information-drawer-backdrop"
              type="button"
              aria-label={t("admin.shell.closeInformationAndAlerts")}
              tabIndex={-1}
              onClick={() => setInformationOpen(false)}
            />
            <aside
              id="shell-information-drawer"
              className="information-drawer"
              role="dialog"
              aria-modal="true"
              aria-labelledby="shell-information-title"
              aria-describedby="shell-information-description"
            >
              <header className="information-drawer__header">
                <div>
                  <Text as="span" className="eyebrow">
                    {t("admin.shell.informationCenter")}
                  </Text>
                  <Text as="h2" id="shell-information-title">
                    {t("admin.shell.serviceStatus")}
                  </Text>
                </div>
                <button
                  ref={informationCloseRef}
                  className="icon-button"
                  type="button"
                  aria-label={t("admin.shell.closeInformationPanel")}
                  title={t("common.close")}
                  onClick={() => setInformationOpen(false)}
                >
                  <X aria-hidden="true" />
                </button>
              </header>
              <div className="information-drawer__body">
                {updateNotifications.length ? (
                  <section
                    className="information-drawer__section"
                    aria-labelledby="shell-notifications-title"
                  >
                    <div className="information-drawer__section-heading">
                      <Text as="h3" id="shell-notifications-title">
                        {t("admin.shell.notifications")}
                      </Text>
                    </div>
                    <div className="information-drawer__notifications">
                      {updateNotifications.map((notification) => (
                        <button
                          className="information-drawer__notification"
                          key={notification.id}
                          type="button"
                          onClick={() => {
                            setInformationOpen(false)
                            navigate(notification.href)
                          }}
                        >
                          <span className="information-drawer__notification-copy">
                            <strong
                              className="information-drawer__notification-title"
                            >
                              {t("admin.updateAnnouncement.available")}
                            </strong>
                            <Text className="information-drawer__intro">
                              {t("admin.shell.updateAvailableVersion", {
                                version: notification.version,
                              })}
                            </Text>
                          </span>
                          <span className="information-drawer__notification-link">
                            {t("admin.shell.openUpdate")}
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                ) : null}
                <section
                  className="information-drawer__section"
                  aria-labelledby="shell-alerts-title"
                >
                  <div className="information-drawer__section-heading">
                    <Text as="h3" id="shell-alerts-title">
                      {t("admin.shell.alerts")}
                    </Text>
                    {effectivePermissions?.includes("*") ||
                    effectivePermissions?.includes("alerts:read") ? (
                      <NavLink
                        to="/alerts"
                        onClick={() => setInformationOpen(false)}
                      >
                        {t("admin.shell.openAlerts")}
                      </NavLink>
                    ) : null}
                  </div>
                  {drawerAlerts.status === "loading" ? (
                    <EmptyState
                      title={t("admin.shell.loadingAlerts")}
                      description={t("admin.shell.readingApiState")}
                      loading
                    />
                  ) : drawerAlerts.status === "error" ? (
                    <Notice
                      tone="warning"
                      title={t("admin.shell.sourceUnavailable")}
                    >
                      {drawerAlerts.error}
                    </Notice>
                  ) : drawerAlerts.status === "loaded" ? (
                    drawerAlerts.records.length ? (
                      <>
                        <Text className="information-drawer__summary">
                          {
                            drawerAlerts.records.filter(
                              (record) =>
                                recordData(record).status !== "resolved",
                            ).length
                          }{" "}
                          {t("admin.shell.alertsToHandle", {
                            count: formatNumber(
                              locale,
                              drawerAlerts.records.filter(
                                (record) =>
                                  recordData(record).status !== "resolved",
                              ).length,
                            ),
                          })}
                          {drawerAlerts.total > drawerAlerts.records.length
                            ? t("admin.shell.alertsPreview", {
                                shown: formatNumber(
                                  locale,
                                  drawerAlerts.records.length,
                                ),
                                total: formatNumber(locale, drawerAlerts.total),
                              })
                            : ""}
                        </Text>
                        <div className="information-drawer__alerts">
                          {drawerAlerts.records.slice(0, 6).map((record) => (
                            <div
                              className="information-drawer__alert"
                              key={String(record.id)}
                            >
                              <Text as="span" className="data-record__title">
                                {recordText(
                                  record.name,
                                  t("admin.shell.alert"),
                                )}
                              </Text>
                              <Badge
                                tone={
                                  recordData(record).status === "resolved"
                                    ? "success"
                                    : "warning"
                                }
                              >
                                {recordText(
                                  recordData(record).status,
                                  t("admin.shell.toHandle"),
                                )}
                              </Badge>
                            </div>
                          ))}
                        </div>
                      </>
                    ) : (
                      <EmptyState
                        title={t("admin.shell.noAlerts")}
                        description={t("admin.shell.noAlertsHelp")}
                      />
                    )
                  ) : (
                    <Text className="information-drawer__intro">
                      {t("admin.shell.alertsNotLoaded")}
                    </Text>
                  )}
                </section>
              </div>
            </aside>
          </>
        ) : null}
        <ActiveInstanceNameContext.Provider
          value={{
            name: activeInstanceName,
            setName: setConfiguredInstanceName,
          }}
        >
          <InstanceOptionsContext.Provider
            value={{
              instances,
              activeInstanceId,
              loadError: instanceLoadError,
            }}
          >
            <EffectivePermissionsContext.Provider value={effectivePermissions}>
              <UpdateAnnouncement onUpdateDetected={handleUpdateDetected} />
              <main className="workspace">
                {effectivePermissions === null ? (
                  <EmptyState
                    title={t("admin.shell.checkingAccess")}
                    description={t("admin.shell.checkingAccessHelp")}
                    loading
                  />
                ) : routeAuthorized ? (
                  children
                ) : (
                  <SystemStatePage state="forbidden" />
                )}
              </main>
              <TutorialNotice permissions={effectivePermissions} />
            </EffectivePermissionsContext.Provider>
          </InstanceOptionsContext.Provider>
        </ActiveInstanceNameContext.Provider>
        <ReleaseNotice autoOpen={false} />
      </div>
    </div>
  )
}

function PageHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string
  title: string
  description: string
  action?: ReactNode
}) {
  const { t, locale } = useLocale()
  const instanceName = useContext(ActiveInstanceNameContext)?.name || ""

  return (
    <div className="page-header">
      <div>
        <Text className="eyebrow">
          {instanceName
            ? `${eyebrow} · ${instanceName.toLocaleUpperCase(locale)}`
            : eyebrow}
        </Text>
        <Text as="h1">{title}</Text>
        <Text className="page-header__description">{description}</Text>
      </div>
      {action ? <div className="page-header__action">{action}</div> : null}
    </div>
  )
}

function FilterBar({ searchLabel }: { searchLabel?: string }) {
  const { t } = useLocale()
  return (
    <div className="filter-bar">
      <Field label={searchLabel || t("admin.filters.search")}>
        <div className="control-with-icon">
          <Search aria-hidden="true" />
          <Input placeholder={t("admin.filters.searchPlaceholder")} />
        </div>
      </Field>
      <Field label={t("admin.filters.status")}>
        <Select defaultValue="">
          <option value="">{t("admin.filters.allStatuses")}</option>
        </Select>
      </Field>
      <Field label={t("admin.filters.group")}>
        <Select defaultValue="">
          <option value="">{t("admin.filters.allGroups")}</option>
        </Select>
      </Field>
      <Button variant="ghost" icon={<SlidersHorizontal aria-hidden="true" />}>
        {t("admin.filters.filters")}
      </Button>
    </div>
  )
}

type ApiEmptyProps = {
  noun: string
  onCreate?: () => void
}

type PlaylistItem = {
  id: string
  assetId?: string
  url?: string
  durationSeconds: number
  transition: "cut" | "fade" | "slide" | "wipe" | "zoom"
  transitionDurationSeconds: number
  order: number
}

type TemplateDraft = {
  id?: string
  name: string
  sourceLayoutId: string
  data: Record<string, unknown>
}

function readVideoDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const video = document.createElement("video")
    const timeout = window.setTimeout(() => finish(30), 10_000)
    let settled = false

    function finish(duration: number) {
      if (settled) return
      settled = true
      window.clearTimeout(timeout)
      video.removeAttribute("src")
      video.load()
      resolve(
        Number.isFinite(duration) && duration > 0 ? Math.ceil(duration) : 30,
      )
    }

    video.preload = "metadata"
    video.onloadedmetadata = () => finish(video.duration)
    video.onerror = () => finish(30)
    video.src = url
    video.load()
  })
}

function useResourceList(
  domain: string,
  options: {
    search?: string
    filters?: Record<string, string>
    page?: number
    allPages?: boolean
  } = {},
) {
  const api = useAdminApi()
  const [records, setRecords] = useState<ApiRecord[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [refreshKey, setRefreshKey] = useState(0)
  const filtersKey = JSON.stringify(options.filters || {})

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    api
      .query(domain, {
        search: options.search,
        page: options.page,
        filters: JSON.parse(filtersKey) as Record<string, string>,
        signal: controller.signal,
      })
      .then(async (firstPage) => {
        let items = firstPage.items
        if (options.allPages) {
          const pageCount = Math.ceil(firstPage.total / firstPage.pageSize)
          for (let pageNumber = 2; pageNumber <= pageCount; pageNumber += 1) {
            const page = await api.query(domain, {
              search: options.search,
              page: pageNumber,
              filters: JSON.parse(filtersKey) as Record<string, string>,
              signal: controller.signal,
            })
            items = items.concat(page.items)
          }
        }
        setRecords(items)
        setTotal(firstPage.total)
        setError("")
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return
        setError(
          cause instanceof Error
            ? cause.message
            : `Impossible de charger ${domain}.`,
        )
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [
    api,
    domain,
    filtersKey,
    options.allPages,
    options.page,
    options.search,
    refreshKey,
  ])

  useEffect(() => {
    if (domain !== "logs") return
    const timer = window.setInterval(
      () => setRefreshKey((value) => value + 1),
      15_000,
    )
    return () => window.clearInterval(timer)
  }, [domain])

  return {
    records,
    total,
    loading,
    error,
    refresh: () => setRefreshKey((value) => value + 1),
  }
}

function recordData(record: ApiRecord): Record<string, unknown> {
  return typeof record.data === "object" &&
    record.data !== null &&
    !Array.isArray(record.data)
    ? record.data as Record<string, unknown>
    : {}
}

function objectRecord(value: unknown): ApiRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as ApiRecord
    : {}
}

function recordList(value: unknown): ApiRecord[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is ApiRecord =>
          typeof item === "object" && item !== null && !Array.isArray(item),
      )
    : []
}

function isTodayInTimeZone(value: string, timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
  return formatter.format(new Date(value)) === formatter.format(new Date())
}

function recordText(value: unknown, fallback = "—") {
  return typeof value === "string" && value.trim() ? value : fallback
}

type ServiceSnapshot = {
  values: Record<string, ApiRecord>
  errors: Record<string, string>
  loading: boolean
}

function useServiceSnapshot(
  load: (signal: AbortSignal) => Promise<Array<[string, Promise<ApiRecord>]>>,
  t: (key: string) => string,
) {
  const [attempt, setAttempt] = useState(0)
  const [snapshot, setSnapshot] = useState<ServiceSnapshot>({
    values: {},
    errors: {},
    loading: true,
  })

  useEffect(() => {
    const controller = new AbortController()
    setSnapshot({ values: {}, errors: {}, loading: true })
    void load(controller.signal)
      .then(async (requests) => {
        const values: Record<string, ApiRecord> = {}
        const errors: Record<string, string> = {}
        await Promise.all(
          requests.map(async ([key, promise]) => {
            try {
              values[key] = await promise
            } catch (caught) {
              if (!controller.signal.aborted) {
                errors[key] =
                  caught instanceof Error
                    ? caught.message
                    : t("admin.monitoring.dataLoadFailed")
              }
            }
          }),
        )
        if (!controller.signal.aborted)
          setSnapshot({ values, errors, loading: false })
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted)
          setSnapshot({
            values: {},
            errors: {
              global:
                caught instanceof Error
                  ? caught.message
                  : t("admin.monitoring.requestFailed"),
            },
            loading: false,
          })
      })
    return () => controller.abort()
  }, [attempt, load, t])

  return {
    ...snapshot,
    refresh: () => setAttempt((value) => value + 1),
  }
}

function formatBytes(value: unknown, locale: string) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—"
  const units =
    locale === "fr-FR" ? ["Ko", "Mo", "Go", "To"] : ["KB", "MB", "GB", "TB"]
  if (value < 1024) return `${value} ${locale === "fr-FR" ? "o" : "B"}`
  let size = value
  let unit = -1
  do {
    size /= 1024
    unit += 1
  } while (size >= 1024 && unit < units.length - 1)
  return `${size.toLocaleString(locale, { maximumFractionDigits: 1 })} ${units[unit]}`
}

function safeGitHubReleaseUrl(value: unknown) {
  if (typeof value !== "string") return ""
  try {
    const url = new URL(value)
    return url.protocol === "https:" && url.hostname === "github.com"
      ? url.href
      : ""
  } catch {
    return ""
  }
}

function updateDownloadLinks(release: unknown) {
  const value = objectRecord(release)
  const items = Array.isArray(value.downloadLinks)
    ? value.downloadLinks
    : Array.isArray(value.assets)
      ? value.assets
      : []
  return items.flatMap((item) => {
    const asset = objectRecord(item)
    const name = typeof asset.name === "string" ? asset.name : ""
    const url = safeGitHubReleaseUrl(
      typeof asset.url === "string" ? asset.url : asset.browser_download_url,
    )
    return name && url ? [{ name, url }] : []
  })
}

function MonitoringPage({
  mode,
}: {
  mode: "operations" | "storage" | "about"
}) {
  const api = useAdminApi()
  const { t, locale } = useLocale()
  const load = useCallback(
    (signal: AbortSignal) => {
      if (mode === "operations")
        return Promise.resolve([
          ["fleet", api.fleet({ signal })],
          ["sla", api.sla({ signal })],
          ["system", api.systemUsage({ signal })],
          ["clients", api.connectedClients({ signal })],
        ] as Array<[string, Promise<ApiRecord>]>)
      if (mode === "storage")
        return Promise.resolve([
          ["stats", api.storageStats({ signal })],
          ["policy", api.storagePolicy({ signal })],
        ] as Array<[string, Promise<ApiRecord>]>)
      return Promise.resolve([
        ["health", api.health({ signal })],
        ["readiness", api.readiness({ signal })],
        ["capabilities", api.capabilities({ signal })],
      ] as Array<[string, Promise<ApiRecord>]>)
    },
    [api, mode],
  )
  const { values, errors, loading, refresh } = useServiceSnapshot(load, t)
  const pageKey =
    mode === "operations"
      ? "operations"
      : mode === "storage"
        ? "storage"
        : "about"
  const fleet = objectRecord(values.fleet)
  const sla = objectRecord(values.sla)
  const system = objectRecord(values.system)
  const process = objectRecord(system.process)
  const host = objectRecord(system.host)
  const stats = objectRecord(values.stats)
  const policy = objectRecord(values.policy)
  const health = objectRecord(values.health)
  const readiness = objectRecord(values.readiness)
  const capabilityResponse = objectRecord(values.capabilities)
  const capabilities = objectRecord(capabilityResponse.capabilities)
  const clientResponse = objectRecord(values.clients)
  const clients = Array.isArray(clientResponse.records)
    ? clientResponse.records.map(objectRecord)
    : []
  const categories = Array.isArray(stats.categories)
    ? stats.categories.map(objectRecord)
    : []
  const usedBytes =
    typeof stats.usedBytes === "number" ? stats.usedBytes : undefined
  const quotaBytes =
    typeof stats.quotaBytes === "number" ? stats.quotaBytes : undefined
  const storagePercent =
    usedBytes !== undefined && quotaBytes && quotaBytes > 0
      ? Math.min(100, (usedBytes / quotaBytes) * 100)
      : null

  return (
    <>
      <PageHeader
        eyebrow={t(`admin.monitoring.pages.${pageKey}.eyebrow`)}
        title={t(`admin.monitoring.pages.${pageKey}.title`)}
        description={t(`admin.monitoring.pages.${pageKey}.description`)}
        action={
          <Button variant="secondary" onClick={refresh}>
            <RefreshCw aria-hidden="true" /> {t("admin.monitoring.refresh")}
          </Button>
        }
      />
      {Object.entries(errors).map(([key, message]) => (
        <Notice
          key={key}
          tone="danger"
          title={t("admin.monitoring.dataUnavailable")}
        >
          {message}
        </Notice>
      ))}
      {loading ? (
        <EmptyState
          title={t("admin.monitoring.loading")}
          description={t("admin.monitoring.loadingHelp")}
          loading
        />
      ) : mode === "operations" ? (
        <>
          <div className="stats-grid">
            {[
              [t("admin.monitoring.onlineDisplays"), fleet.online],
              [t("admin.monitoring.degraded"), fleet.degraded],
              [t("admin.monitoring.offline"), fleet.offline],
              [t("admin.monitoring.pending"), fleet.pending],
            ].map(([label, value]) => (
              <Card key={String(label)} title={String(label)}>
                <Text className="diagnostic-metric">
                  {recordText(String(value ?? "—"))}
                </Text>
              </Card>
            ))}
          </div>
          <div className="diagnostic-grid">
            <Card title={t("admin.monitoring.observedAvailability")}>
              <Text className="diagnostic-metric">
                <strong>
                  {typeof sla.observedAvailabilityPercent === "number"
                    ? `${sla.observedAvailabilityPercent.toLocaleString(locale, { maximumFractionDigits: 1 })} %`
                    : t("admin.monitoring.noDisplays")}
                </strong>
              </Text>
              <Text>
                {recordText(sla.note, t("admin.monitoring.measureUnavailable"))}
              </Text>
              <Text>
                {t("admin.monitoring.measuredSnapshot")}:{" "}
                {typeof sla.measuredAt === "string"
                  ? new Date(sla.measuredAt).toLocaleString(locale)
                  : "—"}
              </Text>
            </Card>
            <Card title={t("admin.monitoring.serviceResources")}>
              <dl className="detail-list">
                <div>
                  <dt>{t("admin.monitoring.processMemory")}</dt>
                  <dd>{formatBytes(process.rssBytes, locale)}</dd>
                </div>
                <div>
                  <dt>{t("admin.monitoring.heapUsed")}</dt>
                  <dd>{formatBytes(process.heapUsedBytes, locale)}</dd>
                </div>
                <div>
                  <dt>{t("admin.monitoring.systemLoad")}</dt>
                  <dd>
                    {Array.isArray(host.loadAverage)
                      ? host.loadAverage
                          .map((value) => Number(value).toFixed(2))
                          .join(" · ")
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt>{t("admin.monitoring.freeHostMemory")}</dt>
                  <dd>{formatBytes(host.freeMemoryBytes, locale)}</dd>
                </div>
                <div>
                  <dt>{t("admin.monitoring.hostCpu")}</dt>
                  <dd>{recordText(String(host.cpuCount ?? "—"))}</dd>
                </div>
              </dl>
            </Card>
            <Card
              title={t(
                `admin.monitoring.connectedClients.${new Intl.PluralRules(
                  locale,
                ).select(clients.length)}`,
                { count: clients.length },
              )}
            >
              {clients.length ? (
                <div className="data-rows">
                  {clients.map((client) => (
                    <div className="data-row" key={String(client.id)}>
                      <strong>{recordText(client.name)}</strong>
                      <span>
                        {recordText(
                          client.platform,
                          t("admin.monitoring.unknownPlatform"),
                        )}
                      </span>
                      <span>
                        {typeof client.lastHeartbeatAt === "string"
                          ? new Date(client.lastHeartbeatAt).toLocaleString(
                              locale,
                            )
                          : t("admin.monitoring.heartbeatUnavailable")}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title={t("admin.monitoring.noClients")}
                  description={t("admin.monitoring.noClientsHelp")}
                />
              )}
            </Card>
          </div>
        </>
      ) : mode === "storage" ? (
        <div className="diagnostic-grid">
          <Card title={t("admin.monitoring.usage")}>
            <Text className="diagnostic-metric">
              <strong>
                {formatBytes(usedBytes, locale)} /{" "}
                {formatBytes(quotaBytes, locale)}
              </strong>
            </Text>
            {storagePercent !== null ? (
              <progress
                className="storage-progress"
                value={storagePercent}
                max="100"
                aria-label={t("admin.monitoring.storageUsedPercent")}
              />
            ) : (
              <Notice
                tone="warning"
                title={t("admin.monitoring.quotaUndefined")}
              >
                {t("admin.monitoring.quotaUndefinedHelp")}
              </Notice>
            )}
            <Text>
              {storagePercent === null
                ? t("admin.monitoring.storagePercentUnavailable")
                : `${storagePercent.toLocaleString(locale, { maximumFractionDigits: 1 })} % ${t("admin.monitoring.used")}`}
            </Text>
            <dl className="detail-list">
              <div>
                <dt>{t("admin.monitoring.storage")}</dt>
                <dd>{recordText(policy.storage, "local")}</dd>
              </div>
              <div>
                <dt>{t("admin.monitoring.maxUploadSize")}</dt>
                <dd>{formatBytes(policy.maxUploadBytes, locale)}</dd>
              </div>
            </dl>
          </Card>
          <Card title={t("admin.monitoring.byType")}>
            {categories.length ? (
              <div className="data-rows">
                {categories.map((category) => (
                  <div
                    className="data-row"
                    key={recordText(category.mime, "inconnu")}
                  >
                    <strong>
                      {recordText(
                        category.mime,
                        t("admin.monitoring.unknownType"),
                      )}
                    </strong>
                    <span>{formatBytes(Number(category.bytes), locale)}</span>
                    <span>
                      {t(
                        `admin.monitoring.mediaCount.${new Intl.PluralRules(
                          locale,
                        ).select(Number(category.count ?? 0))}`,
                        {
                          count: recordText(String(category.count ?? "0")),
                        },
                      )}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                title={t("admin.monitoring.noMedia")}
                description={t("admin.monitoring.noMediaHelp")}
              />
            )}
          </Card>
        </div>
      ) : (
        <div className="diagnostic-grid">
          <Card title={t("admin.monitoring.apiService")}>
            <dl className="detail-list">
              <div>
                <dt>{t("admin.monitoring.status")}</dt>
                <dd>
                  {health.ok === true
                    ? t("admin.monitoring.available")
                    : t("common.unavailable")}
                </dd>
              </div>
              <div>
                <dt>{t("admin.monitoring.service")}</dt>
                <dd>{recordText(health.service)}</dd>
              </div>
              <div>
                <dt>{t("admin.monitoring.version")}</dt>
                <dd>{recordText(health.version)}</dd>
              </div>
              <div>
                <dt>{t("admin.monitoring.checkedAt")}</dt>
                <dd>
                  {typeof health.time === "string"
                    ? new Date(health.time).toLocaleString(locale)
                    : "—"}
                </dd>
              </div>
            </dl>
          </Card>
          <Card title={t("admin.monitoring.readiness")}>
            <dl className="detail-list">
              <div>
                <dt>{t("admin.monitoring.apiReady")}</dt>
                <dd>
                  {readiness.ready === true
                    ? t("common.yes")
                    : readiness.ready === false
                      ? t("common.no")
                      : t("admin.monitoring.unknown")}
                </dd>
              </div>
              <div>
                <dt>{t("admin.monitoring.database")}</dt>
                <dd>
                  {readiness.database === true
                    ? t("admin.monitoring.available")
                    : readiness.database === false
                      ? t("common.unavailable")
                      : t("admin.monitoring.unknown")}
                </dd>
              </div>
              <div>
                <dt>{t("admin.monitoring.storageDirectory")}</dt>
                <dd>
                  {readiness.storage === true
                    ? t("admin.monitoring.available")
                    : readiness.storage === false
                      ? t("common.unavailable")
                      : t("admin.monitoring.unknown")}
                </dd>
              </div>
            </dl>
          </Card>
          <Card title={t("admin.monitoring.capabilities")}>
            <dl className="detail-list">
              {Object.entries(capabilities).map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>
                    {value === true
                      ? t("admin.monitoring.available")
                      : value === false
                        ? t("admin.settings.manifestStatus.unconfigured")
                        : t("admin.monitoring.unknownStatus")}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>
      )}
    </>
  )
}

function ApiEmpty({ noun, onCreate }: ApiEmptyProps) {
  const { t } = useLocale()
  return (
    <EmptyState
      title={t("admin.monitoring.noData")}
      description={t("admin.monitoring.noDataHelp", { noun })}
      action={
        onCreate ? (
          <Button variant="secondary" onClick={onCreate}>
            {t("admin.monitoring.prepareCreate")}
          </Button>
        ) : undefined
      }
    />
  )
}

function DashboardPage() {
  const api = useAdminApi()
  const { t, locale } = useLocale()
  const canPairScreen = usePermission("screens:write")
  const canWriteMeetings = usePermission("meetings:write")
  const canPublishContent = usePermission("assets:write")
  const formatCount = (value: unknown) => {
    const count = formatDashboardCount(value)
    return typeof count === "number" ? formatNumber(locale, count) : count
  }
  const dailyRange = useMemo(() => {
    const today = new Date()
    const from = new Date(today)
    from.setHours(0, 0, 0, 0)
    const to = new Date(today)
    to.setHours(23, 59, 59, 999)
    return { from: from.toISOString(), to: to.toISOString() }
  }, [])
  const screens = useResourceList("screens")
  const meetings = useResourceList("meetings", {
    filters: dailyRange,
  })
  const [fleet, setFleet] = useState<ApiRecord | null>(null)
  const [fleetError, setFleetError] = useState("")
  useEffect(() => {
    const controller = new AbortController()
    api
      .fleet({ signal: controller.signal })
      .then(setFleet)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setFleetError(
            cause instanceof Error
              ? cause.message
              : t("admin.dashboard.fleetLoadFailed"),
          )
        }
      })
    return () => controller.abort()
  }, [api, t])
  const loading =
    screens.loading ||
    meetings.loading ||
    (!fleet && !fleetError)
  const errors = [screens, meetings]
    .map((result) => result.error)
    .filter(Boolean)
  if (fleetError) errors.push(fleetError)
  return (
    <>
      <PageHeader
        eyebrow={t("admin.dashboard.eyebrow")}
        title={t("admin.dashboard.title")}
        description={t("admin.dashboard.description")}
        action={
          canPairScreen ? (
            <NavLink
              className="button button--primary"
              to="/screens/pair"
              data-tour="pair-player-entry"
            >
              {t("admin.dashboard.pairPlayer")}
            </NavLink>
          ) : undefined
        }
      />
      {errors.map((error) => (
        <Notice
          key={error}
          tone="warning"
          title={t("admin.dashboard.partialData")}
        >
          {error}
        </Notice>
      ))}
      <div className="stats-grid">
        {[
          {
            label: t("admin.dashboard.online"),
            count: fleet ? formatCount(fleet.online) : "—",
            tone: "success" as const,
          },
          {
            label: t("admin.dashboard.offline"),
            count: fleet ? formatCount(fleet.offline) : "—",
            tone: "danger" as const,
          },
          {
            label: t("admin.dashboard.pending"),
            count: fleet ? formatCount(fleet.pending) : "—",
            tone: "warning" as const,
          },
          {
            label: t("admin.dashboard.eventsToday"),
            count: meetings.error ? "—" : meetings.total,
            tone: "neutral" as const,
          },
        ].map((stat) => (
          <Card key={stat.label} className="stat-card">
            <Text>{stat.label}</Text>
            {loading ? (
              <div className="skeleton skeleton--number" role="status" />
            ) : (
              <Text as="span" className="stat-card__number">
                {stat.count}
              </Text>
            )}
          </Card>
        ))}
      </div>
      <div className="dashboard-grid">
        <Card
          title={t("admin.dashboard.upcomingEvents")}
          className="dashboard-grid__main"
        >
          {meetings.loading ? (
            <EmptyState
              title={t("admin.dashboard.loadingEvents")}
              description={t("admin.dashboard.loadingFromApi")}
              loading
            />
          ) : meetings.error ? (
            <EmptyState
              title={t("admin.dashboard.eventsUnavailable")}
              description={t("admin.dashboard.eventsLoadFailed")}
            />
          ) : meetings.records.length ? (
            <div className="dashboard-record-list">
              {meetings.records.slice(0, 5).map((record) => (
                <div className="dashboard-record" key={String(record.id)}>
                  <Text as="span" className="data-record__title">
                    {recordText(
                      record.name,
                      recordText(
                        recordData(record).title,
                        t("admin.dashboard.event"),
                      ),
                    )}
                  </Text>
                  <Text>
                    {recordData(record).startsAt
                      ? new Date(
                          String(recordData(record).startsAt),
                        ).toLocaleString(locale)
                      : t("admin.dashboard.timeNotSet")}
                  </Text>
                </div>
              ))}
              <NavLink to="/calendar">
                {t("admin.dashboard.openCalendar")}
              </NavLink>
            </div>
          ) : (
            <EmptyState
              title={t("admin.dashboard.noEventsToday")}
              description={t("admin.dashboard.noEventsTodayHelp")}
            />
          )}
        </Card>
        <Card title={t("admin.dashboard.screenOperations")}>
          {screens.loading ? (
            <EmptyState
              title={t("admin.dashboard.loadingScreens")}
              description={t("admin.dashboard.loadingFromApi")}
              loading
            />
          ) : screens.error ? (
            <EmptyState
              title={t("admin.dashboard.screensUnavailable")}
              description={t("admin.dashboard.screensLoadFailed")}
            />
          ) : screens.records.length ? (
            <div className="dashboard-record-list">
              {screens.records.slice(0, 5).map((record) => {
                const data = recordData(record)
                const rawStatus =
                  typeof data.status === "string"
                    ? data.status
                    : record.online === true
                      ? "online"
                      : record.online === false
                        ? "offline"
                        : ""
                const normalizedStatus = rawStatus.toLowerCase()
                const status =
                  normalizedStatus === "online"
                    ? t("admin.dashboard.online")
                    : normalizedStatus === "offline"
                      ? t("admin.dashboard.offline")
                      : normalizedStatus === "pending"
                        ? t("admin.dashboard.pending")
                        : rawStatus || t("admin.dashboard.statusUnknown")
                return (
                  <div className="dashboard-record" key={String(record.id)}>
                    <Text as="span" className="data-record__title">
                      {recordText(
                        record.name,
                        recordText(record.displayName, String(record.id)),
                      )}
                    </Text>
                    <Badge
                      tone={
                        normalizedStatus === "online"
                          ? "success"
                          : normalizedStatus === "offline"
                            ? "danger"
                            : "neutral"
                      }
                    >
                      {status}
                    </Badge>
                  </div>
                )
              })}
              <NavLink to="/screens">
                {t("admin.dashboard.showAllScreens")}
              </NavLink>
            </div>
          ) : (
            <EmptyState
              title={t("admin.dashboard.noScreens")}
              description={t("admin.dashboard.noScreensHelp")}
            />
          )}
        </Card>
        <Card title={t("admin.dashboard.quickActions")}>
          <div className="quick-actions">
            {canPublishContent ? (
              <NavLink to="/content">
                {t("admin.dashboard.quickContent")}
              </NavLink>
            ) : null}
            {canWriteMeetings ? (
              <NavLink to="/calendar">
                {t("admin.dashboard.createEvent")}
              </NavLink>
            ) : null}
            {canPairScreen ? (
              <NavLink to="/screens/pair">
                {t("admin.dashboard.pairPlayer")}
              </NavLink>
            ) : null}
          </div>
        </Card>
      </div>
    </>
  )
}

function ScreensPage() {
  const api = useAdminApi()
  const { locale, t } = useLocale()
  const navigate = useNavigate()
  const canWrite = usePermission("screens:write")
  const [search, setSearch] = useState("")
  const [status, setStatus] = useState("")
  const [roomId, setRoomId] = useState("")
  const [rooms, setRooms] = useState<ApiRecord[]>([])
  const [roomError, setRoomError] = useState("")
  const [roomsLoading, setRoomsLoading] = useState(true)
  const [transferInstances, setTransferInstances] = useState<ApiRecord[]>([])
  const [transferScreenRecord, setTransferScreenRecord] =
    useState<ApiRecord | null>(null)
  const [transferTarget, setTransferTarget] = useState("")
  const [transferPending, setTransferPending] = useState("")
  const [transferError, setTransferError] = useState("")
  const [transferSuccess, setTransferSuccess] = useState("")
  const [deleteScreenRecord, setDeleteScreenRecord] =
    useState<ApiRecord | null>(null)
  const [deletePending, setDeletePending] = useState(false)
  const [deleteError, setDeleteError] = useState("")
  const [deleteSuccess, setDeleteSuccess] = useState("")
  const [page, setPage] = useState(1)
  const pageSize = 50
  useEffect(() => {
    const controller = new AbortController()
    api
      .query("rooms", { signal: controller.signal })
      .then((result) => {
        setRooms(result.items)
        setRoomsLoading(false)
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setRoomError(
            cause instanceof Error
              ? cause.message
              : t("admin.screens.roomsLoadFailed"),
          )
          setRoomsLoading(false)
        }
      })
    return () => controller.abort()
  }, [api, t])
  useEffect(() => {
    if (!canWrite) return
    const controller = new AbortController()
    api
      .instances({ signal: controller.signal })
      .then(setTransferInstances)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setTransferError(
            cause instanceof Error
              ? cause.message
              : t("admin.screens.instancesLoadFailed"),
          )
        }
      })
    return () => controller.abort()
  }, [api, canWrite, t])
  const targetInstances = transferInstances.filter(
    (instance) => instance.active !== true && instance.role === "admin",
  )
  const canTransfer =
    canWrite &&
    transferInstances.some(
      (instance) => instance.active === true && instance.role === "admin",
    )
  const transferScreen = async () => {
    const screenId = String(transferScreenRecord?.id || "")
    const targetInstanceId = transferTarget
    const target = targetInstances.find(
      (instance) => instance.id === targetInstanceId,
    )
    if (!canTransfer || !screenId || !target || transferPending) return
    setTransferError("")
    setTransferSuccess("")
    setTransferPending(screenId)
    try {
      await transferScreenToInstance(api, screenId, targetInstanceId, refresh)
      setTransferSuccess(
        t("admin.screens.transferSuccess", {
          instance: String(target.name || target.id),
        }),
      )
      setTransferScreenRecord(null)
    } catch (cause) {
      setTransferError(
        cause instanceof Error
          ? cause.message
          : t("admin.screens.transferFailed"),
      )
    } finally {
      setTransferPending("")
    }
  }
  const deleteScreen = async () => {
    const screenId = String(deleteScreenRecord?.id || "")
    if (!canWrite || !screenId || deletePending) return
    setDeleteError("")
    setDeleteSuccess("")
    setDeletePending(true)
    try {
      await deleteScreenFromInstance(api, screenId, refresh)
      setDeleteScreenRecord(null)
      setDeleteSuccess(
        t("admin.screens.deleteSuccess", {
          name: recordText(
            deleteScreenRecord?.name,
            t("admin.screens.thisDisplay"),
          ),
        }),
      )
    } catch (cause) {
      setDeleteError(
        cause instanceof Error
          ? cause.message
          : t("admin.screenDetail.deleteFailed"),
      )
    } finally {
      setDeletePending(false)
    }
  }
  const { records, total, loading, error, refresh } = useResourceList(
    "screens",
    {
      search,
      page,
      filters: {
        ...(status ? { status } : {}),
        ...(roomId ? { roomId } : {}),
      },
    },
  )
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  return (
    <>
      <PageHeader
        eyebrow={t("admin.screens.eyebrow")}
        title={t("admin.screens.title")}
        description={t("admin.screens.description")}
        action={
          canWrite ? (
            <Button
              variant="primary"
              icon={<Plus aria-hidden="true" />}
              onClick={() => navigate("/screens/pair")}
            >
              {t("admin.screens.pairPlayer")}
            </Button>
          ) : undefined
        }
      />
      <div className="filter-bar filter-bar--search">
        <Field label={t("admin.screens.search")}>
          <div className="control-with-icon">
            <Search aria-hidden="true" />
            <Input
              data-tour="screens-search"
              value={search}
              onChange={(event) => {
                setPage(1)
                setSearch(event.target.value)
              }}
              placeholder={t("admin.screens.searchPlaceholder")}
            />
          </div>
        </Field>
        <Field label={t("admin.screens.status")}>
          <Select
            value={status}
            onChange={(event) => {
              setPage(1)
              setStatus(event.target.value)
            }}
          >
            <option value="">{t("admin.screens.allStatuses")}</option>
            <option value="online">{t("electron.online")}</option>
            <option value="degraded">{t("electron.degraded")}</option>
            <option value="offline">{t("electron.offline")}</option>
            <option value="pending">{t("electron.pending")}</option>
          </Select>
        </Field>
        <Field label={t("admin.screens.room")}>
          <Select
            value={roomId}
            disabled={roomsLoading || Boolean(roomError)}
            onChange={(event) => {
              setPage(1)
              setRoomId(event.target.value)
            }}
          >
            <option value="">
              {roomsLoading
                ? t("admin.screens.loadingRooms")
                : roomError
                  ? t("admin.screens.roomFilterUnavailable")
                  : t("admin.screens.allRooms")}
            </option>
            {rooms.map((room) => (
              <option key={String(room.id)} value={String(room.id)}>
                {String(room.name || room.number || room.id)}
              </option>
            ))}
          </Select>
        </Field>
        <Button
          variant="secondary"
          data-tour="screens-refresh"
          onClick={refresh}
        >
          {t("admin.screens.refresh")}
        </Button>
      </div>
      {roomError ? (
        <Notice tone="warning" title={t("admin.screens.roomFilterUnavailable")}>
          {roomError}
        </Notice>
      ) : null}
      {transferError ? (
        <Notice tone="danger" title={t("admin.screens.transferUnavailable")}>
          {transferError}
        </Notice>
      ) : null}
      {transferSuccess ? (
        <Notice tone="success" title={t("admin.screens.transferred")}>
          {transferSuccess}
        </Notice>
      ) : null}
      {deleteSuccess ? (
        <Notice tone="success" title={t("admin.screens.deleted")}>
          {deleteSuccess}
        </Notice>
      ) : null}
      <Card>
        <div className="table-head table-head--screens">
          <span>{t("admin.screens.displayLocation")}</span>
          <span>{t("admin.screens.layout")}</span>
          <span>{t("admin.screens.format")}</span>
          <span>{t("admin.screens.heartbeat")}</span>
          <span>{t("admin.screens.status")}</span>
          <span>{t("admin.screens.action")}</span>
        </div>
        {error ? (
          <Notice tone="danger" title={t("admin.screens.unavailable")}>
            {error}
          </Notice>
        ) : null}
        {loading ? (
          <EmptyState
            title={t("admin.screens.loading")}
            description={t("admin.screens.loadingHelp")}
            loading
          />
        ) : records.length ? (
          <div className="data-rows">
            {records.map((screen) => {
              const data = recordData(screen)
              const status = recordText(data.status, "pending")
              return (
                <div
                  className="data-row data-row--screens"
                  key={String(screen.id)}
                >
                  <span data-label={t("admin.screens.displayLocation")}>
                        <span className="screen-platform">
                          {recordText(data.platform) ? (
                            <PlatformMark
                              platform={recordText(data.platform)}
                              label={platformLabel(recordText(data.platform), t)}
                            />
                          ) : null}
                          {recordText(screen.name)}
                        </span>
                  </span>
                  <span data-label={t("admin.screens.layout")}>
                    {recordText(
                      data.layoutName || data.layoutId || data.currentLayoutId,
                    )}
                  </span>
                  <span data-label={t("admin.screens.format")}>
                    {recordText(data.format)}
                  </span>
                  <span data-label={t("admin.screens.heartbeat")}>
                    {data.lastHeartbeatAt
                      ? new Date(String(data.lastHeartbeatAt)).toLocaleString(
                          locale,
                        )
                      : t("common.never")}
                  </span>
                  <span data-label={t("admin.screens.status")}>
                    <Badge
                      tone={
                        status === "online"
                          ? "success"
                          : status === "offline"
                            ? "danger"
                            : "warning"
                      }
                    >
                      {t(`admin.screens.statusValues.${status}`)}
                    </Badge>
                  </span>
                  <span data-label={t("admin.screens.action")}>
                    <ScreenRowActions
                      screenId={String(screen.id)}
                      detailsLabel={t("admin.screens.detailsAction", {
                        name: recordText(
                          screen.name,
                          t("admin.screens.thisDisplay"),
                        ),
                      })}
                      transferLabel={t("admin.screens.transferAction", {
                        name: recordText(
                          screen.name,
                          t("admin.screens.thisDisplay"),
                        ),
                      })}
                      deleteLabel={t("admin.screens.deleteAction", {
                        name: recordText(
                          screen.name,
                          t("admin.screens.thisDisplay"),
                        ),
                      })}
                      canWrite={canWrite}
                      canTransfer={
                        canTransfer &&
                        targetInstances.length > 0 &&
                        !transferPending
                      }
                      deletePending={deletePending}
                      onTransfer={() => {
                        setTransferError("")
                        setTransferSuccess("")
                        setTransferTarget("")
                        setTransferScreenRecord(screen)
                      }}
                      onDelete={() => {
                        setDeleteError("")
                        setDeleteSuccess("")
                        setDeleteScreenRecord(screen)
                      }}
                    />
                  </span>
                </div>
              )
            })}
          </div>
        ) : (
          <EmptyState
            title={t("admin.screens.noDisplays")}
            description={t("admin.screens.noDisplaysHelp", {
              count: formatNumber(locale, total),
              displays: plural(locale, total, {
                one: t("admin.screens.displayOne"),
                other: t("admin.screens.displayOther"),
              }),
            })}
            action={
              canWrite ? (
                <Button
                  variant="secondary"
                  onClick={() => navigate("/screens/pair")}
                >
                  {t("admin.screens.pairPlayer")}
                </Button>
              ) : undefined
            }
          />
        )}
        {pageCount > 1 ? (
          <div className="button-row pagination-row">
            <Button
              variant="secondary"
              disabled={page <= 1 || loading}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              {t("admin.roomUsage.previous")}
            </Button>
            <Text>
              {t("admin.screens.pagination", {
                current: formatNumber(locale, page),
                total: formatNumber(locale, pageCount),
                count: formatNumber(locale, total),
                displays: plural(locale, total, {
                  one: t("admin.screens.displayOne"),
                  other: t("admin.screens.displayOther"),
                }),
              })}
            </Text>
            <Button
              variant="secondary"
              disabled={page >= pageCount || loading}
              onClick={() =>
                setPage((current) => Math.min(pageCount, current + 1))
              }
            >
              {t("admin.roomUsage.next")}
            </Button>
          </div>
        ) : null}
      </Card>
      {transferScreenRecord ? (
        <ScreenTransferDialog
          screenName={recordText(
            transferScreenRecord.name,
            t("admin.screens.thisDisplay"),
          )}
          targetInstances={targetInstances}
          targetInstanceId={transferTarget}
          pending={Boolean(transferPending)}
          error={transferError}
          onTargetChange={setTransferTarget}
          onConfirm={() => void transferScreen()}
          onClose={() => {
            if (!transferPending) setTransferScreenRecord(null)
          }}
        />
      ) : null}
      {deleteScreenRecord ? (
        <ScreenDeleteDialog
          screenName={recordText(
            deleteScreenRecord.name,
            t("admin.screens.thisDisplay"),
          )}
          pending={deletePending}
          error={deleteError}
          onConfirm={() => void deleteScreen()}
          onClose={() => {
            if (!deletePending) setDeleteScreenRecord(null)
          }}
        />
      ) : null}
    </>
  )
}

function RoomsPage() {
  const api = useAdminApi()
  const { t } = useLocale()
  const { confirm } = useDialogs()
  const canWrite = usePermission("rooms:write")
  const [search, setSearch] = useState("")
  const [creating, setCreating] = useState(false)
  const [wizardStep, setWizardStep] = useState(0)
  const [name, setName] = useState("")
  const [number, setNumber] = useState("")
  const [location, setLocation] = useState("")
  const [editingId, setEditingId] = useState("")
  const [editDraft, setEditDraft] = useState({
    name: "",
    number: "",
    location: "",
  })
  const [editError, setEditError] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")
  const {
    records,
    loading,
    refresh,
    error: loadError,
  } = useResourceList("rooms", { search })

  function resetWizard() {
    setCreating(false)
    setWizardStep(0)
    setName("")
    setNumber("")
    setLocation("")
    setError("")
  }

  async function closeWizard() {
    if (saving) return
    if (
      (name || number || location) &&
      !(await confirm(t("admin.rooms.confirmDiscardCreate")))
    )
      return
    resetWizard()
  }

  async function saveRoom(event: FormEvent) {
    event.preventDefault()
    if (!canWrite) return
    if (wizardStep < 2) {
      setWizardStep((step) => step + 1)
      return
    }
    if (!name.trim() || !number.trim()) {
      setError(t("admin.rooms.nameNumberRequired"))
      setWizardStep(0)
      return
    }
    setSaving(true)
    setError("")
    setSuccess("")
    try {
      const payload = {
        name: name.trim(),
        number: number.trim(),
        location: location.trim(),
      }
      await api.create("rooms", payload)
      setSuccess(t("admin.rooms.created"))
      resetWizard()
      refresh()
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t("admin.rooms.saveFailed"),
      )
    } finally {
      setSaving(false)
    }
  }

  function roomEditIsDirty(room: ApiRecord) {
    const data = recordData(room)
    return (
      editDraft.name !== String(room.name || "") ||
      editDraft.number !== String(data.number || "") ||
      editDraft.location !== String(data.location || "")
    )
  }

  async function beginEdit(room: ApiRecord) {
    if (!canWrite) return
    const currentRoom = records.find(
      (record) => String(record.id) === editingId,
    )
    if (
      currentRoom &&
      roomEditIsDirty(currentRoom) &&
      !(await confirm(t("admin.rooms.confirmDiscardChanges")))
    )
      return
    const data = recordData(room)
    setEditingId(String(room.id))
    setEditDraft({
      name: String(room.name || ""),
      number: String(data.number || ""),
      location: String(data.location || ""),
    })
    setEditError("")
  }

  async function cancelEdit(room: ApiRecord) {
    if (
      roomEditIsDirty(room) &&
      !(await confirm(t("admin.rooms.confirmCancelChanges")))
    )
      return
    setEditingId("")
    setEditError("")
  }

  async function saveInlineRoom(room: ApiRecord) {
    if (!canWrite) return
    const name = editDraft.name.trim()
    const number = editDraft.number.trim()
    if (!name || !number) {
      setEditError(t("admin.rooms.nameNumberRequired"))
      return
    }
    setSaving(true)
    setEditError("")
    setError("")
    try {
      const data = recordData(room)
      await api.update("rooms", String(room.id), {
        name,
        number,
        location: editDraft.location.trim(),
        groupIds: Array.isArray(data.groupIds) ? data.groupIds : [],
      })
      setSuccess(t("admin.rooms.updated"))
      setEditingId("")
      refresh()
    } catch (cause) {
      setEditError(
        cause instanceof Error ? cause.message : t("admin.rooms.saveFailed"),
      )
    } finally {
      setSaving(false)
    }
  }

  async function deleteRoom(room: ApiRecord) {
    if (!canWrite) return
    const roomName = recordText(room.name, "cette salle")
    if (!(await confirm(t("admin.rooms.confirmDelete", { name: roomName }))))
      return
    setError("")
    setSuccess("")
    try {
      await api.remove("rooms", String(room.id))
      setSuccess(t("admin.rooms.deleted"))
      refresh()
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t("admin.rooms.deleteFailed"),
      )
    }
  }

  return (
    <>
      <PageHeader
        eyebrow={t("admin.rooms.eyebrow")}
        title={t("admin.rooms.title")}
        description={t("admin.rooms.description")}
        action={
          canWrite ? (
            <Button
              variant="primary"
              icon={<Plus aria-hidden="true" />}
              onClick={() => {
                setName("")
                setNumber("")
                setLocation("")
                setWizardStep(0)
                setError("")
                setCreating(true)
              }}
              data-tour="room-create-entry"
            >
              {t("admin.rooms.create")}
            </Button>
          ) : undefined
        }
      />
      {error ? (
        <Notice tone="danger" title={t("admin.calendar.operationFailed")}>
          {error}
        </Notice>
      ) : null}
      {loadError ? (
        <Notice tone="danger" title={t("admin.rooms.loadFailed")}>
          {loadError}
        </Notice>
      ) : null}
      {success ? (
        <Notice tone="success" title={t("admin.rooms.done")}>
          {success}
        </Notice>
      ) : null}
      <div className="filter-bar filter-bar--search">
        <Field label={t("admin.rooms.search")}>
          <Input
            data-tour="rooms-search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("admin.rooms.searchPlaceholder")}
          />
        </Field>
        <Button variant="secondary" onClick={refresh}>
          {t("admin.screens.refresh")}
        </Button>
      </div>
      <Card>
        <div className="table-head table-head--rooms">
          <span>{t("admin.rooms.room")}</span>
          <span>{t("admin.rooms.number")}</span>
          <span>{t("admin.rooms.location")}</span>
          <span>{t("admin.rooms.group")}</span>
          <span>{t("admin.rooms.relatedEvents")}</span>
          <span>{t("admin.screens.action")}</span>
        </div>
        {loading ? (
          <EmptyState
            title={t("admin.rooms.loading")}
            description={t("admin.rooms.loadingHelp")}
            loading
          />
        ) : records.length ? (
          <div className="data-rows">
            {records.map((room) => {
              const data = recordData(room)
              const isEditing = editingId === String(room.id)
              return (
                <div className="data-row data-row--rooms" key={String(room.id)}>
                  {canWrite && isEditing ? (
                    <>
                      <Input
                        aria-label={t("admin.rooms.roomName")}
                        required
                        maxLength={180}
                        value={editDraft.name}
                        onChange={(event) =>
                          setEditDraft((draft) => ({
                            ...draft,
                            name: event.target.value,
                          }))
                        }
                      />
                      <Input
                        aria-label={t("admin.rooms.number")}
                        required
                        maxLength={80}
                        value={editDraft.number}
                        onChange={(event) =>
                          setEditDraft((draft) => ({
                            ...draft,
                            number: event.target.value,
                          }))
                        }
                      />
                      <Input
                        aria-label={t("admin.rooms.location")}
                        maxLength={240}
                        value={editDraft.location}
                        onChange={(event) =>
                          setEditDraft((draft) => ({
                            ...draft,
                            location: event.target.value,
                          }))
                        }
                      />
                    </>
                  ) : canWrite ? (
                    <>
                      <span data-label={t("admin.rooms.room")}>
                        {recordText(room.name)}
                      </span>
                      <span data-label={t("admin.rooms.number")}>
                        {recordText(data.number)}
                      </span>
                      <span data-label={t("admin.rooms.location")}>
                        {recordText(data.location)}
                      </span>
                    </>
                  ) : null}
                  <span data-label={t("admin.rooms.groups")}>
                    {Array.isArray(data.groupIds) ? data.groupIds.length : 0}
                  </span>
                  <span data-label={t("admin.rooms.relatedEvents")}>—</span>
                  <span className="room-row-actions">
                    {isEditing ? (
                      <>
                        <IconButton
                          label={t("admin.rooms.saveRoom", {
                            name: recordText(room.name),
                          })}
                          disabled={saving}
                          onClick={() => void saveInlineRoom(room)}
                        >
                          <Check aria-hidden="true" />
                        </IconButton>
                        <IconButton
                          label={t("admin.rooms.cancelChanges", {
                            name: recordText(room.name),
                          })}
                          disabled={saving}
                          onClick={() => cancelEdit(room)}
                        >
                          <X aria-hidden="true" />
                        </IconButton>
                      </>
                    ) : (
                      <>
                        <IconButton
                          label={t("admin.rooms.editRoom", {
                            name: recordText(room.name),
                          })}
                          onClick={() => beginEdit(room)}
                        >
                          <Pencil aria-hidden="true" />
                        </IconButton>
                        <IconButton
                          label={t("admin.rooms.deleteRoom", {
                            name: recordText(room.name),
                          })}
                          className="icon-button--danger"
                          onClick={() => void deleteRoom(room)}
                        >
                          <Trash2 aria-hidden="true" />
                        </IconButton>
                      </>
                    )}
                  </span>
                  {isEditing && editError ? (
                    <span className="room-inline-error" role="alert">
                      {editError}
                    </span>
                  ) : null}
                </div>
              )
            })}
          </div>
        ) : (
          <EmptyState
            title={t("admin.rooms.noRooms")}
            description={t("admin.rooms.noRoomsHelp")}
          />
        )}
      </Card>
      {creating && canWrite ? (
        <Modal title={t("admin.rooms.create")} onClose={closeWizard}>
          <div
            className="wizard-steps"
            aria-label={t("admin.rooms.creationSteps")}
          >
            {[
              t("admin.rooms.identification"),
              t("admin.rooms.locationStep"),
              t("admin.rooms.review"),
            ].map((label, index) => (
              <div
                className={`wizard-step ${
                  index === wizardStep
                    ? "is-current"
                    : index < wizardStep
                      ? "is-complete"
                      : ""
                }`}
                key={label}
              >
                <span>{index + 1}</span>
                {label}
              </div>
            ))}
          </div>
          <form className="wizard-body form-grid" onSubmit={saveRoom}>
            {wizardStep === 0 ? (
              <>
                <Text as="h3">{t("admin.rooms.identifySpace")}</Text>
                <Field label={t("admin.rooms.roomName")}>
                  <Input
                    autoFocus
                    required
                    maxLength={180}
                    data-tour="room-create-form"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder={t("admin.rooms.exampleRoomName")}
                  />
                </Field>
                <Field label={t("admin.rooms.number")}>
                  <Input
                    required
                    maxLength={80}
                    value={number}
                    onChange={(event) => setNumber(event.target.value)}
                    placeholder={t("admin.rooms.exampleRoomNumber")}
                  />
                </Field>
              </>
            ) : wizardStep === 1 ? (
              <>
                <Text as="h3">{t("admin.rooms.addLocation")}</Text>
                <Text>{t("admin.rooms.locationHelp")}</Text>
                <Field label={t("admin.rooms.buildingOrZone")}>
                  <Input
                    autoFocus
                    maxLength={240}
                    value={location}
                    onChange={(event) => setLocation(event.target.value)}
                    placeholder={t("admin.rooms.exampleLocation")}
                  />
                </Field>
              </>
            ) : (
              <>
                <Text as="h3">{t("admin.rooms.reviewInformation")}</Text>
                <dl className="room-review">
                  <div>
                    <dt>{t("admin.rooms.room")}</dt>
                    <dd>{name || "—"}</dd>
                  </div>
                  <div>
                    <dt>{t("admin.rooms.number")}</dt>
                    <dd>{number || "—"}</dd>
                  </div>
                  <div>
                    <dt>{t("admin.rooms.location")}</dt>
                    <dd>{location || t("admin.rooms.notProvided")}</dd>
                  </div>
                </dl>
              </>
            )}
            {error ? (
              <Notice tone="danger" title={t("admin.rooms.createFailed")}>
                {error}
              </Notice>
            ) : null}
            <div className="wizard-actions">
              <Button variant="ghost" disabled={saving} onClick={closeWizard}>
                {t("common.cancel")}
              </Button>
              {wizardStep > 0 ? (
                <Button
                  variant="secondary"
                  onClick={() => setWizardStep((step) => step - 1)}
                >
                  {t("admin.roomUsage.previous")}
                </Button>
              ) : null}
              <Button variant="primary" type="submit" disabled={saving}>
                {saving
                  ? t("admin.canvas.saving")
                  : wizardStep === 2
                    ? t("admin.rooms.create")
                    : t("common.continue")}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </>
  )
}

function localDateValue(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

function dateFilterValue(value: string, exclusiveEnd = false) {
  const date = new Date(`${value}T00:00:00`)
  if (exclusiveEnd) date.setDate(date.getDate() + 1)
  return date.toISOString()
}

function startOfWeek(date: Date) {
  const start = new Date(date)
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  return start
}

function rangeForCalendar(view: string, selectedDate: string, timeZone: string) {
  const selected = new Date(`${selectedDate}T12:00:00`)
  if (Number.isNaN(selected.getTime())) return { from: "", to: "" }
  const from =
    view === "month"
      ? startOfWeek(new Date(selected.getFullYear(), selected.getMonth(), 1))
      : view === "list"
        ? new Date(selected.getFullYear(), selected.getMonth(), 1)
        : view === "week"
          ? startOfWeek(selected)
          : new Date(
              selected.getFullYear(),
              selected.getMonth(),
              selected.getDate(),
            )
  const to =
    view === "month"
      ? new Date(from.getFullYear(), from.getMonth(), from.getDate() + 42)
      : view === "list"
        ? new Date(from.getFullYear(), from.getMonth() + 1, 1)
        : view === "week"
          ? new Date(from.getFullYear(), from.getMonth(), from.getDate() + 7)
          : new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1)
  return {
    from: startOfDateInTimeZone(localDateValue(from), timeZone),
    to: startOfDateInTimeZone(localDateValue(to), timeZone),
  }
}

function CalendarPage() {
  const api = useAdminApi()
  const { locale, t } = useLocale()
  const { confirm } = useDialogs()
  const canWrite = usePermission("meetings:write")
  const [view, setView] = useState("list")
  const [selectedDate, setSelectedDate] = useState(() =>
    dateTimeInputInTimeZone(
      new Date().toISOString(),
      Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    ).slice(0, 10),
  )
  const [roomId, setRoomId] = useState("")
  const [listFrom, setListFrom] = useState("")
  const [listTo, setListTo] = useState("")
  const [listSort, setListSort] = useState<"asc" | "desc">("asc")
  const [rooms, setRooms] = useState<ApiRecord[]>([])
  const [creating, setCreating] = useState(false)
  const [wizardStep, setWizardStep] = useState(0)
  const [editing, setEditing] = useState<ApiRecord | null>(null)
  const [selectedOccurrence, setSelectedOccurrence] =
    useState<ApiRecord | null>(null)
  const [editingOccurrenceStart, setEditingOccurrenceStart] = useState<
    string | null
  >(null)
  const [title, setTitle] = useState("")
  const [eventRoomId, setEventRoomId] = useState("")
  const [displayOnScreens, setDisplayOnScreens] = useState(true)
  const [organizerNoShow, setOrganizerNoShow] = useState(false)
  const [startsAt, setStartsAt] = useState("")
  const [endsAt, setEndsAt] = useState("")
  const [calendarTimeZone, setCalendarTimeZone] = useState(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  )
  const [calendarTimeZoneLoaded, setCalendarTimeZoneLoaded] = useState(false)
  const [repeatFrequency, setRepeatFrequency] =
    useState<"none" | "daily" | "weekly" | "monthly" | "yearly">("none")
  const [repeatInterval, setRepeatInterval] = useState("1")
  const [repeatWeekdays, setRepeatWeekdays] = useState<number[]>([])
  const [repeatEnd, setRepeatEnd] = useState<"never" | "until" | "count">(
    "never",
  )
  const [repeatUntil, setRepeatUntil] = useState("")
  const [repeatCount, setRepeatCount] = useState("10")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [cancellationTarget, setCancellationTarget] =
    useState<ApiRecord | null>(null)
  const [meetingConflict, setMeetingConflict] =
    useState<MeetingVersionConflict | null>(null)
  const [recurrencePreview, setRecurrencePreview] = useState<ApiRecord[]>([])
  const [recurrencePreviewError, setRecurrencePreviewError] = useState("")
  const [roomConflicts, setRoomConflicts] = useState<ApiRecord[]>([])
  const [ignoreRoomConflicts, setIgnoreRoomConflicts] = useState(false)
  const [editScopeTarget, setEditScopeTarget] = useState<ApiRecord | null>(null)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importRoomId, setImportRoomId] = useState("")
  const [importing, setImporting] = useState(false)
  const [notificationSettingsOpen, setNotificationSettingsOpen] =
    useState(false)
  const [notificationEnabled, setNotificationEnabled] = useState(
    () => localStorage.getItem("digital-kiosk-calendar-notifications") === "enabled",
  )
  const [reminderMinutes, setReminderMinutes] = useState(() =>
    Number(localStorage.getItem("digital-kiosk-calendar-reminder-minutes")) ||
    15,
  )
  const previousCalendarSnapshot =
    useRef<ReturnType<typeof calendarNotificationSnapshot> | null>(null)
  const notifiedCalendarReminders = useRef(new Set<string>())
  const importInput = useRef<HTMLInputElement>(null)
  const range = useMemo(
    () => rangeForCalendar(view, selectedDate, calendarTimeZone),
    [calendarTimeZone, selectedDate, view],
  )
  const listDateRangeInvalid = Boolean(listFrom && listTo && listTo < listFrom)
  const listDateRangeIncomplete = Boolean(listFrom) !== Boolean(listTo)
  const customListRange = useMemo(
    () =>
      listFrom && listTo && listTo >= listFrom
        ? dateRangeInTimeZone(listFrom, listTo, calendarTimeZone)
        : null,
    [calendarTimeZone, listFrom, listTo],
  )
  const calendarFilters = useMemo(
    () => ({
      ...(view === "list" && customListRange ? customListRange : range),
      ...(roomId ? { roomId } : {}),
    }),
    [customListRange, range, roomId, view],
  )
  const {
    records,
    loading,
    refresh,
    error: loadError,
  } = useResourceList("meetings", {
    filters: calendarFilters,
    allPages: true,
  })
  const sortedRecords = useMemo(
    () =>
      [...records].sort((left, right) => {
        const leftTitle = recordText(
          recordData(left).title,
          recordText(left.name),
        )
        const rightTitle = recordText(
          recordData(right).title,
          recordText(right.name),
        )
        const comparison = leftTitle.localeCompare(rightTitle, locale, {
          numeric: true,
          sensitivity: "base",
        })
        return listSort === "asc" ? comparison : -comparison
      }),
    [listSort, locale, records],
  )

  function resetRecurrence() {
    setRepeatFrequency("none")
    setRepeatInterval("1")
    setRepeatWeekdays([])
    setRepeatEnd("never")
    setRepeatUntil("")
    setRepeatCount("10")
  }

  function clearEventEditor() {
    setCreating(false)
    setEditing(null)
    setSelectedOccurrence(null)
    setEditingOccurrenceStart(null)
    setTitle("")
    setEventRoomId("")
    setDisplayOnScreens(true)
    setOrganizerNoShow(false)
    setStartsAt("")
    setEndsAt("")
    resetRecurrence()
    setWizardStep(0)
    setMeetingConflict(null)
    setRecurrencePreview([])
    setRecurrencePreviewError("")
    setRoomConflicts([])
    setIgnoreRoomConflicts(false)
  }

  useEffect(() => {
    const controller = new AbortController()
    api
      .query("rooms", { signal: controller.signal })
      .then((page) => setRooms(page.items))
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : t("admin.calendar.errors.roomsLoadFailed"),
          )
        }
      })
    return () => controller.abort()
  }, [api, t])

  useEffect(() => {
    const controller = new AbortController()
    api
      .getSettings(controller.signal)
      .then((settings) => {
        const configuredTimeZone =
          typeof settings.timeZone === "string" ? settings.timeZone.trim() : ""
        const timeZone =
          configuredTimeZone ||
          Intl.DateTimeFormat().resolvedOptions().timeZone ||
          "UTC"
        new Intl.DateTimeFormat("en", { timeZone })
        setCalendarTimeZone(timeZone)
        setSelectedDate(
          dateTimeInputInTimeZone(new Date().toISOString(), timeZone).slice(
            0,
            10,
          ),
        )
        setCalendarTimeZoneLoaded(true)
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : t("admin.calendar.errors.timeZoneLoadFailed"),
          )
        }
      })
    return () => controller.abort()
  }, [api, t])

  useEffect(() => {
    if (
      !creating ||
      wizardStep !== 2 ||
      repeatFrequency === "none" ||
      editingOccurrenceStart
    ) {
      setRecurrencePreview([])
      setRecurrencePreviewError("")
      return
    }
    let active = true
    try {
      const interval = Number(repeatInterval)
      const recurrence = {
        frequency: repeatFrequency,
        interval,
        ...(repeatFrequency === "weekly"
          ? {
              weekdays: recurrenceWeekdaysFromCalendar(
                repeatWeekdays,
                startsAt,
              ),
            }
          : {}),
        ...(repeatEnd === "until" ? { until: repeatUntil } : {}),
        ...(repeatEnd === "count" ? { count: Number(repeatCount) } : {}),
      }
      void api
        .previewMeetings({
          title: title.trim(),
          roomId: eventRoomId,
          startsAt: dateTimeInputToIso(startsAt, calendarTimeZone),
          endsAt: dateTimeInputToIso(endsAt, calendarTimeZone),
          timeZone: calendarTimeZone,
          recurrence,
        })
        .then((result) => {
          if (!active) return
          setRecurrencePreview(result.records)
          setRecurrencePreviewError("")
        })
        .catch((cause: unknown) => {
          if (!active) return
          setRecurrencePreview([])
          setRecurrencePreviewError(
            cause instanceof Error
              ? cause.message
              : t("admin.calendar.errors.recurrencePreviewFailed"),
          )
        })
    } catch (cause) {
      setRecurrencePreview([])
      setRecurrencePreviewError(
        cause instanceof Error
          ? cause.message
          : t("admin.calendar.errors.recurrencePreviewFailed"),
      )
    }
    return () => {
      active = false
    }
  }, [
    api,
    calendarTimeZone,
    creating,
    editingOccurrenceStart,
    eventRoomId,
    repeatCount,
    repeatEnd,
    repeatFrequency,
    repeatInterval,
    repeatUntil,
    repeatWeekdays,
    startsAt,
    endsAt,
    title,
    t,
    wizardStep,
  ])

  useEffect(() => {
    setIgnoreRoomConflicts(false)
    setRoomConflicts([])
  }, [
    eventRoomId,
    endsAt,
    repeatCount,
    repeatEnd,
    repeatFrequency,
    repeatInterval,
    repeatUntil,
    repeatWeekdays,
    startsAt,
  ])

  useEffect(() => {
    if (!notificationEnabled || !("Notification" in window)) return
    if (Notification.permission !== "granted") return

    const snapshot = calendarNotificationSnapshot(records)
    if (previousCalendarSnapshot.current) {
      const changes = changedCalendarEvents(
        previousCalendarSnapshot.current,
        snapshot,
      )
      for (const change of changes) {
        new Notification(
          change.kind === "cancelled"
            ? t("admin.calendar.notificationCancelled")
            : t("admin.calendar.notificationUpdated"),
          {
            body: change.event.title,
            tag: `digital-kiosk-${change.event.id}-${change.kind}`,
          },
        )
      }
    }
    previousCalendarSnapshot.current = snapshot

    for (const event of upcomingCalendarReminders(
      snapshot.values(),
      new Date(),
      reminderMinutes,
      notifiedCalendarReminders.current,
    )) {
      const key = `${event.id}:${event.startsAt}`
      notifiedCalendarReminders.current.add(key)
      new Notification(t("admin.calendar.notificationReminder"), {
        body: `${event.title} · ${new Date(event.startsAt).toLocaleString(locale, {
          timeZone: calendarTimeZone,
        })}`,
        tag: `digital-kiosk-${key}`,
      })
    }
  }, [
    calendarTimeZone,
    locale,
    notificationEnabled,
    records,
    reminderMinutes,
    t,
  ])

  function changePeriod(direction: number) {
    const date = new Date(`${selectedDate}T12:00:00`)
    if (view === "month" || view === "list")
      date.setMonth(date.getMonth() + direction)
    else if (view === "week") date.setDate(date.getDate() + 7 * direction)
    else date.setDate(date.getDate() + direction)
    setSelectedDate(localDateValue(date))
  }

  async function createEvent(event: FormEvent) {
    event.preventDefault()
    if (!canWrite) return
    if (wizardStep === 0) {
      if (!title.trim() || !eventRoomId) {
        setError(t("admin.calendar.errors.titleRoomRequired"))
        return
      }
      setError("")
      setWizardStep(1)
      return
    }
    if (!eventRoomId || !startsAt || !endsAt) {
      setError(t("admin.calendar.errors.roomTimeRequired"))
      return
    }
    if (!calendarTimeZoneLoaded || !calendarTimeZone) {
      setError(t("admin.calendar.errors.timeZoneLoadFailed"))
      return
    }
    let startsAtIso: string
    let endsAtIso: string
    try {
      startsAtIso = dateTimeInputToIso(startsAt, calendarTimeZone)
      endsAtIso = dateTimeInputToIso(endsAt, calendarTimeZone)
    } catch {
      setError(t("admin.calendar.errors.invalidTimeInTimeZone"))
      return
    }
    if (Date.parse(endsAtIso) <= Date.parse(startsAtIso)) {
      setError(t("admin.calendar.errors.endAfterStart"))
      return
    }
    if (wizardStep === 1) {
      setError("")
      setWizardStep(2)
      return
    }
    const interval = Number(repeatInterval)
    const count = Number(repeatCount)
    if (
      repeatFrequency !== "none" &&
      (!Number.isInteger(interval) || interval < 1 || interval > 999)
    ) {
      setError(t("admin.calendar.errors.intervalRange"))
      return
    }
    if (
      repeatFrequency !== "none" &&
      repeatEnd === "count" &&
      (!Number.isSafeInteger(count) || count < 1)
    ) {
      setError(t("admin.calendar.errors.positiveOccurrenceCount"))
      return
    }
    if (
      repeatFrequency !== "none" &&
      repeatEnd === "until" &&
      (!repeatUntil || repeatUntil < startsAt.slice(0, 10))
    ) {
      setError(t("admin.calendar.errors.repeatEndBeforeStart"))
      return
    }
    const expectedVersion = editing ? Number(editing.version) : undefined
    if (editing && !Number.isSafeInteger(expectedVersion)) {
      setError(t("admin.calendar.errors.versionUnavailable"))
      return
    }
    const recurrence =
      repeatFrequency !== "none"
        ? {
            frequency: repeatFrequency,
            interval,
            ...(repeatFrequency === "weekly"
              ? {
                  weekdays: recurrenceWeekdaysFromCalendar(
                    repeatWeekdays,
                    startsAt,
                  ),
                }
              : {}),
            ...(repeatEnd === "until" ? { until: repeatUntil } : {}),
            ...(repeatEnd === "count" ? { count } : {}),
          }
        : undefined
    const currentOverrides = recordList(
      editing ? recordData(editing).occurrenceOverrides : undefined,
    )
    const occurrenceOverrides = editingOccurrenceStart
      ? (() => {
          const current = currentOverrides.find(
            (override) =>
              override.occurrenceStartsAt === editingOccurrenceStart,
          )
          const next: ApiRecord = {
            ...(current || {}),
            occurrenceStartsAt: editingOccurrenceStart,
            startsAt: startsAtIso,
            endsAt: endsAtIso,
          }
          if (organizerNoShow) next.organizerNoShow = true
          else delete next.organizerNoShow
          return [
            ...currentOverrides.filter(
              (override) =>
                override.occurrenceStartsAt !== editingOccurrenceStart,
            ),
            ...(next.status !== undefined ||
            next.organizerNoShow === true ||
            next.startsAt !== undefined
              ? [next]
              : []),
          ]
        })()
      : currentOverrides
    const seriesData = editing ? recordData(editing) : null
    const occurrenceOnly = Boolean(editingOccurrenceStart && seriesData)
    const payload: ApiRecord = {
      title: occurrenceOnly
        ? recordText(seriesData?.title, recordText(editing?.name, ""))
        : title.trim(),
      roomId: occurrenceOnly ? String(seriesData?.roomId || "") : eventRoomId,
      startsAt: occurrenceOnly
        ? String(seriesData?.startsAt || startsAtIso)
        : startsAtIso,
      endsAt: occurrenceOnly
        ? String(seriesData?.endsAt || endsAtIso)
        : endsAtIso,
      timeZone: occurrenceOnly
        ? String(seriesData?.timeZone || calendarTimeZone)
        : calendarTimeZone,
      status:
        seriesData &&
        (seriesData.status === "started" ||
          seriesData.status === "cancelled" ||
          seriesData.status === "completed")
          ? seriesData.status
          : "scheduled",
      organizerNoShow: recurrence ? false : organizerNoShow,
      displayOnScreens: occurrenceOnly
        ? seriesData?.displayOnScreens !== false
        : displayOnScreens,
      ...(typeof seriesData?.externalUid === "string"
        ? { externalUid: seriesData.externalUid }
        : {}),
      ...(recurrence ? { recurrence, occurrenceOverrides } : {}),
    }
    setSaving(true)
    setError("")
    setMessage("")
    setRoomConflicts([])
    setIgnoreRoomConflicts(false)
    setMeetingConflict((current) =>
      current ? { ...current, error: "" } : current,
    )
    try {
      if (!ignoreRoomConflicts) {
        const conflictResult = await api.findMeetingConflicts(payload)
        if (conflictResult.records.length) {
          setRoomConflicts(conflictResult.records)
          setSaving(false)
          return
        }
      }
      if (editing?.id) {
        await saveMeetingVersion(
          api,
          payload,
          String(editing.id),
          expectedVersion as number,
        )
      } else {
        await api.create("meetings", payload)
      }
      setMeetingConflict(null)
      setMessage(
        editing
          ? t("admin.calendar.eventUpdated")
          : t("admin.calendar.eventCreated"),
      )
      clearEventEditor()
      refresh()
    } catch (cause) {
      const conflict = readMeetingVersionConflict(cause)
      if (conflict) {
        setMeetingConflict(conflict)
        setError("")
      } else {
        const message =
          cause instanceof Error
            ? cause.message
            : t("admin.calendar.errors.eventCreateFailed")
        setError(message)
        setMeetingConflict((current) =>
          current ? { ...current, error: message } : current,
        )
      }
    } finally {
      setSaving(false)
    }
  }

  async function removeEvent(record: ApiRecord) {
    if (!canWrite) return
    const recurring = Boolean(recordData(record).recurrence)
    if (
      !(await confirm(
        recurring
          ? t("admin.calendar.confirmDeleteSeries", {
              name: recordText(record.name, t("admin.calendar.thisEvent")),
            })
          : t("admin.calendar.confirmDeleteEvent", {
              name: recordText(record.name, t("admin.calendar.thisEvent")),
            }),
      ))
    )
      return
    setSaving(true)
    setError("")
    setMessage("")
    try {
      await api.remove("meetings", String(record.id))
      setMessage(t("admin.calendar.eventDeleted"))
      refresh()
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.calendar.errors.eventDeleteFailed"),
      )
    } finally {
      setSaving(false)
    }
  }

  function exportCalendar() {
    if (!records.length) {
      setMessage(t("admin.calendar.exportEmpty"))
      return
    }
    const blob = new Blob([exportCalendarIcs(records, rooms)], {
      type: "text/calendar;charset=utf-8",
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement("a")
    anchor.href = url
    anchor.download = `digital-kiosk-${selectedDate}.ics`
    anchor.click()
    URL.revokeObjectURL(url)
    setMessage(t("admin.calendar.exportReady"))
  }

  async function importCalendar() {
    if (!importFile || !importRoomId || !canWrite || importing) return
    setImporting(true)
    setError("")
    setMessage("")
    try {
      const parsedEvents = parseCalendarIcs(
        await importFile.text(),
        calendarTimeZone,
      )
      const importedEvents: ApiRecord[] = parsedEvents.map((event) => ({
        title: event.title,
        roomId: importRoomId,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        timeZone: event.timeZone,
        status: event.status,
        externalUid: event.uid,
        displayOnScreens: true,
        ...(event.recurrence ? { recurrence: event.recurrence } : {}),
        ...(event.occurrenceOverrides
          ? { occurrenceOverrides: event.occurrenceOverrides }
          : {}),
      }))
      const result = await api.importMeetings(importedEvents)
      setMessage(
        t("admin.calendar.importComplete", {
          imported: result.imported,
          duplicates: result.duplicates,
        }),
      )
      setImportFile(null)
      refresh()
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.calendar.importFailed"),
      )
    } finally {
      setImporting(false)
    }
  }

  function meetingPayloadForRecord(
    record: ApiRecord,
    status: string,
    occurrenceOverrides?: ApiRecord[],
  ): ApiRecord {
    const seriesRecord = prepareMeetingEditRecord(record)
    const data = recordData(seriesRecord)
    return {
      title: recordText(data.title, recordText(seriesRecord.name, "")),
      roomId: String(data.roomId || ""),
      startsAt: String(data.startsAt || ""),
      endsAt: String(data.endsAt || ""),
      timeZone: String(data.timeZone || "UTC"),
      status,
      organizerNoShow: data.recurrence ? false : data.organizerNoShow === true,
      displayOnScreens: data.displayOnScreens !== false,
      ...(typeof data.externalUid === "string"
        ? { externalUid: data.externalUid }
        : {}),
      ...(typeof data.layoutId === "string" ? { layoutId: data.layoutId } : {}),
      ...(data.recurrence ? { recurrence: data.recurrence } : {}),
      ...(data.recurrence
        ? {
            occurrenceOverrides:
              occurrenceOverrides ??
              recordList(data.occurrenceOverrides),
          }
        : {}),
    }
  }

  async function toggleOccurrenceCancellation(
    record: ApiRecord,
    scope?: "occurrence" | "series",
  ) {
    if (!canWrite || saving) return
    const data = recordData(record)
    const recurring = Boolean(data.recurrence)
    const isCancelled = data.status === "cancelled"
    const nextStatus = isCancelled ? "scheduled" : "cancelled"
    const seriesStatus = String(data.seriesStatus || "scheduled")
    const updatesSeries =
      recurring &&
      (scope === "series" || (isCancelled && seriesStatus === "cancelled"))
    const name = recordText(
      data.title,
      recordText(record.name, t("admin.calendar.thisEvent")),
    )
    if (!isCancelled && recurring && !scope) {
      setCancellationTarget(record)
      return
    }
    if (!isCancelled) {
      const confirmationKey = updatesSeries
        ? "admin.calendar.confirmCancelSeries"
        : recurring
          ? "admin.calendar.confirmCancelOccurrence"
          : "admin.calendar.confirmCancelEvent"
      if (!(await confirm(t(confirmationKey, { name })))) return
    }
    const version = Number(record.version)
    if (!record.id || !Number.isSafeInteger(version)) {
      setError(t("admin.calendar.errors.versionUnavailable"))
      return
    }
    const overrides = recordList(data.occurrenceOverrides)
    let updatedOverrides = overrides
    if (recurring && !updatesSeries) {
      const occurrenceStartsAt = String(data.startsAt || "")
      const current = overrides.find(
        (override) => override.occurrenceStartsAt === occurrenceStartsAt,
      )
      const next: ApiRecord = {
        ...(current || {}),
        occurrenceStartsAt,
      }
      const seriesStatus = String(data.seriesStatus || "scheduled")
      if (nextStatus === seriesStatus) delete next.status
      else next.status = nextStatus
      updatedOverrides = [
        ...overrides.filter(
          (override) => override.occurrenceStartsAt !== occurrenceStartsAt,
        ),
        ...(next.status !== undefined || next.organizerNoShow === true
          ? [next]
          : []),
      ]
    }
    setSaving(true)
    setError("")
    setMessage("")
    try {
      await saveMeetingVersion(
        api,
        meetingPayloadForRecord(
          record,
          updatesSeries
            ? nextStatus
            : recurring
              ? seriesStatus
              : nextStatus,
          updatedOverrides,
        ),
        String(record.id),
        version,
      )
      setMessage(
        updatesSeries
          ? t(
              isCancelled
                ? "admin.calendar.seriesRestored"
                : "admin.calendar.seriesCancelled",
            )
          : isCancelled
            ? t(
                recurring
                  ? "admin.calendar.occurrenceRestored"
                  : "admin.calendar.eventRestored",
              )
            : t(
                recurring
                  ? "admin.calendar.occurrenceCancelled"
                  : "admin.calendar.eventCancelled",
              ),
      )
      if (selectedOccurrence) clearEventEditor()
      refresh()
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.calendar.errors.eventUpdateFailed"),
      )
    } finally {
      setSaving(false)
    }
  }

  function canMarkOccurrenceAbsent(record: ApiRecord) {
    const data = recordData(record)
    const startsAt = String(data.startsAt || "")
    const timeZone = String(
      data.timeZone ||
        Intl.DateTimeFormat().resolvedOptions().timeZone ||
        "UTC",
    )
    return (
      Number.isFinite(Date.parse(startsAt)) &&
      isTodayInTimeZone(startsAt, timeZone)
    )
  }

  async function toggleOrganizerNoShow(record: ApiRecord) {
    if (!canWrite || saving) return
    const data = recordData(record)
    if (!canMarkOccurrenceAbsent(record)) {
      setError(t("admin.calendar.errors.noShowOnlyToday"))
      return
    }
    const recurring = Boolean(data.recurrence)
    if (recurring && typeof record.occurrenceId !== "string") {
      setError(t("admin.calendar.errors.occurrenceUnavailable"))
      return
    }
    const nextNoShow = data.organizerNoShow !== true
    const overrides = recordList(data.occurrenceOverrides)
    let updatedOverrides = overrides
    if (recurring) {
      const occurrenceStartsAt = String(data.startsAt || "")
      const current = overrides.find(
        (override) => override.occurrenceStartsAt === occurrenceStartsAt,
      )
      const next: ApiRecord = {
        ...(current || {}),
        occurrenceStartsAt,
      }
      if (nextNoShow) next.organizerNoShow = true
      else delete next.organizerNoShow
      updatedOverrides = [
        ...overrides.filter(
          (override) => override.occurrenceStartsAt !== occurrenceStartsAt,
        ),
        ...(next.status !== undefined || next.organizerNoShow === true
          ? [next]
          : []),
      ]
    }
    const version = Number(record.version)
    if (!record.id || !Number.isSafeInteger(version)) {
      setError(t("admin.calendar.errors.versionUnavailable"))
      return
    }
    setSaving(true)
    setError("")
    setMessage("")
    try {
      const payload = meetingPayloadForRecord(
        record,
        recurring
          ? String(data.seriesStatus || "scheduled")
          : String(data.status || "scheduled"),
        updatedOverrides,
      )
      if (!recurring) payload.organizerNoShow = nextNoShow
      await saveMeetingVersion(
        api,
        payload,
        String(record.id),
        version,
      )
      setMessage(
        nextNoShow
          ? t("admin.calendar.organizerMarkedNoShow")
          : t("admin.calendar.organizerNoShowCleared"),
      )
      if (selectedOccurrence) clearEventEditor()
      refresh()
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.calendar.errors.eventUpdateFailed"),
      )
    } finally {
      setSaving(false)
    }
  }

  function duplicateEvent(record: ApiRecord) {
    const data = recordData(record)
    const startInput = dateTimeInputInTimeZone(data.startsAt, calendarTimeZone)
    const endInput = dateTimeInputInTimeZone(data.endsAt, calendarTimeZone)
    const start = new Date(String(data.startsAt || ""))
    const end = new Date(String(data.endsAt || ""))
    if (
      !Number.isFinite(start.getTime()) ||
      !Number.isFinite(end.getTime()) ||
      start >= end ||
      !startInput ||
      !endInput
    ) {
      setError(t("admin.calendar.errors.eventTimesInvalid"))
      return
    }
    setEditing(null)
    setSelectedOccurrence(null)
    setEditingOccurrenceStart(null)
    setTitle(recordText(data.title, recordText(record.name, "")))
    setEventRoomId(String(data.roomId || ""))
    setDisplayOnScreens(data.displayOnScreens !== false)
    setOrganizerNoShow(false)
    setStartsAt(addDaysToDateTimeInput(startInput, 1))
    setEndsAt(addDaysToDateTimeInput(endInput, 1))
    resetRecurrence()
    setWizardStep(0)
    setError("")
    setMessage("")
    setCreating(true)
  }

  function keepServerVersion() {
    if (!meetingConflict) return
    clearEventEditor()
    setError("")
    setMessage(t("admin.calendar.keptServerVersion"))
    refresh()
  }

  async function retryLocalVersion() {
    if (!meetingConflict || saving) return
    const expectedVersion = Number(meetingConflict.current.version)
    if (!Number.isSafeInteger(expectedVersion)) {
      setError(t("admin.calendar.errors.versionUnavailable"))
      return
    }
    setSaving(true)
    setError("")
    setMessage("")
    setMeetingConflict((current) =>
      current ? { ...current, error: "" } : current,
    )
    try {
      await saveMeetingVersion(
        api,
        meetingConflict.submitted,
        String(meetingConflict.current.id),
        expectedVersion,
      )
      clearEventEditor()
      setMessage(t("admin.calendar.eventUpdated"))
      refresh()
    } catch (cause) {
      const conflict = readMeetingVersionConflict(cause)
      if (conflict) {
        setMeetingConflict({ ...conflict, retried: true })
      } else {
        const message =
          cause instanceof Error
            ? cause.message
            : t("admin.calendar.errors.eventCreateFailed")
        setError(message)
        setMeetingConflict((current) =>
          current ? { ...current, error: message } : current,
        )
      }
    } finally {
      setSaving(false)
    }
  }

  function editEvent(record: ApiRecord) {
    if (!canWrite) return
    if (
      Boolean(recordData(record).recurrence) &&
      typeof record.occurrenceId === "string"
    ) {
      setEditScopeTarget(record)
      return
    }
    openEventEditor(record, false)
  }

  function openEventEditor(record: ApiRecord, occurrenceOnly: boolean) {
    const seriesRecord = prepareMeetingEditRecord(record)
    const data = recordData(seriesRecord)
    const selectedData = recordData(record)
    const occurrenceStart = occurrenceOnly
      ? String(record.occurrenceId).slice(String(record.id).length + 1)
      : null
    const recurrence = objectRecord(data.recurrence)
    const frequency = recurrence.frequency
    setEditing(seriesRecord)
    setSelectedOccurrence(record)
    setEditingOccurrenceStart(occurrenceStart)
    setTitle(recordText(data.title, recordText(seriesRecord.name, "")))
    setEventRoomId(String(data.roomId || ""))
    setDisplayOnScreens(data.displayOnScreens !== false)
    setOrganizerNoShow(
      occurrenceStart
        ? selectedData.organizerNoShow === true
        : data.organizerNoShow === true,
    )
    setStartsAt(
      dateTimeInputInTimeZone(
        occurrenceOnly ? selectedData.startsAt : data.startsAt,
        calendarTimeZone,
      ),
    )
    setEndsAt(
      dateTimeInputInTimeZone(
        occurrenceOnly ? selectedData.endsAt : data.endsAt,
        calendarTimeZone,
      ),
    )
    setRepeatFrequency(
      frequency === "daily" ||
        frequency === "weekly" ||
        frequency === "monthly" ||
        frequency === "yearly"
        ? frequency
        : "none",
    )
    setRepeatInterval(String(recurrence.interval || 1))
    setRepeatWeekdays(
      Array.isArray(recurrence.weekdays)
        ? calendarWeekdaysFromRecurrence(
            recurrence.weekdays.filter(
              (day): day is number =>
                typeof day === "number" &&
                Number.isInteger(day) &&
                day >= 0 &&
                day <= 6,
            ),
          )
        : [],
    )
    setRepeatEnd(
      typeof recurrence.count === "number"
        ? "count"
        : typeof recurrence.until === "string"
          ? "until"
          : "never",
    )
    setRepeatUntil(typeof recurrence.until === "string" ? recurrence.until : "")
    setRepeatCount(
      typeof recurrence.count === "number" ? String(recurrence.count) : "10",
    )
    setCreating(true)
    setWizardStep(0)
    setError("")
    setMessage("")
    setMeetingConflict(null)
  }

  async function closeEventWizard() {
    if (saving) return
    if (
      (title || eventRoomId || startsAt || endsAt) &&
      !(await confirm(t("admin.calendar.confirmClose")))
    )
      return
    clearEventEditor()
    setError("")
  }

  function meetingConflictDetails(record: ApiRecord) {
    const roomId = String(record.roomId || "")
    const room = rooms.find((item) => String(item.id) === roomId)
    const recurrence = objectRecord(record.recurrence)
    const recurrenceLabel =
      typeof recurrence.frequency === "string"
        ? t(`admin.calendar.frequency.${recurrence.frequency}`)
        : t("admin.calendar.frequency.none")
    const formatDate = (value: unknown) => {
      if (typeof value !== "string" || !value) return "—"
      const date = new Date(value)
      return Number.isNaN(date.getTime())
        ? value
        : date.toLocaleString(locale, { timeZone: calendarTimeZone })
    }

    return (
      <div className="stack">
        {[
          [
            t("admin.calendar.eventTitle"),
            recordText(record.title, t("admin.calendar.thisEvent")),
          ],
          [
            t("admin.calendar.room"),
            recordText(room?.name, roomId || t("admin.calendar.noRoom")),
          ],
          [t("admin.calendar.start"), formatDate(record.startsAt)],
          [t("admin.calendar.end"), formatDate(record.endsAt)],
          [
            t("admin.calendar.repeat"),
            recurrenceLabel +
              (recurrence.interval
                ? ` · ${t("admin.calendar.intervalSummary", {
                    count: String(recurrence.interval),
                    unit: t(
                      `admin.calendar.intervalUnits.${String(recurrence.frequency || "daily")}.other`,
                    ),
                  })}`
                : ""),
          ],
          [
            t("admin.calendar.status"),
            recordText(
              record.status,
              t("admin.calendar.statusValues.scheduled"),
            ),
          ],
        ].map(([label, value]) => (
          <div key={label}>
            <Text as="span" className="field__label">
              {label}
            </Text>
            <Text>{value}</Text>
          </div>
        ))}
      </div>
    )
  }

  const selected = new Date(`${selectedDate}T12:00:00`)
  const periodLabel =
    view === "month" || view === "list"
      ? selected.toLocaleDateString(locale, { month: "long", year: "numeric" })
      : view === "week"
        ? t("admin.calendar.weekOf", {
            date: startOfWeek(selected).toLocaleDateString(locale),
          })
        : selected.toLocaleDateString(locale, {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
          })
  const visibleDays =
    view === "day"
      ? [
          new Date(
            selected.getFullYear(),
            selected.getMonth(),
            selected.getDate(),
          ),
        ]
      : view === "week"
        ? Array.from({ length: 7 }, (_, index) => {
            const day = startOfWeek(selected)
            day.setDate(day.getDate() + index)
            return day
          })
        : Array.from({ length: 42 }, (_, index) => {
            const day = startOfWeek(
              new Date(selected.getFullYear(), selected.getMonth(), 1),
            )
            day.setDate(day.getDate() + index)
            return day
          })

  function eventsForDay(day: Date) {
    const dayStart = Date.parse(
      startOfDateInTimeZone(localDateValue(day), calendarTimeZone),
    )
    const nextDay = new Date(day)
    nextDay.setDate(nextDay.getDate() + 1)
    const dayEnd = Date.parse(
      startOfDateInTimeZone(localDateValue(nextDay), calendarTimeZone),
    )
    return records.filter((record) => {
      const data = recordData(record)
      const start = Date.parse(String(data.startsAt || ""))
      const end = Date.parse(String(data.endsAt || ""))
      return (
        Number.isFinite(start) &&
        Number.isFinite(end) &&
        start < dayEnd &&
        end > dayStart
      )
    })
  }

  const dayRecords = eventsForDay(selected)
  const timelineRooms = [...rooms]
  for (const record of dayRecords) {
    const eventRoomId = String(recordData(record).roomId || "")
    if (
      eventRoomId &&
      !timelineRooms.some((room) => String(room.id) === eventRoomId)
    ) {
      timelineRooms.push({
        id: eventRoomId,
        name: t("admin.calendar.roomFallback", {
          id: eventRoomId.slice(0, 8),
        }),
      })
    }
  }
  const weekdayLabels = Array.from({ length: 7 }, (_, index) =>
    new Intl.DateTimeFormat(locale, { weekday: "short" }).format(
      new Date(2024, 0, index + 1),
    ),
  )
  const selectedOccurrenceData = recordData(selectedOccurrence || {})
  const noShowTimeZone = String(
    selectedOccurrenceData.timeZone || calendarTimeZone,
  )
  let noShowDate: Date | null = editingOccurrenceStart
    ? new Date(editingOccurrenceStart)
    : null
  if (!noShowDate && startsAt) {
    try {
      noShowDate = new Date(dateTimeInputToIso(startsAt, calendarTimeZone))
    } catch {
      noShowDate = null
    }
  }
  const canMarkNoShow =
    noShowDate !== null &&
    Number.isFinite(noShowDate.getTime()) &&
    isTodayInTimeZone(noShowDate.toISOString(), noShowTimeZone)

  function eventActions(record: ApiRecord, data: Record<string, unknown>) {
    const name = recordText(
      data.title,
      recordText(record.name, t("admin.calendar.thisEvent")),
    )
    const markedNoShow = data.organizerNoShow === true
    return (
      <div className="button-row">
        <IconButton
          label={t("admin.calendar.editEventLabel", { name })}
          onClick={() => editEvent(record)}
        >
          <Pencil aria-hidden="true" />
        </IconButton>
        <IconButton
          label={t(
            data.status === "cancelled"
              ? "admin.calendar.restoreOccurrenceLabel"
              : "admin.calendar.cancelOccurrenceLabel",
            { name },
          )}
          disabled={saving}
          onClick={() => void toggleOccurrenceCancellation(record)}
        >
          {data.status === "cancelled" ? (
            <RefreshCw aria-hidden="true" />
          ) : (
            <Ban aria-hidden="true" />
          )}
        </IconButton>
        <IconButton
          label={t(
            markedNoShow
              ? "admin.calendar.clearOrganizerNoShowLabel"
              : "admin.calendar.markOrganizerNoShowLabel",
            { name },
          )}
          aria-pressed={markedNoShow}
          disabled={
            saving ||
            data.status === "cancelled" ||
            !canMarkOccurrenceAbsent(record)
          }
          onClick={() => void toggleOrganizerNoShow(record)}
        >
          {markedNoShow ? (
            <Check aria-hidden="true" />
          ) : (
            <UserRound aria-hidden="true" />
          )}
        </IconButton>
        <IconButton
          label={t("admin.calendar.duplicateEventLabel", { name })}
          onClick={() => duplicateEvent(record)}
        >
          <Copy aria-hidden="true" />
        </IconButton>
        <IconButton
          label={t("admin.calendar.deleteEventLabel", { name })}
          className="icon-button icon-button--danger"
          disabled={saving}
          onClick={() => void removeEvent(record)}
        >
          <Trash2 aria-hidden="true" />
        </IconButton>
      </div>
    )
  }

  return (
    <>
      <PageHeader
        eyebrow={t("admin.calendar.eyebrow")}
        title={t("admin.calendar.title")}
        description={t("admin.calendar.description")}
        action={
          <div className="button-row">
            <Button
              variant="secondary"
              icon={<FileText aria-hidden="true" />}
              onClick={exportCalendar}
            >
              {t("admin.calendar.exportIcs")}
            </Button>
            <IconButton
              label={t("admin.calendar.notificationSettings")}
              aria-pressed={notificationEnabled}
              onClick={() => setNotificationSettingsOpen(true)}
            >
              <Bell aria-hidden="true" />
            </IconButton>
            {canWrite ? (
              <>
                <Button
                  variant="secondary"
                  icon={<FileText aria-hidden="true" />}
                  onClick={() => importInput.current?.click()}
                >
                  {t("admin.calendar.importIcs")}
                </Button>
                <input
                  ref={importInput}
                  type="file"
                  accept=".ics,text/calendar"
                  hidden
                  onChange={(event) => {
                    setImportFile(event.target.files?.[0] || null)
                    event.target.value = ""
                  }}
                />
              </>
            ) : null}
            {canWrite ? (
              <Button
                variant="primary"
                icon={<Plus aria-hidden="true" />}
                onClick={() => {
                  const now = new Date()
                  const startDate = calendarEventStartDate(
                    view,
                    selectedDate,
                    now,
                    calendarTimeZone,
                  )
                  const start = `${startDate}T${nextWholeHourInput(
                    now,
                    calendarTimeZone,
                  ).slice(11)}`
                  setStartsAt(start)
                  setEndsAt(addHoursToDateTimeInput(start, calendarTimeZone, 1))
                  setEditing(null)
                  setSelectedOccurrence(null)
                  setEditingOccurrenceStart(null)
                  setTitle("")
                  setEventRoomId("")
                  resetRecurrence()
                  setWizardStep(0)
                  setError("")
                  setCreating(true)
                }}
              >
                {t("admin.calendar.createEvent")}
              </Button>
            ) : null}
          </div>
        }
      />
      <div data-tour="calendar-view">
        <Segmented
          label={t("admin.calendar.calendarView")}
          value={view}
          onChange={setView}
          options={[
            { label: t("admin.calendar.views.list"), value: "list" },
            { label: t("admin.calendar.views.day"), value: "day" },
            { label: t("admin.calendar.views.week"), value: "week" },
            { label: t("admin.calendar.views.month"), value: "month" },
          ]}
        />
      </div>
      <div className="calendar-navigation">
        <div className="button-row">
          <Button
            variant="secondary"
            onClick={() => changePeriod(-1)}
            aria-label={t("admin.calendar.previousPeriod")}
            data-tour="calendar-period"
          >
            ‹
          </Button>
          <Button
            variant="secondary"
            onClick={() =>
              setSelectedDate(
                dateTimeInputInTimeZone(
                  new Date().toISOString(),
                  calendarTimeZone,
                ).slice(0, 10),
              )
            }
          >
            {t("admin.calendar.today")}
          </Button>
          <Button
            variant="secondary"
            onClick={() => changePeriod(1)}
            aria-label={t("admin.calendar.nextPeriod")}
          >
            ›
          </Button>
        </div>
        <Text as="h2">{periodLabel}</Text>
        <Field label={t("admin.calendar.filterRoom")}>
          <Select
            value={roomId}
            onChange={(event) => setRoomId(event.target.value)}
          >
            <option value="">{t("admin.calendar.allRooms")}</option>
            {rooms.map((room) => (
              <option key={String(room.id)} value={String(room.id)}>
                {recordText(room.name)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {error ? (
        <Notice tone="danger" title={t("admin.rooms.operationFailed")}>
          {error}
        </Notice>
      ) : null}
      {loadError ? (
        <Notice tone="danger" title={t("admin.calendar.loadFailed")}>
          {loadError}
        </Notice>
      ) : null}
      {message ? (
        <Notice tone="success" title={t("admin.calendar.done")}>
          {message}
        </Notice>
      ) : null}
      {notificationSettingsOpen ? (
        <Modal
          title={t("admin.calendar.notificationSettings")}
          onClose={() => setNotificationSettingsOpen(false)}
        >
          <div className="stack">
            <label className="settings-checkbox">
              <Input
                type="checkbox"
                checked={notificationEnabled}
                onChange={(event) => setNotificationEnabled(event.target.checked)}
              />
              <span>{t("admin.calendar.notificationEnable")}</span>
            </label>
            <Field label={t("admin.calendar.notificationLeadTime")}>
              <Select
                value={String(reminderMinutes)}
                onChange={(event) =>
                  setReminderMinutes(Number(event.target.value))
                }
              >
                {[5, 15, 30, 60, 120].map((minutes) => (
                  <option key={minutes} value={String(minutes)}>
                    {t("admin.calendar.notificationMinutes", {
                      count: minutes,
                    })}
                  </option>
                ))}
              </Select>
            </Field>
            <Text className="muted">
              {t("admin.calendar.notificationHelp")}
            </Text>
            <div className="button-row modal__footer">
              <Button
                variant="secondary"
                onClick={() => setNotificationSettingsOpen(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                variant="primary"
                onClick={async () => {
                  let enabled = notificationEnabled
                  if (
                    enabled &&
                    "Notification" in window &&
                    Notification.permission === "default"
                  ) {
                    enabled =
                      (await Notification.requestPermission()) === "granted"
                  }
                  setNotificationEnabled(enabled)
                  localStorage.setItem(
                    "digital-kiosk-calendar-notifications",
                    enabled ? "enabled" : "disabled",
                  )
                  localStorage.setItem(
                    "digital-kiosk-calendar-reminder-minutes",
                    String(reminderMinutes),
                  )
                  setNotificationSettingsOpen(false)
                }}
              >
                {t("common.save")}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
      {editScopeTarget ? (
        <Modal
          title={t("admin.calendar.editScopeTitle")}
          onClose={() => setEditScopeTarget(null)}
        >
          <div className="stack">
            <Text>{t("admin.calendar.editScopePrompt")}</Text>
            <div className="button-row modal__footer">
              <Button
                variant="secondary"
                onClick={() => {
                  const target = editScopeTarget
                  setEditScopeTarget(null)
                  openEventEditor(target, true)
                }}
              >
                {t("admin.calendar.editThisOccurrence")}
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  const target = editScopeTarget
                  setEditScopeTarget(null)
                  openEventEditor(target, false)
                }}
              >
                {t("admin.calendar.editEntireSeries")}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
      {importFile && canWrite ? (
        <Modal
          title={t("admin.calendar.importIcs")}
          onClose={() => {
            if (!importing) setImportFile(null)
          }}
        >
          <div className="stack">
            <Text>{t("admin.calendar.importRoomHelp")}</Text>
            <Field label={t("admin.calendar.room")}>
              <Select
                value={importRoomId}
                onChange={(event) => setImportRoomId(event.target.value)}
                disabled={importing}
              >
                <option value="">{t("admin.calendar.chooseRoom")}</option>
                {rooms.map((room) => (
                  <option key={String(room.id)} value={String(room.id)}>
                    {recordText(room.name)}
                  </option>
                ))}
              </Select>
            </Field>
            <Text className="muted">{importFile.name}</Text>
            <Notice tone="neutral" title={t("admin.calendar.importSupported")}>
              {t("admin.calendar.importSupportedHelp")}
            </Notice>
            <div className="button-row modal__footer">
              <Button
                variant="secondary"
                disabled={importing}
                onClick={() => setImportFile(null)}
              >
                {t("admin.cancel")}
              </Button>
              <Button
                variant="primary"
                disabled={!importRoomId || importing}
                onClick={() => void importCalendar()}
              >
                {importing
                  ? t("admin.calendar.importing")
                  : t("admin.calendar.importIcs")}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
      {creating && canWrite ? (
        <Modal
          title={
            editing
              ? editingOccurrenceStart
                ? t("admin.calendar.editOccurrence")
                : recordData(editing).recurrence
                  ? t("admin.calendar.editSeries")
                  : t("admin.calendar.editEvent")
              : t("admin.calendar.createEvent")
          }
          onClose={closeEventWizard}
          wide
        >
          <div
            className="wizard-steps"
            aria-label={t("admin.calendar.eventSteps")}
          >
            {[
              t("admin.calendar.eventStep"),
              t("admin.calendar.scheduleStep"),
              t("admin.calendar.reviewStep"),
            ].map((label, index) => (
              <div
                className={`wizard-step ${
                  index === wizardStep
                    ? "is-current"
                    : index < wizardStep
                      ? "is-complete"
                      : ""
                }`}
                key={label}
              >
                <span>{index + 1}</span>
                {label}
              </div>
            ))}
          </div>
          <form
            className="wizard-body form-grid event-wizard"
            onSubmit={createEvent}
          >
            {wizardStep === 0 ? (
              <>
                <Text as="h3">{t("admin.calendar.whatToSchedule")}</Text>
                <Field label={t("admin.calendar.eventTitle")}>
                  <Input
                    autoFocus
                    required
                    maxLength={220}
                    value={title}
                    disabled={Boolean(editingOccurrenceStart)}
                    onChange={(event) => setTitle(event.target.value)}
                  />
                </Field>
                {rooms.length ? (
                  <Field label={t("admin.calendar.room")}>
                    <Select
                      required
                      value={eventRoomId}
                      disabled={Boolean(editingOccurrenceStart)}
                      onChange={(event) => setEventRoomId(event.target.value)}
                    >
                      <option value="">{t("admin.calendar.chooseRoom")}</option>
                      {rooms.map((room) => (
                        <option key={String(room.id)} value={String(room.id)}>
                          {recordText(room.name)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : (
                  <Notice
                    tone="warning"
                    title={t("admin.calendar.noRoomsAvailable")}
                  >
                    {t("admin.calendar.createRoomFirst")}
                  </Notice>
                )}
                <label className="settings-checkbox">
                  <Input
                    type="checkbox"
                    checked={displayOnScreens}
                    disabled={Boolean(editingOccurrenceStart)}
                    onChange={(event) =>
                      setDisplayOnScreens(event.target.checked)
                    }
                  />
                  <span>{t("admin.calendar.displayOnScreens")}</span>
                </label>
                <Text className="muted">
                  {t("admin.calendar.displayOnScreensHelp")}
                </Text>
              </>
            ) : wizardStep === 1 ? (
              <>
                <Text as="h3">{t("admin.calendar.chooseDateAndTime")}</Text>
                {editing && recordData(editing).recurrence ? (
                  <Notice
                    tone="warning"
                    title={
                      editingOccurrenceStart
                        ? t("admin.calendar.occurrenceEditWarning")
                        : t("admin.calendar.seriesEditWarning")
                    }
                  >
                    {editingOccurrenceStart
                      ? t("admin.calendar.occurrenceEditHelp")
                      : t("admin.calendar.seriesEditHelp")}
                  </Notice>
                ) : null}
                <Field label={t("admin.calendar.start")}>
                  <Input
                    autoFocus
                    required
                    type="datetime-local"
                    value={startsAt}
                    onChange={(event) => {
                      const nextStart = event.target.value
                      setStartsAt(nextStart)
                      if (!editing) {
                        setEndsAt(
                          ensureEndAfterStartInput(
                            nextStart,
                            endsAt,
                            calendarTimeZone,
                          ),
                        )
                      }
                    }}
                  />
                </Field>
                <Field label={t("admin.calendar.end")}>
                  <Input
                    required
                    type="datetime-local"
                    value={endsAt}
                    onChange={(event) => {
                      const nextEnd = event.target.value
                      setEndsAt(
                        editing
                          ? nextEnd
                          : ensureEndAfterStartInput(
                              startsAt,
                              nextEnd,
                              calendarTimeZone,
                            ),
                      )
                    }}
                  />
                </Field>
                <Text className="muted">
                  {t("admin.calendar.timeZone")}:{" "}
                  {calendarTimeZone}
                </Text>
                <Field label={t("admin.calendar.repeat")}>
                  <Select
                    value={repeatFrequency}
                    disabled={Boolean(editingOccurrenceStart)}
                    onChange={(event) => {
                      const frequency = event.target
                        .value as typeof repeatFrequency
                      setRepeatFrequency(frequency)
                      if (
                        frequency === "weekly" &&
                        repeatWeekdays.length === 0 &&
                        startsAt
                      ) {
                        setRepeatWeekdays([localDateTimeWeekday(startsAt)])
                      }
                    }}
                  >
                    <option value="none">
                      {t("admin.calendar.frequency.none")}
                    </option>
                    <option value="daily">
                      {t("admin.calendar.frequency.daily")}
                    </option>
                    <option value="weekly">
                      {t("admin.calendar.frequency.weekly")}
                    </option>
                    <option value="monthly">
                      {t("admin.calendar.frequency.monthly")}
                    </option>
                    <option value="yearly">
                      {t("admin.calendar.frequency.yearly")}
                    </option>
                  </Select>
                </Field>
                {repeatFrequency !== "none" ? (
                  <>
                    <Field
                      label={t(
                        `admin.calendar.repeatEvery.${new Intl.PluralRules(
                          locale,
                        ).select(
                          Number.isFinite(Number(repeatInterval))
                            ? Number(repeatInterval)
                            : 1,
                        )}`,
                        {
                          count: repeatInterval,
                          unit: t(
                            `admin.calendar.intervalUnits.${repeatFrequency}.${new Intl.PluralRules(
                              locale,
                            ).select(
                              Number.isFinite(Number(repeatInterval))
                                ? Number(repeatInterval)
                                : 1,
                            )}`,
                          ),
                        },
                      )}
                    >
                      <Input
                        type="number"
                        min={1}
                        max={999}
                        step={1}
                        required
                        value={repeatInterval}
                        disabled={Boolean(editingOccurrenceStart)}
                        onChange={(event) =>
                          setRepeatInterval(event.target.value)
                        }
                      />
                    </Field>
                    {repeatFrequency === "weekly" ? (
                      <Field label={t("admin.calendar.weekdays")}>
                        <div className="recurrence-weekdays">
                          {weekdayLabels.map((day, index) => (
                            <label key={day}>
                              <input
                                type="checkbox"
                                checked={repeatWeekdays.includes(index)}
                                disabled={Boolean(editingOccurrenceStart)}
                                onChange={(event) =>
                                  setRepeatWeekdays((current) =>
                                    event.target.checked
                                      ? [...current, index].sort(
                                          (left, right) => left - right,
                                        )
                                      : current.filter(
                                          (selectedDay) =>
                                            selectedDay !== index,
                                        ),
                                  )
                                }
                              />
                              {day}
                            </label>
                          ))}
                        </div>
                      </Field>
                    ) : null}
                    <Field label={t("admin.calendar.repeatEnds")}>
                      <Select
                        value={repeatEnd}
                        disabled={Boolean(editingOccurrenceStart)}
                        onChange={(event) =>
                          setRepeatEnd(event.target.value as typeof repeatEnd)
                        }
                      >
                        <option value="never">
                          {t("admin.calendar.repeatEnd.never")}
                        </option>
                        <option value="until">
                          {t("admin.calendar.repeatEnd.until")}
                        </option>
                        <option value="count">
                          {t("admin.calendar.repeatEnd.count")}
                        </option>
                      </Select>
                    </Field>
                    {repeatEnd === "until" ? (
                      <Field label={t("admin.calendar.lastIncludedDay")}>
                        <Input
                          type="date"
                          required
                          min={startsAt.slice(0, 10)}
                          value={repeatUntil}
                          disabled={Boolean(editingOccurrenceStart)}
                          onChange={(event) =>
                            setRepeatUntil(event.target.value)
                          }
                        />
                      </Field>
                    ) : null}
                    {repeatEnd === "count" ? (
                      <Field label={t("admin.calendar.totalOccurrences")}>
                        <Input
                          type="number"
                          min={1}
                          step={1}
                          required
                          value={repeatCount}
                          disabled={Boolean(editingOccurrenceStart)}
                          onChange={(event) =>
                            setRepeatCount(event.target.value)
                          }
                        />
                      </Field>
                    ) : null}
                  </>
                ) : null}
                <label className="settings-checkbox">
                  <Input
                    type="checkbox"
                    checked={organizerNoShow}
                    disabled={!canMarkNoShow}
                    onChange={(event) =>
                      setOrganizerNoShow(event.target.checked)
                    }
                  />
                  <span>{t("admin.calendar.organizerNoShow")}</span>
                </label>
                <Text className="muted">
                  {t("admin.calendar.organizerNoShowHelp")}
                </Text>
              </>
            ) : (
              <>
                <Text as="h3">{t("admin.calendar.reviewEvent")}</Text>
                <dl className="room-review">
                  <div>
                    <dt>{t("admin.calendar.event")}</dt>
                    <dd>{title}</dd>
                  </div>
                  <div>
                    <dt>{t("admin.calendar.room")}</dt>
                    <dd>
                      {recordText(
                        rooms.find((room) => String(room.id) === eventRoomId)
                          ?.name,
                        "—",
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("admin.calendar.displayOnScreens")}</dt>
                    <dd>
                      {displayOnScreens
                        ? t("admin.calendar.visibleOnScreens")
                        : t("admin.calendar.hiddenOnScreens")}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("admin.calendar.start")}</dt>
                    <dd>
                      {startsAt
                        ? formatDateTimeInput(
                            startsAt,
                            locale,
                            calendarTimeZone,
                          )
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("admin.calendar.end")}</dt>
                    <dd>
                      {endsAt
                        ? formatDateTimeInput(endsAt, locale, calendarTimeZone)
                        : "—"}
                    </dd>
                  </div>
                  {repeatFrequency !== "none" ? (
                    <div>
                      <dt>{t("admin.calendar.repeat")}</dt>
                      <dd>
                        {t(`admin.calendar.frequency.${repeatFrequency}`)}
                        {repeatInterval !== "1"
                          ? ` · ${t("admin.calendar.intervalSummary", {
                              count: repeatInterval,
                              unit: t(
                                `admin.calendar.intervalUnits.${repeatFrequency}.other`,
                              ),
                            })}`
                          : ""}
                        {repeatEnd === "until" && repeatUntil
                          ? ` · ${t("admin.calendar.untilDate", {
                              date: new Date(
                                `${repeatUntil}T12:00:00`,
                              ).toLocaleDateString(locale),
                            })}`
                          : repeatEnd === "count"
                            ? ` · ${t(
                                `admin.calendar.occurrenceCount.${new Intl.PluralRules(
                                  locale,
                                ).select(Number(repeatCount))}`,
                                { count: repeatCount },
                              )}`
                            : ""}
                      </dd>
                    </div>
                  ) : null}
                </dl>
                {repeatFrequency !== "none" ? (
                  <Card title={t("admin.calendar.recurrencePreviewTitle")}>
                    {recurrencePreviewError ? (
                      <Notice
                        tone="danger"
                        title={t("admin.calendar.recurrencePreviewFailed")}
                      >
                        {recurrencePreviewError}
                      </Notice>
                    ) : recurrencePreview.length ? (
                      <ol className="calendar-recurrence-preview">
                        {recurrencePreview.slice(0, 5).map((record) => {
                          const data = recordData(record)
                          return (
                            <li key={String(record.occurrenceId || record.id)}>
                              {new Date(String(data.startsAt)).toLocaleString(
                                locale,
                                {
                                  timeZone: calendarTimeZone,
                                  dateStyle: "medium",
                                  timeStyle: "short",
                                },
                              )}
                            </li>
                          )
                        })}
                      </ol>
                    ) : (
                      <Text className="muted">
                        {t("admin.calendar.recurrencePreviewLoading")}
                      </Text>
                    )}
                  </Card>
                ) : null}
                {roomConflicts.length ? (
                  <Card title={t("admin.calendar.roomConflictsTitle")}>
                    <Notice
                      tone="warning"
                      title={t("admin.calendar.roomConflictsWarning")}
                    >
                      {roomConflicts.slice(0, 5).map((conflict, index) => (
                        <div key={`${String(conflict.id)}-${index}`}>
                          {String(conflict.title)} ·{" "}
                          {new Date(String(conflict.startsAt)).toLocaleString(
                            locale,
                            {
                              timeZone: calendarTimeZone,
                              dateStyle: "medium",
                              timeStyle: "short",
                            },
                          )}
                        </div>
                      ))}
                      {roomConflicts.length > 5
                        ? t("admin.calendar.moreConflicts", {
                            count: roomConflicts.length - 5,
                          })
                        : ""}
                    </Notice>
                    <div className="button-row">
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          setWizardStep(1)
                          setRoomConflicts([])
                          setIgnoreRoomConflicts(false)
                        }}
                      >
                        {t("admin.calendar.resolveConflicts")}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => {
                          setIgnoreRoomConflicts(true)
                          setRoomConflicts([])
                        }}
                      >
                        {t("admin.calendar.continueDespiteConflicts")}
                      </Button>
                    </div>
                  </Card>
                ) : null}
              </>
            )}
            {error ? (
              <Notice
                tone="danger"
                title={t("admin.calendar.verifyEventError")}
              >
                {error}
              </Notice>
            ) : null}
            <div className="wizard-actions">
              {editing && selectedOccurrence ? (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={saving}
                    onClick={() =>
                      void toggleOccurrenceCancellation(selectedOccurrence)
                    }
                  >
                    {recordData(selectedOccurrence).status === "cancelled"
                      ? t("admin.calendar.restoreOccurrence")
                      : t("admin.calendar.cancelOccurrence")}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={
                      saving ||
                      recordData(selectedOccurrence).status === "cancelled" ||
                      !canMarkOccurrenceAbsent(selectedOccurrence)
                    }
                    aria-pressed={
                      recordData(selectedOccurrence).organizerNoShow === true
                    }
                    onClick={() =>
                      void toggleOrganizerNoShow(selectedOccurrence)
                    }
                  >
                    {recordData(selectedOccurrence).organizerNoShow === true ? (
                      <Check aria-hidden="true" />
                    ) : (
                      <UserRound aria-hidden="true" />
                    )}
                    {recordData(selectedOccurrence).organizerNoShow === true
                      ? t("admin.calendar.clearOrganizerNoShow")
                      : t("admin.calendar.markOrganizerNoShow")}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={saving}
                    onClick={() => duplicateEvent(selectedOccurrence)}
                  >
                    <Copy aria-hidden="true" />
                    {t("admin.calendar.duplicateEvent")}
                  </Button>
                </>
              ) : null}
              <Button
                variant="ghost"
                disabled={saving}
                onClick={closeEventWizard}
              >
                {t("common.cancel")}
              </Button>
              {wizardStep > 0 ? (
                <Button
                  variant="secondary"
                  onClick={() => setWizardStep((step) => step - 1)}
                >
                  {t("common.previous")}
                </Button>
              ) : null}
              <Button variant="primary" type="submit" disabled={saving}>
                {saving
                  ? t("common.saving")
                  : wizardStep === 2
                    ? editing
                      ? t("admin.calendar.saveChanges")
                      : t("admin.calendar.createEvent")
                    : t("common.continue")}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
      {cancellationTarget ? (
        <Modal
          title={t("admin.calendar.cancelScopeTitle")}
          onClose={() => setCancellationTarget(null)}
        >
          <Text>{t("admin.calendar.cancelScopePrompt")}</Text>
          <div className="button-row">
            <Button
              variant="secondary"
              onClick={() => {
                const target = cancellationTarget
                setCancellationTarget(null)
                void toggleOccurrenceCancellation(target, "occurrence")
              }}
            >
              {t("admin.calendar.cancelThisOccurrence")}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                const target = cancellationTarget
                setCancellationTarget(null)
                void toggleOccurrenceCancellation(target, "series")
              }}
            >
              {t("admin.calendar.cancelEntireSeries")}
            </Button>
          </div>
        </Modal>
      ) : null}
      {view === "list" ? (
        <div className="calendar-list-filters">
          <Field label={t("admin.calendar.filterFromDate")}>
            <Input
              type="date"
              value={listFrom}
              max={listTo || undefined}
              onChange={(event) => setListFrom(event.target.value)}
            />
          </Field>
          <Field label={t("admin.calendar.filterToDate")}>
            <Input
              type="date"
              value={listTo}
              min={listFrom || undefined}
              onChange={(event) => setListTo(event.target.value)}
            />
          </Field>
          <Field label={t("admin.calendar.sortByName")}>
            <Select
              value={listSort}
              onChange={(event) =>
                setListSort(event.target.value as typeof listSort)
              }
            >
              <option value="asc">
                {t("admin.calendar.sortNameAscending")}
              </option>
              <option value="desc">
                {t("admin.calendar.sortNameDescending")}
              </option>
            </Select>
          </Field>
        </div>
      ) : null}
      {view === "list" && listDateRangeIncomplete ? (
        <Text className="muted">{t("admin.calendar.filterDateHint")}</Text>
      ) : null}
      {view === "list" && listDateRangeInvalid ? (
        <Notice tone="danger" title={t("admin.calendar.filterDateInvalid")} />
      ) : null}
      {loading ? (
        <EmptyState
          title={t("admin.calendar.loading")}
          description={t("admin.calendar.loadingHelp")}
          loading
        />
      ) : view === "list" ? (
        <Card>
          <div className="table-head">
            <span>{t("admin.calendar.event")}</span>
            <span>{t("admin.calendar.room")}</span>
            <span>{t("admin.calendar.date")}</span>
            <span>{t("admin.calendar.start")}</span>
            <span>{t("admin.calendar.end")}</span>
            <span>{t("admin.calendar.status")}</span>
          </div>
          {sortedRecords.length ? (
            <div className="data-rows">
              {sortedRecords.map((record) => {
                const data = recordData(record)
                const start = new Date(String(data.startsAt))
                const end = new Date(String(data.endsAt))
                const room = rooms.find((item) => item.id === data.roomId)
                return (
                  <div
                    className="data-row calendar-event-row"
                    key={String(record.occurrenceId || record.id)}
                  >
                    <span>
                      {recordText(data.title, recordText(record.name))}
                    </span>
                    <span>
                      {recordText(room?.name, recordText(data.roomId))}
                    </span>
                    <span>
                      {start.toLocaleDateString(locale, { timeZone: calendarTimeZone })}
                    </span>
                    <span>
                      {start.toLocaleTimeString(locale, {
                        hour: "2-digit",
                        minute: "2-digit",
                        timeZone: calendarTimeZone,
                      })}
                    </span>
                    <span>
                      {end.toLocaleTimeString(locale, {
                        hour: "2-digit",
                        minute: "2-digit",
                        timeZone: calendarTimeZone,
                      })}
                    </span>
                    <Badge
                      tone={data.status === "cancelled" ? "neutral" : "success"}
                    >
                      {t(
                        data.status === "cancelled"
                          ? "admin.calendar.statusValues.cancelled"
                          : "admin.calendar.statusValues.scheduled",
                      )}
                    </Badge>
                    {canWrite ? eventActions(record, data) : null}
                  </div>
                )
              })}
            </div>
          ) : (
            <EmptyState
              title={t("admin.calendar.noEvents")}
              description={t("admin.calendar.noEventsForPeriod")}
            />
          )}
        </Card>
      ) : view === "month" ? (
        <section
          className="calendar-month"
          aria-label={t("admin.calendar.monthlyCalendar")}
        >
          <div className="calendar-month__weekdays">
            {weekdayLabels.map((weekday, index) => (
              <Text key={index} className="calendar-weekday">
                {weekday}
              </Text>
            ))}
          </div>
          {Array.from({ length: 6 }, (_, weekIndex) => {
            const weekDays = visibleDays.slice(weekIndex * 7, weekIndex * 7 + 7)
            const weekStart = weekDays[0]
            const weekEvents = records.flatMap((record) => {
              const data = recordData(record)
              const start = new Date(
                dateTimeInputInTimeZone(data.startsAt, calendarTimeZone),
              )
              const end = new Date(
                dateTimeInputInTimeZone(data.endsAt, calendarTimeZone),
              )
              if (
                !Number.isFinite(start.getTime()) ||
                !Number.isFinite(end.getTime())
              )
                return []
              return [
                {
                  id: String(record.occurrenceId || record.id),
                  start,
                  end,
                  title: recordText(
                    data.title,
                    recordText(record.name, t("admin.calendar.event")),
                  ),
                  record,
                },
              ]
            })
            const segments = monthEventSegments(weekEvents, weekStart)
            const visualMonth = monthEventVisualLayout(segments)
            return (
              <div
                className="calendar-month__week"
                key={localDateValue(weekStart)}
              >
                <div className="calendar-month__dates">
                  {weekDays.map((day) => {
                    const isOutside = day.getMonth() !== selected.getMonth()
                    const dateKey = localDateValue(day)
                    const visibleEvents = segments.filter(
                      (segment) =>
                        segment.lane < 3 &&
                        segment.startOffset <= weekDays.indexOf(day) &&
                        segment.startOffset + segment.span >
                          weekDays.indexOf(day),
                    )
                    const totalEvents = eventsForDay(day).length
                    return (
                      <div
                        className={`calendar-month__date ${
                          isOutside ? "is-outside" : ""
                        }`}
                        key={dateKey}
                      >
                        <span>{day.getDate()}</span>
                        {totalEvents > visibleEvents.length ? (
                          <span className="calendar-month__overflow">
                            +{totalEvents - visibleEvents.length}
                          </span>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
                <MonthCalendarBands
                  events={visualMonth.events}
                  laneHeights={visualMonth.laneHeights}
                  locale={locale}
                  disabled={!canWrite}
                  onEvent={(record) => editEvent(record)}
                />
              </div>
            )
          })}
        </section>
      ) : view === "day" ? (
        <section
          className="day-timeline"
          aria-label={t("admin.calendar.dayPlanning")}
        >
          <div className="day-timeline__header">
            <span>{t("admin.calendar.room")}</span>
            <div className="day-timeline__axis">
              {[0, 6, 12, 18, 24].map((hour) => (
                <span key={hour} style={{ left: `${(hour / 24) * 100}%` }}>
                  {String(hour).padStart(2, "0")}:00
                </span>
              ))}
            </div>
          </div>
          {(timelineRooms.length
            ? timelineRooms
            : [{ id: "", name: t("admin.calendar.noRoom") }]
          ).map((room) => {
            const roomEvents = dayRecords
              .map((record) => ({ record, data: recordData(record) }))
              .filter(
                ({ data }) =>
                  String(data.roomId || "") === String(room.id || ""),
              )
              .flatMap(({ record, data }) => {
                const start = Date.parse(
                  dateTimeInputInTimeZone(data.startsAt, calendarTimeZone),
                )
                const end = Date.parse(
                  dateTimeInputInTimeZone(data.endsAt, calendarTimeZone),
                )
                return Number.isFinite(start) && Number.isFinite(end)
                  ? [
                      {
                        id: String(record.occurrenceId || record.id),
                        record,
                        title: recordText(
                          data.title,
                          recordText(record.name, t("admin.calendar.event")),
                        ),
                        start,
                        end,
                      },
                    ]
                  : []
              })
            const placements = assignConcurrentColumns(roomEvents)
            return (
              <div className="day-timeline__room" key={String(room.id)}>
                <strong>
                  {recordText(room.name, t("admin.calendar.noRoom"))}
                </strong>
                <div className="day-timeline__lane">
                  {[6, 12, 18].map((hour) => (
                    <span
                      className="day-timeline__gridline"
                      style={{ left: `${(hour / 24) * 100}%` }}
                      key={hour}
                    />
                  ))}
                  {placements.map((event) => {
                    const position = dayEventPercent(
                      event.start,
                      event.end,
                      selected,
                    )
                    return (
                      <button
                        type="button"
                        className="day-timeline__event"
                        key={event.id}
                        disabled={!canWrite}
                        style={{
                          left: `${position.left}%`,
                          width: `${position.width}%`,
                          top: `${(50 * event.column) / event.columns + 2}px`,
                          height: `${46 / event.columns}px`,
                        }}
                        onClick={() => editEvent(event.record)}
                        title={`${event.title} · ${new Date(event.start).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}`}
                      >
                        <span>{event.title}</span>
                        {event.columns === 1 ? (
                          <small>
                            {new Date(event.start).toLocaleTimeString(locale, {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                            –
                            {new Date(event.end).toLocaleTimeString(locale, {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </small>
                        ) : null}
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
          <div className="day-timeline__empty">
            {records.length ? "" : t("admin.calendar.noEventsForDay")}
          </div>
        </section>
      ) : (
        <section className="calendar-grid calendar-grid--week">
          {visibleDays.map((day) => (
            <div className="calendar-day" key={localDateValue(day)}>
              <Text className="calendar-day__date">
                {day.toLocaleDateString(locale, {
                  weekday: "long",
                  day: "numeric",
                  month: "short",
                })}
              </Text>
              <div className="calendar-day__events">
                {eventsForDay(day).map((record) => {
                  const data = recordData(record)
                  const start = new Date(String(data.startsAt))
                  const end = new Date(String(data.endsAt))
                  const room = rooms.find((item) => item.id === data.roomId)
                  return (
                    <article
                      className="calendar-event"
                      key={String(record.occurrenceId || record.id)}
                    >
                      <Text as="span" className="calendar-event__title">
                        {recordText(
                          data.title,
                          recordText(record.name, t("admin.calendar.event")),
                        )}
                      </Text>
                      <Text as="span" className="calendar-event__time">
                        {start.toLocaleTimeString(locale, {
                          hour: "2-digit",
                          minute: "2-digit",
                          timeZone: calendarTimeZone,
                        })}
                        –
                        {end.toLocaleTimeString(locale, {
                          hour: "2-digit",
                          minute: "2-digit",
                          timeZone: calendarTimeZone,
                        })}
                      </Text>
                      <Text as="span" className="calendar-event__room">
                        {recordText(room?.name, "")}
                      </Text>
                      {canWrite ? eventActions(record, data) : null}
                    </article>
                  )
                })}
              </div>
            </div>
          ))}
        </section>
      )}
      {meetingConflict ? (
        <Modal
          title={t("admin.calendar.versionConflict")}
          wide
          onClose={() => {
            setMeetingConflict(null)
            setError(t("admin.calendar.versionConflictDismissed"))
          }}
        >
          <div className="stack screen-action-dialog">
            <Notice tone="warning" title={t("admin.calendar.conflictDetected")}>
              {t("admin.calendar.conflictExplanation")}
            </Notice>
            {meetingConflict.retried ? (
              <Notice tone="danger" title={t("admin.calendar.secondConflict")}>
                {t("admin.calendar.secondConflictHelp")}
              </Notice>
            ) : null}
            {meetingConflict.error ? (
              <Notice tone="danger" title={t("admin.calendar.operationFailed")}>
                {meetingConflict.error}
              </Notice>
            ) : null}
            <Card
              title={t("admin.calendar.serverVersion", {
                version: String(meetingConflict.current.version),
              })}
            >
              {meetingConflictDetails(meetingConflict.current)}
            </Card>
            <Card title={t("admin.calendar.localDraft")}>
              {meetingConflictDetails(meetingConflict.submitted)}
            </Card>
            <div className="button-row modal__footer">
              <Button
                variant="secondary"
                disabled={saving}
                onClick={keepServerVersion}
              >
                {t("admin.calendar.keepServerVersion")}
              </Button>
              <Button
                variant="primary"
                disabled={saving}
                onClick={() => void retryLocalVersion()}
              >
                {t("admin.calendar.retryLocalVersion")}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  )
}

function WeekCalendar() {
  const { t } = useLocale()
  return (
    <Card title={t("admin.calendar.weekPlanning")} className="week-card">
      <div className="time-ruler" aria-hidden="true">
        <span>08:00</span>
        <span>10:00</span>
        <span>12:00</span>
        <span>14:00</span>
        <span>16:00</span>
        <span>18:00</span>
      </div>
      <div className="calendar-canvas">
        <div className="calendar-canvas__empty">
          <CalendarDays aria-hidden="true" />
          <Text>{t("admin.calendar.noEventsToPlace")}</Text>
        </div>
      </div>
    </Card>
  )
}

function LayoutsPage() {
  const canWriteLayouts = usePermission("layouts:write")
  if (!canWriteLayouts) return <SystemStatePage state="forbidden" />
  return <LayoutCatalogue />
}

function ContentReplacementPage({
  mode = "quick-message",
}: {
  mode?: "quick-message" | "announcement"
}) {
  const api = useAdminApi()
  const { t, locale } = useLocale()
  const canPublish = usePermission("assets:write")
  const [sourceType, setSourceType] = useState<"media" | "playlist">("media")
  const [sourceId, setSourceId] = useState("")
  const [message, setMessage] = useState("")
  const [publishedAt, setPublishedAt] = useState("")
  const [records, setRecords] = useState<ApiRecord[]>([])
  const [sourceSearch, setSourceSearch] = useState("")
  const [sourceLoading, setSourceLoading] = useState(true)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [sourceError, setSourceError] = useState("")
  const [success, setSuccess] = useState("")
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError("")
    void api
      .getContentReplacement(controller.signal)
      .then((record) => {
        if (controller.signal.aborted) return
        setMessage(typeof record.message === "string" ? record.message : "")
        setSourceType(record.sourceType === "playlist" ? "playlist" : "media")
        setSourceId(typeof record.sourceId === "string" ? record.sourceId : "")
        setPublishedAt(
          typeof record.publishedAt === "string" ? record.publishedAt : "",
        )
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : t("admin.contentReplacement.loadFailed"),
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [api, attempt, t])

  useEffect(() => {
    const controller = new AbortController()
    const domain = sourceType === "media" ? "media" : "playlists"
    const timer = window.setTimeout(() => {
      setSourceLoading(true)
      setSourceError("")
      void api
        .query(domain, {
          page: 1,
          search: sourceSearch.trim() || undefined,
          signal: controller.signal,
        })
        .then((result) => {
          if (!controller.signal.aborted) setRecords(result.items)
        })
        .catch((cause: unknown) => {
          if (!controller.signal.aborted) {
            setRecords([])
            setSourceError(
              cause instanceof Error
                ? cause.message
                : t("admin.contentReplacement.libraryLoadFailed"),
            )
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setSourceLoading(false)
        })
    }, 180)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [api, sourceSearch, sourceType, t])

  async function publishReplacement(event: FormEvent) {
    event.preventDefault()
    if (!canPublish) {
      setError(t("admin.contentReplacement.permissionDenied"))
      return
    }
    if (!sourceId) {
      setError(t("admin.contentReplacement.sourceRequired"))
      return
    }
    setBusy(true)
    setError("")
    setSuccess("")
    try {
      const record = await api.publishContentReplacement({
        message: message.trim(),
        sourceType,
        sourceId,
      })
      const confirmation =
        typeof record.publishedAt === "string" ? record.publishedAt : ""
      if (!confirmation || !Number.isFinite(Date.parse(confirmation))) {
        throw new Error(t("admin.contentReplacement.publishNotConfirmed"))
      }
      setPublishedAt(confirmation)
      setSuccess(t("admin.contentReplacement.published"))
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.contentReplacement.publishFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function unpublishReplacement() {
    if (!canPublish) {
      setError(t("admin.contentReplacement.permissionDenied"))
      return
    }
    setBusy(true)
    setError("")
    setSuccess("")
    try {
      await api.unpublishContentReplacement()
      setMessage("")
      setSourceId("")
      setPublishedAt("")
      setSuccess(t("admin.contentReplacement.unpublished"))
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.contentReplacement.unpublishFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  const selectedRecordIsLoaded = records.some(
    (record) => String(record.id || "") === sourceId,
  )
  const listLabel =
    sourceType === "media"
      ? t("admin.contentReplacement.media")
      : t("admin.contentReplacement.playlist")

  return (
    <>
      <PageHeader
        eyebrow={t(
          mode === "announcement"
            ? "admin.contentReplacement.announcement.eyebrow"
            : "admin.contentReplacement.eyebrow",
        )}
        title={t(
          mode === "announcement"
            ? "admin.contentReplacement.announcement.title"
            : "admin.contentReplacement.title",
        )}
        description={t(
          mode === "announcement"
            ? "admin.contentReplacement.announcement.description"
            : "admin.contentReplacement.description",
        )}
      />
      {error ? (
        <Notice
          tone="danger"
          title={t("admin.contentReplacement.publishUnavailable")}
        >
          {error}
        </Notice>
      ) : null}
      {success ? (
        <Notice
          tone="success"
          title={t("admin.contentReplacement.publishConfirmed")}
        >
          {success}
        </Notice>
      ) : null}
      {loading ? (
        <EmptyState
          title={t("admin.contentReplacement.loading")}
          description={t("admin.contentReplacement.loadingHelp")}
          loading
        />
      ) : (
        <Card title={t("admin.contentReplacement.cardTitle")}>
          {!canPublish ? (
            <Notice
              tone="neutral"
              title={t("admin.contentReplacement.readOnly")}
            >
              {t("admin.contentReplacement.readOnlyHelp")}
            </Notice>
          ) : null}
          {publishedAt ? (
            <Text className="content-replacement__published">
              {t("admin.contentReplacement.lastPublished", {
                date: new Date(publishedAt).toLocaleString(locale),
              })}
            </Text>
          ) : (
            <Text className="content-replacement__published">
              {t("admin.contentReplacement.noPublication")}
            </Text>
          )}
          {publishedAt && canPublish ? (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => void unpublishReplacement()}
            >
              {busy
                ? t("admin.contentReplacement.unpublishing")
                : t("admin.contentReplacement.unpublish")}
            </Button>
          ) : null}
          <form
            className="form-grid"
            onSubmit={(event) => void publishReplacement(event)}
          >
            <fieldset
              className="content-replacement__fields"
              disabled={!canPublish || busy}
            >
              <Field
                label={t("admin.contentReplacement.message")}
                hint={t("admin.contentReplacement.messageHelp")}
              >
                <Textarea
                  maxLength={2000}
                  rows={5}
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                />
              </Field>
              <Segmented
                label={t("admin.contentReplacement.contentType")}
                options={[
                  {
                    label: t("admin.contentReplacement.media"),
                    value: "media",
                  },
                  {
                    label: t("admin.contentReplacement.playlist"),
                    value: "playlist",
                  },
                ]}
                value={sourceType}
                onChange={(value) => {
                  setSourceType(value === "playlist" ? "playlist" : "media")
                  setSourceId("")
                }}
              />
              <Field
                label={listLabel}
                hint={
                  sourceType === "media"
                    ? t("admin.contentReplacement.selectMediaHelp")
                    : t("admin.contentReplacement.selectPlaylistHelp")
                }
                error={sourceError || undefined}
              >
                <div className="stack">
                  <Input
                    type="search"
                    aria-label={t("admin.contentReplacement.searchSource", {
                      source: listLabel.toLocaleLowerCase(locale),
                    })}
                    placeholder={t("admin.contentReplacement.searchSource", {
                      source: listLabel.toLocaleLowerCase(locale),
                    })}
                    value={sourceSearch}
                    onChange={(event) => setSourceSearch(event.target.value)}
                  />
                  <Select
                    required
                    aria-label={listLabel}
                    value={sourceId}
                    onChange={(event) => setSourceId(event.target.value)}
                    disabled={sourceLoading || Boolean(sourceError)}
                  >
                    <option value="">
                      {sourceLoading
                        ? t("admin.contentReplacement.loadingOption")
                        : t(
                            sourceType === "media"
                              ? "admin.contentReplacement.chooseMedia"
                              : "admin.contentReplacement.choosePlaylist",
                          )}
                    </option>
                    {sourceId && !selectedRecordIsLoaded ? (
                      <option value={sourceId}>
                        {t("admin.contentReplacement.previousSelection", {
                          id: sourceId,
                        })}
                      </option>
                    ) : null}
                    {records.map((record) => (
                      <option key={String(record.id)} value={String(record.id)}>
                        {String(record.name || record.title || record.id)}
                      </option>
                    ))}
                  </Select>
                  {sourceLoading ? (
                    <Text className="muted" role="status">
                      {t("admin.contentReplacement.loadingLibrary")}
                    </Text>
                  ) : null}
                  {!sourceLoading && !sourceError && records.length === 0 ? (
                    <Text className="muted">
                      {t("admin.contentReplacement.noResults")}
                    </Text>
                  ) : null}
                </div>
              </Field>
              {sourceError ? (
                <Notice
                  tone="danger"
                  title={t("admin.contentReplacement.sourceUnavailable", {
                    source: listLabel,
                  })}
                >
                  {sourceError}
                </Notice>
              ) : null}
            </fieldset>
            <Button
              type="submit"
              variant="primary"
              disabled={
                busy ||
                loading ||
                !canPublish ||
                !sourceId ||
                sourceLoading ||
                Boolean(sourceError)
              }
            >
              {busy
                ? t("admin.contentReplacement.publishing")
                : t("admin.contentReplacement.saveAndPublish")}
            </Button>
          </form>
          {error ? (
            <Button
              variant="ghost"
              disabled={loading || busy}
              onClick={() => setAttempt((current) => current + 1)}
            >
              {t("admin.contentReplacement.reload")}
            </Button>
          ) : null}
        </Card>
      )}
    </>
  )
}

function AnnouncementsRoute() {
  const canWriteAnnouncements = usePermission("assets:write")
  return <AnnouncementsPage canWrite={canWriteAnnouncements} />
}

function NewsRoute() {
  const canWriteNews = usePermission("assets:write")
  return <NewsPage canWrite={canWriteNews} />
}

function GenericPage({ definition }: { definition: PageDefinition }) {
  const api = useAdminApi()
  const { locale, t } = useLocale()
  const { confirm } = useDialogs()
  const writePermissionByDomain: Record<string, string> = {
    media: "assets:write",
    playlists: "playlists:write",
    templates: "templates:write",
    alerts: "alerts:write",
    logs: "maintenance:write",
    "room-usage": "operations:read",
  }
  const canWrite = usePermission(
    writePermissionByDomain[definition.domain] || "operations:write",
  )
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(1)
  const [mediaType, setMediaType] = useState("all")
  const [mediaSort, setMediaSort] = useState("name-asc")
  const [selectedMediaId, setSelectedMediaId] = useState("")
  const [usageFrom, setUsageFrom] = useState("")
  const [usageTo, setUsageTo] = useState("")
  const [logLevel, setLogLevel] = useState("")
  const [logSource, setLogSource] = useState("")
  const [logFrom, setLogFrom] = useState("")
  const [logTo, setLogTo] = useState("")
  const [playlistEditor, setPlaylistEditor] = useState<{
    id?: string
    name: string
    items: PlaylistItem[]
    screenIds: string[]
    groupIds: string[]
  } | null>(null)
  const [playlistAssets, setPlaylistAssets] = useState<ApiRecord[]>([])
  const [playlistScreens, setPlaylistScreens] = useState<ApiRecord[]>([])
  const [playlistGroups, setPlaylistGroups] = useState<ApiRecord[]>([])
  const [assetToAdd, setAssetToAdd] = useState("")
  const [resolvingDurationId, setResolvingDurationId] = useState("")
  const [playlistExternalUrl, setPlaylistExternalUrl] = useState("")
  const [playlistPreviewIndex, setPlaylistPreviewIndex] =
    useState<number | null>(null)
  const [templateLayouts, setTemplateLayouts] = useState<ApiRecord[]>([])
  const [templateDraft, setTemplateDraft] = useState<TemplateDraft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const { records, total, loading, error: resourceError, refresh } = useResourceList(
    definition.domain,
    {
      search,
      page: definition.domain === "media" ? 1 : page,
      allPages: definition.domain === "media",
      ...(definition.domain === "room-usage"
        ? {
            filters: {
              ...(usageFrom ? { from: dateFilterValue(usageFrom) } : {}),
              ...(usageTo ? { to: dateFilterValue(usageTo, true) } : {}),
            },
          }
        : definition.domain === "logs"
          ? {
              filters: {
                ...(logLevel ? { level: logLevel } : {}),
                ...(logSource.trim() ? { source: logSource.trim() } : {}),
                ...(logFrom ? { from: dateFilterValue(logFrom) } : {}),
                ...(logTo ? { to: dateFilterValue(logTo, true) } : {}),
              },
            }
          : {}),
    },
  )
  const pageSize = 50
  const mediaRecords =
    definition.domain === "media"
      ? records
          .filter((record) => {
            const mime = recordText(record.mime, "").toLowerCase()
            if (mediaType === "all") return true
            if (mediaType === "image") return mime.startsWith("image/")
            if (mediaType === "video") return mime.startsWith("video/")
            if (mediaType === "audio") return mime.startsWith("audio/")
            return mime === "application/pdf"
          })
          .sort((left, right) => {
            const leftName = recordText(
              left.originalName,
              recordText(left.name, ""),
            )
            const rightName = recordText(
              right.originalName,
              recordText(right.name, ""),
            )
            const nameOrder = leftName.localeCompare(rightName, locale, {
              sensitivity: "base",
              numeric: true,
            })
            if (mediaSort === "name-desc") return -nameOrder
            if (mediaSort === "largest")
              return (
                Number(right.size || 0) - Number(left.size || 0) || nameOrder
              )
            if (mediaSort === "smallest")
              return (
                Number(left.size || 0) - Number(right.size || 0) || nameOrder
              )
            const leftDate = Date.parse(String(left.createdAt || "")) || 0
            const rightDate = Date.parse(String(right.createdAt || "")) || 0
            if (mediaSort === "newest") return rightDate - leftDate || nameOrder
            if (mediaSort === "oldest") return leftDate - rightDate || nameOrder
            return nameOrder
          })
      : records
  const mediaTotal = mediaRecords.length
  const pageCount = Math.max(
    1,
    Math.ceil((definition.domain === "media" ? mediaTotal : total) / pageSize),
  )
  const displayedRecords =
    definition.domain === "media"
      ? mediaRecords.slice((page - 1) * pageSize, page * pageSize)
      : records
  const selectedMedia =
    definition.domain === "media"
      ? (mediaRecords.find(
          (record) => String(record.id || "") === selectedMediaId,
        ) ?? mediaRecords[0])
      : undefined
  const isResourcePage = [
    "media",
    "playlists",
    "templates",
    "room-usage",
    "alerts",
    "logs",
  ].includes(definition.domain)
  const transitionLabel = (transition: PlaylistItem["transition"]) =>
    t(`admin.generic.transitions.${transition === "cut" ? "cut" : transition}`)

  async function openTemplateEditor(record?: ApiRecord) {
    setError("")
    setMessage("")
    setBusy(true)
    try {
      const layouts = await api.query("layouts")
      setTemplateLayouts(layouts.items)
      if (record) {
        const { state: _state, ...data } = recordData(record)
        setTemplateDraft({
          id: String(record.id),
          name: recordText(record.name, ""),
          sourceLayoutId: "",
          data,
        })
      } else {
        const firstLayout = layouts.items[0]
        const layoutData = firstLayout ? recordData(firstLayout) : {}
        const { state: _state, ...data } = layoutData
        setTemplateDraft({
          name: "",
          sourceLayoutId: firstLayout ? String(firstLayout.id) : "",
          data: firstLayout
            ? data
            : {
                schemaVersion: 1,
                format: "landscape",
                resolution: { width: 1920, height: 1080 },
                widgets: [],
              },
        })
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.generic.errors.layoutsForTemplate"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function saveTemplate(event: FormEvent) {
    event.preventDefault()
    if (!canWrite) return
    if (!templateDraft?.name.trim()) {
      setError(t("admin.generic.errors.templateNameRequired"))
      return
    }
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const { state: _state, ...data } = templateDraft.data
      await api.create("templates", {
        ...(templateDraft.id ? { id: templateDraft.id } : {}),
        name: templateDraft.name.trim(),
        data,
      })
      setTemplateDraft(null)
      setMessage(
        templateDraft.id
          ? t("admin.generic.templateUpdated")
          : t("admin.generic.templateCreated"),
      )
      refresh()
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.generic.errors.templateSaveFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function openPlaylistEditor(record?: ApiRecord) {
    setError("")
    setMessage("")
    setBusy(true)
    try {
      const loadAllRecords = async (domain: string) => {
        const firstPage = await api.query(domain, { page: 1 })
        const result = [...firstPage.items]
        const pageCount = Math.ceil(firstPage.total / firstPage.pageSize)
        for (let pageNumber = 2; pageNumber <= pageCount; pageNumber += 1) {
          const pageResult = await api.query(domain, { page: pageNumber })
          result.push(...pageResult.items)
        }
        return result
      }
      const [assets, screens, groups] = await Promise.all([
        loadAllRecords("media"),
        loadAllRecords("screens"),
        loadAllRecords("groups"),
      ])
      setPlaylistAssets(assets)
      setPlaylistScreens(screens)
      setPlaylistGroups(groups)
      if (record) {
        const data = recordData(record)
        const items = Array.isArray(data.items) ? data.items : []
        setPlaylistEditor({
          id: String(record.id),
          name: recordText(record.name, ""),
          items: items.flatMap((item, order) => {
            const value = objectRecord(item)
            if (typeof value.id !== "string") return []
            if (
              typeof value.assetId !== "string" &&
              typeof value.url !== "string"
            )
              return []
            return [
              {
                id: value.id,
                ...(typeof value.assetId === "string"
                  ? { assetId: value.assetId }
                  : { url: value.url as string }),
                durationSeconds: Number(value.durationSeconds) || 30,
                transition:
                  value.transition === "fade" ||
                  value.transition === "slide" ||
                  value.transition === "wipe" ||
                  value.transition === "zoom"
                    ? value.transition
                    : "cut",
                transitionDurationSeconds:
                  Number.isFinite(Number(value.transitionDurationSeconds)) &&
                  Number(value.transitionDurationSeconds) >= 0 &&
                  Number(value.transitionDurationSeconds) <= 10
                    ? Number(value.transitionDurationSeconds)
                    : 0,
                order,
              },
            ]
          }),
          screenIds: Array.isArray(data.screenIds)
            ? data.screenIds.filter(
                (id): id is string => typeof id === "string",
              )
            : [],
          groupIds: Array.isArray(data.groupIds)
            ? data.groupIds.filter(
                (id): id is string => typeof id === "string",
              )
            : [],
        })
      } else {
        setPlaylistEditor({
          name: "",
          items: [],
          screenIds: [],
          groupIds: [],
        })
      }
      setPlaylistExternalUrl("")
      setPlaylistPreviewIndex(null)
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.generic.errors.mediaLoadFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function savePlaylist(event: FormEvent) {
    event.preventDefault()
    if (!canWrite) return
    if (!playlistEditor?.name.trim()) {
      setError(t("admin.generic.errors.playlistNameRequired"))
      return
    }
    if (!playlistEditor.items.length) {
      setError(t("admin.generic.errors.playlistNeedsMedia"))
      return
    }
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await api.create("playlists", {
        ...(playlistEditor.id ? { id: playlistEditor.id } : {}),
        name: playlistEditor.name.trim(),
        data: {
          items: playlistEditor.items.map((item, order) => ({
            id: item.id,
            ...(item.assetId ? { assetId: item.assetId } : { url: item.url }),
            durationSeconds: item.durationSeconds,
            transition: item.transition,
            transitionDurationSeconds: item.transitionDurationSeconds,
            order,
          })),
          screenIds: playlistEditor.screenIds,
          groupIds: playlistEditor.groupIds,
          state: "draft",
        },
      })
      setMessage(
        playlistEditor.id
          ? t("admin.generic.playlistUpdated")
          : t("admin.generic.playlistCreated"),
      )
      setPlaylistEditor(null)
      refresh()
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.generic.errors.playlistSaveFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  function movePlaylistItem(index: number, direction: -1 | 1) {
    reorderPlaylistItem(index, index + direction)
  }

  function reorderPlaylistItem(sourceIndex: number, targetIndex: number) {
    setPlaylistEditor((current) => {
      if (!current) return current
      if (
        sourceIndex < 0 ||
        targetIndex < 0 ||
        sourceIndex >= current.items.length ||
        targetIndex >= current.items.length
      ) {
        return current
      }
      const items = [...current.items]
      const [moved] = items.splice(sourceIndex, 1)
      if (!moved) return current
      items.splice(targetIndex, 0, moved)
      return {
        ...current,
        items: items.map((item, order) => ({ ...item, order })),
      }
    })
  }

  function togglePlaylistTarget(
    field: "screenIds" | "groupIds",
    id: string,
    checked: boolean,
  ) {
    setPlaylistEditor((current) => {
      if (!current) return current
      const selected = new Set(current[field])
      if (checked) selected.add(id)
      else selected.delete(id)
      return { ...current, [field]: [...selected] }
    })
  }

  async function changePlaylistPublication(record: ApiRecord) {
    if (!canWrite) return
    const published =
      typeof record.publishedData === "object" &&
      record.publishedData !== null &&
      !Array.isArray(record.publishedData)
    const action = published ? "unpublish" : "publish"
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await api.command(
        "playlists",
        `${encodeURIComponent(String(record.id))}/${action}`,
      )
      setMessage(
        published
          ? t("admin.generic.playlistUnpublished")
          : t("admin.generic.playlistPublished"),
      )
      refresh()
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.generic.errors.playlistPublicationFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function addPlaylistAsset() {
    const asset = playlistAssets.find((item) => String(item.id) === assetToAdd)
    if (!asset || !playlistEditor || resolvingDurationId) return
    const assetId = String(asset.id)
    setResolvingDurationId(assetId)
    try {
      const mime = recordText(asset.mime, "")
      const durationSeconds = mime.startsWith("video/")
        ? await readVideoDuration(
            `/api/assets/${encodeURIComponent(assetId)}/blob`,
          )
        : 30
      setPlaylistEditor((current) =>
        current
          ? {
              ...current,
              items: [
                ...current.items,
                {
                  id: randomUuid(),
                  assetId,
                  durationSeconds,
                  transition: "cut",
                  transitionDurationSeconds: 0,
                  order: current.items.length,
                },
              ],
            }
          : current,
      )
      setAssetToAdd("")
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.generic.errors.videoDurationFailed"),
      )
    } finally {
      setResolvingDurationId("")
    }
  }

  async function removeRecord(record: ApiRecord) {
    if (!canWrite) return
    if (
      !(await confirm(
        t("admin.generic.confirmDeleteRecord", {
          name: recordText(record.name, t("admin.generic.item")),
        }),
      ))
    )
      return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await api.remove(definition.domain, String(record.id))
      setMessage(t("admin.generic.recordDeleted"))
      refresh()
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.generic.errors.deleteFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function updateAlert(
    record: ApiRecord,
    action: "ack" | "silence" | "resolve",
  ) {
    if (!canWrite) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await api.command(
        "alerts",
        `${encodeURIComponent(String(record.id))}/${action}`,
      )
      setMessage(
        action === "ack"
          ? t("admin.generic.alertAcknowledged")
          : action === "silence"
            ? t("admin.generic.alertSilenced")
            : t("admin.generic.alertResolved"),
      )
      refresh()
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.generic.errors.alertActionFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function exportCsv() {
    setBusy(true)
    setError("")
    try {
      const allRecords: ApiRecord[] = []
      let currentPage = 1
      let pageTotal = total
      while (allRecords.length < pageTotal && currentPage <= 100) {
        const result = await api.query("room-usage", {
          page: currentPage,
          filters: {
            ...(usageFrom ? { from: dateFilterValue(usageFrom) } : {}),
            ...(usageTo ? { to: dateFilterValue(usageTo, true) } : {}),
          },
        })
        allRecords.push(...result.items)
        pageTotal = result.total
        currentPage += 1
      }
      if (allRecords.length < pageTotal) {
        throw new Error(t("admin.generic.errors.exportPageLimit"))
      }
      const header = [
        t("admin.roomUsage.room"),
        t("admin.generic.eventCount"),
        t("admin.generic.durationMinutes"),
      ]
      const rows = allRecords.map((record) => [
        String(record.roomId || ""),
        String(record.eventCount || 0),
        String(record.durationMinutes || 0),
      ])
      const csv = [header, ...rows]
        .map((row) =>
          row.map((value) => `"${value.replace(/"/g, '""')}"`).join(","),
        )
        .join("\r\n")
      const url = URL.createObjectURL(
        new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
      )
      const anchor = document.createElement("a")
      anchor.href = url
      anchor.download = t("admin.generic.roomUsageCsvFilename")
      anchor.click()
      URL.revokeObjectURL(url)
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.generic.errors.csvExportFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  const pageAction =
    definition.domain === "media" ? (
      <MediaUploadManager canWrite={canWrite} onUploaded={refresh} />
    ) : definition.domain === "playlists" ? (
      <Button
        variant="primary"
        icon={<Plus aria-hidden="true" />}
        disabled={busy}
        onClick={() => void openPlaylistEditor()}
      >
        {t(`admin.generic.pages.${definition.domain}.action`)}
      </Button>
    ) : definition.domain === "templates" ? (
      <Button
        variant="primary"
        icon={<Plus aria-hidden="true" />}
        disabled={busy}
        onClick={() => void openTemplateEditor()}
      >
        {t(`admin.generic.pages.${definition.domain}.action`)}
      </Button>
    ) : definition.domain === "room-usage" ? (
      <Button
        variant="secondary"
        onClick={() => void exportCsv()}
        disabled={!records.length || busy}
      >
        {t("admin.generic.exportCsv")}
      </Button>
    ) : undefined

  return (
    <>
      <PageHeader
        eyebrow={t(`admin.generic.pages.${definition.domain}.eyebrow`)}
        title={t(`admin.generic.pages.${definition.domain}.title`)}
        description={t(`admin.generic.pages.${definition.domain}.description`)}
        action={canWrite ? pageAction : undefined}
      />
      {isResourcePage ? (
        <div
          className={`filter-bar ${
            definition.domain === "logs"
              ? "filter-bar--logs"
              : definition.domain === "media"
                ? "filter-bar--media"
                : "filter-bar--search"
          }`}
        >
          <Field
            label={t("admin.generic.search", {
              title: t(`admin.generic.pages.${definition.domain}.title`),
            })}
          >
            <Input
              data-tour={
                definition.domain === "media"
                  ? "media-search"
                  : definition.domain === "playlists"
                    ? "playlists-search"
                    : undefined
              }
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(1)
              }}
              placeholder={t("admin.generic.searchPlaceholder")}
            />
          </Field>
          {definition.domain === "media" ? (
            <>
              <Field label={t("admin.generic.mediaTypeFilter")}>
                <Select
                  value={mediaType}
                  onChange={(event) => {
                    setMediaType(event.target.value)
                    setPage(1)
                  }}
                >
                  <option value="all">
                    {t("admin.generic.mediaTypes.all")}
                  </option>
                  <option value="image">
                    {t("admin.generic.mediaTypes.image")}
                  </option>
                  <option value="video">
                    {t("admin.generic.mediaTypes.video")}
                  </option>
                  <option value="audio">
                    {t("admin.generic.mediaTypes.audio")}
                  </option>
                  <option value="pdf">
                    {t("admin.generic.mediaTypes.pdf")}
                  </option>
                </Select>
              </Field>
              <Field label={t("admin.generic.mediaSort")}>
                <Select
                  value={mediaSort}
                  onChange={(event) => {
                    setMediaSort(event.target.value)
                    setPage(1)
                  }}
                >
                  <option value="name-asc">
                    {t("admin.generic.mediaSortOptions.nameAsc")}
                  </option>
                  <option value="name-desc">
                    {t("admin.generic.mediaSortOptions.nameDesc")}
                  </option>
                  <option value="newest">
                    {t("admin.generic.mediaSortOptions.newest")}
                  </option>
                  <option value="oldest">
                    {t("admin.generic.mediaSortOptions.oldest")}
                  </option>
                  <option value="largest">
                    {t("admin.generic.mediaSortOptions.largest")}
                  </option>
                  <option value="smallest">
                    {t("admin.generic.mediaSortOptions.smallest")}
                  </option>
                </Select>
              </Field>
            </>
          ) : null}
          {definition.domain === "room-usage" ? (
            <>
              <Field label={t("admin.roomUsage.from")}>
                <Input
                  type="date"
                  value={usageFrom}
                  onChange={(event) => {
                    setUsageFrom(event.target.value)
                    setPage(1)
                  }}
                />
              </Field>
              <Field label={t("admin.roomUsage.to")}>
                <Input
                  type="date"
                  value={usageTo}
                  onChange={(event) => {
                    setUsageTo(event.target.value)
                    setPage(1)
                  }}
                />
              </Field>
            </>
          ) : null}
          {definition.domain === "logs" ? (
            <>
              <Field label={t("admin.generic.level")}>
                <Select
                  value={logLevel}
                  onChange={(event) => {
                    setLogLevel(event.target.value)
                    setPage(1)
                  }}
                >
                  <option value="">{t("admin.generic.allLevels")}</option>
                  <option value="debug">
                    {t("admin.generic.logLevels.debug")}
                  </option>
                  <option value="info">
                    {t("admin.generic.logLevels.info")}
                  </option>
                  <option value="warn">
                    {t("admin.generic.logLevels.warning")}
                  </option>
                  <option value="error">
                    {t("admin.generic.logLevels.error")}
                  </option>
                </Select>
              </Field>
              <Field label={t("admin.generic.source")}>
                <Input
                  value={logSource}
                  onChange={(event) => {
                    setLogSource(event.target.value)
                    setPage(1)
                  }}
                  placeholder={t("admin.generic.sourcePlaceholder")}
                />
              </Field>
              <Field label={t("admin.generic.fromDate")}>
                <Input
                  type="date"
                  value={logFrom}
                  onChange={(event) => {
                    setLogFrom(event.target.value)
                    setPage(1)
                  }}
                />
              </Field>
              <Field label={t("admin.generic.toDate")}>
                <Input
                  type="date"
                  value={logTo}
                  onChange={(event) => {
                    setLogTo(event.target.value)
                    setPage(1)
                  }}
                />
              </Field>
            </>
          ) : null}
          <Button variant="secondary" onClick={refresh}>
            {t("admin.screens.refresh")}
          </Button>
        </div>
      ) : null}
      {definition.domain === "playlists" && playlistEditor ? (
        <Card
          title={
            playlistEditor.id
              ? t("admin.generic.playlistEdit")
              : t("admin.generic.playlistCreate")
          }
        >
          <form
            className="form-grid"
            onSubmit={(event) => void savePlaylist(event)}
          >
            <Field label={t("admin.generic.playlistName")}>
              <Input
                required
                maxLength={180}
                value={playlistEditor.name}
                onChange={(event) =>
                  setPlaylistEditor((current) =>
                    current
                      ? { ...current, name: event.target.value }
                      : current,
                  )
                }
              />
            </Field>
            <fieldset className="playlist-targets" disabled={!canWrite || busy}>
              <legend>{t("admin.generic.playlistTargets")}</legend>
              <Text>{t("admin.generic.playlistTargetsHelp")}</Text>
              <div className="playlist-targets__section">
                <Text as="h3">{t("admin.generic.playlistScreens")}</Text>
                {playlistScreens.length ? (
                  <div className="playlist-targets__grid">
                    {playlistScreens.map((screen) => {
                      const id = String(screen.id)
                      const name = recordText(screen.name, id)
                      return (
                        <label
                          className="playlist-targets__option"
                          key={id}
                        >
                          <input
                            type="checkbox"
                            checked={playlistEditor.screenIds.includes(id)}
                            onChange={(event) =>
                              togglePlaylistTarget(
                                "screenIds",
                                id,
                                event.target.checked,
                              )
                            }
                          />
                          <span>{name}</span>
                        </label>
                      )
                    })}
                  </div>
                ) : (
                  <Text className="muted">
                    {t("admin.generic.playlistNoScreens")}
                  </Text>
                )}
              </div>
              <div className="playlist-targets__section">
                <Text as="h3">{t("admin.generic.playlistGroups")}</Text>
                {playlistGroups.length ? (
                  <div className="playlist-targets__grid">
                    {playlistGroups.map((group) => {
                      const id = String(group.id)
                      const name = recordText(group.name, id)
                      return (
                        <label
                          className="playlist-targets__option"
                          key={id}
                        >
                          <input
                            type="checkbox"
                            checked={playlistEditor.groupIds.includes(id)}
                            onChange={(event) =>
                              togglePlaylistTarget(
                                "groupIds",
                                id,
                                event.target.checked,
                              )
                            }
                          />
                          <span>{name}</span>
                        </label>
                      )
                    })}
                  </div>
                ) : (
                  <Text className="muted">
                    {t("admin.generic.playlistNoGroups")}
                  </Text>
                )}
              </div>
            </fieldset>
            <div className="button-row">
              <Field label={t("admin.generic.addMedia")}>
                <Select
                  value={assetToAdd}
                  onChange={(event) => setAssetToAdd(event.target.value)}
                >
                  <option value="">{t("admin.generic.chooseMedia")}</option>
                  {playlistAssets.map((asset) => (
                    <option key={String(asset.id)} value={String(asset.id)}>
                      {recordText(asset.name, String(asset.id))}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button
                variant="secondary"
                disabled={!assetToAdd || busy || Boolean(resolvingDurationId)}
                onClick={() => void addPlaylistAsset()}
              >
                {resolvingDurationId
                  ? t("admin.generic.readingVideoDuration")
                  : t("admin.generic.add")}
              </Button>
            </div>
            <div className="button-row">
              <Field label={t("admin.generic.addAllowedExternalSource")}>
                <Input
                  type="url"
                  maxLength={2048}
                  placeholder={t("admin.generic.externalUrlPlaceholder")}
                  value={playlistExternalUrl}
                  onChange={(event) =>
                    setPlaylistExternalUrl(event.target.value)
                  }
                />
              </Field>
              <Button
                variant="secondary"
                disabled={
                  busy || !classifyExternalMediaUrl(playlistExternalUrl.trim())
                }
                onClick={() => {
                  const url = playlistExternalUrl.trim()
                  if (!classifyExternalMediaUrl(url)) {
                    setError(t("admin.generic.errors.externalSourceNotAllowed"))
                    return
                  }
                  setPlaylistEditor((current) =>
                    current
                      ? {
                          ...current,
                          items: [
                            ...current.items,
                            {
                              id: randomUuid(),
                              url,
                              durationSeconds: 30,
                              transition: "cut",
                              transitionDurationSeconds: 0,
                              order: current.items.length,
                            },
                          ],
                        }
                      : current,
                  )
                  setPlaylistExternalUrl("")
                  setError("")
                }}
              >
                {t("admin.generic.addUrl")}
              </Button>
            </div>
            {playlistEditor.items.length ? (
              <>
                <div className="playlist-editor-list">
                  {playlistEditor.items.map((item, index) => {
                    const asset = playlistAssets.find(
                      (record) =>
                        item.assetId && String(record.id) === item.assetId,
                    )
                    const externalSource = item.url
                      ? classifyExternalMediaUrl(item.url)
                      : null
                    return (
                      <div
                        className="playlist-editor-item"
                        key={item.id}
                        draggable
                        onDragStart={(event) => {
                          event.dataTransfer.effectAllowed = "move"
                          event.dataTransfer.setData("text/plain", item.id)
                        }}
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => {
                          event.preventDefault()
                          const sourceId =
                            event.dataTransfer.getData("text/plain")
                          const sourceIndex =
                            playlistEditor.items.findIndex(
                              (candidate) => candidate.id === sourceId,
                            )
                          reorderPlaylistItem(sourceIndex, index)
                        }}
                      >
                        <Text>
                          {index + 1}.{" "}
                          {item.url
                            ? externalSource
                              ? t("admin.generic.externalSource", {
                                  provider: externalSource.provider,
                                })
                              : t("admin.generic.externalUnsupported")
                            : recordText(
                                asset?.originalName,
                                recordText(
                                  asset?.name,
                                  t("admin.generic.media"),
                                ),
                              )}
                        </Text>
                        <Field label={t("admin.generic.durationSeconds")}>
                          <Input
                            type="number"
                            required
                            min={1}
                            max={86400}
                            step={1}
                            value={item.durationSeconds}
                            onChange={(event) =>
                              setPlaylistEditor((current) =>
                                current
                                  ? {
                                      ...current,
                                      items: current.items.map((candidate) =>
                                        candidate.id === item.id
                                          ? {
                                              ...candidate,
                                              durationSeconds: Number(
                                                event.target.value,
                                              ),
                                              transitionDurationSeconds:
                                                Math.min(
                                                  candidate.transitionDurationSeconds,
                                                  Number(event.target.value),
                                                ),
                                            }
                                          : candidate,
                                      ),
                                    }
                                  : current,
                              )
                            }
                          />
                        </Field>
                        <Field label={t("admin.generic.transition")}>
                          <Select
                            value={item.transition}
                            onChange={(event) => {
                              const transition = event.target
                                .value as PlaylistItem["transition"]
                              setPlaylistEditor((current) =>
                                current
                                  ? {
                                      ...current,
                                      items: current.items.map((candidate) =>
                                        candidate.id === item.id
                                          ? {
                                              ...candidate,
                                              transition,
                                              transitionDurationSeconds:
                                                transition === "cut"
                                                  ? 0
                                                  : candidate.transitionDurationSeconds ||
                                                    1,
                                            }
                                          : candidate,
                                      ),
                                    }
                                  : current,
                              )
                            }}
                          >
                            <option value="cut">
                              {t("admin.generic.transitions.cut")}
                            </option>
                            <option value="fade">
                              {t("admin.generic.transitions.fade")}
                            </option>
                            <option value="slide">
                              {t("admin.generic.transitions.slide")}
                            </option>
                            <option value="wipe">
                              {t("admin.generic.transitions.wipe")}
                            </option>
                            <option value="zoom">
                              {t("admin.generic.transitions.zoom")}
                            </option>
                          </Select>
                        </Field>
                        {item.transition !== "cut" ? (
                          <Field label={t("admin.generic.transitionSeconds")}>
                            <Input
                              type="number"
                              min={0.1}
                              max={Math.min(10, item.durationSeconds)}
                              step={0.1}
                              value={item.transitionDurationSeconds}
                              onChange={(event) =>
                                setPlaylistEditor((current) =>
                                  current
                                    ? {
                                        ...current,
                                        items: current.items.map((candidate) =>
                                          candidate.id === item.id
                                            ? {
                                                ...candidate,
                                                transitionDurationSeconds:
                                                  Number(event.target.value),
                                              }
                                            : candidate,
                                        ),
                                      }
                                    : current,
                                )
                              }
                            />
                          </Field>
                        ) : null}
                        <div className="button-row">
                          <Button
                            variant="ghost"
                            onClick={() =>
                              setPlaylistPreviewIndex((current) =>
                                current === index ? null : index,
                              )
                            }
                          >
                            {playlistPreviewIndex === index
                              ? t("admin.generic.hidePreview")
                              : t("admin.generic.preview")}
                          </Button>
                          <Button
                            variant="ghost"
                            aria-label={t("admin.generic.moveMediaUp", {
                              name: recordText(
                                asset?.name,
                                t("admin.generic.theMedia"),
                              ),
                            })}
                            disabled={index === 0}
                            onClick={() => movePlaylistItem(index, -1)}
                          >
                            ↑
                          </Button>
                          <Button
                            variant="ghost"
                            aria-label={t("admin.generic.moveMediaDown", {
                              name: recordText(
                                asset?.name,
                                t("admin.generic.theMedia"),
                              ),
                            })}
                            disabled={index === playlistEditor.items.length - 1}
                            onClick={() => movePlaylistItem(index, 1)}
                          >
                            ↓
                          </Button>
                          <Button
                            variant="danger"
                            onClick={() =>
                              setPlaylistEditor((current) =>
                                current
                                  ? {
                                      ...current,
                                      items: current.items
                                        .filter(
                                          (candidate) =>
                                            candidate.id !== item.id,
                                        )
                                        .map((candidate, order) => ({
                                          ...candidate,
                                          order,
                                        })),
                                    }
                                  : current,
                              )
                            }
                          >
                            {t("admin.generic.remove")}
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
                <section
                  className="playlist-timeline"
                  aria-label={t("admin.generic.playlistTimeline")}
                >
                  <Text>
                    {t("admin.generic.timeline")} ·{" "}
                    {playlistEditor.items.reduce(
                      (total, item) => total + item.durationSeconds,
                      0,
                    )}{" "}
                    {t("admin.generic.seconds")}
                  </Text>
                  <div className="playlist-timeline-track" role="list">
                    {playlistEditor.items.map((item, index) => {
                      const totalDuration = playlistEditor.items.reduce(
                        (total, playlistItem) =>
                          total + playlistItem.durationSeconds,
                        0,
                      )
                      const asset = playlistAssets.find(
                        (record) =>
                          item.assetId && String(record.id) === item.assetId,
                      )
                      return (
                        <div
                          className="playlist-timeline-segment"
                          key={item.id}
                          role="listitem"
                          style={{
                            flexBasis: 0,
                            flexGrow: item.durationSeconds / totalDuration,
                          }}
                          title={`${index + 1}. ${recordText(
                            asset?.name,
                            item.url
                              ? t("admin.generic.externalSourceName")
                              : t("admin.generic.media"),
                          )} · ${item.durationSeconds} s · ${transitionLabel(item.transition)}`}
                        >
                          <strong>{index + 1}</strong>
                          <span>{item.durationSeconds} s</span>
                          {item.transition !== "cut" ? (
                            <small>
                              {transitionLabel(item.transition)} ·{" "}
                              {item.transitionDurationSeconds}s
                            </small>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                </section>
              </>
            ) : (
              <EmptyState
                title={t("admin.generic.emptyPlaylist")}
                description={t("admin.generic.emptyPlaylistHelp")}
              />
            )}
            {playlistPreviewIndex !== null &&
            playlistEditor.items[playlistPreviewIndex] ? (
              <div className="playlist-preview">
                <Text>{t("admin.generic.mediaPreview")}</Text>
                {(() => {
                  const previewItem = playlistEditor.items[playlistPreviewIndex]
                  const source = previewItem.url
                    ? classifyExternalMediaUrl(previewItem.url)
                    : null
                  const previewAsset = playlistAssets.find(
                    (asset) =>
                      previewItem.assetId &&
                      String(asset.id) === previewItem.assetId,
                  )
                  if (source?.kind === "embed") {
                    const embedUrl = new URL(source.url)
                    embedUrl.searchParams.set("playsinline", "1")
                    return (
                      <iframe
                        title={t("admin.generic.videoPreview", {
                          provider: source.provider,
                        })}
                        src={embedUrl.toString()}
                        sandbox="allow-scripts allow-presentation"
                        allow="encrypted-media; picture-in-picture"
                        referrerPolicy="strict-origin-when-cross-origin"
                      />
                    )
                  }
                  if (source?.kind === "image") {
                    return (
                      <img
                        src={source.url}
                        alt={t("admin.generic.sourcePreview")}
                      />
                    )
                  }
                  if (source?.kind === "video") {
                    return (
                      <video
                        src={source.url}
                        controls
                        playsInline
                        preload="metadata"
                      />
                    )
                  }
                  if (previewAsset?.mime === "application/pdf") {
                    return (
                      <iframe
                        src={`/api/assets/${encodeURIComponent(String(previewAsset.id))}/blob`}
                        title={t("admin.generic.pdfPreview")}
                      />
                    )
                  }
                  if (typeof previewAsset?.mime === "string") {
                    const tag = previewAsset.mime.startsWith("video/")
                      ? "video"
                      : previewAsset.mime.startsWith("audio/")
                        ? "audio"
                        : previewAsset.mime.startsWith("image/")
                          ? "img"
                          : null
                    const src = `/api/assets/${encodeURIComponent(String(previewAsset.id))}/blob`
                    if (tag === "video")
                      return (
                        <video
                          src={src}
                          controls
                          playsInline
                          preload="metadata"
                        />
                      )
                    if (tag === "audio") return <audio src={src} controls />
                    if (tag === "img")
                      return (
                        <img src={src} alt={t("admin.generic.mediaPreview")} />
                      )
                  }
                  return <Text>{t("admin.generic.previewUnavailable")}</Text>
                })()}
              </div>
            ) : null}
            <div className="button-row">
              <Button variant="primary" type="submit" disabled={busy}>
                {busy
                  ? t("admin.canvas.saving")
                  : t("admin.generic.savePlaylist")}
              </Button>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => setPlaylistEditor(null)}
              >
                {t("common.cancel")}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}
      {definition.domain === "templates" && templateDraft ? (
        <Card
          title={
            templateDraft.id
              ? t("admin.generic.templateEdit")
              : t("admin.generic.templateCreate")
          }
        >
          <form
            className="form-grid"
            onSubmit={(event) => void saveTemplate(event)}
          >
            <Field label={t("admin.generic.templateName")}>
              <Input
                required
                maxLength={180}
                autoFocus
                value={templateDraft.name}
                onChange={(event) =>
                  setTemplateDraft((current) =>
                    current
                      ? { ...current, name: event.target.value }
                      : current,
                  )
                }
              />
            </Field>
            <Field
              label={t("admin.generic.sourceComposition")}
              hint={t("admin.generic.sourceCompositionHelp")}
            >
              <Select
                value={templateDraft.sourceLayoutId}
                onChange={(event) => {
                  const layout = templateLayouts.find(
                    (item) => String(item.id) === event.target.value,
                  )
                  if (!layout) {
                    setTemplateDraft((current) =>
                      current
                        ? {
                            ...current,
                            sourceLayoutId: "",
                            data: {
                              schemaVersion: 1,
                              format: "landscape",
                              resolution: { width: 1920, height: 1080 },
                              widgets: [],
                            },
                          }
                        : current,
                    )
                    return
                  }
                  const { state: _state, ...data } = recordData(layout)
                  setTemplateDraft((current) =>
                    current
                      ? {
                          ...current,
                          sourceLayoutId: String(layout.id),
                          data,
                        }
                      : current,
                  )
                }}
              >
                <option value="">
                  {templateDraft.id
                    ? t("admin.generic.keepCurrentComposition")
                    : t("admin.generic.blankComposition")}
                </option>
                {templateLayouts.map((layout) => (
                  <option key={String(layout.id)} value={String(layout.id)}>
                    {recordText(layout.name)}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="button-row">
              <Button variant="primary" type="submit" disabled={busy}>
                {busy
                  ? t("admin.canvas.saving")
                  : t("admin.generic.saveTemplate")}
              </Button>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => setTemplateDraft(null)}
              >
                {t("common.cancel")}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}
      {isResourcePage ? (
        <Card
          title={`${t(`admin.generic.pages.${definition.domain}.title`)} · ${formatNumber(locale, definition.domain === "media" ? mediaTotal : total)}`}
        >
          {resourceError && definition.domain === "logs" ? (
            <Notice
              tone="danger"
              title={t("admin.generic.logsLoadFailed")}
            >
              {resourceError}
            </Notice>
          ) : null}
          {error ? (
            <Notice tone="danger" title={t("admin.rooms.operationFailed")}>
              {error}
            </Notice>
          ) : null}
          {message ? (
            <Notice tone="success" title={t("admin.rooms.done")}>
              {message}
            </Notice>
          ) : null}
          {loading ? (
            <EmptyState
              title={t("admin.generic.loading", {
                title: t(`admin.generic.pages.${definition.domain}.title`),
              })}
              description={t("admin.generic.loadingHelp")}
              loading
            />
          ) : displayedRecords.length ? (
            <div
              className={
                definition.domain === "media"
                  ? "media-library"
                  : "resource-records"
              }
            >
              <div
                className={
                  definition.domain === "media"
                    ? "media-library__grid"
                    : "data-rows"
                }
              >
                {displayedRecords.map((record) => {
                  const data = recordData(record)
                  if (definition.domain === "media") {
                    const mime =
                      typeof record.mime === "string" ? record.mime : ""
                    const blobUrl = `/api/assets/${encodeURIComponent(String(record.id))}/blob`
                    return (
                      <article
                        className="media-library__item"
                        key={String(record.id)}
                      >
                        <button
                          type="button"
                          className="media-library__select"
                          aria-pressed={
                            String(record.id) === String(selectedMedia?.id)
                          }
                          onClick={() => setSelectedMediaId(String(record.id))}
                        >
                          <span className="media-library__thumbnail">
                            {mime.startsWith("image/") ? (
                              <img src={blobUrl} alt="" loading="lazy" />
                            ) : (
                              <span aria-hidden="true">
                                {mime.startsWith("video/")
                                  ? "▶"
                                  : mime.startsWith("audio/")
                                    ? "♫"
                                    : "PDF"}
                              </span>
                            )}
                          </span>
                          <strong>
                            {recordText(
                              record.originalName,
                              t("admin.generic.thisMedia"),
                            )}
                          </strong>
                          <span>{mime || t("admin.generic.media")}</span>
                        </button>
                        {canWrite ? (
                          <div className="media-library__actions">
                            <IconButton
                              className="icon-button--danger"
                              label={t("admin.generic.deleteNamed", {
                                name: recordText(
                                  record.originalName,
                                  t("admin.generic.thisMedia"),
                                ),
                              })}
                              disabled={busy}
                              onClick={() => void removeRecord(record)}
                            >
                              <Trash2 aria-hidden="true" />
                            </IconButton>
                          </div>
                        ) : null}
                      </article>
                    )
                  }
                  if (definition.domain === "logs") {
                    const level = recordText(record.level, "info")
                    const context = objectRecord(record.context)
                    const contextJson = Object.keys(context).length
                      ? JSON.stringify(context, null, 2)
                      : t("admin.generic.noAdditionalContext")
                    return (
                      <div className="data-row log-row" key={String(record.id)}>
                        <Badge
                          tone={
                            level === "error"
                              ? "danger"
                              : level === "warn"
                                ? "warning"
                                : level === "debug"
                                  ? "neutral"
                                  : "success"
                          }
                        >
                          {t(`admin.generic.logLevels.${level}`)}
                        </Badge>
                        <strong>
                          {recordText(
                            record.source,
                            t("admin.generic.unknownSource"),
                          )}
                        </strong>
                        <span>
                          {recordText(
                            record.message,
                            t("admin.generic.messageUnavailable"),
                          )}
                          <details className="log-row__details">
                            <summary>
                              {t("admin.generic.showDiagnosticDetails")}
                            </summary>
                            <dl>
                              <div>
                                <dt>{t("admin.generic.logId")}</dt>
                                <dd>{recordText(record.id, "—")}</dd>
                              </div>
                              {typeof record.requestId === "string" ? (
                                <div>
                                  <dt>{t("admin.generic.request")}</dt>
                                  <dd>{record.requestId}</dd>
                                </div>
                              ) : null}
                            </dl>
                            <pre>{contextJson}</pre>
                          </details>
                        </span>
                        <time dateTime={String(record.createdAt || "")}>
                          {record.createdAt
                            ? new Date(String(record.createdAt)).toLocaleString(
                                locale,
                              )
                            : "—"}
                        </time>
                      </div>
                    )
                  }
                  return (
                    <div
                      className="data-row data-row--generic"
                      key={String(record.id)}
                    >
                      <span>
                        {recordText(
                          definition.domain === "media"
                            ? record.originalName
                            : record.name,
                          recordText(
                            record.roomId,
                            String(record.id || t("admin.generic.item")),
                          ),
                        )}
                      </span>
                      <span>
                        {definition.domain === "templates"
                          ? `${
                              data.format === "portrait"
                                ? t("admin.canvas.portrait")
                                : t("admin.canvas.landscape")
                            } · ${
                              Array.isArray(data.widgets)
                                ? data.widgets.length
                                : 0
                            } ${t("admin.generic.widgets")}`
                          : definition.domain === "playlists"
                            ? typeof record.publishedData === "object" &&
                              record.publishedData !== null &&
                              !Array.isArray(record.publishedData)
                              ? t("admin.generic.playlistStatusPublished")
                              : data.state === "draft"
                                ? t("admin.generic.playlistStatusDraft")
                                : t("admin.generic.playlistStatusPublished")
                            : recordText(
                              data.status,
                              recordText(
                                record.status,
                                record.mime ? t("admin.generic.media") : "—",
                              ),
                            )}
                      </span>
                      <span>
                        {record.createdAt
                          ? new Date(String(record.createdAt)).toLocaleString(
                              locale,
                            )
                          : "—"}
                      </span>
                      <span>
                        {record.updatedAt
                          ? new Date(String(record.updatedAt)).toLocaleString(
                              locale,
                            )
                          : "—"}
                      </span>
                      {definition.domain === "alerts" && canWrite ? (
                        <div className="button-row alert-row-actions">
                          <Button
                            variant="secondary"
                            disabled={busy}
                            onClick={() => void updateAlert(record, "ack")}
                          >
                            {t("admin.generic.takeOwnership")}
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={busy}
                            onClick={() => void updateAlert(record, "silence")}
                          >
                            {t("admin.generic.silence")}
                          </Button>
                          <Button
                            variant="primary"
                            disabled={busy}
                            onClick={() => void updateAlert(record, "resolve")}
                          >
                            {t("admin.generic.resolve")}
                          </Button>
                          <IconButton
                            className="icon-button icon-button--danger"
                            label={t("admin.generic.deleteNamed", {
                              name: recordText(
                                record.name,
                                t("admin.generic.item"),
                              ),
                            })}
                            disabled={busy}
                            onClick={() => void removeRecord(record)}
                          >
                            <Trash2 aria-hidden="true" />
                          </IconButton>
                        </div>
                      ) : definition.domain === "playlists" && canWrite ? (
                        <div className="button-row">
                          <Button
                            variant={
                              typeof record.publishedData === "object" &&
                              record.publishedData !== null &&
                              !Array.isArray(record.publishedData)
                                ? "secondary"
                                : "primary"
                            }
                            disabled={busy}
                            onClick={() =>
                              void changePlaylistPublication(record)
                            }
                          >
                            {typeof record.publishedData === "object" &&
                            record.publishedData !== null &&
                            !Array.isArray(record.publishedData)
                              ? t("admin.generic.playlistUnpublish")
                              : t("admin.generic.playlistPublish")}
                          </Button>
                          <IconButton
                            label={t("admin.generic.editNamed", {
                              name: recordText(
                                record.name,
                                t("admin.generic.thisPlaylist"),
                              ),
                            })}
                            disabled={busy}
                            onClick={() => void openPlaylistEditor(record)}
                          >
                            <Pencil aria-hidden="true" />
                          </IconButton>
                          <IconButton
                            className="icon-button--danger"
                            label={t("admin.generic.deleteNamed", {
                              name: recordText(
                                record.name,
                                t("admin.generic.thisPlaylist"),
                              ),
                            })}
                            disabled={busy}
                            onClick={() => void removeRecord(record)}
                          >
                            <Trash2 aria-hidden="true" />
                          </IconButton>
                        </div>
                      ) : definition.domain === "templates" && canWrite ? (
                        <div className="button-row">
                          <IconButton
                            label={t("admin.generic.editNamed", {
                              name: recordText(
                                record.name,
                                t("admin.generic.thisTemplate"),
                              ),
                            })}
                            disabled={busy}
                            onClick={() => void openTemplateEditor(record)}
                          >
                            <Pencil aria-hidden="true" />
                          </IconButton>
                          <IconButton
                            className="icon-button--danger"
                            label={t("admin.generic.deleteNamed", {
                              name: recordText(
                                record.name,
                                t("admin.generic.thisTemplate"),
                              ),
                            })}
                            disabled={busy}
                            onClick={() => void removeRecord(record)}
                          >
                            <Trash2 aria-hidden="true" />
                          </IconButton>
                        </div>
                      ) : (
                        <span>
                          {recordText(
                            record.durationMinutes
                              ? `${record.durationMinutes} min`
                              : undefined,
                          )}
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>
              {definition.domain === "media" && selectedMedia ? (
                <aside className="media-library__inspector">
                  <Text as="h3">{t("admin.generic.mediaPreview")}</Text>
                  <Text className="media-library__filename">
                    {recordText(
                      selectedMedia.originalName,
                      t("admin.generic.thisMedia"),
                    )}
                  </Text>
                  <div className="media-library__preview">
                    {typeof selectedMedia.mime === "string" &&
                    selectedMedia.mime.startsWith("image/") ? (
                      <img
                        src={`/api/assets/${encodeURIComponent(String(selectedMedia.id))}/blob`}
                        alt={recordText(
                          selectedMedia.originalName,
                          t("admin.generic.mediaPreview"),
                        )}
                      />
                    ) : typeof selectedMedia.mime === "string" &&
                      selectedMedia.mime.startsWith("video/") ? (
                      <VideoPreview
                        src={`/api/assets/${encodeURIComponent(String(selectedMedia.id))}/blob`}
                        name={recordText(
                          selectedMedia.originalName,
                          t("admin.generic.mediaPreview"),
                        )}
                      />
                    ) : typeof selectedMedia.mime === "string" &&
                      selectedMedia.mime.startsWith("audio/") ? (
                      <audio
                        src={`/api/assets/${encodeURIComponent(String(selectedMedia.id))}/blob`}
                        controls
                      />
                    ) : selectedMedia.mime === "application/pdf" ? (
                      <iframe
                        src={`/api/assets/${encodeURIComponent(String(selectedMedia.id))}/blob`}
                        title={t("admin.generic.pdfPreview")}
                      />
                    ) : (
                      <Text>{t("admin.generic.previewUnavailable")}</Text>
                    )}
                  </div>
                  <dl className="media-library__metadata">
                    <div>
                      <dt>{t("admin.generic.media")}</dt>
                      <dd>{recordText(selectedMedia.mime, "—")}</dd>
                    </div>
                    <div>
                      <dt>{t("admin.generic.fileSize")}</dt>
                      <dd>{formatBytes(selectedMedia.size, locale)}</dd>
                    </div>
                    <div>
                      <dt>{t("admin.generic.createdAt")}</dt>
                      <dd>
                        {selectedMedia.createdAt
                          ? new Date(
                              String(selectedMedia.createdAt),
                            ).toLocaleString(locale)
                          : "—"}
                      </dd>
                    </div>
                  </dl>
                </aside>
              ) : null}
            </div>
          ) : resourceError && definition.domain === "logs" ? null : (
            <EmptyState
              title={t("admin.generic.noItems", {
                title: t(`admin.generic.pages.${definition.domain}.title`),
              })}
              description={
                definition.domain === "room-usage"
                  ? t("admin.generic.noRoomUsage")
                  : t("admin.generic.noSearchResults")
              }
            />
          )}
          {pageCount > 1 ? (
            <div className="pagination-controls">
              <Button
                variant="secondary"
                disabled={page <= 1 || loading}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                {t("admin.roomUsage.previous")}
              </Button>
              <Text>
                {t("admin.generic.pagination", {
                  current: formatNumber(locale, page),
                  total: formatNumber(locale, pageCount),
                  count: formatNumber(
                    locale,
                    definition.domain === "media" ? mediaTotal : total,
                  ),
                })}
              </Text>
              <Button
                variant="secondary"
                disabled={page >= pageCount || loading}
                onClick={() =>
                  setPage((current) => Math.min(pageCount, current + 1))
                }
              >
                {t("admin.roomUsage.next")}
              </Button>
            </div>
          ) : null}
        </Card>
      ) : (
        <Card>
          {definition.domain === "updates" ? (
            <EmptyState
              title={t("admin.generic.unverifiedVersion")}
              description={t("admin.generic.updateNotConnected")}
              action={
                <Button variant="secondary" disabled>
                  {t("admin.generic.searchVersion")}
                </Button>
              }
            />
          ) : (
            <ApiEmpty
              noun={t("admin.generic.informationNoun", {
                title: t(
                  `admin.generic.pages.${definition.domain}.title`,
                ).toLowerCase(),
              })}
            />
          )}
        </Card>
      )}
      {definition.futureCount ? (
        <Card title={t("admin.generic.futureCapabilities")}>
          <div className="future-list">
            {Array.from({ length: definition.futureCount }, (_, index) => (
              <Badge key={index} tone="neutral">
                {t(`admin.generic.pages.${definition.domain}.future.${index}`)}{" "}
                · {t("admin.generic.toImplement")}
              </Badge>
            ))}
          </div>
        </Card>
      ) : null}
    </>
  )
}

type OidcProvider = "generic" | "authentik" | "keycloak" | "google" | "microsoft-entra"

type OidcDraft = {
  enabled: boolean
  provider: OidcProvider
  connectionMode: "discovery" | "manual"
  configurationUrl: string
  issuer: string
  authorizationUrl: string
  tokenUrl: string
  userinfoUrl: string
  jwksUrl: string
  logoutUrl: string
  clientId: string
  redirectUri: string
  roleClaim: string
  roleMap: string
  groupClaim: string
  groupMap: string
  defaultRole: string
}

const emptyOidcDraft: OidcDraft = {
  enabled: false,
  provider: "generic",
  connectionMode: "discovery",
  configurationUrl: "",
  issuer: "",
  authorizationUrl: "",
  tokenUrl: "",
  userinfoUrl: "",
  jwksUrl: "",
  logoutUrl: "",
  clientId: "",
  redirectUri: "",
  roleClaim: "roles",
  roleMap: "",
  groupClaim: "groups",
  groupMap: "",
  defaultRole: "viewer",
}

function issuerPattern(provider: OidcProvider) {
  if (provider === "authentik")
    return "https://<authentik-host>/application/o/<slug>/"
  if (provider === "keycloak") return "https://<keycloak-host>/realms/<realm>"
  if (provider === "google") return "https://accounts.google.com"
  if (provider === "microsoft-entra")
    return "https://login.microsoftonline.com/<tenant-id>/v2.0"
  return ""
}

function configurationUrlPattern(provider: OidcProvider) {
  const issuer = issuerPattern(provider)
  return issuer
    ? `${issuer.replace(/\/+$/, "")}/.well-known/openid-configuration`
    : ""
}

function mappingEditorValue(value: unknown) {
  return Object.entries(objectRecord(value))
    .filter(([, mapped]) => typeof mapped === "string")
    .map(([key, mapped]) => `${key}=${mapped}`)
    .join("\n")
}

function parseOidcMapping(
  value: string,
  t: (key: string, params?: Record<string, string | number>) => string,
) {
  const mapping: Record<string, string> = {}
  for (const [index, line] of value.split(/\r?\n/).entries()) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const separator = trimmed.indexOf("=")
    const key = separator < 0 ? "" : trimmed.slice(0, separator).trim()
    const mapped = separator < 0 ? "" : trimmed.slice(separator + 1).trim()
    if (!key || !mapped) {
      return {
        mapping,
        error: t("admin.settings.oidc.mappingFormatError", {
          line: index + 1,
        }),
      }
    }
    if (Object.prototype.hasOwnProperty.call(mapping, key)) {
      return {
        mapping,
        error: t("admin.settings.oidc.mappingDuplicateError", {
          line: index + 1,
          key,
        }),
      }
    }
    mapping[key] = mapped
  }
  return { mapping, error: "" }
}

function OidcSettingsPanel({
  api,
  canWrite,
}: {
  api: AdminApi
  canWrite: boolean
}) {
  const { t } = useLocale()
  const [draft, setDraft] = useState<OidcDraft>(emptyOidcDraft)
  const [clientSecret, setClientSecret] = useState("")
  const [clientSecretConfigured, setClientSecretConfigured] =
    useState<boolean | null>(null)
  const [environmentOverride, setEnvironmentOverride] =
    useState<boolean | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [attempt, setAttempt] = useState(0)

  const loadConfig = useCallback(
    async (signal?: AbortSignal) => {
      const response = await api.getSystemSetting("instance.security", signal)
      const storedValue = Object.prototype.hasOwnProperty.call(
        response,
        "value",
      )
        ? objectRecord(response.value)
        : response
      const oidc = objectRecord(storedValue.oidc)
      setDraft({
        enabled: oidc.enabled === true,
        provider: [
          "generic",
          "authentik",
          "keycloak",
          "google",
          "microsoft-entra",
        ].includes(String(oidc.provider))
          ? oidc.provider as OidcProvider
          : "generic",
        connectionMode:
          oidc.connectionMode === "manual" ? "manual" : "discovery",
        configurationUrl: recordText(oidc.configurationUrl, ""),
        issuer: recordText(oidc.issuer, ""),
        authorizationUrl: recordText(oidc.authorizationUrl, ""),
        tokenUrl: recordText(oidc.tokenUrl, ""),
        userinfoUrl: recordText(oidc.userinfoUrl, ""),
        jwksUrl: recordText(oidc.jwksUrl, ""),
        logoutUrl: recordText(oidc.logoutUrl, ""),
        clientId: recordText(oidc.clientId, ""),
        redirectUri: recordText(oidc.redirectUri, ""),
        roleClaim: recordText(oidc.roleClaim, "roles"),
        roleMap: mappingEditorValue(oidc.roleMap),
        groupClaim: recordText(oidc.groupClaim, "groups"),
        groupMap: mappingEditorValue(oidc.groupMap),
        defaultRole: recordText(oidc.defaultRole, "viewer"),
      })
      setClientSecret("")
      const configured =
        typeof oidc.clientSecretConfigured === "boolean"
          ? oidc.clientSecretConfigured
          : typeof storedValue.clientSecretConfigured === "boolean"
            ? storedValue.clientSecretConfigured
            : null
      setClientSecretConfigured(configured)
      const override =
        typeof oidc.environmentOverride === "boolean"
          ? oidc.environmentOverride
          : typeof storedValue.environmentOverride === "boolean"
            ? storedValue.environmentOverride
            : null
      setEnvironmentOverride(override)
    },
    [api],
  )

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError("")
    void loadConfig(controller.signal)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : t("admin.settings.oidc.loadFailed"),
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [attempt, loadConfig])

  function updateDraft(key: keyof OidcDraft, value: string | boolean) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!canWrite) {
      setError(t("admin.settings.oidc.permissionDenied"))
      return
    }
    const roleMapping = parseOidcMapping(draft.roleMap, t)
    const groupMapping = parseOidcMapping(draft.groupMap, t)
    if (roleMapping.error || groupMapping.error) {
      setError(
        [roleMapping.error, groupMapping.error].filter(Boolean).join(" "),
      )
      return
    }
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await api.saveSystemSetting("instance.security", {
        oidc: {
          enabled: draft.enabled,
          provider: draft.provider,
          connectionMode: draft.connectionMode,
          configurationUrl: draft.configurationUrl.trim(),
          issuer: draft.issuer.trim(),
          authorizationUrl: draft.authorizationUrl.trim(),
          tokenUrl: draft.tokenUrl.trim(),
          userinfoUrl: draft.userinfoUrl.trim(),
          jwksUrl: draft.jwksUrl.trim(),
          logoutUrl: draft.logoutUrl.trim(),
          clientId: draft.clientId.trim(),
          redirectUri: draft.redirectUri.trim(),
          roleClaim: draft.roleClaim.trim(),
          roleMap: roleMapping.mapping,
          groupClaim: draft.groupClaim.trim(),
          groupMap: groupMapping.mapping,
          defaultRole: draft.defaultRole.trim(),
        },
        ...(clientSecret.trim() ? { clientSecret } : {}),
      })
      await loadConfig()
      setMessage(t("admin.settings.oidc.saved"))
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.settings.oidc.saveFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  const secretStatus =
    clientSecretConfigured === true
      ? t("admin.settings.oidc.secretConfigured")
      : clientSecretConfigured === false
        ? t("admin.settings.oidc.secretNotConfigured")
        : t("admin.settings.oidc.secretStatusUnavailable")

  return (
    <Card title={t("admin.settings.oidc.title")}>
      {error ? (
        <Notice
          tone="danger"
          title={t("admin.settings.oidc.configurationUnavailable")}
        >
          {error}
        </Notice>
      ) : null}
      {message ? (
        <Notice
          tone="success"
          title={t("admin.settings.oidc.configurationSaved")}
        >
          {message}
        </Notice>
      ) : null}
      {loading ? (
        <EmptyState
          title={t("admin.settings.oidc.loading")}
          description={t("admin.settings.oidc.loadingHelp")}
          loading
        />
      ) : (
        <div className="stack">
          {environmentOverride === true ? (
            <Notice
              tone="warning"
              title={t("admin.settings.oidc.overrideActive")}
            >
              {t("admin.settings.oidc.overrideActiveHelp")}
            </Notice>
          ) : environmentOverride === false ? (
            <Notice tone="neutral" title={t("admin.settings.oidc.noOverride")}>
              {t("admin.settings.oidc.noOverrideHelp")}
            </Notice>
          ) : (
            <Notice
              tone="warning"
              title={t("admin.settings.oidc.overrideUnknown")}
            >
              {t("admin.settings.oidc.overrideUnknownHelp")}
            </Notice>
          )}
          <details className="oidc-help">
            <summary>{t("admin.settings.oidc.secureGuide")}</summary>
            <ol>
              <li>{t("admin.settings.oidc.guide.createClient")}</li>
              <li>{t("admin.settings.oidc.guide.configureClaims")}</li>
              <li>{t("admin.settings.oidc.guide.secretHandling")}</li>
              <li>{t("admin.settings.oidc.guide.testAccount")}</li>
            </ol>
          </details>
          {!canWrite ? (
            <Notice tone="neutral" title={t("admin.settings.readOnlyTitle")}>
              {t("admin.settings.oidc.readOnlyHelp")}
            </Notice>
          ) : null}
          <form className="form-grid" onSubmit={(event) => void save(event)}>
            <fieldset className="oidc-fields" disabled={!canWrite || busy}>
              <label className="settings-checkbox">
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  onChange={(event) =>
                    updateDraft("enabled", event.target.checked)
                  }
                />
                <span>{t("admin.settings.oidc.enable")}</span>
              </label>
              <Field label={t("admin.settings.oidc.provider")}>
                <Select
                  value={draft.provider}
                  onChange={(event) => {
                    const provider = event.target.value as OidcProvider
                    updateDraft("provider", provider)
                    updateDraft("issuer", issuerPattern(provider))
                    updateDraft(
                      "configurationUrl",
                      configurationUrlPattern(provider),
                    )
                  }}
                >
                  <option value="generic">
                    {t("admin.settings.oidc.providers.generic")}
                  </option>
                  <option value="authentik">Authentik</option>
                  <option value="keycloak">Keycloak</option>
                  <option value="google">Google</option>
                  <option value="microsoft-entra">Microsoft Entra</option>
                </Select>
              </Field>
              <Field
                label={t("admin.settings.oidc.configurationMethod")}
                hint={t("admin.settings.oidc.configurationMethodHelp")}
              >
                <Select
                  value={draft.connectionMode}
                  onChange={(event) =>
                    updateDraft(
                      "connectionMode",
                      event.target.value as OidcDraft["connectionMode"],
                    )
                  }
                >
                  <option value="discovery">
                    {t("admin.settings.oidc.discovery")}
                  </option>
                  <option value="manual">
                    {t("admin.settings.oidc.manual")}
                  </option>
                </Select>
              </Field>
              {draft.connectionMode === "discovery" ? (
                <Field
                  label={t("admin.settings.oidc.configurationUrl")}
                  hint={t("admin.settings.oidc.configurationUrlHelp")}
                >
                  <Input
                    type="url"
                    value={draft.configurationUrl}
                    onChange={(event) =>
                      updateDraft("configurationUrl", event.target.value)
                    }
                  />
                </Field>
              ) : null}
              <Field
                label={t("admin.settings.oidc.issuer")}
                hint={t("admin.settings.oidc.issuerHelp")}
              >
                <Input
                  required={draft.enabled}
                  type="url"
                  value={draft.issuer}
                  onChange={(event) =>
                    updateDraft("issuer", event.target.value)
                  }
                />
              </Field>
              <Field label={t("admin.settings.oidc.clientId")}>
                <Input
                  required={draft.enabled}
                  value={draft.clientId}
                  onChange={(event) =>
                    updateDraft("clientId", event.target.value)
                  }
                />
              </Field>
              <Field
                label={t("admin.settings.oidc.redirectUri")}
                hint={t("admin.settings.oidc.redirectUriHelp")}
              >
                <Input
                  required={draft.enabled}
                  type="url"
                  value={draft.redirectUri}
                  onChange={(event) =>
                    updateDraft("redirectUri", event.target.value)
                  }
                />
              </Field>
              {draft.connectionMode === "manual" ? (
                <>
                  <Field
                    label={t("admin.settings.oidc.authorizationUrl")}
                    hint={t("admin.settings.oidc.authorizationUrlHelp")}
                  >
                    <Input
                      required={draft.enabled}
                      type="url"
                      value={draft.authorizationUrl}
                      onChange={(event) =>
                        updateDraft("authorizationUrl", event.target.value)
                      }
                    />
                  </Field>
                  <Field label={t("admin.settings.oidc.tokenUrl")}>
                    <Input
                      required={draft.enabled}
                      type="url"
                      value={draft.tokenUrl}
                      onChange={(event) =>
                        updateDraft("tokenUrl", event.target.value)
                      }
                    />
                  </Field>
                  <Field label={t("admin.settings.oidc.userinfoUrl")}>
                    <Input
                      required={draft.enabled}
                      type="url"
                      value={draft.userinfoUrl}
                      onChange={(event) =>
                        updateDraft("userinfoUrl", event.target.value)
                      }
                    />
                  </Field>
                  <Field
                    label={t("admin.settings.oidc.jwksUrl")}
                    hint={t("admin.settings.oidc.jwksUrlHelp")}
                  >
                    <Input
                      required={draft.enabled}
                      type="url"
                      value={draft.jwksUrl}
                      onChange={(event) =>
                        updateDraft("jwksUrl", event.target.value)
                      }
                    />
                  </Field>
                  <Field
                    label={t("admin.settings.oidc.logoutUrl")}
                    hint={t("admin.settings.oidc.logoutUrlHelp")}
                  >
                    <Input
                      type="url"
                      value={draft.logoutUrl}
                      onChange={(event) =>
                        updateDraft("logoutUrl", event.target.value)
                      }
                    />
                  </Field>
                </>
              ) : null}
              <Field label={t("admin.settings.oidc.roleClaim")}>
                <Input
                  value={draft.roleClaim}
                  onChange={(event) =>
                    updateDraft("roleClaim", event.target.value)
                  }
                />
              </Field>
              <Field
                label={t("admin.settings.oidc.roleMapping")}
                hint={t("admin.settings.oidc.roleMappingHelp")}
              >
                <Textarea
                  rows={3}
                  value={draft.roleMap}
                  onChange={(event) =>
                    updateDraft("roleMap", event.target.value)
                  }
                />
              </Field>
              <Field label={t("admin.settings.oidc.groupClaim")}>
                <Input
                  value={draft.groupClaim}
                  onChange={(event) =>
                    updateDraft("groupClaim", event.target.value)
                  }
                />
              </Field>
              <Field
                label={t("admin.settings.oidc.groupMapping")}
                hint={t("admin.settings.oidc.groupMappingHelp")}
              >
                <Textarea
                  rows={3}
                  value={draft.groupMap}
                  onChange={(event) =>
                    updateDraft("groupMap", event.target.value)
                  }
                />
              </Field>
              <Field label={t("admin.settings.oidc.defaultRole")}>
                <Input
                  required={draft.enabled}
                  value={draft.defaultRole}
                  onChange={(event) =>
                    updateDraft("defaultRole", event.target.value)
                  }
                />
              </Field>
              <Field
                label={t("admin.settings.oidc.clientSecret")}
                hint={secretStatus}
              >
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={clientSecret}
                  placeholder={
                    clientSecretConfigured
                      ? t("admin.settings.oidc.secretKeepExisting")
                      : t("admin.settings.oidc.enterSecret")
                  }
                  onChange={(event) => setClientSecret(event.target.value)}
                />
              </Field>
            </fieldset>
            <Button
              type="submit"
              variant="primary"
              disabled={!canWrite || busy}
            >
              {busy ? t("common.saving") : t("admin.settings.oidc.save")}
            </Button>
          </form>
          {error ? (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setAttempt((current) => current + 1)}
            >
              {t("admin.settings.oidc.reload")}
            </Button>
          ) : null}
        </div>
      )}
    </Card>
  )
}

function SecurityManagement({
  api,
  canEdit,
}: {
  api: ReturnType<typeof useAdminApi>
  canEdit: boolean
}) {
  const { t, locale } = useLocale()
  const { confirm } = useDialogs()
  const [users, setUsers] = useState<ApiRecord[]>([])
  const [groups, setGroups] = useState<ApiRecord[]>([])
  const [roles, setRoles] = useState<Array<{
    role: string
    name: string
    permissions: string[]
    custom: boolean
  }>>([])
  const [userEdits, setUserEdits] = useState<Record<string, {
    role: string
    groupIds: string[]
    disabled: boolean
  }>>({})
  const [newUser, setNewUser] = useState({
    username: "",
    displayName: "",
    password: "",
    role: "viewer",
    groupIds: [] as string[],
  })
  const [groupDraft, setGroupDraft] = useState<{
    id?: string
    name: string
    description: string
    permissions: string[]
  } | null>(null)
  const [roleDraft, setRoleDraft] = useState<{
    id: string
    name: string
    permissions: string[]
    editing: boolean
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [resetLink, setResetLink] = useState<{
    username: string
    url: string
    expiresAt: string
  } | null>(null)

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      const [userPage, groupPage, roleResult] = await Promise.all([
        api.query("users", { signal }),
        api.query("groups", { signal }),
        api.getRolePermissions(signal),
      ])
      setUsers(userPage.items)
      setGroups(groupPage.items)
      const roleEntries = Array.isArray(roleResult.roles)
        ? roleResult.roles
        : []
      setRoles(
        roleEntries.flatMap((entry) => {
          const value = objectRecord(entry)
          if (
            typeof value.role !== "string" ||
            !Array.isArray(value.permissions) ||
            typeof value.custom !== "boolean"
          )
            return []
          return [
            {
              role: value.role,
              name: recordText(value.name, value.role),
              permissions: value.permissions.filter(
                (permission): permission is string =>
                  typeof permission === "string",
              ),
              custom: value.custom,
            },
          ]
        }),
      )
      setUserEdits(
        Object.fromEntries(
          userPage.items.flatMap((user) => {
            if (typeof user.username !== "string") return []
            return [
              [
                user.username,
                {
                  role: recordText(user.role, "viewer"),
                  groupIds: Array.isArray(user.groupIds)
                    ? user.groupIds.filter(
                        (id): id is string => typeof id === "string",
                      )
                    : [],
                  disabled: user.disabled === true,
                },
              ],
            ]
          }),
        ),
      )
    },
    [api],
  )

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError("")
    void refresh(controller.signal)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error
              ? cause.message
              : t("admin.settings.securityManagement.loadFailed"),
          )
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [refresh, t])

  const availablePermissions = [
    ...new Set([
      ...roles
        .flatMap((role) => role.permissions)
        .filter((permission) => permission !== "*"),
      "update:read",
      "update:write",
    ]),
  ]

  async function saveUser(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await api.create("users", {
        ...newUser,
        permissions: [],
      })
      setNewUser({
        username: "",
        displayName: "",
        password: "",
        role: "viewer",
        groupIds: [],
      })
      await refresh()
      setMessage(t("admin.settings.securityManagement.userCreated"))
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.settings.securityManagement.userCreateFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function updateUser(username: string) {
    const edit = userEdits[username]
    if (!edit) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await api.update("users", username, edit)
      await refresh()
      setMessage(
        t("admin.settings.securityManagement.userUpdated", { username }),
      )
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.settings.securityManagement.userUpdateFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function issuePasswordReset(username: string) {
    setBusy(true)
    setError("")
    setMessage("")
    setResetLink(null)
    try {
      const result = await api.createPasswordReset(username)
      if (
        typeof result.resetUrl !== "string" ||
        typeof result.expiresAt !== "string"
      ) {
        throw new Error(t("admin.settings.securityManagement.invalidResetLink"))
      }
      setResetLink({
        username,
        url: result.resetUrl,
        expiresAt: result.expiresAt,
      })
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.settings.securityManagement.resetLinkFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function saveGroup(event: FormEvent) {
    event.preventDefault()
    if (!groupDraft) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const payload = {
        ...(groupDraft.id ? { id: groupDraft.id } : {}),
        name: groupDraft.name.trim(),
        data: {
          description: groupDraft.description,
          permissions: groupDraft.permissions,
        },
      }
      if (groupDraft.id) {
        await api.update("groups", groupDraft.id, payload)
      } else {
        await api.create("groups", payload)
      }
      setGroupDraft(null)
      await refresh()
      setMessage(t("admin.settings.securityManagement.groupSaved"))
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.settings.securityManagement.groupSaveFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function saveRole(event: FormEvent) {
    event.preventDefault()
    if (!roleDraft) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const payload = {
        id: roleDraft.id,
        name: roleDraft.name.trim(),
        permissions: roleDraft.permissions,
      }
      if (roleDraft.editing) {
        await api.update("roles", roleDraft.id, payload)
      } else {
        await api.create("roles", payload)
      }
      setRoleDraft(null)
      await refresh()
      setMessage(t("admin.settings.securityManagement.roleSaved"))
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.settings.securityManagement.roleSaveFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function deleteRole(roleId: string, roleName: string) {
    if (
      !(await confirm(
        t("admin.settings.securityManagement.confirmDeleteRole", {
          name: roleName,
        }),
      ))
    )
      return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await api.remove("roles", roleId)
      await refresh()
      setMessage(t("admin.settings.securityManagement.roleDeleted"))
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.settings.securityManagement.roleDeleteFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function deleteGroup(group: ApiRecord) {
    const id = String(group.id || "")
    if (
      !id ||
      !(await confirm(
        t("admin.settings.securityManagement.confirmDeleteGroup", {
          name: recordText(group.name),
        }),
      ))
    )
      return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await api.remove("groups", id)
      await refresh()
      setMessage(t("admin.settings.securityManagement.groupDeleted"))
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.settings.securityManagement.groupDeleteFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  function setGroupPermission(permission: string, checked: boolean) {
    setGroupDraft((current) => {
      if (!current) return current
      const permissions = checked
        ? [...new Set([...current.permissions, permission])]
        : current.permissions.filter((item) => item !== permission)
      return { ...current, permissions }
    })
  }

  return (
    <div className="stack">
      {error ? (
        <Notice tone="danger" title={t("admin.settings.operationFailed")}>
          {error}
        </Notice>
      ) : null}
      {message ? (
        <Notice tone="success" title={t("admin.settings.done")}>
          {message}
        </Notice>
      ) : null}
      {loading ? (
        <EmptyState
          title={t("admin.settings.securityManagement.loading")}
          description={t("admin.settings.securityManagement.loadingHelp")}
          loading
        />
      ) : (
        <fieldset className="permission-fields" disabled={!canEdit || busy}>
          <>
            <Card title={t("admin.settings.securityManagement.users")}>
              <form
                className="form-grid"
                onSubmit={(event) => void saveUser(event)}
              >
                <Field label={t("admin.settings.securityManagement.username")}>
                  <Input
                    required
                    maxLength={80}
                    autoComplete="off"
                    value={newUser.username}
                    onChange={(event) =>
                      setNewUser((current) => ({
                        ...current,
                        username: event.target.value,
                      }))
                    }
                  />
                </Field>
                <Field
                  label={t("admin.settings.securityManagement.displayName")}
                >
                  <Input
                    required
                    maxLength={120}
                    value={newUser.displayName}
                    onChange={(event) =>
                      setNewUser((current) => ({
                        ...current,
                        displayName: event.target.value,
                      }))
                    }
                  />
                </Field>
                <Field
                  label={t("admin.settings.securityManagement.initialPassword")}
                  hint={t(
                    "admin.settings.securityManagement.initialPasswordHelp",
                  )}
                >
                  <Input
                    required
                    minLength={12}
                    type="password"
                    autoComplete="new-password"
                    value={newUser.password}
                    onChange={(event) =>
                      setNewUser((current) => ({
                        ...current,
                        password: event.target.value,
                      }))
                    }
                  />
                </Field>
                <Field label={t("admin.settings.securityManagement.role")}>
                  <Select
                    value={newUser.role}
                    onChange={(event) =>
                      setNewUser((current) => ({
                        ...current,
                        role: event.target.value,
                      }))
                    }
                  >
                    {roles.map((role) => (
                      <option key={role.role} value={role.role}>
                        {role.role}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t("admin.settings.securityManagement.groups")}>
                  <Select
                    multiple
                    value={newUser.groupIds}
                    onChange={(event) =>
                      setNewUser((current) => ({
                        ...current,
                        groupIds: Array.from(
                          event.target.selectedOptions,
                          (option) => option.value,
                        ),
                      }))
                    }
                  >
                    {groups.map((group) => (
                      <option key={String(group.id)} value={String(group.id)}>
                        {recordText(group.name)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Button variant="primary" type="submit" disabled={busy}>
                  {t("admin.settings.securityManagement.createUser")}
                </Button>
              </form>
              <div className="data-rows">
                {users.map((user) => {
                  const username = String(user.username || "")
                  const edit = userEdits[username]
                  if (!edit) return null
                  return (
                    <div className="security-user-row" key={username}>
                      <div>
                        <Text as="span" className="security-user-name">
                          {recordText(user.displayName, username)}
                        </Text>
                        <Text>{username}</Text>
                      </div>
                      <Field
                        label={t("admin.settings.securityManagement.role")}
                      >
                        <Select
                          value={edit.role}
                          onChange={(event) =>
                            setUserEdits((current) => ({
                              ...current,
                              [username]: { ...edit, role: event.target.value },
                            }))
                          }
                        >
                          {roles.map((role) => (
                            <option key={role.role} value={role.role}>
                              {role.role}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field
                        label={t("admin.settings.securityManagement.groups")}
                      >
                        <Select
                          multiple
                          value={edit.groupIds}
                          onChange={(event) =>
                            setUserEdits((current) => ({
                              ...current,
                              [username]: {
                                ...edit,
                                groupIds: Array.from(
                                  event.target.selectedOptions,
                                  (option) => option.value,
                                ),
                              },
                            }))
                          }
                        >
                          {groups.map((group) => (
                            <option
                              key={String(group.id)}
                              value={String(group.id)}
                            >
                              {recordText(group.name)}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field
                        label={t("admin.settings.securityManagement.status")}
                      >
                        <Select
                          value={edit.disabled ? "disabled" : "active"}
                          onChange={(event) =>
                            setUserEdits((current) => ({
                              ...current,
                              [username]: {
                                ...edit,
                                disabled: event.target.value === "disabled",
                              },
                            }))
                          }
                        >
                          <option value="active">
                            {t("admin.settings.securityManagement.active")}
                          </option>
                          <option value="disabled">
                            {t("admin.settings.securityManagement.disabled")}
                          </option>
                        </Select>
                      </Field>
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void updateUser(username)}
                      >
                        {t("common.save")}
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={busy}
                        onClick={() => void issuePasswordReset(username)}
                      >
                        {t("admin.settings.securityManagement.createResetLink")}
                      </Button>
                    </div>
                  )
                })}
              </div>
              {resetLink ? (
                <Notice
                  tone="warning"
                  title={t(
                    "admin.settings.securityManagement.temporaryResetLink",
                    {
                      username: resetLink.username,
                    },
                  )}
                >
                  {t("admin.settings.securityManagement.resetLinkHelp", {
                    expiresAt: new Date(resetLink.expiresAt).toLocaleString(
                      locale,
                    ),
                  })}
                  <br />
                  <a href={resetLink.url}>{resetLink.url}</a>
                </Notice>
              ) : null}
            </Card>
            <Card
              title={t(
                "admin.settings.securityManagement.groupsAndPermissions",
              )}
            >
              {groupDraft ? (
                <Modal
                  title={
                    groupDraft.id
                      ? t("admin.settings.securityManagement.editGroup", {
                          name: groupDraft.name,
                        })
                      : t("admin.settings.securityManagement.createGroup")
                  }
                  onClose={() => setGroupDraft(null)}
                  wide
                >
                  <form
                    className="form-grid group-editor"
                    onSubmit={(event) => void saveGroup(event)}
                  >
                    <Field
                      label={t("admin.settings.securityManagement.groupName")}
                    >
                      <Input
                        required
                        maxLength={180}
                        value={groupDraft.name}
                        onChange={(event) =>
                          setGroupDraft((current) =>
                            current
                              ? { ...current, name: event.target.value }
                              : current,
                          )
                        }
                      />
                    </Field>
                    <Field
                      label={t("admin.settings.securityManagement.description")}
                    >
                      <Input
                        maxLength={500}
                        value={groupDraft.description}
                        onChange={(event) =>
                          setGroupDraft((current) =>
                            current
                              ? { ...current, description: event.target.value }
                              : current,
                          )
                        }
                      />
                    </Field>
                    <div className="permission-matrix-wrap">
                      <table className="permission-matrix">
                        <caption>
                          {t(
                            "admin.settings.securityManagement.inheritedPermissions",
                          )}
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col">
                              {t(
                                "admin.settings.securityManagement.permission",
                              )}
                            </th>
                            <th scope="col">
                              {t("admin.settings.securityManagement.grant")}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {availablePermissions.length ? (
                            availablePermissions.map((permission) => (
                              <tr key={permission}>
                                <th scope="row">{permission}</th>
                                <td>
                                  <input
                                    type="checkbox"
                                    aria-label={t(
                                      "admin.settings.securityManagement.grantPermission",
                                      { permission },
                                    )}
                                    checked={groupDraft.permissions.includes(
                                      permission,
                                    )}
                                    onChange={(event) =>
                                      setGroupPermission(
                                        permission,
                                        event.target.checked,
                                      )
                                    }
                                  />
                                </td>
                              </tr>
                            ))
                          ) : (
                            <tr>
                              <td colSpan={2}>
                                {t(
                                  "admin.settings.securityManagement.noPermissions",
                                )}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                    <div className="button-row">
                      <Button variant="primary" type="submit" disabled={busy}>
                        {busy
                          ? t("common.saving")
                          : t("admin.settings.securityManagement.saveGroup")}
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={busy}
                        onClick={() => setGroupDraft(null)}
                      >
                        {t("common.cancel")}
                      </Button>
                    </div>
                  </form>
                </Modal>
              ) : null}
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  setGroupDraft({ name: "", description: "", permissions: [] })
                }
              >
                {t("admin.settings.securityManagement.createGroup")}
              </Button>
              <div className="data-rows">
                {groups.map((group) => {
                  const data = recordData(group)
                  const permissions = Array.isArray(data.permissions)
                    ? data.permissions.filter(
                        (value): value is string => typeof value === "string",
                      )
                    : []
                  return (
                    <div className="security-group-row" key={String(group.id)}>
                      <div>
                        <Text as="span" className="security-user-name">
                          {recordText(group.name)}
                        </Text>
                        <Text>
                          {recordText(
                            data.description,
                            t(
                              "admin.settings.securityManagement.noDescription",
                            ),
                          )}
                        </Text>
                        <div className="future-list">
                          {permissions.map((permission) => (
                            <Badge key={permission} tone="neutral">
                              {permission}
                            </Badge>
                          ))}
                        </div>
                      </div>
                      <div className="button-row">
                        <IconButton
                          label={t(
                            "admin.settings.securityManagement.editGroup",
                            {
                              name: recordText(group.name),
                            },
                          )}
                          disabled={busy}
                          onClick={() =>
                            setGroupDraft({
                              id: String(group.id),
                              name: recordText(group.name, ""),
                              description: recordText(data.description, ""),
                              permissions,
                            })
                          }
                        >
                          <Pencil aria-hidden="true" />
                        </IconButton>
                        <IconButton
                          className="icon-button--danger"
                          label={t(
                            "admin.settings.securityManagement.deleteGroup",
                            {
                              name: recordText(group.name),
                            },
                          )}
                          disabled={busy}
                          onClick={() => void deleteGroup(group)}
                        >
                          <Trash2 aria-hidden="true" />
                        </IconButton>
                      </div>
                    </div>
                  )
                })}
              </div>
            </Card>
            <Card title={t("admin.settings.securityManagement.customRoles")}>
              <Text>
                {t("admin.settings.securityManagement.customRolesHelp")}
              </Text>
              {roleDraft ? (
                <form
                  className="form-grid"
                  onSubmit={(event) => void saveRole(event)}
                >
                  <Field
                    label={
                      roleDraft.id
                        ? t("admin.settings.securityManagement.roleId")
                        : t("admin.settings.securityManagement.identifier")
                    }
                    hint={t("admin.settings.securityManagement.roleIdHelp")}
                  >
                    <Input
                      required
                      minLength={3}
                      maxLength={36}
                      pattern="[a-z][a-z0-9-]{2,35}"
                      disabled={roleDraft.editing}
                      value={roleDraft.id}
                      onChange={(event) =>
                        setRoleDraft((current) =>
                          current && !current.editing
                            ? {
                                ...current,
                                id: event.target.value,
                              }
                            : current,
                        )
                      }
                    />
                  </Field>
                  <Field
                    label={t("admin.settings.securityManagement.displayName")}
                  >
                    <Input
                      required
                      maxLength={120}
                      value={roleDraft.name}
                      onChange={(event) =>
                        setRoleDraft((current) =>
                          current
                            ? { ...current, name: event.target.value }
                            : current,
                        )
                      }
                    />
                  </Field>
                  <div className="permission-list">
                    {availablePermissions.map((permission) => (
                      <label key={permission}>
                        <input
                          type="checkbox"
                          checked={roleDraft.permissions.includes(permission)}
                          onChange={(event) =>
                            setRoleDraft((current) => {
                              if (!current) return current
                              const permissions = event.target.checked
                                ? [
                                    ...new Set([
                                      ...current.permissions,
                                      permission,
                                    ]),
                                  ]
                                : current.permissions.filter(
                                    (item) => item !== permission,
                                  )
                              return { ...current, permissions }
                            })
                          }
                        />
                        {permission}
                      </label>
                    ))}
                  </div>
                  <div className="button-row">
                    <Button variant="primary" type="submit" disabled={busy}>
                      {t("admin.settings.securityManagement.saveRole")}
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setRoleDraft(null)}
                    >
                      {t("common.cancel")}
                    </Button>
                  </div>
                </form>
              ) : null}
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  setRoleDraft({
                    id: "",
                    name: "",
                    permissions: [],
                    editing: false,
                  })
                }
              >
                {t("admin.settings.securityManagement.createRole")}
              </Button>
              <div className="data-rows">
                <div className="security-role-list">
                  {roles.map((role) => (
                    <details className="security-role" key={role.role}>
                      <summary className="security-role__summary">
                        <span className="security-role__identity">
                          <Text as="span" className="security-user-name">
                            {role.name}
                          </Text>
                          <Text>{role.role}</Text>
                        </span>
                        <span className="security-role__toggle">
                          {role.custom
                            ? t("admin.settings.securityManagement.customRole")
                            : t("admin.settings.securityManagement.systemRole")}
                          <ChevronRight aria-hidden="true" />
                        </span>
                      </summary>
                      <div className="security-role__details">
                        <div className="future-list">
                          {role.permissions.map((permission) => (
                            <Badge key={permission} tone="neutral">
                              {permission}
                            </Badge>
                          ))}
                        </div>
                        {role.custom ? (
                          <div className="button-row">
                            <IconButton
                              label={t(
                                "admin.settings.securityManagement.editRole",
                                { name: role.name },
                              )}
                              disabled={busy}
                              onClick={() =>
                                setRoleDraft({
                                  id: role.role,
                                  name: role.name,
                                  permissions: role.permissions,
                                  editing: true,
                                })
                              }
                            >
                              <Pencil aria-hidden="true" />
                            </IconButton>
                            <IconButton
                              className="icon-button--danger"
                              label={t(
                                "admin.settings.securityManagement.deleteRole",
                                { name: role.name },
                              )}
                              disabled={busy}
                              onClick={() =>
                                void deleteRole(role.role, role.name)
                              }
                            >
                              <Trash2 aria-hidden="true" />
                            </IconButton>
                          </div>
                        ) : null}
                      </div>
                    </details>
                  ))}
                </div>
              </div>
            </Card>
          </>
        </fieldset>
      )}
    </div>
  )
}

function ReportsSettingsPanel({
  api,
  canWrite,
}: {
  api: AdminApi
  canWrite: boolean
}) {
  const { t, locale } = useLocale()
  const { prompt } = useDialogs()
  const [smtp, setSmtp] = useState({
    host: "",
    port: "587",
    secure: false,
    username: "",
    from: "",
    password: "",
    configured: false,
    hasPassword: false,
  })
  const [schedule, setSchedule] = useState({
    enabled: false,
    frequency: "weekly",
    dayOfWeek: "1",
    timeUtc: "08:00",
    recipients: "",
    format: "csv",
  })
  const [history, setHistory] = useState<ApiRecord[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      const [smtpResult, scheduleResult, historyResult] = await Promise.all([
        api.getSmtpConfig(signal),
        api.getReportSubscription(signal),
        api.reportHistory(signal),
      ])
      const smtpConfig = objectRecord(smtpResult.config)
      const subscription = objectRecord(scheduleResult.subscription)
      setSmtp({
        host: recordText(smtpConfig.host, ""),
        port: String(smtpConfig.port || 587),
        secure: smtpConfig.secure === true,
        username: recordText(smtpConfig.username, ""),
        from: recordText(smtpConfig.from, ""),
        password: "",
        configured: smtpResult.configured === true,
        hasPassword: smtpConfig.hasPassword === true,
      })
      setSchedule({
        enabled: subscription.enabled === true,
        frequency: subscription.frequency === "daily" ? "daily" : "weekly",
        dayOfWeek: String(subscription.dayOfWeek ?? 1),
        timeUtc: recordText(subscription.timeUtc, "08:00"),
        recipients: Array.isArray(subscription.recipients)
          ? subscription.recipients.map(String).join(", ")
          : "",
        format: subscription.format === "pdf" ? "pdf" : "csv",
      })
      setHistory(
        Array.isArray(historyResult.records) ? historyResult.records : [],
      )
    },
    [api],
  )

  useEffect(() => {
    const controller = new AbortController()
    void refresh(controller.signal).catch((cause: unknown) => {
      if (!controller.signal.aborted) {
        setError(
          cause instanceof Error
            ? cause.message
            : t("admin.settings.reports.loadFailed"),
        )
      }
    })
    return () => controller.abort()
  }, [refresh])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!canWrite) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await api.saveSmtpConfig({
        host: smtp.host,
        port: Number(smtp.port),
        secure: smtp.secure,
        username: smtp.username,
        from: smtp.from,
        ...(smtp.password ? { password: smtp.password } : {}),
      })
      const recipients = schedule.recipients
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean)
      await api.saveReportSubscription({
        enabled: schedule.enabled,
        frequency: schedule.frequency,
        dayOfWeek: Number(schedule.dayOfWeek),
        timeUtc: schedule.timeUtc,
        recipients,
        format: schedule.format,
      })
      setSmtp((current) => ({
        ...current,
        password: "",
        configured: true,
        hasPassword: current.hasPassword || Boolean(current.password),
      }))
      setMessage(t("admin.settings.reports.saved"))
      await refresh()
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.settings.reports.saveFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function testSmtp() {
    const recipient = await prompt(
      t("admin.settings.reports.testRecipientPrompt"),
      { inputType: "email" },
    )
    if (!recipient) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await api.testSmtpConfig(recipient)
      setMessage(t("admin.settings.reports.testEmailSent", { recipient }))
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.settings.reports.smtpTestFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function retryReport(record: ApiRecord) {
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await api.retryReport(String(record.id))
      setMessage(t("admin.settings.reports.retried"))
      await refresh()
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.settings.reports.retryFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      {error ? (
        <Notice tone="danger" title={t("admin.settings.operationFailed")}>
          {error}
        </Notice>
      ) : null}
      {message ? (
        <Notice tone="success" title={t("admin.settings.done")}>
          {message}
        </Notice>
      ) : null}
      <form className="form-grid" onSubmit={(event) => void save(event)}>
        <Card title={t("admin.settings.reports.smtpTransport")}>
          <div className="form-grid">
            <Field label={t("admin.settings.reports.smtpHost")}>
              <Input
                required
                maxLength={255}
                value={smtp.host}
                onChange={(event) =>
                  setSmtp((current) => ({
                    ...current,
                    host: event.target.value,
                  }))
                }
              />
            </Field>
            <Field label={t("admin.settings.reports.port")}>
              <Input
                required
                type="number"
                min={1}
                max={65535}
                value={smtp.port}
                onChange={(event) =>
                  setSmtp((current) => ({
                    ...current,
                    port: event.target.value,
                  }))
                }
              />
            </Field>
            <Field label={t("admin.settings.reports.senderAddress")}>
              <Input
                required
                type="email"
                maxLength={254}
                value={smtp.from}
                onChange={(event) =>
                  setSmtp((current) => ({
                    ...current,
                    from: event.target.value,
                  }))
                }
              />
            </Field>
            <Field label={t("admin.settings.reports.smtpUsername")}>
              <Input
                maxLength={255}
                value={smtp.username}
                onChange={(event) =>
                  setSmtp((current) => ({
                    ...current,
                    username: event.target.value,
                  }))
                }
              />
            </Field>
            <Field
              label={
                smtp.hasPassword
                  ? t("admin.settings.reports.newPasswordKeepExisting")
                  : t("admin.settings.reports.smtpPassword")
              }
            >
              <Input
                type="password"
                autoComplete="new-password"
                maxLength={1024}
                value={smtp.password}
                onChange={(event) =>
                  setSmtp((current) => ({
                    ...current,
                    password: event.target.value,
                  }))
                }
              />
            </Field>
            <Field label={t("admin.settings.reports.tlsConnection")}>
              <Select
                value={smtp.secure ? "true" : "false"}
                onChange={(event) =>
                  setSmtp((current) => ({
                    ...current,
                    secure: event.target.value === "true",
                  }))
                }
              >
                <option value="false">
                  {t("admin.settings.reports.startTls")}
                </option>
                <option value="true">
                  {t("admin.settings.reports.implicitTls")}
                </option>
              </Select>
            </Field>
          </div>
          <Text>
            {t("admin.settings.reports.smtpStatus", {
              status: smtp.configured
                ? t("admin.settings.reports.configured")
                : t("admin.settings.reports.notConfigured"),
            })}{" "}
            {t("admin.settings.reports.smtpSecretHandling")}
          </Text>
          <Button
            type="button"
            variant="secondary"
            disabled={!canWrite || busy || !smtp.configured}
            onClick={() => void testSmtp()}
          >
            {t("admin.settings.reports.testSending")}
          </Button>
        </Card>
        <Card title={t("admin.settings.reports.scheduledReport")}>
          <div className="form-grid">
            <Field label={t("admin.settings.reports.subscription")}>
              <Select
                value={schedule.enabled ? "true" : "false"}
                onChange={(event) =>
                  setSchedule((current) => ({
                    ...current,
                    enabled: event.target.value === "true",
                  }))
                }
              >
                <option value="false">
                  {t("admin.settings.reports.disabled")}
                </option>
                <option value="true">
                  {t("admin.settings.reports.enabledOptIn")}
                </option>
              </Select>
            </Field>
            <Field label={t("admin.settings.reports.frequency")}>
              <Select
                value={schedule.frequency}
                onChange={(event) =>
                  setSchedule((current) => ({
                    ...current,
                    frequency: event.target.value,
                  }))
                }
              >
                <option value="daily">
                  {t("admin.settings.reports.daily")}
                </option>
                <option value="weekly">
                  {t("admin.settings.reports.weekly")}
                </option>
              </Select>
            </Field>
            {schedule.frequency === "weekly" ? (
              <Field label={t("admin.settings.reports.dayUtc")}>
                <Select
                  value={schedule.dayOfWeek}
                  onChange={(event) =>
                    setSchedule((current) => ({
                      ...current,
                      dayOfWeek: event.target.value,
                    }))
                  }
                >
                  {Array.from({ length: 7 }, (_, index) => {
                    const day = (index + 1) % 7
                    return (
                      <option key={day} value={String(day)}>
                        {new Intl.DateTimeFormat(locale, {
                          weekday: "long",
                        }).format(new Date(2024, 0, 7 + day))}
                      </option>
                    )
                  })}
                </Select>
              </Field>
            ) : null}
            <Field label={t("admin.settings.reports.timeUtc")}>
              <Input
                required
                type="time"
                value={schedule.timeUtc}
                onChange={(event) =>
                  setSchedule((current) => ({
                    ...current,
                    timeUtc: event.target.value,
                  }))
                }
              />
            </Field>
            <Field label={t("admin.settings.reports.allowedRecipients")}>
              <Input
                required={schedule.enabled}
                value={schedule.recipients}
                onChange={(event) =>
                  setSchedule((current) => ({
                    ...current,
                    recipients: event.target.value,
                  }))
                }
              />
            </Field>
            <Field label={t("admin.settings.reports.format")}>
              <Select
                value={schedule.format}
                onChange={(event) =>
                  setSchedule((current) => ({
                    ...current,
                    format: event.target.value,
                  }))
                }
              >
                <option value="csv">CSV</option>
                <option value="pdf">PDF</option>
              </Select>
            </Field>
          </div>
          <Text>{t("admin.settings.reports.scheduleHelp")}</Text>
        </Card>
        <Button type="submit" variant="primary" disabled={!canWrite || busy}>
          {busy
            ? t("common.saving")
            : canWrite
              ? t("admin.settings.reports.saveConfiguration")
              : t("admin.settings.readOnly")}
        </Button>
      </form>
      <Card title={t("admin.settings.reports.sendHistory")}>
        {history.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t("admin.settings.reports.date")}</th>
                  <th>{t("admin.settings.reports.status")}</th>
                  <th>{t("admin.settings.reports.format")}</th>
                  <th>{t("admin.settings.reports.recipients")}</th>
                  <th>{t("admin.settings.reports.action")}</th>
                </tr>
              </thead>
              <tbody>
                {history.map((entry) => {
                  const data = objectRecord(entry.data)
                  return (
                    <tr key={String(entry.id)}>
                      <td>
                        {new Date(String(entry.createdAt)).toLocaleString(
                          locale,
                        )}
                      </td>
                      <td>
                        {data.status === "failed"
                          ? t("admin.settings.reports.statusValues.failed")
                          : data.status === "sent"
                            ? t("admin.settings.reports.statusValues.sent")
                            : data.status === "pending"
                              ? t("admin.settings.reports.statusValues.pending")
                              : String(data.status || "—")}
                      </td>
                      <td>{String(data.format || "—")}</td>
                      <td>
                        {Array.isArray(data.recipients)
                          ? data.recipients.map(String).join(", ")
                          : "—"}
                      </td>
                      <td>
                        {data.status === "failed" ? (
                          <Button
                            variant="secondary"
                            disabled={!canWrite || busy}
                            onClick={() => void retryReport(entry)}
                          >
                            {t("admin.settings.reports.retry")}
                          </Button>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title={t("admin.settings.reports.noSends")}
            description={t("admin.settings.reports.noSendsHelp")}
          />
        )}
      </Card>
    </div>
  )
}

function InstanceManagement({ api }: { api: ReturnType<typeof useAdminApi> }) {
  const { t } = useLocale()
  const [instances, setInstances] = useState<ApiRecord[]>([])
  const [name, setName] = useState("")
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [openingId, setOpeningId] = useState("")
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")

  const loadInstances = useCallback(
    async (signal?: AbortSignal) => {
      const records = await api.instances({ signal })
      setInstances(records)
      return records
    },
    [api],
  )

  useEffect(() => {
    const controller = new AbortController()
    void loadInstances(controller.signal)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : t("admin.instances.loadFailed"),
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [loadInstances, t])

  async function createInstance(event: FormEvent) {
    event.preventDefault()
    const instanceName = name.trim()
    if (!instanceName) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const created = await api.createInstance(instanceName)
      setInstances((current) => [
        ...current.filter((instance) => instance.id !== created.id),
        created,
      ])
      setName("")
      setMessage(
        t("admin.instances.created", {
          name: recordText(created.name, instanceName),
        }),
      )
      try {
        await loadInstances()
      } catch {
        // Keep the confirmed create response visible if a refresh fails.
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.instances.createFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function openInstance(instanceId: string) {
    setOpeningId(instanceId)
    setError("")
    try {
      await api.activateInstance(instanceId)
      window.location.reload()
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.instances.openFailed"),
      )
      setOpeningId("")
    }
  }

  return (
    <Card title={t("admin.instances.title")}>
      <div className="stack">
        <Text>{t("admin.instances.description")}</Text>
        {error ? (
          <Notice tone="danger" title={t("admin.instances.operationFailed")}>
            {error}
          </Notice>
        ) : null}
        {message ? (
          <Notice tone="success" title={t("admin.instances.done")}>
            {message}
          </Notice>
        ) : null}
        <form
          className="form-grid"
          onSubmit={(event) => void createInstance(event)}
        >
          <Field label={t("admin.instances.newName")}>
            <Input
              required
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t("admin.instances.nameExample")}
            />
          </Field>
          <Button variant="primary" type="submit" disabled={busy}>
            {busy ? t("admin.instances.creating") : t("admin.instances.create")}
          </Button>
        </form>
        <section className="stack" aria-label={t("admin.instances.accessible")}>
          <Text as="h3">{t("admin.instances.yourInstances")}</Text>
          {loading ? (
            <EmptyState
              title={t("admin.instances.loading")}
              description={t("admin.instances.loadingHelp")}
              loading
            />
          ) : instances.length ? (
            instances.map((instance) => {
              const id = recordText(instance.id)
              const active = instance.active === true
              return (
                <div className="button-row" key={id}>
                  <Text>
                    <strong>{recordText(instance.name, id)}</strong>
                    {active ? ` · ${t("admin.instances.active")}` : ""}
                    {instance.role ? ` · ${recordText(instance.role)}` : ""}
                  </Text>
                  {!active ? (
                    <Button
                      variant="secondary"
                      disabled={Boolean(openingId)}
                      onClick={() => void openInstance(id)}
                    >
                      {openingId === id
                        ? t("admin.instances.opening")
                        : t("admin.instances.open")}
                    </Button>
                  ) : null}
                </div>
              )
            })
          ) : (
            <EmptyState
              title={t("admin.instances.noneListed")}
              description={t("admin.instances.noneListedHelp")}
            />
          )}
        </section>
      </div>
    </Card>
  )
}

function SettingsPanel({
  standaloneUpdates = false,
}: {
  standaloneUpdates?: boolean
}) {
  const api = useAdminApi()
  const { t, locale } = useLocale()
  const { confirm } = useDialogs()
  const location = useLocation()
  const navigate = useNavigate()
  const instanceNameContext = useContext(ActiveInstanceNameContext)
  const settingsTabs = [
    {
      id: "general",
      label: t("admin.settings.tabs.general"),
      read: "security:read",
    },
    {
      id: "broadcast",
      label: t("admin.settings.tabs.broadcast"),
      read: "screens:read",
    },
    {
      id: "storage",
      label: t("admin.settings.tabs.storage"),
      read: "operations:read",
    },
    {
      id: "security",
      label: t("admin.settings.tabs.security"),
      read: "security:read",
    },
    {
      id: "alerts",
      label: t("admin.settings.tabs.alerts"),
      read: "operations:read",
    },
    {
      id: "reports",
      label: t("admin.settings.tabs.reports"),
      read: "maintenance:read",
    },
  ]
  const tabs = standaloneUpdates
    ? [
        {
          id: "updates",
          label: t("admin.settings.tabs.updates"),
          read: "update:read",
        },
      ]
    : settingsTabs
  const writePermissions: Record<string, string> = {
    general: "security:write",
    broadcast: "screens:write",
    storage: "maintenance:write",
    security: "security:write",
    alerts: "alerts:write",
    reports: "maintenance:write",
    updates: "update:write",
  }
  const effectivePermissions = useContext(EffectivePermissionsContext)
  const hasPermission = (permission: string) =>
    hasRoutePermission(effectivePermissions, permission)
  const visibleTabs = tabs.filter((item) =>
    item.id === "updates"
      ? hasPermission("update:read") || hasPermission("update:write")
      : hasPermission(item.read),
  )
  const firstVisibleTab = visibleTabs[0]?.id
  const [tab, setTab] = useState(standaloneUpdates ? "updates" : "general")
  const requestedTab = new URLSearchParams(location.search).get("tab")
  const currentTabAllowed = visibleTabs.some((item) => item.id === tab)
  const [values, setValues] = useState<Record<string, string | boolean>>({})
  const [capabilities, setCapabilities] = useState<ApiRecord>({})
  const [storageStats, setStorageStats] = useState<ApiRecord>({})
  const [storageStatsError, setStorageStatsError] = useState("")
  const [storageValidation, setStorageValidation] =
    useState<Record<string, string>>({})
  const [updateStatus, setUpdateStatus] = useState<ApiRecord>({})
  const [updateState, setUpdateState] = useState<ApiRecord>({})
  const [updateCandidate, setUpdateCandidate] = useState<ApiRecord | null>(null)
  const [aboutData, setAboutData] = useState<AboutResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const canWrite = hasPermission(writePermissions[tab] || "security:write")
  const weatherLocationValues = objectRecord(values)
  const weatherLocationCity = (() => {
    const id = Number(weatherLocationValues.weatherLocationId)
    const latitude = Number(weatherLocationValues.weatherLatitude)
    const longitude = Number(weatherLocationValues.weatherLongitude)
    const name = recordText(weatherLocationValues.weatherName, "")
    const country = recordText(weatherLocationValues.weatherCountry, "")
    if (
      !Number.isSafeInteger(id) ||
      id <= 0 ||
      !name ||
      !country ||
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90 ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180
    ) {
      return null
    }
    return {
      id,
      name,
      country,
      latitude,
      longitude,
      label: `${name}, ${country}`,
    } satisfies WeatherCity
  })()

  const loadTabValues = useCallback(
    async (
      targetTab: string,
      signal?: AbortSignal,
    ): Promise<Record<string, string | boolean>> => {
      const settings = await api.getSettings(signal)
      setCapabilities(objectRecord(settings.capabilities))
      if (targetTab === "general") {
        const weatherLocation = objectRecord(settings.weatherLocation)
        return {
          instanceName: recordText(settings.instanceName, ""),
          locale: recordText(settings.locale, "fr"),
          timeZone: recordText(settings.timeZone, ""),
          weatherLocationId: String(weatherLocation.id || ""),
          weatherName: recordText(weatherLocation.name, ""),
          weatherCountry: recordText(weatherLocation.country, ""),
          weatherLatitude: String(weatherLocation.latitude ?? ""),
          weatherLongitude: String(weatherLocation.longitude ?? ""),
        }
      }
      if (targetTab === "broadcast") {
        const result = await api.getSystemSetting("instance.broadcast", signal)
        const broadcast = objectRecord(result.value)
        return {
          defaultItemDurationSeconds: String(
            broadcast.defaultItemDurationSeconds ?? 30,
          ),
          heartbeatIntervalSeconds: String(
            broadcast.heartbeatIntervalSeconds ?? 30,
          ),
          transitionEffect: recordText(broadcast.transitionEffect, "fade"),
          transitionDurationMs: String(broadcast.transitionDurationMs ?? 500),
        }
      }
      if (targetTab === "storage") {
        const result = await api.getSystemSetting("storage.policy", signal)
        const policy = objectRecord(result.value)
        try {
          setStorageStats(await api.storageStats({ signal }))
          setStorageStatsError("")
        } catch (cause) {
          if (signal?.aborted) throw cause
          setStorageStats({})
          setStorageStatsError(
            cause instanceof Error
              ? cause.message
              : t("admin.settings.storageCapacityUnavailable"),
          )
        }
        setStorageValidation({})
        return {
          maxUploadBytes: formatHumanBytes(Number(policy.maxUploadBytes)),
          quotaBytes: formatHumanBytes(Number(policy.quotaBytes)),
          retentionDays: String(policy.retentionDays ?? 7),
        }
      }
      if (targetTab === "alerts") {
        const result = await api.getAlertConfig(signal)
        const config = objectRecord(result.config)
        return {
          offlineAfterSeconds: String(config.offlineAfterSeconds || ""),
          storageWarningPercent: String(config.storageWarningPercent || ""),
        }
      }
      if (targetTab === "updates") {
        if (
          !hasRoutePermission(effectivePermissions, "update:read") &&
          !hasRoutePermission(effectivePermissions, "update:write")
        ) {
          setUpdateStatus({})
          setUpdateState({})
          setAboutData(null)
          setUpdateCandidate(null)
          return {}
        }
        const [status, state, about] = await Promise.all([
          api.updateStatus(signal),
          api.updateState(signal),
          api.about(signal),
        ])
        setUpdateStatus(status)
        setUpdateState(state)
        setAboutData(about)
        setUpdateCandidate(null)
        return {}
      }
      return {}
    },
    [api, effectivePermissions, t],
  )

  useEffect(() => {
    if (!currentTabAllowed && firstVisibleTab) {
      setTab(firstVisibleTab)
    }
  }, [currentTabAllowed, firstVisibleTab])

  useEffect(() => {
    if (!standaloneUpdates && requestedTab === "updates") {
      navigate("/update", { replace: true })
      return
    }
    if (requestedTab && visibleTabs.some((item) => item.id === requestedTab)) {
      setTab(requestedTab)
    }
  }, [effectivePermissions, navigate, requestedTab, standaloneUpdates])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError("")
    void loadTabValues(tab, controller.signal)
      .then((nextValues) => {
        if (!controller.signal.aborted) setValues(nextValues)
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : t("admin.settings.loadFailed"),
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [loadTabValues, tab])

  function updateValue(key: string, value: string | boolean) {
    setValues((current) => ({ ...current, [key]: value }))
  }

  async function saveSettings(event: FormEvent) {
    event.preventDefault()
    if (!canWrite) {
      setError(t("admin.settings.permissionDenied"))
      return
    }
    let storageBytes: {
      maxUploadBytes: number
      quotaBytes: number
    } | null = null
    if (tab === "storage") {
      const maxUploadBytes = parseHumanBytes(
        String(values.maxUploadBytes || ""),
      )
      const quotaBytes = parseHumanBytes(String(values.quotaBytes || ""))
      const validation: Record<string, string> = {}
      if (maxUploadBytes === null || maxUploadBytes < 1024 ** 2) {
        validation.maxUploadBytes = t("admin.settings.validation.uploadSize")
      }
      if (quotaBytes === null || quotaBytes < 1024 ** 2) {
        validation.quotaBytes = t("admin.settings.validation.quotaSize")
      }
      const capacity = Number(storageStats.quotaLimitBytes)
      if (
        quotaBytes !== null &&
        Number.isFinite(capacity) &&
        capacity > 0 &&
        quotaBytes > capacity
      ) {
        validation.quotaBytes = t("admin.settings.validation.quotaCapacity")
      }
      if (
        maxUploadBytes !== null &&
        quotaBytes !== null &&
        maxUploadBytes > quotaBytes
      ) {
        validation.maxUploadBytes = t(
          "admin.settings.validation.uploadExceedsQuota",
        )
      }
      setStorageValidation(validation)
      if (Object.keys(validation).length) {
        setError(t("admin.settings.validation.checkStorageSizes"))
        return
      }
      storageBytes = {
        maxUploadBytes: maxUploadBytes!,
        quotaBytes: quotaBytes!,
      }
    }
    setBusy(true)
    setError("")
    setMessage("")
    try {
      if (tab === "general") {
        await api.saveSystemSetting("instance.general", {
          instanceName: values.instanceName,
          locale: values.locale,
          timeZone: values.timeZone,
          weatherLocation: weatherLocationCity
            ? {
                id: weatherLocationCity.id,
                name: weatherLocationCity.name,
                country: weatherLocationCity.country,
                latitude: weatherLocationCity.latitude,
                longitude: weatherLocationCity.longitude,
              }
            : null,
        })
        instanceNameContext?.setName(String(values.instanceName || "").trim())
      } else if (tab === "broadcast") {
        await api.saveSystemSetting("instance.broadcast", {
          defaultItemDurationSeconds: Number(values.defaultItemDurationSeconds),
          heartbeatIntervalSeconds: Number(values.heartbeatIntervalSeconds),
          transitionEffect: values.transitionEffect,
          transitionDurationMs: Number(values.transitionDurationMs),
        })
      } else if (tab === "storage") {
        await api.saveStoragePolicy({
          maxUploadBytes: storageBytes!.maxUploadBytes,
          quotaBytes: storageBytes!.quotaBytes,
          retentionDays: Number(values.retentionDays),
        })
      } else if (tab === "alerts") {
        await api.saveAlertConfig({
          offlineAfterSeconds: Number(values.offlineAfterSeconds),
          storageWarningPercent: Number(values.storageWarningPercent),
        })
      } else {
        return
      }
      setValues(await loadTabValues(tab))
      setMessage(t("admin.settings.saved"))
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : t("admin.settings.saveFailed")
      const fieldErrors =
        cause instanceof ApiError
          ? Object.entries(cause.fieldErrors || {})
              .map(([field, detail]) => `${field}: ${detail}`)
              .join(" · ")
          : ""
      setError(fieldErrors ? `${message} — ${fieldErrors}` : message)
    } finally {
      setBusy(false)
    }
  }

  async function clearCache() {
    if (!(await confirm(t("admin.settings.confirmClearCache")))) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await api.clearStorageCache()
      setMessage(t("admin.settings.cacheCleared"))
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.settings.cacheClearFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function refreshGitHubReleases() {
    if (!hasPermission("update:read") && !hasPermission("update:write")) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const [about, status, state] = await Promise.all([
        api.about(),
        api.updateStatus(),
        api.updateState(),
      ])
      setAboutData(about)
      setUpdateStatus(status)
      setUpdateState(state)
      setMessage(t("admin.settings.updatesRefreshed"))
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.settings.githubRefreshFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function checkSignedManifest() {
    if (!hasPermission("update:read") && !hasPermission("update:write")) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const result = await api.checkForUpdates()
      setUpdateCandidate(
        result.isUpdateAvailable === true &&
          Object.keys(objectRecord(result.candidate)).length
          ? objectRecord(result.candidate)
          : null,
      )
      const [status, state] = await Promise.all([
        api.updateStatus(),
        api.updateState(),
      ])
      setUpdateStatus(status)
      setUpdateState(state)
      setMessage(String(result.message || t("admin.settings.checkComplete")))
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.settings.checkFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function applyAvailableUpdate() {
    if (!hasPermission("update:write") || updateState.installable !== true)
      return
    const version = recordText(
      updateState.availableVersion || verifiedCandidate.version,
      "",
    )
    if (
      !(await confirm(t("admin.settings.confirmInstallUpdate", { version })))
    ) {
      return
    }
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const result = await api.applyUpdate(version ? { version } : {})
      setUpdateState((current) => ({ ...current, ...result }))
      if (
        result.accepted === false ||
        result.installable === false ||
        result.available === false
      ) {
        setError(
          recordText(
            result.message,
            t("admin.settings.updateInstallUnavailable"),
          ),
        )
        return
      }
      setUpdateState(await api.updateState())
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.settings.updateInstallFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function rollbackUpdate() {
    if (
      !hasPermission("update:write") ||
      updateState.rollbackAvailable !== true
    )
      return
    if (!(await confirm(t("admin.settings.confirmRollback")))) {
      return
    }
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const result = await api.rollbackUpdate()
      if (result.accepted === false) {
        setError(recordText(result.message, t("admin.settings.rollbackFailed")))
        return
      }
      setUpdateState(await api.updateState())
      setMessage(
        recordText(result.message, t("admin.settings.rollbackRequested")),
      )
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.settings.rollbackRequestFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  const title =
    tabs.find((item) => item.id === tab)?.label || t("admin.settings.title")
  const latestRelease = aboutData?.github?.release
  const installedVersion = recordText(
    aboutData?.applicationVersion || updateState.currentVersion,
    "",
  )
  const newerGithubRelease =
    latestRelease !== null &&
    latestRelease !== undefined &&
    isNewerVersion(latestRelease.tag, installedVersion)
  const updatePhase = recordText(
    updateState.phase || updateState.state || updateState.status,
    "idle",
  )
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "-")
  const updatePhaseLabels: Record<string, string> = {
    checking: t("admin.settings.updatePhases.checking"),
    verified: t("admin.settings.updatePhases.verified"),
    available: t("admin.settings.updatePhases.available"),
    downloading: t("admin.settings.updatePhases.downloading"),
    staging: t("admin.settings.updatePhases.staging"),
    installing: t("admin.settings.updatePhases.installing"),
    restarting: t("admin.settings.updatePhases.restarting"),
    success: t("admin.settings.updatePhases.installed"),
    installed: t("admin.settings.updatePhases.installed"),
    failed: t("admin.settings.updatePhases.failed"),
    unsupported: t("admin.settings.updatePhases.unsupported"),
    manual: t("admin.settings.updatePhases.manual"),
    idle: t("admin.settings.updatePhases.idle"),
  }
  const updatePhaseLabel =
    updatePhaseLabels[updatePhase] || updatePhase.replace(/[-_]/g, " ")
  const verifiedCandidate =
    updateCandidate || objectRecord(updateState.candidate)
  const manifestVerified =
    Object.keys(verifiedCandidate).length > 0 ||
    updateState.manifestVerified === true ||
    updateStatus.verified === true
  const manifestStatusLabel =
    updateStatus.configured !== true
      ? t("admin.settings.manifestStatus.unconfigured")
      : manifestVerified
        ? t("admin.settings.manifestStatus.verified")
        : updateState.manifestVerified === false ||
            updateStatus.verified === false
          ? t("admin.settings.manifestStatus.failed")
          : t("admin.settings.manifestStatus.pending")
  const updateVersion = recordText(
    updateState.availableVersion || verifiedCandidate.version,
    "",
  )
  const updateAvailable =
    isNewerVersion(updateVersion, installedVersion) &&
    updateState.available !== false &&
    updateState.updateAvailable !== false &&
    !["success", "installed"].includes(updatePhase)
  const installationUnavailable =
    updateState.installable !== true ||
    updateState.supported === false ||
    updateState.manual === true
  const installProgressValue = Number(
    updateState.progressPercent ?? updateState.progress,
  )
  const installProgress =
    Number.isFinite(installProgressValue) && installProgressValue >= 0
      ? Math.min(
          100,
          installProgressValue <= 1
            ? installProgressValue * 100
            : installProgressValue,
        )
      : null
  const diskCapacity = Number(storageStats.diskCapacityBytes)
  const diskAvailable = Number(storageStats.diskAvailableBytes)
  const diskUsedPercent =
    Number.isFinite(diskCapacity) &&
    diskCapacity > 0 &&
    Number.isFinite(diskAvailable) &&
    diskAvailable >= 0
      ? Math.min(
          100,
          Math.max(0, ((diskCapacity - diskAvailable) / diskCapacity) * 100),
        )
      : null
  const storageQuotaLimit = Number(storageStats.quotaLimitBytes)
  const supportedTab = ["general", "broadcast", "storage", "alerts"].includes(
    tab,
  )
  function moveSettingsTab(event: ReactKeyboardEvent<HTMLButtonElement>) {
    const index = visibleTabs.findIndex((item) => item.id === tab)
    const nextIndex =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? (index + 1) % visibleTabs.length
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? (index - 1 + visibleTabs.length) % visibleTabs.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? visibleTabs.length - 1
              : -1
    if (nextIndex < 0 || !visibleTabs[nextIndex]) return
    event.preventDefault()
    const nextTab = visibleTabs[nextIndex].id
    setMessage("")
    setTab(nextTab)
    navigate(`${location.pathname}?tab=${encodeURIComponent(nextTab)}`)
    window.requestAnimationFrame(() =>
      document.getElementById(`settings-tab-${nextTab}`)?.focus(),
    )
  }

  return (
    <div
      className={`settings-layout${
        standaloneUpdates ? " settings-layout--standalone" : ""
      }`}
    >
      {!standaloneUpdates ? (
        <div
          className="card settings-nav"
          role="tablist"
          aria-label={t("admin.settings.title")}
        >
          {visibleTabs.map((item) => (
            <Button
              key={item.id}
              id={`settings-tab-${item.id}`}
              variant={tab === item.id ? "primary" : "ghost"}
              role="tab"
              aria-selected={tab === item.id}
              aria-controls="settings-tabpanel"
              tabIndex={tab === item.id ? 0 : -1}
              onKeyDown={moveSettingsTab}
              onClick={() => {
                setMessage("")
                setTab(item.id)
                navigate(
                  `${location.pathname}?tab=${encodeURIComponent(item.id)}`,
                )
              }}
            >
              {item.label}
            </Button>
          ))}
        </div>
      ) : null}
      <div
        id="settings-tabpanel"
        role="tabpanel"
        aria-labelledby={`settings-tab-${tab}`}
        tabIndex={0}
      >
        <Card title={title}>
          {error ? (
            <Notice tone="danger" title={t("admin.settings.operationFailed")}>
              {error}
            </Notice>
          ) : null}
          {message ? (
            <Notice tone="success" title={t("admin.settings.done")}>
              {message}
            </Notice>
          ) : null}
          {loading ? (
            <EmptyState
              title={t("admin.settings.loading")}
              description={t("admin.settings.loadingHelp")}
              loading
            />
          ) : supportedTab ? (
            <form
              className="form-grid"
              onSubmit={(event) => void saveSettings(event)}
            >
              <fieldset
                className="settings-fields"
                disabled={!canWrite || busy}
              >
                {tab === "general" ? (
                  <>
                    <Field label={t("admin.settings.instanceName")}>
                      <Input
                        maxLength={120}
                        value={String(values.instanceName || "")}
                        onChange={(event) =>
                          updateValue("instanceName", event.target.value)
                        }
                      />
                    </Field>
                    <Field label={t("admin.settings.language")}>
                      <Select
                        value={String(values.locale || "fr")}
                        onChange={(event) =>
                          updateValue("locale", event.target.value)
                        }
                      >
                        <option value="fr">{t("common.french")}</option>
                        <option value="en">{t("common.english")}</option>
                      </Select>
                    </Field>
                    <Field label={t("admin.settings.timeZone")}>
                      <Input
                        placeholder={t("admin.settings.timeZonePlaceholder")}
                        value={String(values.timeZone || "")}
                        onChange={(event) =>
                          updateValue("timeZone", event.target.value)
                        }
                      />
                    </Field>
                    <WeatherCityPicker
                      label={t("admin.settings.weatherLocation")}
                      language={locale === "en-US" ? "en" : "fr"}
                      selectedCity={weatherLocationCity}
                      onSelect={(city) => {
                        setValues((current) => ({
                          ...current,
                          weatherLocationId: city ? String(city.id) : "",
                          weatherName: city?.name || "",
                          weatherCountry: city?.country || "",
                          weatherLatitude: city
                            ? String(city.latitude)
                            : "",
                          weatherLongitude: city
                            ? String(city.longitude)
                            : "",
                        }))
                      }}
                    />
                    <Text className="muted">
                      {t("admin.settings.weatherLocationHelp")}
                    </Text>
                  </>
                ) : null}
                {tab === "broadcast" ? (
                  <>
                    <Field
                      label={t("admin.settings.defaultItemDuration")}
                      hint={t("admin.settings.defaultItemDurationHelp")}
                    >
                      <Input
                        required
                        type="number"
                        min={1}
                        max={86400}
                        value={String(values.defaultItemDurationSeconds || "")}
                        onChange={(event) =>
                          updateValue(
                            "defaultItemDurationSeconds",
                            event.target.value,
                          )
                        }
                      />
                    </Field>
                    <Field
                      label={t("admin.settings.heartbeatInterval")}
                      hint={t("admin.settings.heartbeatIntervalHelp")}
                    >
                      <Input
                        required
                        type="number"
                        min={5}
                        max={3600}
                        value={String(values.heartbeatIntervalSeconds || "")}
                        onChange={(event) =>
                          updateValue(
                            "heartbeatIntervalSeconds",
                            event.target.value,
                          )
                        }
                      />
                    </Field>
                    <Field label={t("admin.settings.transition")}>
                      <Select
                        value={String(values.transitionEffect || "none")}
                        onChange={(event) =>
                          updateValue("transitionEffect", event.target.value)
                        }
                      >
                        <option value="none">
                          {t("admin.settings.transitions.none")}
                        </option>
                        <option value="fade">
                          {t("admin.settings.transitions.fade")}
                        </option>
                        <option value="slide">
                          {t("admin.settings.transitions.slide")}
                        </option>
                        <option value="wipe">
                          {t("admin.settings.transitions.wipe")}
                        </option>
                        <option value="zoom">
                          {t("admin.settings.transitions.zoom")}
                        </option>
                      </Select>
                    </Field>
                    <Field label={t("admin.settings.transitionDuration")}>
                      <Input
                        required
                        type="number"
                        min={0}
                        max={10000}
                        value={String(values.transitionDurationMs || "")}
                        onChange={(event) =>
                          updateValue(
                            "transitionDurationMs",
                            event.target.value,
                          )
                        }
                      />
                    </Field>
                  </>
                ) : null}
                {tab === "storage" ? (
                  <>
                    {storageStatsError ? (
                      <Notice
                        tone="warning"
                        title={t("admin.settings.storageCapacityUnavailable")}
                      >
                        {storageStatsError}
                      </Notice>
                    ) : (
                      <section
                        className="storage-capacity"
                        aria-label={t("admin.settings.serverStorageCapacity")}
                      >
                        <div className="storage-capacity__summary">
                          <div>
                            <Text className="eyebrow">
                              {t("admin.settings.serverDisk")}
                            </Text>
                            <Text as="h3">
                              {diskUsedPercent === null
                                ? t("admin.settings.capacityUnavailable")
                                : `${diskUsedPercent.toLocaleString(locale, { maximumFractionDigits: 1 })} ${t("admin.settings.used")}`}
                            </Text>
                          </div>
                          <Text>
                            {Number.isFinite(diskAvailable) &&
                            diskAvailable >= 0
                              ? t("admin.settings.availableSpace", {
                                  size: formatHumanBytes(diskAvailable),
                                })
                              : t("admin.settings.availableSpaceUnavailable")}
                          </Text>
                        </div>
                        {diskUsedPercent !== null ? (
                          <progress
                            max={100}
                            value={diskUsedPercent}
                            aria-label={t("admin.settings.diskSpaceUsed", {
                              percent: diskUsedPercent.toLocaleString(locale, {
                                maximumFractionDigits: 1,
                              }),
                            })}
                          />
                        ) : null}
                        <dl className="storage-capacity__details">
                          <div>
                            <dt>{t("admin.settings.totalCapacity")}</dt>
                            <dd>
                              {formatHumanBytes(diskCapacity) ||
                                t("common.unavailable")}
                            </dd>
                          </div>
                          <div>
                            <dt>{t("admin.settings.serverQuotaLimit")}</dt>
                            <dd>
                              {formatHumanBytes(storageQuotaLimit) ||
                                t("common.unavailable")}
                            </dd>
                          </div>
                        </dl>
                      </section>
                    )}
                    <Field
                      label={t("admin.settings.maxFileSize")}
                      hint={t("admin.settings.maxFileSizeHelp")}
                      error={storageValidation.maxUploadBytes}
                    >
                      <Input
                        required
                        type="text"
                        inputMode="decimal"
                        aria-invalid={Boolean(storageValidation.maxUploadBytes)}
                        value={String(values.maxUploadBytes || "")}
                        onChange={(event) => {
                          setStorageValidation((current) => ({
                            ...current,
                            maxUploadBytes: "",
                          }))
                          updateValue("maxUploadBytes", event.target.value)
                        }}
                      />
                    </Field>
                    <Field
                      label={t("admin.settings.storageQuota")}
                      hint={t("admin.settings.storageQuotaHelp")}
                      error={storageValidation.quotaBytes}
                    >
                      <Input
                        required
                        type="text"
                        inputMode="decimal"
                        aria-invalid={Boolean(storageValidation.quotaBytes)}
                        value={String(values.quotaBytes || "")}
                        onChange={(event) => {
                          setStorageValidation((current) => ({
                            ...current,
                            quotaBytes: "",
                          }))
                          updateValue("quotaBytes", event.target.value)
                        }}
                      />
                    </Field>
                    <Field label={t("admin.settings.offlineCacheRetention")}>
                      <Input
                        required
                        type="number"
                        min={1}
                        max={90}
                        value={String(values.retentionDays || "")}
                        onChange={(event) =>
                          updateValue("retentionDays", event.target.value)
                        }
                      />
                    </Field>
                    <Button
                      variant="secondary"
                      disabled={busy || !canWrite}
                      onClick={() => void clearCache()}
                    >
                      {t("admin.settings.clearServerCache")}
                    </Button>
                  </>
                ) : null}
                {tab === "alerts" ? (
                  <>
                    <Field label={t("admin.settings.offlineThreshold")}>
                      <Input
                        required
                        type="number"
                        min={30}
                        max={86400}
                        value={String(values.offlineAfterSeconds || "")}
                        onChange={(event) =>
                          updateValue("offlineAfterSeconds", event.target.value)
                        }
                      />
                    </Field>
                    <Field label={t("admin.settings.storageWarning")}>
                      <Input
                        required
                        type="number"
                        min={1}
                        max={99}
                        value={String(values.storageWarningPercent || "")}
                        onChange={(event) =>
                          updateValue(
                            "storageWarningPercent",
                            event.target.value,
                          )
                        }
                      />
                    </Field>
                  </>
                ) : null}
              </fieldset>
              <Button
                variant="primary"
                type="submit"
                disabled={busy || !canWrite}
              >
                {busy
                  ? t("common.saving")
                  : canWrite
                    ? t("admin.settings.saveChanges")
                    : t("admin.settings.readOnly")}
              </Button>
            </form>
          ) : tab === "reports" ? (
            <ReportsSettingsPanel api={api} canWrite={canWrite} />
          ) : tab === "security" ? (
            <div className="stack">
              <Notice
                tone="warning"
                title={t("admin.settings.rolesGroupsFederation")}
              >
                {t("admin.settings.rolesGroupsHelp")}
              </Notice>
              {!hasPermission("security:write") ? (
                <Notice
                  tone="neutral"
                  title={t("admin.settings.readOnlyTitle")}
                >
                  {t("admin.settings.securityReadOnlyHelp")}
                </Notice>
              ) : null}
              <OidcSettingsPanel
                api={api}
                canWrite={hasPermission("security:write")}
              />
              <SecurityManagement
                api={api}
                canEdit={hasPermission("security:write")}
              />
              {hasPermission("security:write") ? (
                <InstanceManagement api={api} />
              ) : null}
            </div>
          ) : (
            <div className="stack">
              {tab === "broadcast" ? (
                <>
                  <Notice
                    tone="warning"
                    title={t("admin.settings.broadcastNotExposed")}
                  >
                    {t("admin.settings.broadcastNotExposedHelp")}
                  </Notice>
                  <Text>
                    {t("admin.settings.pairingV2")}:{" "}
                    {capabilities.pairingV2 === true
                      ? t("admin.settings.available")
                      : t("common.unavailable")}{" "}
                    · {t("admin.settings.playerWeather")}:{" "}
                    {capabilities.weatherProvider === true
                      ? t("admin.settings.weatherAvailable")
                      : t("common.unavailable")}
                  </Text>
                </>
              ) : null}
              {tab === "updates" ? (
                <div className="update-center stack">
                  {!hasPermission("update:read") &&
                  !hasPermission("update:write") ? (
                    <Notice
                      tone="neutral"
                      title={t("admin.settings.updates.readPermissionRequired")}
                    >
                      {t("admin.settings.updates.readPermissionHelp")}
                    </Notice>
                  ) : (
                    <>
                      {!hasPermission("update:write") ? (
                        <Notice
                          tone="neutral"
                          title={t("admin.settings.readOnlyTitle")}
                        >
                          {t("admin.settings.updates.writePermissionHelp")}
                        </Notice>
                      ) : null}

                      <section
                        className="update-section"
                        aria-labelledby="update-overview-title"
                      >
                        <div className="update-section__heading">
                          <div>
                            <Text className="eyebrow">
                              {t("admin.settings.updates.serverConsole")}
                            </Text>
                            <Text as="h3" id="update-overview-title">
                              {t("admin.settings.updates.statusAndCheck")}
                            </Text>
                          </div>
                          <span
                            className={`update-state update-state--${updatePhase}`}
                            aria-live="polite"
                          >
                            {updatePhaseLabel}
                          </span>
                        </div>
                        <dl className="update-facts">
                          <div>
                            <dt>
                              {t("admin.settings.updates.installedVersion")}
                            </dt>
                            <dd>
                              {aboutData?.applicationVersion ||
                                t("common.unavailable")}
                            </dd>
                          </div>
                          <div>
                            <dt>
                              {t("admin.settings.updates.signedManifest")}
                            </dt>
                            <dd>{manifestStatusLabel}</dd>
                          </div>
                          <div>
                            <dt>{t("admin.settings.updates.lastCheck")}</dt>
                            <dd>
                              {recordText(
                                updateState.checkedAt || updateStatus.checkedAt,
                                t("admin.settings.updates.noCheck"),
                              )}
                            </dd>
                          </div>
                        </dl>
                        {updateStatus.configured === true ? (
                          <Notice
                            tone="neutral"
                            title={t("admin.settings.updates.sourceConfigured")}
                          >
                            {recordText(
                              updateStatus.message,
                              t("admin.settings.updates.serverCanVerify"),
                            )}
                          </Notice>
                        ) : (
                          <Notice
                            tone="warning"
                            title={t(
                              "admin.settings.updates.manifestNotConfigured",
                            )}
                          >
                            {t(
                              "admin.settings.updates.manifestNotConfiguredHelp",
                            )}
                          </Notice>
                        )}
                        <div className="button-row">
                          <Button
                            variant="primary"
                            disabled={busy || updateStatus.configured !== true}
                            onClick={() => void checkSignedManifest()}
                          >
                            {busy
                              ? t("admin.settings.updates.checking")
                              : t("admin.settings.updates.checkUpdates")}
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={busy}
                            onClick={() => void refreshGitHubReleases()}
                          >
                            {t("admin.settings.updates.refreshStatusAndNotes")}
                          </Button>
                        </div>
                      </section>

                      <section
                        className="update-section"
                        aria-labelledby="update-available-title"
                      >
                        <div className="update-section__heading">
                          <div>
                            <Text className="eyebrow">
                              {t("admin.settings.updates.release")}
                            </Text>
                            <Text as="h3" id="update-available-title">
                              {updateAvailable
                                ? t("admin.settings.updates.versionAvailable", {
                                    version: updateVersion,
                                  })
                                : t("admin.settings.updates.noNewVersion")}
                            </Text>
                          </div>
                        </div>
                        {Object.keys(verifiedCandidate).length ? (
                          <dl className="update-facts">
                            <div>
                              <dt>
                                {t("admin.settings.updates.proposedVersion")}
                              </dt>
                              <dd>
                                {recordText(verifiedCandidate.version, "—")}
                              </dd>
                            </div>
                            <div>
                              <dt>{t("admin.settings.updates.signature")}</dt>
                              <dd>
                                {verifiedCandidate.sha256
                                  ? `SHA-256 · ${String(verifiedCandidate.sha256)}`
                                  : t("admin.settings.manifestStatus.verified")}
                              </dd>
                            </div>
                          </dl>
                        ) : null}
                        {verifiedCandidate.releaseNotes ? (
                          <ReleaseMarkdown
                            body={String(verifiedCandidate.releaseNotes)}
                          />
                        ) : null}
                        {latestRelease && newerGithubRelease ? (
                          <div className="update-release">
                            <dl className="update-facts">
                              <div>
                                <dt>
                                  {t(
                                    "admin.settings.updates.latestGithubRelease",
                                  )}
                                </dt>
                                <dd>
                                  {latestRelease.tag}
                                  {latestRelease.publishedAt &&
                                  Number.isFinite(
                                    Date.parse(latestRelease.publishedAt),
                                  )
                                    ? ` · ${new Date(
                                        latestRelease.publishedAt,
                                      ).toLocaleDateString(locale)}`
                                    : ""}
                                </dd>
                              </div>
                            </dl>
                            {!verifiedCandidate.releaseNotes ? (
                              <ReleaseMarkdown
                                body={
                                  latestRelease.body ||
                                  t("admin.settings.updates.noReleaseNotes")
                                }
                              />
                            ) : null}
                            {updateDownloadLinks(latestRelease).length ? (
                              <div className="release-downloads">
                                <Text as="h3">
                                  {t("admin.settings.updates.releaseFiles")}
                                </Text>
                                <ul>
                                  {updateDownloadLinks(latestRelease).map(
                                    (download) => (
                                      <li
                                        key={`${download.name}-${download.url}`}
                                      >
                                        <a
                                          href={download.url}
                                          target="_blank"
                                          rel="noreferrer noopener"
                                        >
                                          {download.name}
                                        </a>
                                      </li>
                                    ),
                                  )}
                                </ul>
                              </div>
                            ) : null}
                            {safeGitHubReleaseUrl(latestRelease.url) ? (
                              <a
                                href={safeGitHubReleaseUrl(latestRelease.url)}
                                target="_blank"
                                rel="noreferrer noopener"
                              >
                                {t("admin.settings.updates.openGithubRelease")}
                              </a>
                            ) : null}
                          </div>
                        ) : latestRelease ? (
                          <Notice
                            tone="neutral"
                            title={t("admin.settings.updates.noNewVersion")}
                          >
                            {t("admin.settings.updates.githubNotNewer")}
                          </Notice>
                        ) : (
                          <Notice
                            tone="warning"
                            title={t(
                              "admin.settings.updates.githubReleaseUnavailable",
                            )}
                          >
                            {aboutData?.githubUnavailableReason ||
                              t("admin.settings.updates.noReleaseFromApi")}
                          </Notice>
                        )}
                      </section>

                      <section
                        className="update-section"
                        aria-labelledby="update-support-title"
                      >
                        <Text as="h3" id="update-support-title">
                          {t("admin.settings.updates.compatibilityAndInstall")}
                        </Text>
                        <dl className="update-facts">
                          <div>
                            <dt>{t("admin.settings.updates.compatibility")}</dt>
                            <dd>
                              {updateState.supported === true ||
                              updateState.compatible === true
                                ? t("admin.settings.updates.supported")
                                : updateState.supported === false ||
                                    updateState.compatible === false
                                  ? t("admin.settings.updates.unsupported")
                                  : t("admin.settings.updates.notConfirmed")}
                            </dd>
                          </div>
                          <div>
                            <dt>{t("admin.settings.updates.installation")}</dt>
                            <dd>
                              {updateState.installable === true
                                ? t("admin.settings.updates.automaticAvailable")
                                : t("admin.settings.updates.manualRequired")}
                            </dd>
                          </div>
                          {updateState.restartRequired === true ? (
                            <div>
                              <dt>{t("admin.settings.updates.restart")}</dt>
                              <dd>
                                {t("admin.settings.updates.restartRequired")}
                              </dd>
                            </div>
                          ) : null}
                        </dl>
                        {recordText(updateState.compatibilityMessage, "") ? (
                          <p className="update-section__message">
                            {recordText(updateState.compatibilityMessage, "")}
                          </p>
                        ) : null}
                        {updateAvailable && installationUnavailable ? (
                          <Notice
                            tone="warning"
                            title={
                              updateState.supported === false ||
                              updateState.installable === false
                                ? t(
                                    "admin.settings.updates.automaticUnavailable",
                                  )
                                : t(
                                    "admin.settings.updates.manualDeploymentRequired",
                                  )
                            }
                          >
                            {recordText(
                              updateState.message ||
                                updateState.unsupportedReason,
                              t(
                                "admin.settings.updates.consoleInstallUnavailable",
                              ),
                            )}
                          </Notice>
                        ) : null}
                        {["success", "installed"].includes(updatePhase) ? (
                          <Notice
                            tone="success"
                            title={t("admin.settings.updatePhases.installed")}
                          >
                            {recordText(
                              updateState.message,
                              t(
                                "admin.settings.updates.serverConfirmsInstalled",
                              ),
                            )}
                          </Notice>
                        ) : null}
                        {updatePhase === "failed" ? (
                          <Notice
                            tone="danger"
                            title={t("admin.settings.updatePhases.failed")}
                          >
                            {recordText(
                              updateState.message || updateState.error,
                              t("admin.settings.updates.serverReportedFailure"),
                            )}
                          </Notice>
                        ) : null}
                        {["unsupported", "manual"].includes(updatePhase) ? (
                          <Notice
                            tone="warning"
                            title={t("admin.settings.updatePhases.manual")}
                          >
                            {recordText(
                              updateState.message ||
                                updateState.unsupportedReason,
                              t("admin.settings.updates.platformManualInstall"),
                            )}
                          </Notice>
                        ) : null}
                        {!updateAvailable &&
                        ![
                          "success",
                          "installed",
                          "failed",
                          "unsupported",
                          "manual",
                        ].includes(updatePhase) ? (
                          <Notice
                            tone="neutral"
                            title={t("admin.settings.updates.noVerifiedUpdate")}
                          >
                            {t("admin.settings.updates.noVerifiedUpdateHelp")}
                          </Notice>
                        ) : null}
                      </section>

                      {installProgress !== null ||
                      [
                        "downloading",
                        "staging",
                        "installing",
                        "restarting",
                      ].includes(updatePhase) ? (
                        <section
                          className="update-section update-progress"
                          aria-labelledby="update-progress-title"
                        >
                          <div className="update-section__heading">
                            <Text as="h3" id="update-progress-title">
                              {t("admin.settings.updates.installProgress")}
                            </Text>
                            {installProgress !== null ? (
                              <Text>{Math.round(installProgress)} %</Text>
                            ) : null}
                          </div>
                          {installProgress !== null ? (
                            <progress
                              max={100}
                              value={installProgress}
                              aria-label={t(
                                "admin.settings.updates.installProgressPercent",
                                {
                                  percent: Math.round(installProgress),
                                },
                              )}
                            />
                          ) : null}
                          <Text>
                            {recordText(updateState.message, updatePhaseLabel)}
                          </Text>
                        </section>
                      ) : null}

                      {updateAvailable && !installationUnavailable ? (
                        <div className="update-install">
                          <Button
                            variant="primary"
                            disabled={
                              !hasPermission("update:write") ||
                              updateState.installable !== true ||
                              busy
                            }
                            onClick={() => void applyAvailableUpdate()}
                          >
                            {busy
                              ? t("admin.settings.updatePhases.installing")
                              : t("admin.settings.updates.installAndRestart")}
                          </Button>
                          <Text>
                            {t(
                              "admin.settings.updates.installConfirmationHelp",
                            )}
                          </Text>
                        </div>
                      ) : null}
                      {updateState.rollbackAvailable === true &&
                      hasPermission("update:write") ? (
                        <div className="update-install">
                          <Button
                            variant="secondary"
                            disabled={busy}
                            onClick={() => void rollbackUpdate()}
                          >
                            {t("admin.settings.updates.restorePrevious")}
                          </Button>
                          <Text>
                            {t("admin.settings.updates.migrationsNotReverted")}
                          </Text>
                        </div>
                      ) : null}
                      <Notice
                        tone="neutral"
                        title={t("admin.settings.updates.webDeploymentLimits")}
                      >
                        {t("admin.settings.updates.webDeploymentLimitsHelp")}
                        <p>
                          <a
                            href="https://github.com/Stravaxx/Digital-Kiosk/releases"
                            target="_blank"
                            rel="noreferrer noopener"
                          >
                            {t(
                              "admin.settings.updates.viewGithubReleaseHistory",
                            )}
                          </a>
                        </p>
                      </Notice>
                    </>
                  )}
                </div>
              ) : null}
            </div>
          )}
          {tab === "general" && !loading ? (
            <LogoBannerSettings
              canWrite={hasPermission("security:write")}
              canReadMedia={hasPermission("assets:read")}
              canImportMedia={hasPermission("assets:write")}
            />
          ) : null}
        </Card>
      </div>
    </div>
  )
}

function PairingPage() {
  const api = useAdminApi()
  const { t, locale } = useLocale()
  const canWrite = usePermission("screens:write")
  const [requests, setRequests] = useState<ApiRecord[]>([])
  const [rooms, setRooms] = useState<ApiRecord[]>([])
  const [screenNames, setScreenNames] = useState<Record<string, string>>({})
  const [roomIds, setRoomIds] = useState<Record<string, string>>({})
  const [pairingPin, setPairingPin] = useState("")
  const [verifiedTicket, setVerifiedTicket] = useState<ApiRecord | null>(null)
  const [lookupBusy, setLookupBusy] = useState(false)
  const [lookupError, setLookupError] = useState("")
  const [loading, setLoading] = useState(true)
  const [submittingId, setSubmittingId] = useState("")
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      const [pending, roomPage] = await Promise.all([
        api.pairingRequests(signal),
        api.query("rooms", { signal }),
      ])
      setRequests(pending)
      setRooms(roomPage.items)
    },
    [api],
  )

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    const load = async () => {
      try {
        await refresh(controller.signal)
        if (active) setError("")
      } catch (cause) {
        if (
          active &&
          !(cause instanceof DOMException && cause.name === "AbortError")
        ) {
          setError(
            cause instanceof Error
              ? cause.message
              : t("admin.pairing.loadFailed"),
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    const timer = window.setInterval(() => void load(), 5000)
    return () => {
      active = false
      controller.abort()
      window.clearInterval(timer)
    }
  }, [refresh, t])

  async function approve(ticket: ApiRecord) {
    if (!canWrite) return
    const ticketId = String(ticket.id || "")
    if (!ticketId) return
    const reconnecting = Boolean(ticket.screenId)
    const screenName = (
      screenNames[ticketId] || String(ticket.deviceName || "")
    ).trim()
    if (!reconnecting && !screenName) {
      setError(t("admin.pairing.screenNameRequired"))
      return
    }
    setSubmittingId(ticketId)
    setError("")
    setMessage("")
    try {
      const result = await api.approvePairing({
        ticketId,
        screenName,
        ...(roomIds[ticketId] ? { roomId: roomIds[ticketId] } : {}),
      })
      setMessage(
        result.reconnected
          ? t("admin.pairing.reconnected")
          : t("admin.pairing.approved", { name: screenName }),
      )
      if (verifiedTicket?.id === ticketId) setVerifiedTicket(null)
      await refresh()
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.pairing.approveFailed"),
      )
    } finally {
      setSubmittingId("")
    }
  }

  async function reject(ticket: ApiRecord) {
    if (!canWrite) return
    const ticketId = String(ticket.id || "")
    if (!ticketId) return
    setSubmittingId(ticketId)
    setError("")
    setMessage("")
    try {
      await api.rejectPairing(ticketId)
      setMessage(t("admin.pairing.rejected"))
      if (verifiedTicket?.id === ticketId) setVerifiedTicket(null)
      await refresh()
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.pairing.rejectFailed"),
      )
    } finally {
      setSubmittingId("")
    }
  }

  async function lookupPin() {
    if (!canWrite || !/^\d{8}$/.test(pairingPin)) return
    setLookupBusy(true)
    setLookupError("")
    setError("")
    setMessage("")
    setVerifiedTicket(null)
    try {
      const ticket = await api.lookupPairingPin(pairingPin)
      const ticketId = String(ticket.id || "")
      if (!ticketId) {
        throw new Error(t("admin.pairing.invalidTicket"))
      }
      setVerifiedTicket(ticket)
      setScreenNames((current) => ({
        ...current,
        [ticketId]: String(ticket.deviceName || t("admin.pairing.newPlayer")),
      }))
    } catch (cause) {
      setLookupError(
        cause instanceof Error
          ? cause.message
          : t("admin.pairing.pinCheckFailed"),
      )
    } finally {
      setLookupBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        eyebrow={t("admin.pairing.eyebrow")}
        title={t("admin.pairing.title")}
        description={t("admin.pairing.description")}
      />
      <div className="pairing-grid">
        <Card title={t("admin.pairing.procedure")}>
          <Notice title={t("admin.pairing.verifyBeforeApproval")}>
            {t("admin.pairing.verifyBeforeApprovalHelp")}
          </Notice>
          <ol className="pairing-steps">
            <li>{t("admin.pairing.steps.launchPlayer")}</li>
            <li>{t("admin.pairing.steps.findRequest")}</li>
            <li>{t("admin.pairing.steps.verifyOnSite")}</li>
          </ol>
          <Field
            label={t("admin.pairing.pinLabel")}
            hint={t("admin.pairing.pinHelp")}
            error={lookupError || undefined}
          >
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={8}
              data-tour="pair-player-pin"
              value={pairingPin}
              onChange={(event) => {
                setPairingPin(event.target.value.replace(/\D/g, ""))
                setVerifiedTicket(null)
                setLookupError("")
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault()
                  void lookupPin()
                }
              }}
              placeholder="12345678"
              aria-label={t("admin.pairing.pinLabel")}
            />
          </Field>
          <Button
            variant="secondary"
            disabled={!canWrite || !/^\d{8}$/.test(pairingPin) || lookupBusy}
            onClick={() => void lookupPin()}
          >
            {lookupBusy
              ? t("admin.settings.updates.checking")
              : t("admin.pairing.verifyPin")}
          </Button>
          {verifiedTicket ? (
            <section className="pairing-request pairing-request--verified">
              <Notice title={t("admin.pairing.pinVerified")}>
                {String(
                  verifiedTicket.deviceName || t("admin.pairing.unnamedPlayer"),
                )}{" "}
                ·{" "}
                {String(
                  verifiedTicket.platform || t("admin.pairing.unknownPlatform"),
                )}
                . {t("admin.pairing.pinVerifiedHelp")}
              </Notice>
              {verifiedTicket.screenId ? (
                <Notice title={t("admin.pairing.reconnectExisting")}>
                  {t("admin.pairing.reconnectExistingHelp")}
                </Notice>
              ) : (
                <Field label={t("admin.pairing.screenName")}>
                  <Input
                    value={
                      screenNames[String(verifiedTicket.id)] ||
                      String(verifiedTicket.deviceName || "")
                    }
                    onChange={(event) =>
                      setScreenNames((current) => ({
                        ...current,
                        [String(verifiedTicket.id)]: event.target.value,
                      }))
                    }
                  />
                </Field>
              )}
              <Button
                variant="primary"
                disabled={
                  !canWrite || submittingId === String(verifiedTicket.id)
                }
                onClick={() => void approve(verifiedTicket)}
              >
                {submittingId === String(verifiedTicket.id)
                  ? t("admin.pairing.approving")
                  : verifiedTicket.screenId
                    ? t("admin.pairing.reconnect")
                    : t("admin.pairing.approveAndPair")}
              </Button>
            </section>
          ) : null}
          {error ? (
            <Notice tone="danger" title={t("admin.pairing.error")}>
              {error}
            </Notice>
          ) : null}
          {message ? (
            <Notice tone="success" title={t("admin.pairing.requestUpdated")}>
              {message}
            </Notice>
          ) : null}
        </Card>
        <div className="stack">
          <Card
            title={t(
              `admin.pairing.pendingRequests.${new Intl.PluralRules(
                locale,
              ).select(requests.length)}`,
              { count: requests.length },
            )}
          >
            {loading ? <Text>{t("admin.pairing.loadingRequests")}</Text> : null}
            {!loading && requests.length === 0 ? (
              <EmptyState
                title={t("admin.pairing.noPendingRequests")}
                description={t("admin.pairing.noPendingRequestsHelp")}
              />
            ) : null}
            <div className="pairing-requests">
              {requests.map((ticket) => {
                const ticketId = String(ticket.id || "")
                const reconnecting = Boolean(ticket.screenId)
                const deviceName = String(
                  ticket.deviceName || t("admin.pairing.unnamedPlayer"),
                )
                const expiresAt = ticket.expiresAt
                  ? new Date(String(ticket.expiresAt))
                  : null
                return (
                  <section className="pairing-request" key={ticketId}>
                    <div className="pairing-request__heading">
                      <div>
                        <Text as="span" className="pairing-request__name">
                          {deviceName}
                        </Text>
                        <Text>
                          {String(
                            ticket.platform ||
                              t("admin.pairing.unknownPlatform"),
                          )}
                        </Text>
                      </div>
                      <Badge tone="warning">{t("admin.pairing.pending")}</Badge>
                    </div>
                    <Text>
                      {t("admin.pairing.requestExpires")}{" "}
                      {expiresAt && !Number.isNaN(expiresAt.getTime())
                        ? expiresAt.toLocaleTimeString(locale)
                        : t("admin.pairing.soon")}
                    </Text>
                    {reconnecting ? (
                      <Notice title={t("admin.pairing.reconnectExisting")}>
                        {t("admin.pairing.reconnectExistingHelp")}
                      </Notice>
                    ) : (
                      <>
                        <Field label={t("admin.pairing.screenName")}>
                          <Input
                            value={screenNames[ticketId] ?? deviceName}
                            onChange={(event) =>
                              setScreenNames((current) => ({
                                ...current,
                                [ticketId]: event.target.value,
                              }))
                            }
                          />
                        </Field>
                        <Field label={t("admin.pairing.roomOptional")}>
                          <Select
                            value={roomIds[ticketId] || ""}
                            onChange={(event) =>
                              setRoomIds((current) => ({
                                ...current,
                                [ticketId]: event.target.value,
                              }))
                            }
                          >
                            <option value="">
                              {t("admin.pairing.noRoom")}
                            </option>
                            {rooms.map((room) => (
                              <option
                                key={String(room.id)}
                                value={String(room.id)}
                              >
                                {String(room.name || t("admin.calendar.room"))}
                              </option>
                            ))}
                          </Select>
                        </Field>
                      </>
                    )}
                    <div className="pairing-request__actions">
                      <Button
                        variant="primary"
                        disabled={!ticketId || submittingId === ticketId}
                        onClick={() => void approve(ticket)}
                      >
                        {submittingId === ticketId
                          ? t("admin.pairing.approving")
                          : reconnecting
                            ? t("admin.pairing.reconnect")
                            : t("admin.pairing.approveAndPair")}
                      </Button>
                      <Button
                        variant="danger"
                        disabled={!ticketId || submittingId === ticketId}
                        onClick={() => void reject(ticket)}
                      >
                        {t("admin.pairing.reject")}
                      </Button>
                    </div>
                  </section>
                )
              })}
            </div>
          </Card>
        </div>
      </div>
    </>
  )
}

function ScreenDetailPage() {
  const { id: routeId } = useParams()
  const { pathname } = useLocation()
  const id = routeId || pathname.slice("/screens/".length).split("/")[0] || ""
  const api = useAdminApi()
  const navigate = useNavigate()
  const { t, locale } = useLocale()
  const { confirm } = useDialogs()
  const canWrite = usePermission("screens:write")
  const playerLocales = getLocaleMetadata("player")
  const { records: layouts, error: layoutsError } = useResourceList("layouts", {
    allPages: true,
  })
  const [record, setRecord] = useState<ApiRecord | null>(null)
  const [machineName, setMachineName] = useState("")
  const [pendingCommands, setPendingCommands] = useState<number | null>(null)
  const [rooms, setRooms] = useState<ApiRecord[]>([])
  const [roomId, setRoomId] = useState("")
  const [layoutId, setLayoutId] = useState("")
  const [displayTheme, setDisplayTheme] =
    useState<"dark" | "light" | "institutional">("dark")
  const [playerLocale, setPlayerLocale] = useState("fr-FR")
  const [lowVision, setLowVision] = useState(false)
  const [logoBannerEnabled, setLogoBannerEnabled] = useState(false)
  const [referenceError, setReferenceError] = useState("")
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      const result = await api.detail("screens", id, signal)
      setRecord(result)
      setMachineName(recordText(result.name))
      const data = recordData(result)
      setRoomId(typeof data.roomId === "string" ? data.roomId : "")
      setLayoutId(typeof data.layoutId === "string" ? data.layoutId : "")
      const settings = objectRecord(data.displaySettings)
      setLowVision(settings.lowVision === true)
      setLogoBannerEnabled(settings.logoBanner === true)
      setDisplayTheme(
        settings.theme === "light" || settings.theme === "institutional"
          ? settings.theme
          : "dark",
      )
      setPendingCommands(
        typeof result.pendingCommands === "number"
          ? result.pendingCommands
          : null,
      )
    },
    [api, id],
  )

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    refresh(controller.signal)
      .then(() => setError(""))
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : t("admin.screenDetail.loadFailed"),
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [refresh, t])

  useEffect(() => {
    const controller = new AbortController()
    api
      .query("rooms", { signal: controller.signal })
      .then((roomPage) => {
        setRooms(roomPage.items)
        setReferenceError("")
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setReferenceError(
            cause instanceof Error
              ? cause.message
              : t("admin.screenDetail.roomsLoadFailed"),
          )
        }
      })
    return () => controller.abort()
  }, [api, t])

  async function sendCommand(
    command:
      | "reload"
      | "restart"
      | "clear-cache"
      | "refresh-layout"
      | "set-language",
    payload: Record<string, unknown> = {},
  ) {
    if (!canWrite) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await api.command(`screens/${encodeURIComponent(id)}`, "command", {
        command,
        payload,
        idempotencyKey: randomUuid(),
      })
      setMessage(t("admin.screenDetail.commandSent"))
      await refresh()
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.screenDetail.commandFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function deleteScreen() {
    if (!canWrite) return
    if (!(await confirm(t("admin.screenDetail.confirmDelete")))) return
    setBusy(true)
    setError("")
    try {
      await api.remove("screens", id)
      navigate("/screens")
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.screenDetail.deleteFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function saveMachineName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canWrite || !record) return
    setError("")
    setMessage("")
    const name = machineName.trim()
    if (!name) {
      setError(t("admin.screenDetail.machineNameRequired"))
      return
    }
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await api.update("screens", id, { name })
      await refresh()
      setMessage(t("admin.screenDetail.machineNameSaved"))
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.screenDetail.machineNameSaveFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function saveAssignments(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canWrite) return
    if (!record) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await api.update("screens", id, {
        name: recordText(record.name, t("admin.screenDetail.screen")),
        roomId: roomId || null,
        layoutId: layoutId || null,
      })
      await refresh()
      setMessage(t("admin.screenDetail.assignmentSaved"))
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.screenDetail.assignmentSaveFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  async function saveDisplaySettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canWrite || !record) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await api.update("screens", id, {
        name: recordText(record.name, t("admin.screenDetail.screen")),
        displaySettings: {
          lowVision,
          theme: displayTheme,
          logoBanner: logoBannerEnabled,
        },
      })
      await refresh()
      setMessage(t("admin.screenDetail.displaySettingsSaved"))
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.screenDetail.displaySettingsSaveFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  const data = record ? recordData(record) : {}
  const assignmentError = referenceError || layoutsError
  const assignedLayoutId =
    typeof data.layoutId === "string" ? data.layoutId : ""
  const assignedLayout = layouts.find(
    (layout) => String(layout.id) === assignedLayoutId,
  )
  const assignedLayoutName = assignedLayout
    ? recordText(assignedLayout.name, String(data.layoutId))
    : recordText(data.layoutId, "—")
  const status =
    data.status === "online" ||
    data.status === "offline" ||
    data.status === "degraded" ||
    data.status === "pending"
      ? t(`admin.screens.statusValues.${data.status}`)
      : recordText(data.status, t("admin.monitoring.unknown"))
  const statusTone =
    data.status === "online"
      ? "success"
      : data.status === "offline"
        ? "danger"
        : data.status === "degraded"
          ? "warning"
          : "neutral"
  return (
    <>
      <PageHeader
        eyebrow={t("admin.screens.eyebrow")}
        title={recordText(record?.name, t("admin.screenDetail.title"))}
        description={t("admin.screenDetail.description", { status })}
      />
      {error ? (
        <Notice tone="danger" title={t("admin.screenDetail.operationFailed")}>
          {error}
        </Notice>
      ) : null}
      {message ? (
        <Notice tone="success" title={t("admin.screenDetail.commandRecorded")}>
          {message}
        </Notice>
      ) : null}
      {loading ? (
        <EmptyState
          title={t("admin.screenDetail.loading")}
          description={t("admin.screenDetail.loadingHelp")}
          loading
        />
      ) : record ? (
        <div className="detail-grid">
          <div className="detail-grid__stack detail-grid__stack--narrow">
            <Card title={t("admin.screenDetail.machineName")}>
              {canWrite ? (
                <form className="stack" onSubmit={saveMachineName}>
                  <Field
                    label={t("admin.screenDetail.machineName")}
                    hint={t("admin.screenDetail.machineNameHelp")}
                  >
                    <Input
                      autoComplete="off"
                      maxLength={180}
                      required
                      value={machineName}
                      onChange={(event) => setMachineName(event.target.value)}
                      disabled={busy}
                    />
                  </Field>
                  <Button type="submit" variant="primary" disabled={busy}>
                    {busy
                      ? t("common.saving")
                      : t("admin.screenDetail.saveMachineName")}
                  </Button>
                </form>
              ) : (
                <Text>{recordText(record.name)}</Text>
              )}
            </Card>
            <Card title={t("admin.screenDetail.connectionDiagnostics")}>
              <dl className="details-list">
                <div>
                  <dt>{t("admin.screenDetail.identifier")}</dt>
                  <dd>{recordText(record.id)}</dd>
                </div>
                <div>
                  <dt>{t("admin.screenDetail.reportedStatus")}</dt>
                  <dd>
                    <Badge tone={statusTone}>{status}</Badge>
                  </dd>
                </div>
                <div>
                  <dt>{t("admin.screenDetail.platform")}</dt>
                  <dd className="screen-detail-platform">
                    {recordText(data.platform) ? (
                      <PlatformMark
                        platform={recordText(data.platform)}
                        label={platformLabel(recordText(data.platform), t)}
                      />
                    ) : null}
                    {recordText(data.platform) || "—"}
                  </dd>
                </div>
                <div>
                  <dt>{t("admin.screenDetail.playerVersion")}</dt>
                  <dd>{recordText(data.playerVersion)}</dd>
                </div>
                <div>
                  <dt>{t("admin.screenDetail.lastHeartbeat")}</dt>
                  <dd>
                    {data.lastHeartbeatAt
                      ? (
                          <time dateTime={String(data.lastHeartbeatAt)}>
                            {new Date(
                              String(data.lastHeartbeatAt),
                            ).toLocaleString(locale)}
                          </time>
                        )
                      : t("admin.screenDetail.neverReceived")}
                  </dd>
                </div>
                <div>
                  <dt>{t("admin.screenDetail.pendingCommands")}</dt>
                  <dd>
                    {pendingCommands ?? t("admin.screenDetail.notProvided")}
                  </dd>
                </div>
              </dl>
            </Card>
            <Card title={t("admin.screenDetail.currentAssignment")}>
              <dl className="details-list">
                <div>
                  <dt>{t("admin.screens.layout")}</dt>
                  <dd>{assignedLayoutName}</dd>
                </div>
                <div>
                  <dt>{t("admin.calendar.room")}</dt>
                  <dd>{recordText(data.roomId)}</dd>
                </div>
                <div>
                  <dt>{t("admin.screenDetail.broadcast")}</dt>
                  <dd>{t("admin.generic.pages.content.title")}</dd>
                </div>
                <div>
                  <dt>{t("admin.screenDetail.format")}</dt>
                  <dd>{recordText(data.format)}</dd>
                </div>
                <div>
                  <dt>{t("admin.screenDetail.resolution")}</dt>
                  <dd>
                    {typeof data.resolution === "object" && data.resolution
                      ? `${String((data.resolution as Record<string, unknown>).width)} × ${String((data.resolution as Record<string, unknown>).height)}`
                      : "—"}
                  </dd>
                </div>
              </dl>
              {assignmentError ? (
                <Notice
                  tone="warning"
                  title={t("admin.screenDetail.referencesUnavailable")}
                >
                  {assignmentError}
                </Notice>
              ) : canWrite ? (
                <form className="stack" onSubmit={saveAssignments}>
                  <Field label={t("admin.screens.layout")}>
                    <Select
                      value={layoutId}
                      onChange={(event) => setLayoutId(event.target.value)}
                      disabled={busy}
                    >
                      <option value="">
                        {t("admin.screenDetail.noLayoutAssigned")}
                      </option>
                      {layouts.map((layout) => (
                        <option
                          key={String(layout.id)}
                          value={String(layout.id)}
                        >
                          {recordText(layout.name, String(layout.id))}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t("admin.calendar.room")}>
                    <Select
                      value={roomId}
                      onChange={(event) => setRoomId(event.target.value)}
                      disabled={busy}
                    >
                      <option value="">
                        {t("admin.screenDetail.noRoomAssigned")}
                      </option>
                      {rooms.map((room) => (
                        <option key={String(room.id)} value={String(room.id)}>
                          {String(room.name || room.number || room.id)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Button type="submit" variant="primary" disabled={busy}>
                    {busy
                      ? t("common.saving")
                      : t("admin.screenDetail.saveAssignment")}
                  </Button>
                </form>
              ) : (
                <Text className="muted">
                  {t("admin.screenDetail.readOnlyAssignment")}
                </Text>
              )}
            </Card>
          </div>
          <div className="detail-grid__stack detail-grid__stack--wide">
            <Card title={t("admin.screenDetail.displaySettings")}>
              {canWrite ? (
                <form className="stack" onSubmit={saveDisplaySettings}>
                  <Field label={t("admin.screenDetail.colorTheme")}>
                    <Select
                      value={displayTheme}
                      onChange={(event) =>
                        setDisplayTheme(
                          event.target.value === "light" ||
                            event.target.value === "institutional"
                            ? event.target.value
                            : "dark",
                        )
                      }
                      disabled={busy}
                    >
                      <option value="dark">
                        {t("admin.screenDetail.themeDark")}
                      </option>
                      <option value="light">
                        {t("admin.screenDetail.themeLight")}
                      </option>
                      <option value="institutional">
                        {t("admin.screenDetail.themeInstitutional")}
                      </option>
                    </Select>
                  </Field>
                  <label className="screen-display-toggle">
                    <Input
                      type="checkbox"
                      checked={lowVision}
                      onChange={(event) => setLowVision(event.target.checked)}
                      disabled={busy}
                    />
                    <span>{t("admin.screenDetail.lowVisionMode")}</span>
                  </label>
                  <label className="screen-display-toggle">
                    <Input
                      type="checkbox"
                      checked={logoBannerEnabled}
                      onChange={(event) =>
                        setLogoBannerEnabled(event.target.checked)
                      }
                      disabled={busy}
                    />
                    <span>{t("admin.screenDetail.logoBanner")}</span>
                  </label>
                  <section
                    className={`screen-display-preview screen-display-preview--${displayTheme}${
                      lowVision ? " is-low-vision" : ""
                    }`}
                    aria-label={t("admin.screenDetail.previewLabel")}
                  >
                    <span>{t("admin.screenDetail.previewLabel")}</span>
                    <strong>09:41</strong>
                    <p>{t("admin.screenDetail.previewMessage")}</p>
                  </section>
                  <Text className="muted">
                    {t("admin.screenDetail.previewHelp")}
                  </Text>
                  <Button type="submit" variant="primary" disabled={busy}>
                    {busy
                      ? t("common.saving")
                      : t("admin.screenDetail.saveDisplaySettings")}
                  </Button>
                </form>
              ) : (
                <Text className="muted">
                  {t("admin.screenDetail.readOnlyAssignment")}
                </Text>
              )}
            </Card>
            {canWrite ? (
              <Card title={t("admin.screenDetail.supportedCommands")}>
                <div className="button-row screen-detail-command-actions">
                  <Field label={t("admin.screenDetail.playerLanguage")}>
                    <Select
                      value={playerLocale}
                      disabled={busy}
                      onChange={(event) => setPlayerLocale(event.target.value)}
                    >
                      {playerLocales.map((item) => (
                        <option key={item.locale} value={item.locale}>
                          {item.nativeName}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Button
                    disabled={busy}
                    onClick={() =>
                      void sendCommand("set-language", {
                        locale: playerLocale,
                      })
                    }
                  >
                    {t("admin.screenDetail.setPlayerLanguage")}
                  </Button>
                </div>
                <div className="button-row screen-detail-command-actions">
                  <Button
                    disabled={busy}
                    onClick={() => void sendCommand("refresh-layout")}
                  >
                    {t("admin.screenDetail.refreshLayout")}
                  </Button>
                  <Button
                    disabled={busy}
                    onClick={() => void sendCommand("reload")}
                  >
                    {t("admin.screenDetail.reload")}
                  </Button>
                  <Button
                    disabled={busy}
                    onClick={() => void sendCommand("restart")}
                  >
                    {t("admin.screenDetail.restart")}
                  </Button>
                  <Button
                    disabled={busy}
                    onClick={() => void sendCommand("clear-cache")}
                  >
                    {t("admin.screenDetail.clearCache")}
                  </Button>
                </div>
              </Card>
            ) : null}
            {canWrite ? (
              <Card title={t("admin.screenDetail.fleetActions")}>
                <Button
                  variant="danger"
                  disabled={busy}
                  onClick={() => void deleteScreen()}
                >
                  {t("admin.screenDetail.deleteAndRevoke")}
                </Button>
              </Card>
            ) : null}
          </div>
        </div>
      ) : (
        <EmptyState
          title={t("admin.screenDetail.notFound")}
          description={t("admin.screenDetail.notFoundHelp")}
        />
      )}
    </>
  )
}

function SystemStatePage({ state }: { state: "forbidden" | "unavailable" }) {
  const { t } = useLocale()
  const forbidden = state === "forbidden"
  return (
    <>
      <PageHeader
        eyebrow={t("admin.systemState.eyebrow")}
        title={
          forbidden
            ? t("admin.systemState.forbidden")
            : t("admin.systemState.unavailable")
        }
        description={
          forbidden
            ? t("admin.systemState.forbiddenHelp")
            : t("admin.systemState.unavailableHelp")
        }
      />
      <EmptyState
        title={
          forbidden
            ? t("admin.systemState.authorizationRequired")
            : t("admin.systemState.apiConnectionFailed")
        }
        description={
          forbidden
            ? t("admin.systemState.authorizationHelp")
            : t("admin.systemState.connectionHelp")
        }
        action={
          <NavLink className="button button--primary" to="/">
            {t("admin.systemState.backToOverview")}
          </NavLink>
        }
      />
    </>
  )
}

function usePublicInstanceName() {
  const api = useAdminApi()
  const { t } = useLocale()
  const [name, setName] = useState("")
  const [error, setError] = useState("")

  useEffect(() => {
    const controller = new AbortController()
    void api
      .authStatus(controller.signal)
      .then((status) => {
        if (controller.signal.aborted) return
        setName(
          typeof status.instanceName === "string"
            ? status.instanceName.trim()
            : "",
        )
        setError("")
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return
        setError(
          cause instanceof Error
            ? cause.message
            : t("admin.setup.instanceNameLoadFailed"),
        )
      })
    return () => controller.abort()
  }, [api, t])

  return { name, error }
}

function LoginPage() {
  const { t } = useLocale()
  const api = useAdminApi()
  const authActions = useAuthActions()
  const navigate = useNavigate()
  const location = useLocation()
  const { name: instanceName, error: instanceNameError } =
    usePublicInstanceName()
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState("")
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [pending, setPending] = useState(false)
  const [availableInstances, setAvailableInstances] = useState<ApiRecord[]>([])
  const [selectedInstanceId, setSelectedInstanceId] = useState("")
  const [oidcEnabled, setOidcEnabled] = useState(false)
  const [oidcAvailabilityError, setOidcAvailabilityError] = useState("")
  const federatedStatus = new URLSearchParams(window.location.search).get(
    "federated",
  )
  const federatedMessage =
    federatedStatus === "failed"
      ? t("admin.login.federatedFailed")
      : federatedStatus === "unavailable"
        ? t("admin.login.federatedUnavailable")
        : ""
  const [messageIndex] = useState(() => Math.floor(Math.random() * 12) + 1)
  const finishLogin = () => {
    authActions.markAuthenticated()
    const requestedPath = new URLSearchParams(location.search).get("redirect")
    const safePath =
      requestedPath?.startsWith("/") && !requestedPath.startsWith("//")
        ? requestedPath
        : "/"
    navigate(safePath, { replace: true })
  }

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    void api
      .getSettings(controller.signal)
      .then((settings) => {
        if (active) {
          setOidcEnabled(objectRecord(settings.capabilities).oidc === true)
        }
      })
      .catch(() => {
        if (active && !controller.signal.aborted) {
          setOidcAvailabilityError(t("admin.login.federatedOptionsUnavailable"))
        }
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [api, t])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setPending(true)
    setError("")
    try {
      await api.login({ username, password })
      const instances = await api.instances()
      if (!instances.length) {
        throw new ApiError("forbidden", t("admin.login.noAccessibleInstances"))
      }
      if (instances.length > 1) {
        setAvailableInstances(instances)
        const active = instances.find((instance) => instance.active === true)
        setSelectedInstanceId(
          typeof active?.id === "string" ? active.id : String(instances[0].id),
        )
        return
      }
      finishLogin()
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : t("admin.authStates.signInFailed"),
      )
    } finally {
      setPending(false)
    }
  }
  const selectInstance = async () => {
    if (!selectedInstanceId) return
    setPending(true)
    setError("")
    try {
      await api.activateInstance(selectedInstanceId)
      finishLogin()
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : t("admin.instanceChange.failed"),
      )
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="auth-layout">
      <section className="auth-identity">
        <Brand />
        <div>
          <Text className="eyebrow">{t("admin.login.eyebrow")}</Text>
          <Text as="h1">{t(`admin.login.stories.${messageIndex}.title`)}</Text>
          <Text className="auth-lead">
            {t(`admin.login.stories.${messageIndex}.description`)}
          </Text>
        </div>
        <Card className="editorial-card">
          {instanceName ? (
            <Text className="eyebrow">{instanceName}</Text>
          ) : null}
          <Text as="h2">{t("admin.login.welcome")}</Text>
          <div className="accent-line" />
        </Card>
        <Text className="auth-foot">{t("admin.login.footer")}</Text>
      </section>
      <section className="auth-form-panel">
        <div className="auth-form-wrap">
          {instanceName ? (
            <Text className="eyebrow">{instanceName}</Text>
          ) : null}
          <Text as="h1">{t("admin.login.title")}</Text>
          <Text>{t("admin.login.description")}</Text>
          {availableInstances.length > 1 ? (
            <div className="auth-form">
              <Field label={t("admin.login.instanceToOpen")}>
                <Select
                  value={selectedInstanceId}
                  onChange={(event) =>
                    setSelectedInstanceId(event.target.value)
                  }
                >
                  {availableInstances.map((instance) => (
                    <option
                      key={String(instance.id)}
                      value={String(instance.id)}
                    >
                      {String(instance.name || instance.id)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button
                variant="primary"
                type="button"
                disabled={pending || !selectedInstanceId}
                onClick={() => void selectInstance()}
              >
                {pending ? t("admin.login.opening") : t("common.continue")}
              </Button>
            </div>
          ) : (
            <form className="auth-form" onSubmit={submit}>
              <Field label={t("admin.login.username")}>
                <Input
                  autoComplete="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  required
                />
              </Field>
              <Field label={t("admin.login.password")}>
                <Input
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
              </Field>
              <Button
                variant="ghost"
                onClick={() => setShowPassword(!showPassword)}
              >
                {showPassword
                  ? t("admin.login.hidePassword")
                  : t("admin.login.showPassword")}
              </Button>
              <Button variant="primary" type="submit" disabled={pending}>
                {pending ? t("admin.login.connecting") : t("admin.login.title")}
              </Button>
            </form>
          )}
          {oidcEnabled ? (
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => window.location.assign("/api/auth/oidc")}
            >
              {t("admin.login.organization")}
            </Button>
          ) : null}
          {federatedMessage ? (
            <Notice tone="warning" title={t("admin.login.federated")}>
              {federatedMessage}
            </Notice>
          ) : null}
          {oidcAvailabilityError ? (
            <Notice tone="warning" title={t("admin.login.optionsUnavailable")}>
              {oidcAvailabilityError}
            </Notice>
          ) : null}
          {error ? (
            <Notice
              tone="danger"
              title={t("admin.login.connectionUnavailable")}
            >
              {error}
            </Notice>
          ) : null}
          {instanceNameError ? (
            <Notice
              tone="warning"
              title={t("admin.login.instanceNameUnavailable")}
            >
              {instanceNameError}
            </Notice>
          ) : null}
          <Notice title={t("admin.login.restrictedAccess")}>
            {t("admin.login.restrictedAccessHelp")}
          </Notice>
        </div>
      </section>
    </main>
  )
}

function SetupPage() {
  const api = useAdminApi()
  const { locale: activeLocale, setLocale: setActiveLocale, t } = useLocale()
  const availableLocales = getLocaleMetadata("admin")
  const { name: instanceName, error: instanceNameError } =
    usePublicInstanceName()
  const [step, setStep] = useState(0)
  const [chosenInstanceName, setChosenInstanceName] = useState(
    "Instance Digital Kiosk",
  )
  const [instanceNameEdited, setInstanceNameEdited] = useState(false)
  const [locale, setLocale] = useState<"fr" | "en">(
    activeLocale === "en-US" ? "en" : "fr",
  )
  const [timeZone, setTimeZone] = useState("Europe/Paris")
  const [displayName, setDisplayName] = useState("")
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (instanceName && !instanceNameEdited) {
      setChosenInstanceName(instanceName)
    }
  }, [instanceName, instanceNameEdited])

  const isValidTimeZone = (value: string) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value }).format()
      return true
    } catch {
      return false
    }
  }

  return (
    <main className="setup-page">
      <Brand />
      <div className="setup-grid">
        <section>
          <Text className="eyebrow">{t("admin.setup.eyebrow")}</Text>
          {instanceName ? (
            <Text className="eyebrow">{instanceName}</Text>
          ) : null}
          <Text as="h1">{t("admin.setup.title")}</Text>
          <Text className="auth-lead">{t("admin.setup.description")}</Text>
          <Text className="muted">{t("admin.setup.bootstrapSecretHelp")}</Text>
          <Card title={t("admin.setup.stepsTitle")}>
            <ol className="flow-list">
              <li
                className={step === 0 ? "is-current" : ""}
                aria-current={step === 0 ? "step" : undefined}
              >
                {t("admin.setup.steps.instance")}
              </li>
              <li
                className={step === 1 ? "is-current" : ""}
                aria-current={step === 1 ? "step" : undefined}
              >
                {t("admin.setup.steps.account")}
              </li>
              <li
                className={step === 2 ? "is-current" : ""}
                aria-current={step === 2 ? "step" : undefined}
              >
                {t("admin.setup.steps.review")}
              </li>
              <li
                className={step === 3 ? "is-current" : ""}
                aria-current={step === 3 ? "step" : undefined}
              >
                {t("admin.setup.steps.login")}
              </li>
            </ol>
          </Card>
        </section>
        <Card
          title={
            step === 0
              ? t("admin.setup.instanceSettings")
              : step === 1
                ? t("admin.setup.createAdministrator")
                : step === 2
                  ? t("admin.setup.reviewBeforeContinue")
                  : t("admin.setup.complete")
          }
        >
          {instanceNameError ? (
            <Notice
              tone="warning"
              title={t("admin.setup.instanceNameUnavailable")}
            >
              {instanceNameError}
            </Notice>
          ) : null}
          {step === 0 ? (
            <div className="form-grid">
              <Field
                label={t("admin.settings.instanceName")}
                hint={t("admin.setup.instanceNameHelp")}
              >
                <Input
                  id="setup-instance-name"
                  maxLength={120}
                  value={chosenInstanceName}
                  onChange={(event) => {
                    setInstanceNameEdited(true)
                    setChosenInstanceName(event.target.value)
                  }}
                />
              </Field>
              <Field
                label={t("admin.setupLanguage")}
                hint={t("admin.setupLanguageHelp")}
              >
                <Select
                  id="setup-instance-locale"
                  value={locale}
                  onChange={(event) => {
                    const next = event.target.value === "en" ? "en" : "fr"
                    setLocale(next)
                    setActiveLocale(next === "en" ? "en-US" : "fr-FR")
                  }}
                >
                  {availableLocales.map((item) => (
                    <option key={item.locale} value={item.language}>
                      {item.nativeName}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label={t("admin.settings.timeZone")}
                hint={t("admin.setup.timeZoneHelp")}
                error={error || undefined}
              >
                <Input
                  id="setup-instance-time-zone"
                  autoComplete="off"
                  placeholder={t("admin.settings.timeZonePlaceholder")}
                  value={timeZone}
                  onChange={(event) => setTimeZone(event.target.value)}
                  aria-invalid={Boolean(error)}
                />
              </Field>
              <Notice title={t("admin.setup.advancedSettingsLater")}>
                {t("admin.setup.advancedSettingsLaterHelp")}
              </Notice>
              <Button
                variant="primary"
                onClick={() => {
                  const normalizedTimeZone = timeZone.trim()
                  if (
                    !normalizedTimeZone ||
                    !isValidTimeZone(normalizedTimeZone)
                  ) {
                    setError(t("admin.setup.invalidTimeZone"))
                    return
                  }
                  setError("")
                  setTimeZone(normalizedTimeZone)
                  setStep(1)
                }}
              >
                {t("common.continue")}
              </Button>
            </div>
          ) : step === 1 ? (
            <div className="form-grid">
              <Field label={t("admin.setup.displayNameRequired")}>
                <Input
                  required
                  autoComplete="name"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                />
              </Field>
              <Field label={t("admin.setup.localAccountRequired")}>
                <Input
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                />
              </Field>
              <Field
                label={t("admin.setup.passwordRequired")}
                hint={t("admin.setup.passwordHelp")}
              >
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </Field>
              <Field
                label={t("admin.setup.confirmPasswordRequired")}
                error={error || undefined}
              >
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                />
              </Field>
              <div className="button-row">
                <Button
                  variant="secondary"
                  onClick={() => {
                    setError("")
                    setStep(0)
                  }}
                >
                  {t("common.back")}
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    if (!displayName.trim() || !username.trim()) {
                      setError(t("admin.setup.accountFieldsRequired"))
                    } else if (password.length < 12) {
                      setError(t("admin.setup.passwordTooShort"))
                    } else if (password !== confirm) {
                      setError(t("admin.setup.passwordsMustMatch"))
                    } else {
                      setError("")
                      setStep(2)
                    }
                  }}
                >
                  {t("admin.setup.reviewInformation")}
                </Button>
              </div>
            </div>
          ) : step === 2 ? (
            <div className="stack">
              <Notice tone="neutral" title={t("admin.setup.finalReview")}>
                {t("admin.setup.finalReviewHelp")}
              </Notice>
              {error ? (
                <Notice
                  tone="danger"
                  title={t("admin.setup.initializationFailed")}
                >
                  {error}
                </Notice>
              ) : null}
              <dl className="setup-review">
                <div>
                  <dt>{t("admin.setup.instance")}</dt>
                  <dd>
                    {chosenInstanceName.trim() || "Instance Digital Kiosk"}
                  </dd>
                </div>
                <div>
                  <dt>{t("admin.settings.language")}</dt>
                  <dd>
                    {locale === "fr" ? t("common.french") : t("common.english")}
                  </dd>
                </div>
                <div>
                  <dt>{t("admin.settings.timeZone")}</dt>
                  <dd>{timeZone}</dd>
                </div>
                <div>
                  <dt>{t("admin.setup.administrator")}</dt>
                  <dd>
                    {displayName.trim()} · {username.trim()}
                  </dd>
                </div>
              </dl>
              <Text className="muted">
                {t("admin.setup.advancedSettingsLaterHelp")}
              </Text>
              <div className="button-row setup-review__actions">
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() => {
                    setError("")
                    setStep(1)
                  }}
                >
                  {t("admin.setup.editAccount")}
                </Button>
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() => {
                    setError("")
                    setStep(0)
                  }}
                >
                  {t("admin.setup.editInstance")}
                </Button>
                <Button
                  variant="primary"
                  disabled={pending}
                  onClick={async () => {
                    setPending(true)
                    setError("")
                    try {
                      const desktopBootstrapSecret =
                        await window.desktopApi?.getBootstrapSecret?.()
                      await api.bootstrap({
                        displayName,
                        username,
                        password,
                        instanceName:
                          chosenInstanceName.trim() || "Instance Digital Kiosk",
                        locale,
                        timeZone,
                        ...(desktopBootstrapSecret
                          ? { bootstrapSecret: desktopBootstrapSecret }
                          : {}),
                      })
                      setStep(3)
                    } catch (caught) {
                      setError(
                        caught instanceof ApiError
                          ? caught.message
                          : t("admin.setup.initializationUnconfirmed"),
                      )
                    } finally {
                      setPending(false)
                    }
                  }}
                >
                  {pending
                    ? t("admin.setup.creating")
                    : t("admin.setup.confirmAndInitialize")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="stack">
              <Notice title={t("admin.setup.initializationConfirmed")}>
                {t("admin.setup.initializationConfirmedHelp")}
              </Notice>
              <Button
                variant="primary"
                onClick={() => window.location.assign("/login")}
              >
                {t("admin.setup.goToLogin")}
              </Button>
            </div>
          )}
        </Card>
      </div>
    </main>
  )
}

function UpdateAnnouncement({
  onUpdateDetected,
}: {
  onUpdateDetected: (candidate: ApiRecord) => void
}) {
  const api = useAdminApi()
  const navigate = useNavigate()
  const { t } = useLocale()
  const { confirm } = useDialogs()
  const effectivePermissions = useContext(EffectivePermissionsContext)
  const [candidate, setCandidate] = useState<ApiRecord | null>(null)
  const [installAvailable, setInstallAvailable] = useState(false)
  const [dismissedVersion, setDismissedVersion] = useState("")
  const [startingUpdate, setStartingUpdate] = useState(false)
  const [startError, setStartError] = useState("")
  const initialCheckStarted = useRef(false)
  const checkInFlight = useRef(false)
  const announcedVersions = useRef(new Set<string>())
  const mounted = useRef(false)
  const canReadUpdates = hasRoutePermission(effectivePermissions, "update:read")
  const canWriteUpdates = hasRoutePermission(
    effectivePermissions,
    "update:write",
  )

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    if (effectivePermissions === null) return
    if (!canReadUpdates && !canWriteUpdates) return

    const checkForUpdate = async (initial: boolean) => {
      if (checkInFlight.current) return
      checkInFlight.current = true
      try {
        const response = await api.checkForUpdates()
        if (!mounted.current) return
        const nextCandidate = objectRecord(response.candidate)
        const version =
          typeof nextCandidate.version === "string"
            ? nextCandidate.version.trim()
            : ""
        if (
          response.signatureVerified !== true ||
          response.isUpdateAvailable !== true ||
          !version
        ) {
          if (initial) {
            setCandidate(null)
            setInstallAvailable(false)
          }
          return
        }
        if (initial) {
          announcedVersions.current.add(version)
          setCandidate(nextCandidate)
          setInstallAvailable(response.installAvailable === true)
        } else if (!announcedVersions.current.has(version)) {
          announcedVersions.current.add(version)
          onUpdateDetected(nextCandidate)
        }
      } catch (cause) {
        console.warn("Automatic update check failed.", cause)
      } finally {
        checkInFlight.current = false
      }
    }

    if (!initialCheckStarted.current) {
      initialCheckStarted.current = true
      void checkForUpdate(true)
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void checkForUpdate(false)
      }
    }, 5 * 60_000)
    return () => window.clearInterval(timer)
  }, [
    api,
    canReadUpdates,
    canWriteUpdates,
    effectivePermissions,
    onUpdateDetected,
  ])

  const version = candidate ? recordText(candidate.version) : ""
  const releaseNotes =
    candidate && typeof candidate.releaseNotes === "string"
      ? candidate.releaseNotes
      : ""
  if (!candidate || !version || dismissedVersion === version) return null

  const close = () => setDismissedVersion(version)

  async function startUpdate() {
    if (!canWriteUpdates) return
    if (!installAvailable) {
      close()
      navigate("/update")
      return
    }
    if (
      !(await confirm(t("admin.settings.confirmInstallUpdate", { version })))
    ) {
      return
    }
    setStartingUpdate(true)
    setStartError("")
    try {
      const result = await api.applyUpdate({ version })
      if (
        result.accepted === false ||
        result.installable === false ||
        result.available === false
      ) {
        setStartError(
          recordText(
            result.message,
            t("admin.settings.updateInstallUnavailable"),
          ),
        )
        return
      }
      close()
      navigate("/update")
    } catch (cause) {
      setStartError(
        cause instanceof Error
          ? cause.message
          : t("admin.settings.updateInstallFailed"),
      )
    } finally {
      setStartingUpdate(false)
    }
  }

  return (
    <Modal title={t("admin.updateAnnouncement.available")} onClose={close} wide>
      <div className="release-notes update-announcement">
        <header className="update-announcement__hero">
          <div className="update-announcement__heading">
            <Badge tone="accent">
              {t("admin.updateAnnouncement.version", { version })}
            </Badge>
          </div>
          <Text as="h3" className="update-announcement__title">
            {t("admin.updateAnnouncement.title")}
          </Text>
          <Text className="update-announcement__intro">
            {t("admin.updateAnnouncement.description")}
          </Text>
        </header>
        <section
          className="update-announcement__body"
          aria-label={t("admin.updateAnnouncement.releaseNotes")}
        >
          <ReleaseMarkdown
            body={releaseNotes || t("admin.settings.updates.noReleaseNotes")}
          />
        </section>
        {startError ? (
          <Notice tone="danger" title={t("admin.settings.updateInstallFailed")}>
            {startError}
          </Notice>
        ) : null}
        <div className="modal__footer update-announcement__footer">
          <Button variant="secondary" onClick={close}>
            {t("admin.updateAnnouncement.dismiss")}
          </Button>
          {canWriteUpdates ? (
            <Button
              variant="primary"
              disabled={startingUpdate}
              onClick={() => void startUpdate()}
            >
              {startingUpdate
                ? t("admin.updateAnnouncement.startingUpdate")
                : installAvailable
                  ? t("admin.updateAnnouncement.startUpdate")
                  : t("admin.updateAnnouncement.openSettings")}
            </Button>
          ) : null}
        </div>
      </div>
    </Modal>
  )
}

function AuthStatesPage() {
  const { t } = useLocale()
  return (
    <main className="state-page">
      <Brand />
      <Text className="eyebrow">{t("admin.authStates.eyebrow")}</Text>
      <Text as="h1">{t("admin.authStates.title")}</Text>
      <div className="state-grid">
        <Card title={t("admin.authStates.invalidCredentials")}>
          <Notice tone="danger" title={t("admin.authStates.signInFailed")}>
            {t("admin.authStates.invalidCredentialsHelp")}
          </Notice>
          <Button variant="primary">{t("common.retry")}</Button>
        </Card>
        <Card title={t("admin.authStates.requiredFields")}>
          <Field
            label={t("admin.authStates.localAccountRequired")}
            error={t("admin.authStates.enterLocalAccount")}
          >
            <Input />
          </Field>
          <Field
            label={t("admin.authStates.passwordRequired")}
            error={t("admin.authStates.enterPassword")}
          >
            <Input />
          </Field>
        </Card>
        <Card title={t("admin.authStates.serverUnavailable")}>
          <Notice
            tone="danger"
            title={t("admin.authStates.instanceNotResponding")}
          >
            {t("admin.authStates.noSessionCreated")}
          </Notice>
          <Button variant="primary">{t("admin.authStates.retrySignIn")}</Button>
        </Card>
        <Card title={t("admin.authStates.sessionExpired")}>
          <Notice
            tone="warning"
            title={t("admin.authStates.yourSessionExpired")}
          >
            {t("admin.authStates.signInAgain")}
          </Notice>
          <Button variant="primary">
            {t("admin.authStates.backToSignIn")}
          </Button>
        </Card>
        <Card title={t("admin.authStates.accessDenied")}>
          <Notice
            tone="danger"
            title={t("admin.authStates.authorizationRequired")}
          >
            {t("admin.authStates.serverMustAuthorize")}
          </Notice>
        </Card>
      </div>
    </main>
  )
}

function InstanceChangePage() {
  const api = useAdminApi()
  const navigate = useNavigate()
  const { t } = useLocale()
  const instanceOptions = useContext(InstanceOptionsContext)
  const instances = instanceOptions?.instances ?? []
  const activeInstanceId = instanceOptions?.activeInstanceId ?? ""
  const instanceLoadError = instanceOptions?.loadError ?? ""
  const activeInstanceName = useContext(ActiveInstanceNameContext)?.name || ""
  const [selectedInstanceId, setSelectedInstanceId] = useState(activeInstanceId)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    setSelectedInstanceId(activeInstanceId)
  }, [activeInstanceId])

  const activateSelection = async () => {
    if (!selectedInstanceId || selectedInstanceId === activeInstanceId) return
    setPending(true)
    setError("")
    try {
      await api.activateInstance(selectedInstanceId)
      window.location.reload()
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.instanceChange.failed"),
      )
      setPending(false)
    }
  }

  return (
    <>
      <PageHeader
        eyebrow={t("admin.instanceChange.eyebrow")}
        title={t("admin.instanceChange.title")}
        description={t("admin.instanceChange.description")}
        action={
          <Button variant="secondary" onClick={() => navigate("/")}>
            {t("admin.instanceChange.backToDashboard")}
          </Button>
        }
      />
      <section
        className="instance-change"
        aria-labelledby="instance-change-title"
      >
        {error ? (
          <Notice tone="danger" title={t("admin.instanceChange.changeFailed")}>
            {error}
          </Notice>
        ) : null}
        {instanceLoadError ? (
          <Notice
            tone="danger"
            title={t("admin.instanceChange.instancesUnavailable")}
          >
            {instanceLoadError}
          </Notice>
        ) : null}
        {instanceLoadError ? null : instances.length ? (
          <Card
            title={
              activeInstanceName
                ? t("admin.instanceChange.activeInstance", {
                    name: activeInstanceName,
                  })
                : t("admin.instanceChange.accessibleInstances")
            }
            className="instance-change__card"
          >
            <Text id="instance-change-title" className="muted">
              {t("admin.instanceChange.confirmationHelp")}
            </Text>
            <div
              className="instance-choice-list"
              role="group"
              aria-label={t("admin.instanceChange.accessibleInstances")}
            >
              {instances.map((instance) => {
                const id =
                  instance.id === undefined || instance.id === null
                    ? ""
                    : String(instance.id)
                const name =
                  typeof instance.name === "string" && instance.name.trim()
                    ? instance.name.trim()
                    : id
                const active = id === activeInstanceId
                const selected = id === selectedInstanceId
                return (
                  <Button
                    key={id}
                    variant="secondary"
                    className={`instance-choice ${
                      selected ? "is-selected" : ""
                    }`}
                    aria-pressed={selected}
                    disabled={pending}
                    onClick={() => {
                      setSelectedInstanceId(id)
                      setError("")
                    }}
                  >
                    <span className="instance-choice__name">{name}</span>
                    <span className="instance-choice__status">
                      {active ? (
                        <Badge tone="success">
                          {t("admin.instanceChange.active")}
                        </Badge>
                      ) : null}
                      {selected && !active ? (
                        <Badge tone="accent">
                          {t("admin.instanceChange.selected")}
                        </Badge>
                      ) : null}
                      {selected ? <Check aria-hidden="true" /> : null}
                    </span>
                  </Button>
                )
              })}
            </div>
            <div className="button-row instance-change__actions">
              <Button
                variant="primary"
                icon={
                  pending ? (
                    <RefreshCw className="spin" aria-hidden="true" />
                  ) : (
                    <ChevronRight aria-hidden="true" />
                  )
                }
                disabled={
                  pending ||
                  !selectedInstanceId ||
                  selectedInstanceId === activeInstanceId
                }
                onClick={() => void activateSelection()}
              >
                {pending
                  ? t("admin.instanceChange.connecting")
                  : t("admin.instanceChange.signIn")}
              </Button>
            </div>
            {pending ? (
              <Text
                className="instance-change__status"
                role="status"
                aria-live="polite"
              >
                {t("admin.instanceChange.activating")}
              </Text>
            ) : null}
          </Card>
        ) : (
          <EmptyState
            title={t("admin.instanceChange.noneAccessible")}
            description={t("admin.instanceChange.noneAccessibleHelp")}
          />
        )}
      </section>
    </>
  )
}

function WorkspaceRouter() {
  const location = useLocation()
  const { t } = useLocale()
  const isExtensionPreviewPath =
    location.pathname === "/extensions/marketplace" ||
    location.pathname.startsWith("/extensions/marketplace/")
  useEffect(() => {
    if (isExtensionPreviewPath) {
      console.info(
        "✨ Vous avez trouvé une partie de la prochaine version. Cette route n’est pas encore disponible.",
      )
    }
  }, [isExtensionPreviewPath])
  const definition = useMemo(
    () => pageDefinitions[location.pathname],
    [location.pathname],
  )
  if (isExtensionPreviewPath) return <NotFoundPage />

  const content =
    location.pathname === "/" ? (
      <DashboardPage />
    ) : location.pathname === "/instance/change" ||
      location.pathname === "/instances/change" ? (
      <InstanceChangePage />
    ) : location.pathname === "/screens" ? (
      <ScreensPage />
    ) : location.pathname === "/screens/pair" ? (
      <PairingPage />
    ) : location.pathname === "/mobile/connect/enroll" ||
      location.pathname === "/mobile/connect/approve" ? (
      <MobileEnrollmentPage />
    ) : location.pathname === "/profile" ? (
      <ProfilePage />
    ) : location.pathname.startsWith("/screens/") ? (
      <ScreenDetailPage />
    ) : location.pathname === "/rooms" ? (
      <RoomsPage />
    ) : location.pathname.startsWith("/calendar") ? (
      <CalendarPage />
    ) : location.pathname.startsWith("/layouts") ? (
      <LayoutsPage />
    ) : location.pathname === "/announcements" ? (
      <AnnouncementsRoute />
    ) : location.pathname === "/news" ? (
      <NewsRoute />
    ) : location.pathname === "/content" ? (
      <ContentReplacementPage />
    ) : location.pathname === "/about" ? (
      <>
        <PageHeader
          eyebrow={t("admin.routeHeaders.administration")}
          title={t("admin.generic.pages.about.title")}
          description={t("admin.generic.pages.about.description")}
        />
        <AboutPage />
      </>
    ) : location.pathname === "/settings/general" ? (
      <>
        <PageHeader
          eyebrow={t("admin.routeHeaders.administration")}
          title={t("admin.routeHeaders.settingsTitle")}
          description={t("admin.routeHeaders.settingsDescription")}
        />
        <SettingsPanel />
      </>
    ) : location.pathname === "/update" ? (
      <>
        <PageHeader
          eyebrow={t("admin.routeHeaders.administration")}
          title={t("admin.nav.update")}
          description={t("admin.routeHeaders.updateDescription")}
        />
        <SettingsPanel standaloneUpdates />
      </>
    ) : location.pathname === "/room-usage" ? (
      <>
        <PageHeader
          eyebrow={t("admin.routeHeaders.scheduling")}
          title={t("admin.generic.pages.room-usage.title")}
          description={t("admin.generic.pages.room-usage.description")}
        />
        <RoomUsageReport />
      </>
    ) : ["/ops", "/storage"].includes(location.pathname) ? (
      <MonitoringPage
        mode={
          location.pathname === "/ops"
            ? "operations"
            : location.pathname === "/storage"
              ? "storage"
              : "about"
        }
      />
    ) : location.pathname === "/forbidden" ? (
      <SystemStatePage state="forbidden" />
    ) : location.pathname === "/unavailable" ? (
      <SystemStatePage state="unavailable" />
    ) : definition ? (
      <GenericPage definition={definition} />
    ) : (
      <Navigate to="/not-found" replace />
    )

  return <Shell>{content}</Shell>
}

function MobileEnrollmentPage() {
  const api = useAdminApi()
  const { t, locale } = useLocale()
  const location = useLocation()
  const [request, setRequest] = useState<ApiRecord | null>(null)
  const [activeInstance, setActiveInstance] = useState("")
  const [administrator, setAdministrator] = useState("")
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [decision, setDecision] =
    useState<"approved" | "refused" | "expired" | null>(null)
  const requestId = new URLSearchParams(location.search).get("requestId") || ""

  useEffect(() => {
    const controller = new AbortController()
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        requestId,
      )
    ) {
      setError(t("admin.mobileEnrollment.invalidLink"))
      setLoading(false)
      return () => controller.abort()
    }
    setLoading(true)
    setError("")
    void Promise.all([
      api.mobileConnectRequests({ signal: controller.signal }),
      api.instances({ signal: controller.signal }),
      api.session({ signal: controller.signal }),
    ])
      .then(([requests, instances, session]) => {
        const found = requests.find((item) => item.id === requestId)
        if (!found) {
          setError(t("admin.mobileEnrollment.requestUnavailable"))
          return
        }
        setRequest(found)
        const currentInstance = instances.find((instance) => instance.active)
        setActiveInstance(recordText(currentInstance?.name))
        const user = objectRecord(session.user)
        setAdministrator(
          recordText(user.displayName, recordText(user.username)),
        )
        if (found.state !== "pending") {
          setDecision(
            found.state === "approved"
              ? "approved"
              : found.state === "refused"
                ? "refused"
                : "expired",
          )
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : t("admin.mobileEnrollment.loadFailed"),
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [api, requestId, t])

  async function decide(approved: boolean) {
    if (!request || busy) return
    setBusy(true)
    setError("")
    try {
      await api.decideMobileConnect(requestId, approved)
      setDecision(approved ? "approved" : "refused")
      setRequest({ ...request, state: approved ? "approved" : "refused" })
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.mobileEnrollment.decisionFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  const scopes = Array.isArray(request?.scopes)
    ? request.scopes.filter(
        (scope): scope is string => typeof scope === "string",
      )
    : []
  const dateLabel = (value: unknown) => {
    const date = new Date(String(value || ""))
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString(locale)
  }

  return (
    <>
      <PageHeader
        eyebrow={t("admin.mobileEnrollment.eyebrow")}
        title={t("admin.mobileEnrollment.title")}
        description={t("admin.mobileEnrollment.description")}
      />
      {error ? (
        <Notice tone="danger" title={t("admin.mobileEnrollment.errorTitle")}>
          {error}
        </Notice>
      ) : null}
      {loading ? (
        <Card>{t("common.loading")}</Card>
      ) : request ? (
        <>
          <Card title={t("admin.mobileEnrollment.deviceTitle")}>
            <dl className="media-library__metadata">
              <dt>{t("admin.mobileEnrollment.device")}</dt>
              <dd>{recordText(request.name)}</dd>
              <dt>{t("admin.mobileEnrollment.clientVersion")}</dt>
              <dd>{recordText(request.clientVersion)}</dd>
              <dt>{t("admin.mobileEnrollment.platform")}</dt>
              <dd>{recordText(request.platform)}</dd>
              <dt>{t("admin.mobileEnrollment.osVersion")}</dt>
              <dd>{recordText(request.osVersion)}</dd>
              <dt>{t("admin.mobileEnrollment.ipAddress")}</dt>
              <dd>{recordText(request.requestIp)}</dd>
              <dt>{t("admin.mobileEnrollment.userAgent")}</dt>
              <dd>{recordText(request.userAgent)}</dd>
              <dt>{t("admin.mobileEnrollment.requestedAt")}</dt>
              <dd>{dateLabel(request.createdAt)}</dd>
              <dt>{t("admin.mobileEnrollment.expiresAt")}</dt>
              <dd>{dateLabel(request.expiresAt)}</dd>
              <dt>{t("admin.mobileEnrollment.administrator")}</dt>
              <dd>{administrator || "—"}</dd>
              <dt>{t("admin.mobileEnrollment.activeInstance")}</dt>
              <dd>{activeInstance || "—"}</dd>
            </dl>
          </Card>
          <Card title={t("admin.mobileEnrollment.permissionsTitle")}>
            {scopes.length ? (
              <ul>
                {scopes.map((scope) => (
                  <li key={scope}>{scope}</li>
                ))}
              </ul>
            ) : (
              <Text>{t("admin.mobileEnrollment.noPermissions")}</Text>
            )}
          </Card>
          {decision ? (
            <Notice
              tone={
                decision === "approved"
                  ? "success"
                  : decision === "expired"
                    ? "warning"
                    : "neutral"
              }
              title={t(
                decision === "approved"
                  ? "admin.mobileEnrollment.approved"
                  : decision === "refused"
                    ? "admin.mobileEnrollment.refused"
                    : "admin.mobileEnrollment.expired",
              )}
            >
              {t("admin.mobileEnrollment.decisionHelp")}
            </Notice>
          ) : request.state === "pending" ? (
            <div className="page-actions">
              <Button
                variant="primary"
                disabled={busy}
                onClick={() => void decide(true)}
              >
                {t("admin.mobileEnrollment.accept")}
              </Button>
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => void decide(false)}
              >
                {t("admin.mobileEnrollment.refuse")}
              </Button>
            </div>
          ) : (
            <Notice
              tone="neutral"
              title={t("admin.mobileEnrollment.notPending")}
            >
              {t("admin.mobileEnrollment.requestUnavailable")}
            </Notice>
          )}
        </>
      ) : null}
    </>
  )
}

function ConnectedDeviceIcon({ device }: { device: ConnectedDevice }) {
  const { t } = useLocale()
  const deviceType = device.deviceType
  const deviceLabel = t(
    `admin.platforms.deviceTypes.${deviceType in { phone: 1, tablet: 1, pc: 1, other: 1 } ? deviceType : "other"}`,
  )
  return (
    <PlatformMark
      platform={device.platform}
      companion={device.kind === "companion"}
      deviceType={deviceType}
      label={
        device.kind === "companion"
          ? deviceLabel
          : platformLabel(device.platform, t)
      }
    />
  )
}

function ProfilePage() {
  const api = useAdminApi()
  const { setLocale: setActiveLocale, t } = useLocale()
  const profileLocales = getLocaleMetadata("admin")
  const navigate = useNavigate()
  const authActions = useAuthActions()
  const [profile, setProfile] = useState<{
    displayName: string
    username: string
    locale: "fr" | "en"
    federated: boolean
  } | null>(null)
  const [currentPassword, setCurrentPassword] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [mobileSessions, setMobileSessions] = useState<ConnectedDevice[]>([])
  const [browserSessions, setBrowserSessions] = useState<ConnectedDevice[]>([])
  const [mobileSessionsError, setMobileSessionsError] = useState("")
  const [mobileSessionsLoading, setMobileSessionsLoading] = useState(true)
  const [revokingSessionId, setRevokingSessionId] = useState("")

  useEffect(() => {
    const controller = new AbortController()
    void api
      .session({ signal: controller.signal })
      .then((session) => {
        const user = objectRecord(session.user)
        const profileLocale = user.locale === "en" ? "en-US" : "fr-FR"
        const preferredLocale = getLocaleMetadata("admin").some(
          (item) => item.locale === profileLocale,
        )
          ? user.locale === "en"
            ? "en"
            : "fr"
          : "fr"
        setProfile({
          displayName: recordText(user.displayName),
          username: recordText(user.username),
          locale: preferredLocale,
          federated: user.federated === true,
        })
        setActiveLocale(preferredLocale === "en" ? "en-US" : "fr-FR", {
          persist: false,
          respectStoredPreference: true,
        })
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : t("admin.profile.loadFailed"),
          )
        }
      })
    return () => controller.abort()
  }, [api, t])

  useEffect(() => {
    const controller = new AbortController()
    void Promise.allSettled([
      api.mobileSessions({ signal: controller.signal }),
      api.browserSessions({ signal: controller.signal }),
    ]).then(([mobileResult, browserResult]) => {
      if (controller.signal.aborted) return
      const failures: string[] = []
      if (mobileResult.status === "fulfilled") {
        setMobileSessions(mobileResult.value)
      } else {
        failures.push(
          mobileResult.reason instanceof Error
            ? mobileResult.reason.message
            : t("admin.profile.devicesLoadFailed"),
        )
      }
      if (browserResult.status === "fulfilled") {
        setBrowserSessions(browserResult.value)
      } else {
        failures.push(
          browserResult.reason instanceof Error
            ? browserResult.reason.message
            : t("admin.profile.devicesLoadFailed"),
        )
      }
      setMobileSessionsError(failures.join(" · "))
    })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setMobileSessionsError(
            cause instanceof Error
              ? cause.message
              : t("admin.profile.devicesLoadFailed"),
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setMobileSessionsLoading(false)
      })
    return () => controller.abort()
  }, [api, t])

  async function revokeConnectedDevice(device: ConnectedDevice) {
    setRevokingSessionId(device.id)
    setMobileSessionsError("")
    try {
      if (device.kind === "browser") {
        const result = await api.revokeBrowserSession(device.id)
        setBrowserSessions((sessions) =>
          sessions.filter((session) => session.id !== device.id),
        )
        if (result.current) {
          authActions.markUnauthenticated()
          navigate("/login", { replace: true })
          return
        }
      } else {
        await api.revokeMobileSession(device.id)
        setMobileSessions((sessions) =>
          sessions.filter((session) => session.id !== device.id),
        )
      }
    } catch (cause) {
      setMobileSessionsError(
        cause instanceof Error
          ? cause.message
          : t("admin.profile.revokeFailed"),
      )
    } finally {
      setRevokingSessionId("")
    }
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault()
    if (!profile) return
    setBusy(true)
    setError("")
    try {
      const payload = {
        ...(!profile.federated ? { displayName: profile.displayName } : {}),
        locale: profile.locale,
        ...(password ? { currentPassword, password } : {}),
      }
      const result = await api.updateProfile(payload)
      if (result.sessionInvalidated === true) {
        authActions.markUnauthenticated()
        navigate("/login", { replace: true })
        return
      }
      setCurrentPassword("")
      setPassword("")
    } catch (cause) {
      setActiveLocale(profile.locale === "en" ? "en-US" : "fr-FR", {
        persist: false,
        respectStoredPreference: true,
      })
      setError(
        cause instanceof Error ? cause.message : t("admin.profile.saveFailed"),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        eyebrow={t("admin.profile.eyebrow")}
        title={t("admin.profile.title")}
        description={t("admin.profile.description")}
      />
      {error ? (
        <Notice tone="danger" title={t("admin.profile.editFailed")}>
          {error}
        </Notice>
      ) : null}
      {profile ? (
        <Card title={t("admin.profile.personalInformation")}>
          <form
            className="form-grid"
            onSubmit={(event) => void saveProfile(event)}
          >
            <Field label={t("admin.profile.username")}>
              <Input value={profile.username} disabled />
            </Field>
            <Field label={t("admin.profile.displayName")}>
              <Input
                required
                maxLength={120}
                value={profile.displayName}
                disabled={profile.federated}
                onChange={(event) =>
                  setProfile({ ...profile, displayName: event.target.value })
                }
              />
            </Field>
            {profile.federated ? (
              <Notice tone="neutral" title={t("admin.login.federated")}>
                {t("admin.profile.federatedHelp")}
              </Notice>
            ) : null}
            <Field label={t("admin.profileLanguage")}>
              <Select
                value={profile.locale}
                onChange={(event) => {
                  const locale = event.target.value === "en" ? "en" : "fr"
                  setProfile({ ...profile, locale })
                  setActiveLocale(locale === "en" ? "en-US" : "fr-FR")
                }}
              >
                {profileLocales.map((item) => (
                  <option key={item.locale} value={item.language}>
                    {item.nativeName}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label={t("admin.profile.currentPassword")}
              hint={
                profile.federated
                  ? t("admin.profile.managedByIdentityProvider")
                  : t("admin.profile.currentPasswordHelp")
              }
            >
              <Input
                autoComplete="current-password"
                type="password"
                value={currentPassword}
                disabled={profile.federated}
                onChange={(event) => setCurrentPassword(event.target.value)}
              />
            </Field>
            <Field
              label={t("admin.profile.newPassword")}
              hint={
                profile.federated
                  ? t("admin.profile.managedByIdentityProvider")
                  : t("admin.profile.newPasswordHelp")
              }
            >
              <Input
                autoComplete="new-password"
                minLength={12}
                maxLength={1024}
                type="password"
                value={password}
                disabled={profile.federated}
                onChange={(event) => setPassword(event.target.value)}
              />
            </Field>
            <Button variant="primary" type="submit" disabled={busy}>
              {t("admin.profile.save")}
            </Button>
          </form>
        </Card>
      ) : (
        <EmptyState
          title={t("admin.profile.loading")}
          description={t("admin.profile.loadingHelp")}
          loading={!error}
        />
      )}
      <Card
        title={`${t("admin.profile.connectedDevices")} · ${mobileSessions.length + browserSessions.length}`}
        className="profile-mobile-sessions"
      >
       
        {mobileSessionsError ? (
          <Notice tone="danger" title={t("admin.profile.sessionsUnavailable")}>
            {mobileSessionsError}
          </Notice>
        ) : null}
        {mobileSessionsLoading ? (
          <EmptyState
            title={t("admin.profile.loadingDevices")}
            description={t("admin.profile.loadingDevicesHelp")}
            loading
          />
        ) : mobileSessions.length + browserSessions.length ? (
          <div className="profile-mobile-sessions__list">
            {[...browserSessions, ...mobileSessions].map((session) => {
              const id = session.id
              const expiresAt = session.expiresAt
                ? new Date(String(session.expiresAt)).toLocaleString()
                : "—"
              const lastUsedAt = session.lastUsedAt
                ? new Date(String(session.lastUsedAt)).toLocaleString()
                : t("common.never")
              return (
                <div className="profile-mobile-session" key={id}>
                  <span className="profile-mobile-session__icon">
                    <ConnectedDeviceIcon device={session} />
                  </span>
                  <div className="profile-mobile-session__details">
                    <strong>{session.name || t("admin.profile.mobileDevice")}</strong>
                    <span>
                      {session.platform || t("admin.profile.unknownPlatform")}
                      {session.current ? ` · ${t("admin.profile.currentDevice")}` : ""}
                      {" "}
                      · {t("admin.profile.lastActivity")}: {lastUsedAt}
                    </span>
                    <span>
                      {t("admin.profile.expiration")}: {expiresAt}
                    </span>
                  </div>
                  <IconButton
                    label={t("admin.profile.disconnectDevice")}
                    disabled={revokingSessionId === id}
                    onClick={() => void revokeConnectedDevice(session)}
                  >
                    <Trash2 aria-hidden="true" />
                  </IconButton>
                </div>
              )
            })}
          </div>
        ) : !mobileSessionsError ? (
          <EmptyState
            title={t("admin.profile.noConnectedDevices")}
            description={t("admin.profile.noConnectedDevicesHelp")}
          />
        ) : null}
      </Card>
    </>
  )
}

function PasswordResetPage() {
  const api = useAdminApi()
  const { t } = useLocale()
  const [password, setPassword] = useState("")
  const [confirmation, setConfirmation] = useState("")
  const [error, setError] = useState("")
  const [complete, setComplete] = useState(false)
  const [busy, setBusy] = useState(false)
  const token = new URLSearchParams(window.location.hash.slice(1)).get("token")

  async function resetPassword(event: FormEvent) {
    event.preventDefault()
    setError("")
    if (!token) {
      setError(t("admin.passwordReset.invalidToken"))
      return
    }
    if (password !== confirmation) {
      setError(t("admin.passwordReset.passwordMismatch"))
      return
    }
    setBusy(true)
    try {
      await api.completePasswordReset({ token, password })
      window.history.replaceState(null, "", window.location.pathname)
      setComplete(true)
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("admin.passwordReset.failed"),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth-page">
      <Brand />
      <Card title={t("admin.passwordReset.title")}>
        {complete ? (
          <>
            <Notice tone="success" title={t("admin.passwordReset.complete")}>
              {t("admin.passwordReset.completeHelp")}
            </Notice>
            <NavLink className="button button--primary" to="/login">
              {t("admin.passwordReset.backToLogin")}
            </NavLink>
          </>
        ) : !token ? (
          <>
            <Notice tone="danger" title={t("admin.passwordReset.invalidLink")}>
              {t("admin.passwordReset.invalidLinkHelp")}
            </Notice>
            <NavLink className="button button--secondary" to="/login">
              {t("admin.passwordReset.backToLogin")}
            </NavLink>
          </>
        ) : (
          <form
            className="form-grid"
            onSubmit={(event) => void resetPassword(event)}
          >
            {error ? (
              <Notice tone="danger" title={t("admin.passwordReset.failed")}>
                {error}
              </Notice>
            ) : null}
            <Field label={t("admin.passwordReset.newPassword")}>
              <Input
                autoComplete="new-password"
                minLength={12}
                maxLength={1024}
                required
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </Field>
            <Field label={t("admin.passwordReset.confirmPassword")}>
              <Input
                autoComplete="new-password"
                minLength={12}
                maxLength={1024}
                required
                type="password"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
              />
            </Field>
            <Button variant="primary" type="submit" disabled={busy}>
              {busy
                ? t("admin.passwordReset.submitting")
                : t("admin.passwordReset.submit")}
            </Button>
          </form>
        )}
      </Card>
    </main>
  )
}

function NotFoundPage() {
  const { t } = useLocale()
  return (
    <Shell>
      <PageHeader
        eyebrow={t("admin.systemState.eyebrow")}
        title={t("admin.systemState.unknownPage")}
        description={t("admin.systemState.unknownPageHelp")}
      />
      <EmptyState
        title={t("admin.systemState.pageNotFound")}
        description={t("admin.systemState.pageNotFoundHelp")}
        action={
          <NavLink className="button button--primary" to="/">
            {t("admin.dashboard.title")}
          </NavLink>
        }
      />
    </Shell>
  )
}

function AuthGate({ children }: { children: ReactNode }) {
  const api = useAdminApi()
  const { setLocale, t } = useLocale()
  const location = useLocation()
  const [attempt, setAttempt] = useState(0)
  const [state, setState] =
    useState<"loading" | "setup" | "login" | "authenticated" | "error">(
      "loading",
    )
  const [error, setError] = useState("")

  useEffect(() => {
    const controller = new AbortController()
    setState("loading")
    setError("")

    api
      .authStatus(controller.signal)
      .then(({ initialized }) => {
        if (!initialized) {
          setState("setup")
          return
        }
        return api
          .session({ signal: controller.signal })
          .then((session) => {
            if (controller.signal.aborted) return
            const user = objectRecord(session.user)
            setLocale(user.locale === "en" ? "en-US" : "fr-FR", {
              persist: false,
              respectStoredPreference: true,
            })
            setState("authenticated")
          })
          .catch((caught) => {
            if (controller.signal.aborted) return
            if (caught instanceof ApiError && caught.kind === "unauthorized") {
              setState("login")
              return
            }
            setError(
              caught instanceof Error
                ? caught.message
                : t("admin.authStates.sessionCheckFailed"),
            )
            setState("error")
          })
      })
      .catch((caught) => {
        if (controller.signal.aborted) return
        setError(
          caught instanceof Error
            ? caught.message
            : t("admin.authStates.instanceCheckFailed"),
        )
        setState("error")
      })

    return () => controller.abort()
  }, [api, attempt, setLocale, t])

  const markAuthenticated = useCallback(() => {
    setState("authenticated")
  }, [])
  const markUnauthenticated = useCallback(() => {
    setState("login")
  }, [])
  const authActions = useMemo(
    () => ({ markAuthenticated, markUnauthenticated }),
    [markAuthenticated, markUnauthenticated],
  )

  let content: ReactNode

  if (state === "loading") {
    content = (
      <main className="state-page" role="status" aria-live="polite">
        <Brand />
        <Text>{t("admin.authStates.checkingAdminAccess")}</Text>
      </main>
    )
  } else if (state === "error") {
    content = (
      <main className="state-page">
        <Brand />
        <Notice
          tone="danger"
          title={t("admin.authStates.serverConnectionFailed")}
        >
          {error}
        </Notice>
        <Button
          variant="primary"
          onClick={() => setAttempt((value) => value + 1)}
        >
          {t("admin.authStates.retry")}
        </Button>
      </main>
    )
  } else if (state === "setup") {
    content =
      location.pathname === "/setup" ? (
        children
      ) : (
        <Navigate to="/setup" replace />
      )
  } else if (state === "login") {
    content =
      location.pathname === "/login" ||
      location.pathname === "/reset-password" ? (
        children
      ) : (
        <Navigate
          to={`/login?redirect=${encodeURIComponent(`${location.pathname}${location.search}`)}`}
          replace
        />
      )
  } else {
    const requestedPath = new URLSearchParams(location.search).get("redirect")
    const safeRedirect =
      requestedPath?.startsWith("/") && !requestedPath.startsWith("//")
        ? requestedPath
        : "/"
    content =
      location.pathname === "/login" ? (
        <Navigate to={safeRedirect} replace />
      ) : location.pathname === "/setup" ? (
        <Navigate to="/" replace />
      ) : (
        children
      )
  }

  return (
    <AuthActionsContext.Provider value={authActions}>
      {content}
    </AuthActionsContext.Provider>
  )
}

const router = createBrowserRouter(
  createRoutesFromElements(
    <Route
      element={
        <AuthGate>
          <Outlet />
        </AuthGate>
      }
    >
      <Route path="/login" element={<LoginPage />} />
      <Route path="/reset-password" element={<PasswordResetPage />} />
      <Route path="/setup" element={<SetupPage />} />
      <Route path="/auth/error" element={<AuthStatesPage />} />
      <Route path="/session-expired" element={<AuthStatesPage />} />
      <Route path="/not-found" element={<NotFoundPage />} />
      <Route path="*" element={<WorkspaceRouter />} />
    </Route>,
  ),
)

export default function App() {
  return (
    <ApiProvider>
      <LocaleProvider app="admin">
        <DialogProvider>
          <RouterProvider router={router} />
        </DialogProvider>
      </LocaleProvider>
    </ApiProvider>
  )
}
