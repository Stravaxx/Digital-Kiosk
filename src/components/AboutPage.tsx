import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react"
import { Eye, GitFork, RefreshCw, Star, Users } from "lucide-react"
import { useLocation, useNavigate } from "react-router-dom"
import {
  ACTIONS,
  EVENTS,
  Joyride,
  type Step,
  type TooltipRenderProps,
} from "react-joyride"
import {
  useAdminApi,
  type AboutResponse,
  type ApiRecord,
} from "../api/adminApi"
import { formatDate, formatNumber } from "../../localization/runtime"
import { useLocale } from "../../localization/react"
import { Badge, Button, Card, EmptyState, Modal, Notice, Text } from "./ui"

type Release = {
  name: string
  tag: string
  publishedAt: string | null
  body: string
  url: string
  downloadLinks?: Array<{ name: string; url: string }>
  assets?: Array<{ name: string; browser_download_url?: string }>
}

interface SessionUser {
  id: string
  username: string
}

const releaseEvent = "digital-kiosk:show-release-notes"
const tutorialEvent = "digital-kiosk:show-tutorial"
const tutorialRevision = "6.0.0"
const TutorialFinishContext = createContext<() => void>(() => {})

type TutorialStep = {
  id: string
  title: string
  content: string
  targets: string[]
  path: string
  permissions: string[]
  allowTargetInteraction?: boolean
  writePermission?: string
  writeContent?: string
  writeTargets?: string[]
}

const tutorialSteps: TutorialStep[] = [
  {
    id: "navigation",
    title: "Navigation principale",
    content:
      "La navigation regroupe les pages autorisées. Sur mobile, ouvrez le menu; Suivant démarre la visite.",
    targets: [
      '[data-tour="navigation-dashboard"]',
      '[data-tour="navigation-menu"]',
    ],
    path: "/",
    permissions: ["dashboard:read"],
    allowTargetInteraction: true,
  },
  {
    id: "pair-player-entry",
    title: "Associer un Player",
    content:
      "Ce lien ouvre la vérification d’association. Utilisez-le seulement pour un Player présent sur place; l’approbation reste une action séparée.",
    targets: ['[data-tour="pair-player-entry"]'],
    path: "/",
    permissions: ["dashboard:read", "screens:write"],
    allowTargetInteraction: true,
  },
  {
    id: "pair-player-pin",
    title: "Vérifier un PIN",
    content:
      "Saisissez vous-même le PIN affiché par le Player. La vérification n’approuve pas l’association; ne continuez que si vous avez un code réel à vérifier.",
    targets: ['[data-tour="pair-player-pin"]'],
    path: "/screens/pair",
    permissions: ["screens:write"],
    allowTargetInteraction: true,
  },
  {
    id: "screens-search",
    title: "Rechercher un écran",
    content:
      "Saisissez un nom pour filtrer la liste. Les résultats reflètent l’état connu du serveur.",
    targets: ['[data-tour="screens-search"]'],
    path: "/screens",
    permissions: ["screens:read"],
    allowTargetInteraction: true,
  },
  {
    id: "screens-refresh",
    title: "Actualiser le parc",
    content:
      "Actualiser relit les données du serveur sans modifier les écrans. Vous pouvez essayer ce contrôle.",
    targets: ['[data-tour="screens-refresh"]'],
    path: "/screens",
    permissions: ["screens:read"],
    allowTargetInteraction: true,
  },
  {
    id: "media-search",
    title: "Parcourir les médias",
    content:
      "Filtrez la bibliothèque par nom ou contenu; les résultats restent consultables sans droit d’écriture.",
    targets: ['[data-tour="media-search"]'],
    path: "/media",
    permissions: ["assets:read"],
    allowTargetInteraction: true,
    writePermission: "assets:write",
    writeContent:
      "La bibliothèque reste consultable. Le bouton Importer est une action d’écriture : observez-le sans l’activer pendant le guide.",
    writeTargets: ['[data-tour="media-import"]'],
  },
  {
    id: "playlists-search",
    title: "Consulter les playlists",
    content:
      "Recherchez une playlist pour retrouver les séquences et médias déjà configurés.",
    targets: ['[data-tour="playlists-search"]'],
    path: "/playlists",
    permissions: ["playlists:read"],
    allowTargetInteraction: true,
  },
  {
    id: "rooms-search",
    title: "Rechercher une salle",
    content:
      "Saisissez un nom pour filtrer les salles accessibles, puis consultez les informations affichées.",
    targets: ['[data-tour="rooms-search"]'],
    path: "/rooms",
    permissions: ["rooms:read"],
    allowTargetInteraction: true,
  },
  {
    id: "room-create-entry",
    title: "Ouvrir le formulaire de salle",
    content:
      "Ce bouton ouvre le vrai formulaire sans enregistrer de salle. Vous pouvez l’essayer, puis passer à l’étape suivante.",
    targets: ['[data-tour="room-create-entry"]'],
    path: "/rooms",
    permissions: ["rooms:read", "rooms:write"],
    allowTargetInteraction: true,
  },
  {
    id: "room-create-form",
    title: "Formulaire de salle",
    content:
      "Le formulaire demande un nom et des informations d’emplacement. Saisissez uniquement vos propres données; le guide ne remplit ni n’enregistre rien. Gardez la validation finale pour vous.",
    targets: ['[data-tour="room-create-form"]'],
    path: "/rooms",
    permissions: ["rooms:read", "rooms:write"],
    allowTargetInteraction: true,
  },
  {
    id: "calendar-view",
    title: "Choisir une vue calendrier",
    content:
      "Passez entre liste, jour, semaine et mois. Le calendrier actualise sa présentation sans enregistrer de modification.",
    targets: ['[data-tour="calendar-view"]'],
    path: "/calendar",
    permissions: ["meetings:read"],
    allowTargetInteraction: true,
  },
  {
    id: "calendar-period",
    title: "Parcourir les périodes",
    content:
      "Utilisez la période précédente pour consulter d’autres dates; aucun événement n’est créé ou modifié.",
    targets: ['[data-tour="calendar-period"]'],
    path: "/calendar",
    permissions: ["meetings:read"],
    allowTargetInteraction: true,
  },
  {
    id: "about",
    title: "Retrouver le guide",
    content:
      "À propos conserve les informations de version et permet de relancer ce guide à tout moment.",
    targets: ['[data-tour="about-guide"]'],
    path: "/about",
    permissions: ["dashboard:read"],
  },
]

export function filterTutorialSteps(
  permissions: readonly string[] | null,
): TutorialStep[] {
  if (!permissions) return []
  return tutorialSteps
    .filter((step) =>
      step.permissions.every(
        (permission) =>
          permissions.includes("*") || permissions.includes(permission),
      ),
    )
    .map((step) =>
      step.writePermission &&
      (permissions.includes("*") || permissions.includes(step.writePermission))
        ? {
            ...step,
            content: step.writeContent || step.content,
            targets: step.writeTargets || step.targets,
            allowTargetInteraction: false,
          }
        : step,
    )
}

export function findTutorialStepIndexForPath(
  steps: readonly TutorialStep[],
  pathname: string,
) {
  return steps.findIndex((step) => step.path === pathname)
}

export function getTutorialRouteTransition(
  steps: readonly TutorialStep[],
  pathname: string,
  currentStepIndex: number,
) {
  const activeStep = steps[currentStepIndex]
  if (activeStep?.path === pathname) {
    return { type: "step" as const, stepIndex: currentStepIndex }
  }
  const nextStepIndex = steps.findIndex(
    (step, index) => index > currentStepIndex && step.path === pathname,
  )
  const stepIndex =
    nextStepIndex >= 0
      ? nextStepIndex
      : findTutorialStepIndexForPath(steps, pathname)
  return stepIndex < 0
    ? { type: "pause" as const, stepIndex: currentStepIndex }
    : { type: "step" as const, stepIndex }
}

export function getTutorialFocusPolicy(allowTargetInteraction = false) {
  return {
    mode: allowTargetInteraction
      ? "target-and-tooltip" as const
      : "tooltip-only" as const,
    disableJoyrideFocusTrap: allowTargetInteraction,
  }
}

const tutorialTabbableSelector =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'

function getTutorialTabbables(container: HTMLElement | null) {
  if (!container) return []
  const candidates = [
    ...(container.matches(tutorialTabbableSelector) ? [container] : []),
    ...container.querySelectorAll<HTMLElement>(tutorialTabbableSelector),
  ]
  return candidates.filter((element) => {
    const style = window.getComputedStyle(element)
    const bounds = element.getBoundingClientRect()
    return (
      !element.inert &&
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      bounds.width > 0 &&
      bounds.height > 0
    )
  })
}

export function isolateTutorialBackground(
  getAllowedElements: () => HTMLElement[],
) {
  const previousInert = new Map<HTMLElement, boolean>()

  function updateIsolation() {
    const connectedElements = getAllowedElements().filter(
      (element) => element.isConnected,
    )
    const protectedBranches = new Set<HTMLElement>()

    function isolateSiblings(parent: HTMLElement) {
      for (const child of Array.from(parent.children)) {
        if (!(child instanceof HTMLElement)) continue
        const isAllowedElement = connectedElements.some(
          (element) => child === element,
        )
        const containsAllowedElement = connectedElements.some((element) =>
          child.contains(element),
        )
        if (!isAllowedElement && containsAllowedElement) {
          isolateSiblings(child)
        } else if (!isAllowedElement) {
          protectedBranches.add(child)
          if (!previousInert.has(child)) previousInert.set(child, child.inert)
          child.inert = true
        }
      }
    }

    isolateSiblings(document.body)
    for (const [element, wasInert] of previousInert) {
      if (!protectedBranches.has(element)) {
        element.inert = wasInert
        previousInert.delete(element)
      }
    }
  }

  updateIsolation()
  const observer = new MutationObserver(updateIsolation)
  observer.observe(document.body, { childList: true, subtree: true })

  return () => {
    observer.disconnect()
    for (const [element, wasInert] of previousInert) {
      element.inert = wasInert
    }
  }
}

function useTutorialKeyboardIsolation(
  open: boolean,
  tutorialStep: TutorialStep | undefined,
) {
  useEffect(() => {
    if (!open) return

    const policy = getTutorialFocusPolicy(tutorialStep?.allowTargetInteraction)
    const getTarget = () =>
      policy.mode === "target-and-tooltip" && tutorialStep
        ? findTutorialTarget(tutorialStep.targets)
        : null
    const getTooltip = () =>
      document.querySelector<HTMLElement>(".tutorial-tooltip")
    const restoreIsolation = isolateTutorialBackground(() =>
      [getTarget(), getTooltip()].filter((element): element is HTMLElement =>
        Boolean(element),
      ),
    )

    function handleInteractiveTab(event: KeyboardEvent) {
      if (event.key !== "Tab" || policy.mode !== "target-and-tooltip") return

      const currentTarget = getTarget()
      const currentTooltip = getTooltip()
      const tabbables = [
        ...getTutorialTabbables(currentTarget),
        ...getTutorialTabbables(currentTooltip),
      ]
      if (!tabbables.length) return

      event.preventDefault()
      event.stopImmediatePropagation()

      const currentIndex = tabbables.indexOf(
        document.activeElement as HTMLElement,
      )
      const nextIndex =
        currentIndex < 0
          ? event.shiftKey
            ? tabbables.length - 1
            : 0
          : (currentIndex + (event.shiftKey ? -1 : 1) + tabbables.length) %
            tabbables.length
      tabbables[nextIndex].focus()
    }

    if (policy.mode === "target-and-tooltip") {
      document.addEventListener("keydown", handleInteractiveTab, true)
      const firstTargetTabbable = getTutorialTabbables(getTarget())[0]
      if (firstTargetTabbable) {
        firstTargetTabbable.focus({ preventScroll: true })
      }
    }

    return () => {
      document.removeEventListener("keydown", handleInteractiveTab, true)
      restoreIsolation()
    }
  }, [open, tutorialStep])
}

function isTutorialTargetVisible(element: HTMLElement) {
  const style = window.getComputedStyle(element)
  const bounds = element.getBoundingClientRect()
  return (
    style.display !== "none" &&
    style.visibility !== "hidden" &&
    bounds.width > 0 &&
    bounds.height > 0 &&
    bounds.right > 0 &&
    bounds.left < window.innerWidth
  )
}

export function findTutorialTarget(
  selectors: readonly string[],
  root: ParentNode = document,
) {
  for (const selector of selectors) {
    const candidate = root.querySelector<HTMLElement>(selector)
    if (candidate && isTutorialTargetVisible(candidate)) return candidate
  }
  return null
}

export function waitForTutorialTarget(
  selectors: readonly string[],
  timeoutMs = 3500,
): Promise<HTMLElement> {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs
    let interval = 0
    const observer = new MutationObserver(check)

    function finish(target?: HTMLElement) {
      observer.disconnect()
      window.clearInterval(interval)
      if (target) resolve(target)
      else reject(new Error(`Tour target unavailable: ${selectors.join(", ")}`))
    }

    function check() {
      const target = findTutorialTarget(selectors)
      if (target) finish(target)
      else if (Date.now() >= deadline) finish()
    }

    observer.observe(document.documentElement, {
      attributes: true,
      childList: true,
      subtree: true,
    })
    interval = window.setInterval(check, 80)
    check()
  })
}

function TutorialTooltip({
  step,
  index,
  size,
  isLastStep,
  skipProps,
  backProps,
  primaryProps,
  tooltipProps,
}: TooltipRenderProps) {
  const { locale, t } = useLocale()
  const finishTour = useContext(TutorialFinishContext)

  function handlePrimaryClick(event: ReactMouseEvent<HTMLElement>) {
    primaryProps.onClick(event)
    if (isLastStep) finishTour()
  }

  function handleSkipClick(event: ReactMouseEvent<HTMLElement>) {
    skipProps.onClick(event)
    finishTour()
  }

  return (
    <section
      className="tutorial-tooltip"
      {...tooltipProps}
      aria-modal={!step.disableFocusTrap}
    >
      <div className="tutorial-tooltip__progress">
        {t("admin.about.tutorial.progress", {
          current: formatNumber(locale, index + 1),
          total: formatNumber(locale, size),
        })}
      </div>
      <Text as="h3" className="tutorial-tooltip__title">
        {step.title}
      </Text>
      <p className="tutorial-tooltip__content">{step.content}</p>
      <div className="tutorial-tooltip__actions">
        <Button variant="ghost" {...skipProps} onClick={handleSkipClick}>
          {t("admin.about.tutorial.skip")}
        </Button>
        <div className="button-row">
          {index > 0 ? (
            <Button variant="secondary" {...backProps}>
              {t("admin.about.tutorial.previous")}
            </Button>
          ) : null}
          <Button
            variant="primary"
            {...primaryProps}
            onClick={handlePrimaryClick}
          >
            {isLastStep
              ? t("admin.about.tutorial.finish")
              : t("admin.about.tutorial.next")}
          </Button>
        </div>
      </div>
    </section>
  )
}

function tutorialKey(username: string) {
  return `digital-kiosk-tutorial-seen:${username}:${tutorialRevision}`
}

export function TutorialNotice({
  permissions,
}: {
  permissions: readonly string[] | null
}) {
  const { t } = useLocale()
  const api = useAdminApi()
  const location = useLocation()
  const navigate = useNavigate()
  const [username, setUsername] = useState("")
  const [stepIndex, setStepIndex] = useState(0)
  const [open, setOpen] = useState(false)
  const [paused, setPaused] = useState(false)
  const [targetUnavailable, setTargetUnavailable] = useState(false)
  const [error, setError] = useState("")
  const [reducedMotion, setReducedMotion] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  )
  const autoOpenedFor = useRef("")
  const pausedForRouteDeparture = useRef(false)
  const resumeStepIndex = useRef<number | null>(null)
  const isMobileEnrollmentRoute =
    location.pathname === "/mobile/connect/enroll" ||
    location.pathname === "/mobile/connect/approve"
  const availableSteps = filterTutorialSteps(permissions).map((step) => {
    const writeContent = step.writeContent === step.content
    return {
      ...step,
      title: t(`admin.about.tutorial.steps.${step.id}.title`),
      content: t(
        `admin.about.tutorial.steps.${step.id}.${
          writeContent ? "writeContent" : "content"
        }`,
      ),
    }
  })
  const lastPathname = useRef(location.pathname)

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)")
    const updatePreference = () => setReducedMotion(preference.matches)
    preference.addEventListener("change", updatePreference)
    return () => preference.removeEventListener("change", updatePreference)
  }, [])

  useEffect(() => {
    const showTutorial = () => {
      if (username) localStorage.removeItem(tutorialKey(username))
      pausedForRouteDeparture.current = false
      setPaused(false)
      setTargetUnavailable(false)
      setStepIndex(0)
      setOpen(true)
    }
    window.addEventListener(tutorialEvent, showTutorial)
    return () => window.removeEventListener(tutorialEvent, showTutorial)
  }, [username])

  useEffect(() => {
    if (!username || permissions === null || autoOpenedFor.current === username)
      return
    autoOpenedFor.current = username
    if (isMobileEnrollmentRoute) return
    if (!localStorage.getItem(tutorialKey(username))) setOpen(true)
  }, [isMobileEnrollmentRoute, permissions, username])

  useEffect(() => {
    if (lastPathname.current === location.pathname) return
    lastPathname.current = location.pathname
    if (!open) return
    const transition = getTutorialRouteTransition(
      availableSteps,
      location.pathname,
      stepIndex,
    )
    if (transition.type === "step") {
      pausedForRouteDeparture.current = false
      const resumeIndex = resumeStepIndex.current
      if (
        resumeIndex !== null &&
        availableSteps[resumeIndex]?.path === location.pathname
      ) {
        setStepIndex(resumeIndex)
        resumeStepIndex.current = null
      } else {
        setStepIndex(transition.stepIndex)
      }
    } else {
      pausedForRouteDeparture.current = true
      setPaused(true)
      setTargetUnavailable(false)
      setOpen(false)
    }
  }, [availableSteps, location.pathname, open, stepIndex, username])

  useEffect(() => {
    const controller = new AbortController()
    void api
      .session({ signal: controller.signal })
      .then((session) => {
        if (controller.signal.aborted) return
        const user = objectRecord(session.user)
        const id = String(user.username || user.id || "")
        if (!id) return
        setUsername(id)
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : t("admin.about.tutorial.sessionCheckFailed"),
          )
        }
      })
    return () => controller.abort()
  }, [api, t])

  function finishTour() {
    pausedForRouteDeparture.current = false
    setPaused(false)
    setTargetUnavailable(false)
    if (username) localStorage.setItem(tutorialKey(username), "true")
    setOpen(false)
  }

  function resumeTour() {
    pausedForRouteDeparture.current = false
    resumeStepIndex.current = stepIndex
    setPaused(false)
    setTargetUnavailable(false)
    setOpen(true)
  }

  function retryUnavailableTarget() {
    pausedForRouteDeparture.current = false
    setPaused(false)
    setTargetUnavailable(false)
    setOpen(true)
  }

  function skipUnavailableStep() {
    const nextIndex = stepIndex + 1
    setTargetUnavailable(false)
    if (nextIndex < availableSteps.length) {
      pausedForRouteDeparture.current = false
      resumeStepIndex.current = nextIndex
      setStepIndex(nextIndex)
      setPaused(false)
      setOpen(true)
    } else {
      pausedForRouteDeparture.current = true
      setPaused(true)
      setOpen(false)
    }
  }

  function closeUnavailableTarget() {
    pausedForRouteDeparture.current = true
    setTargetUnavailable(false)
    setPaused(true)
    setOpen(false)
  }

  const joyrideSteps: Step[] = availableSteps.map((tutorialStep) => ({
    id: tutorialStep.id,
    title: tutorialStep.title,
    content: tutorialStep.content,
    target: () => findTutorialTarget(tutorialStep.targets),
    placement: "bottom-start",
    skipBeacon: true,
    scrollOffset: 96,
    blockTargetInteraction: !tutorialStep.allowTargetInteraction,
    disableFocusTrap: getTutorialFocusPolicy(
      tutorialStep.allowTargetInteraction,
    ).disableJoyrideFocusTrap,
    overlayClickAction: false,
    dismissKeyAction: "close",
    beforeTimeout: 4000,
    targetWaitTimeout: 1000,
    before: async () => {
      if (location.pathname !== tutorialStep.path) navigate(tutorialStep.path)
      if (
        tutorialStep.id === "room-create-form" &&
        !findTutorialTarget(tutorialStep.targets)
      ) {
        const createEntry = await waitForTutorialTarget([
          '[data-tour="room-create-entry"]',
        ])
        createEntry.click()
      }
      await waitForTutorialTarget(tutorialStep.targets)
    },
  }))
  useTutorialKeyboardIsolation(
    open && !paused && !targetUnavailable,
    availableSteps[stepIndex],
  )

  return (
    <>
      {error ? (
        <Notice tone="warning" title={t("admin.about.tutorial.unavailable")}>
          {error}
        </Notice>
      ) : null}
      {targetUnavailable ? (
        <Notice
          tone="warning"
          title={t("admin.about.tutorial.stepUnavailable")}
        >
          <p className="tutorial-notice__message">
            {t("admin.about.tutorial.targetUnavailable")}
          </p>
          <div className="tutorial-notice__actions">
            <Button variant="secondary" onClick={retryUnavailableTarget}>
              {t("common.retry")}
            </Button>
            {stepIndex < availableSteps.length - 1 ? (
              <Button variant="ghost" onClick={skipUnavailableStep}>
                {t("admin.about.tutorial.skipStep")}
              </Button>
            ) : null}
            <Button variant="ghost" onClick={closeUnavailableTarget}>
              {t("common.close")}
            </Button>
          </div>
        </Notice>
      ) : paused ? (
        <Notice tone="neutral" title={t("admin.about.tutorial.paused")}>
          <div className="button-row">
            <span>{t("admin.about.tutorial.progressSaved")}</span>
            <Button variant="secondary" onClick={resumeTour}>
              {t("admin.about.tutorial.resume")}
            </Button>
          </div>
        </Notice>
      ) : null}
      {availableSteps.length ? (
        <TutorialFinishContext.Provider value={finishTour}>
          <Joyride
            run={open}
            stepIndex={stepIndex}
            steps={joyrideSteps}
            tooltipComponent={TutorialTooltip}
            continuous
            onEvent={(event) => {
              const routeTransition = getTutorialRouteTransition(
                availableSteps,
                location.pathname,
                stepIndex,
              )
              if (routeTransition.type === "pause") {
                pausedForRouteDeparture.current = true
                setOpen(false)
                setPaused(true)
                return
              }
              if (event.type === EVENTS.STEP_AFTER) {
                if (
                  event.action === ACTIONS.CLOSE &&
                  event.origin === "button_primary"
                ) {
                  finishTour()
                } else if (event.action === ACTIONS.CLOSE) {
                  pausedForRouteDeparture.current = true
                  setPaused(true)
                  setOpen(false)
                } else if (event.action === ACTIONS.NEXT) {
                  if (event.index < availableSteps.length - 1) {
                    setStepIndex(event.index + 1)
                  }
                } else if (event.action === ACTIONS.PREV) {
                  setStepIndex(Math.max(0, event.index - 1))
                }
              } else if (event.type === EVENTS.TARGET_NOT_FOUND) {
                pausedForRouteDeparture.current = true
                setTargetUnavailable(true)
                setPaused(true)
                setOpen(false)
              }
            }}
            options={{
              backgroundColor: "var(--surface)",
              arrowColor: "var(--surface)",
              primaryColor: "var(--accent)",
              textColor: "var(--text)",
              overlayColor: "var(--overlay)",
              spotlightRadius: 10,
              spotlightPadding: 6,
              zIndex: 120,
              beforeTimeout: 4000,
              targetWaitTimeout: 1000,
              blockTargetInteraction: false,
              overlayClickAction: false,
              dismissKeyAction: "close",
              buttons: ["skip", "back", "primary"],
              scrollDuration: reducedMotion ? 0 : 150,
            }}
            locale={{
              back: t("admin.about.tutorial.previous"),
              close: t("common.close"),
              last: t("admin.about.tutorial.finish"),
              next: t("admin.about.tutorial.next"),
              nextWithProgress: t("admin.about.tutorial.nextWithProgress"),
              skip: t("admin.about.tutorial.skip"),
            }}
          />
        </TutorialFinishContext.Provider>
      ) : null}
    </>
  )
}

function objectRecord(value: unknown): ApiRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as ApiRecord
    : {}
}

function releaseKey(user: SessionUser, release: Release) {
  return `digital-kiosk-release-seen:${user.id}:${release.tag}`
}

function versionKey(user: SessionUser) {
  return `digital-kiosk-last-version:${user.id}`
}

function eventDescription(value: string, index: number): ReactNode {
  const expression =
    /(\[[^\]]+\]\(https:\/\/[^)\s]+\)|\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|https:\/\/[^\s)]+)/g
  const parts = value.split(expression)
  return parts.map((part, partIndex) => {
    const markdownLink = /^\[([^\]]+)\]\((https:\/\/[^)\s]+)\)$/.exec(part)
    if (markdownLink) {
      try {
        const url = new URL(markdownLink[2])
        if (url.protocol === "https:") {
          return (
            <a
              key={`${index}-${partIndex}`}
              href={url.href}
              target="_blank"
              rel="noreferrer noopener"
            >
              {markdownLink[1]}
            </a>
          )
        }
      } catch {
        return markdownLink[1]
      }
    }
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={`${index}-${partIndex}`}>{part.slice(2, -2)}</strong>
    }
    if (part.startsWith("*") && part.endsWith("*")) {
      return <em key={`${index}-${partIndex}`}>{part.slice(1, -1)}</em>
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return <code key={`${index}-${partIndex}`}>{part.slice(1, -1)}</code>
    }
    if (part.startsWith("https://")) {
      try {
        const url = new URL(part)
        if (url.protocol === "https:") {
          return (
            <a
              key={`${index}-${partIndex}`}
              href={url.href}
              target="_blank"
              rel="noreferrer noopener"
            >
              {part}
            </a>
          )
        }
      } catch {
        return part
      }
    }
    return part
  })
}

export function ReleaseMarkdown({ body }: { body: string }) {
  const lines = body.split(/\r?\n/)
  const nodes: ReactNode[] = []
  let bullets: ReleaseBullet[] = []
  let ordered: ReleaseBullet[] = []
  let codeLines: string[] | null = null
  const flushBullets = () => {
    if (!bullets.length) return
    nodes.push(
      <ul key={`list-${bullets[0].index}`}>
        {bullets.map((item) => (
          <li key={item.index}>{eventDescription(item.content, item.index)}</li>
        ))}
      </ul>,
    )
    bullets = []
  }
  const flushOrdered = () => {
    if (!ordered.length) return
    nodes.push(
      <ol key={`ordered-${ordered[0].index}`}>
        {ordered.map((item) => (
          <li key={item.index}>{eventDescription(item.content, item.index)}</li>
        ))}
      </ol>,
    )
    ordered = []
  }

  interface ReleaseBullet {
    content: string
    index: number
  }

  lines.forEach((line, index) => {
    const trimmed = line.trim()
    if (trimmed.startsWith("```")) {
      flushBullets()
      flushOrdered()
      if (codeLines === null) {
        codeLines = []
      } else {
        nodes.push(
          <pre key={`code-${index}`}>
            <code>{codeLines.join("\n")}</code>
          </pre>,
        )
        codeLines = null
      }
      return
    }
    if (codeLines !== null) {
      codeLines.push(line)
      return
    }
    const bullet = /^[-*+]\s+(.+)$/.exec(trimmed)
    if (bullet) {
      flushOrdered()
      bullets.push({ content: bullet[1], index })
      return
    }
    const numbered = /^\d+[.)]\s+(.+)$/.exec(trimmed)
    if (numbered) {
      flushBullets()
      ordered.push({ content: numbered[1], index })
      return
    }
    flushBullets()
    flushOrdered()
    if (!trimmed) return
    if (/^>\s?/.test(trimmed)) {
      nodes.push(
        <blockquote key={index}>
          {eventDescription(trimmed.replace(/^>\s?/, ""), index)}
        </blockquote>,
      )
      return
    }
    const heading = /^(#{1,4})\s+(.+)$/.exec(trimmed)
    if (heading) {
      const level = heading[1].length
      const content = eventDescription(heading[2], index)
      if (level === 1) nodes.push(<h2 key={index}>{content}</h2>)
      else if (level === 2) nodes.push(<h3 key={index}>{content}</h3>)
      else nodes.push(<h4 key={index}>{content}</h4>)
      return
    }
    if (/^---+$/.test(trimmed)) {
      nodes.push(<hr key={index} />)
      return
    }
    nodes.push(<p key={index}>{eventDescription(trimmed, index)}</p>)
  })
  flushBullets()
  flushOrdered()
  if (codeLines !== null) {
    nodes.push(
      <pre key={`code-${lines.length}`}>
        <code>{(codeLines as string[]).join("\n")}</code>
      </pre>,
    )
  }
  return <div className="release-markdown">{nodes}</div>
}

function releaseUrl(value: unknown) {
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

function releaseDownloads(release: unknown) {
  const value = objectRecord(release)
  const downloads = Array.isArray(value.downloadLinks)
    ? value.downloadLinks
    : Array.isArray(value.assets)
      ? value.assets
      : []
  return downloads.flatMap((item) => {
    const asset = objectRecord(item)
    const name = typeof asset.name === "string" ? asset.name : ""
    const url = releaseUrl(
      typeof asset.url === "string" ? asset.url : asset.browser_download_url,
    )
    return name && url ? [{ name, url }] : []
  })
}

function ReleaseNotesDialog({
  release,
  open,
  onClose,
}: {
  release: Release
  open: boolean
  onClose: () => void
}) {
  const { locale, t } = useLocale()
  if (!open) return null
  return (
    <Modal title={t("admin.about.release.title")} onClose={onClose} wide>
      <div className="release-notes update-announcement">
        <header className="update-announcement__hero">
          <div className="update-announcement__heading">
            <Badge tone="accent">
              {t("admin.about.release.version")} {release.tag}
            </Badge>
            {release.publishedAt ? (
              <Text className="release-notes__meta">
                {t("admin.about.release.publishedOn")}{" "}
                {formatDate(locale, new Date(release.publishedAt))}
              </Text>
            ) : null}
          </div>
          <Text as="h3" className="update-announcement__title">
            {release.name || t("admin.about.release.newVersion")}
          </Text>
          <Text className="update-announcement__intro">
            {t("admin.about.release.intro")}
          </Text>
        </header>
        <section
          className="update-announcement__body"
          aria-label={t("admin.about.release.notes")}
        >
          <ReleaseMarkdown
            body={release.body || t("admin.about.release.noNotes")}
          />
        </section>
        {releaseDownloads(release).length ? (
          <section
            className="release-downloads"
            aria-label={t("admin.about.release.files")}
          >
            <Text as="h3">{t("admin.about.release.availableFiles")}</Text>
            <ul>
              {releaseDownloads(release).map((download) => (
                <li key={`${download.name}-${download.url}`}>
                  <a
                    href={download.url}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    {download.name}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {releaseUrl(release.url) ? (
          <a
            href={releaseUrl(release.url)}
            target="_blank"
            rel="noreferrer noopener"
          >
            {t("admin.about.release.githubRelease")}
          </a>
        ) : null}
        <div className="modal__footer update-announcement__footer">
          <Button variant="primary" onClick={onClose}>
            {t("common.continue")}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

export function ReleaseNotice({ autoOpen = true }: { autoOpen?: boolean }) {
  const api = useAdminApi()
  const { t } = useLocale()
  const [data, setData] = useState<AboutResponse | null>(null)
  const [user, setUser] = useState<SessionUser | null>(null)
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const showRelease = () => setOpen(true)
    window.addEventListener(releaseEvent, showRelease)
    return () => window.removeEventListener(releaseEvent, showRelease)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError("")
    void Promise.all([
      api.session({ signal: controller.signal }),
      api.about(controller.signal),
    ])
      .then(([session, rawAbout]) => {
        if (controller.signal.aborted) return
        const rawUser = objectRecord(session.user)
        const currentUser = {
          id: String(rawUser.id || rawUser.username || ""),
          username: String(rawUser.username || ""),
        }
        if (!currentUser.id) {
          throw new Error(t("admin.about.release.userIdMissing"))
        }
        const currentData = rawAbout
        setUser(currentUser)
        setData(currentData)
        const release = currentData.github?.release
        const previousVersion = localStorage.getItem(versionKey(currentUser))
        const shouldShowRelease = Boolean(
          release &&
            previousVersion &&
            previousVersion !== currentData.applicationVersion &&
            !localStorage.getItem(releaseKey(currentUser, release)),
        )
        if (shouldShowRelease && autoOpen) {
          setOpen(true)
        } else {
          localStorage.setItem(
            versionKey(currentUser),
            currentData.applicationVersion,
          )
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : t("admin.about.release.checkFailed"),
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [api, attempt, autoOpen, t])

  function closeRelease() {
    const release = data?.github?.release
    if (user && release) {
      localStorage.setItem(releaseKey(user, release), "true")
      if (data) {
        localStorage.setItem(versionKey(user), data.applicationVersion)
      }
    }
    setOpen(false)
  }

  return (
    <>
      {error ? (
        <div className="release-notice">
          <Notice tone="warning" title={t("admin.about.release.unavailable")}>
            {error}
          </Notice>
          <Button
            variant="secondary"
            icon={<RefreshCw aria-hidden="true" />}
            onClick={() => setAttempt((current) => current + 1)}
            disabled={loading}
          >
            {t("common.retry")}
          </Button>
        </div>
      ) : null}
      {data?.github?.release ? (
        <ReleaseNotesDialog
          release={data.github.release}
          open={open}
          onClose={closeRelease}
        />
      ) : null}
    </>
  )
}

export function AboutPage() {
  const { locale, t } = useLocale()
  const api = useAdminApi()
  const [data, setData] = useState<AboutResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [attempt, setAttempt] = useState(0)
  const [maintainersOpen, setMaintainersOpen] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError("")
    void api
      .about(controller.signal)
      .then(setData)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : t("admin.about.page.loadFailed"),
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [api, attempt, t])

  function showRelease() {
    window.dispatchEvent(new Event(releaseEvent))
  }

  function showTutorial() {
    window.dispatchEvent(new Event(tutorialEvent))
  }

  const packages = data?.packages?.packages || []
  const maintainers = data?.github?.maintainers || []
  const repoUrl = releaseUrl(data?.project?.repository)
  const github = data?.github

  return (
    <div className="about-page">
      {error ? (
        <Notice tone="danger" title={t("admin.about.page.unavailable")}>
          {error}
        </Notice>
      ) : null}
      <Notice
        tone="neutral"
        title={t("admin.about.page.independentProject")}
      >
        {t("admin.about.page.trademarkNotice")}
      </Notice>
      {loading ? (
        <EmptyState
          loading
          title={t("admin.about.page.loading")}
          description={t("admin.about.page.loadingHelp")}
        />
      ) : data ? (
        <>
          <Card
            title={data.project.name}
            action={
              <Button
                variant="secondary"
                onClick={() => setAttempt((current) => current + 1)}
              >
                {t("admin.about.page.refresh")}
              </Button>
            }
          >
            <p className="about-page__description">
              {data.project.description}
            </p>
            <dl className="about-page__facts">
              <div>
                <dt>{t("admin.about.page.applicationVersion")}</dt>
                <dd>{data.applicationVersion}</dd>
              </div>
              <div>
                <dt>{t("admin.about.page.build")}</dt>
                <dd>{data.buildVersion}</dd>
              </div>
              <div>
                <dt>Node.js</dt>
                <dd>{data.nodeVersion}</dd>
              </div>
              {github?.release ? (
                <div>
                  <dt>{t("admin.about.page.latestRelease")}</dt>
                  <dd>
                    {github.release.tag}
                    {github.release.publishedAt
                      ? ` · ${formatDate(
                          locale,
                          new Date(github.release.publishedAt),
                          { dateStyle: "medium" },
                        )}`
                      : ""}
                  </dd>
                </div>
              ) : null}
            </dl>
            <div className="about-page__actions">
              {repoUrl ? (
                <a
                  className="button button--secondary"
                  href={repoUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {t("admin.about.page.githubRepository")}
                </a>
              ) : null}
              {github?.release ? (
                <Button variant="secondary" onClick={showRelease}>
                  {t("admin.about.page.releaseInformation")}
                </Button>
              ) : null}
              <Button
                variant="secondary"
                data-tour="about-guide"
                onClick={showTutorial}
              >
                {t("admin.about.page.restartTutorial")}
              </Button>
            </div>
          </Card>
          <Card title={t("admin.about.page.projectAndMaintainers")}>
            <dl className="about-page__facts about-page__facts--stats">
              <div>
                <dt>
                  <Star size={14} aria-hidden="true" />{" "}
                  {t("admin.about.page.githubStars")}
                </dt>
                <dd>
                  {typeof github?.stars === "number" &&
                  Number.isFinite(github.stars)
                    ? formatNumber(locale, github.stars)
                    : t("common.unavailable")}
                </dd>
              </div>
              <div>
                <dt>
                  <GitFork size={14} aria-hidden="true" />{" "}
                  {t("admin.about.page.githubForks")}
                </dt>
                <dd>
                  {typeof github?.forks === "number" &&
                  Number.isFinite(github.forks)
                    ? formatNumber(locale, github.forks)
                    : t("common.unavailable")}
                </dd>
              </div>
              <div>
                <dt>
                  <Eye size={14} aria-hidden="true" />{" "}
                  {t("admin.about.page.githubViews")}
                </dt>
                <dd>
                  {github?.views &&
                  Number.isFinite(github.views.total) &&
                  Number.isFinite(github.views.unique)
                    ? t("admin.about.page.viewsCount", {
                        total: formatNumber(locale, github.views.total),
                        unique: formatNumber(locale, github.views.unique),
                      })
                    : t("common.unavailable")}
                </dd>
              </div>
              <div>
                <dt>{t("admin.about.page.latestRelease")}</dt>
                <dd>
                  {github?.release?.tag || t("admin.about.page.noRelease")}
                </dd>
              </div>
            </dl>
            <Button
              variant="secondary"
              icon={<Users size={16} aria-hidden="true" />}
              aria-haspopup="dialog"
              aria-expanded={maintainersOpen}
              onClick={() => setMaintainersOpen(true)}
            >
              {t("admin.about.page.maintainersAction")}
            </Button>
            {maintainersOpen ? (
              <Modal
                title={t("admin.about.page.maintainersTitle")}
                onClose={() => setMaintainersOpen(false)}
              >
                {maintainers.length ? (
                  <ul className="about-page__maintainers">
                    {maintainers.map((maintainer) => {
                      const url = releaseUrl(maintainer.url)
                      return (
                        <li key={maintainer.url}>
                          {url ? (
                            <a
                              href={url}
                              target="_blank"
                              rel="noreferrer noopener"
                            >
                              {maintainer.name}
                            </a>
                          ) : (
                            <strong>{maintainer.name}</strong>
                          )}
                          <small>
                            {t("admin.about.page.maintainedSince", {
                              version: maintainer.sinceVersion,
                            })}
                          </small>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <Text>{t("admin.about.page.noMaintainers")}</Text>
                )}
              </Modal>
            ) : null}
          </Card>
          <Card
            title={`${t("admin.about.page.nodeDependencies")} · ${formatNumber(locale, packages.length)}`}
          >
            <p className="about-page__description">
              {t("admin.about.page.packageInventory", {
                source: data.packages.source,
              })}
            </p>
            <div className="about-page__packages-wrap">
              <table className="about-page__packages">
                <thead>
                  <tr>
                    <th>{t("admin.about.page.package")}</th>
                    <th>{t("admin.about.page.version")}</th>
                    <th>{t("admin.about.page.usage")}</th>
                    <th>{t("admin.about.page.optional")}</th>
                  </tr>
                </thead>
                <tbody>
                  {packages.map((item) => (
                    <tr key={`${item.name}@${item.version}`}>
                      <td>{item.name}</td>
                      <td>{item.version}</td>
                      <td>
                        {item.development
                          ? t("admin.about.page.development")
                          : t("admin.about.page.production")}
                      </td>
                      <td>
                        {item.optional ? t("common.yes") : t("common.no")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : (
        <EmptyState
          title={t("admin.about.page.informationUnavailable")}
          description={t("admin.about.page.informationUnavailableHelp")}
        />
      )}
    </div>
  )
}
